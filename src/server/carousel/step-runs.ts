// The work behind the steps: Claude's runs for photos, texts and caption (in
// the background, one row in `generations` each), and the slide build, which
// fills the theme from the approved results and needs no model.

import type { Database } from "../db.js";
import type { Storage } from "../storage/index.js";
import { getUpload } from "../uploads.js";
import {
  EXTRA_TEXTS, GenerationError, SLIDE_FIELDS, type CaptionField, type Language, type CaptionTexts, type PhotoPrefs, type RewritableText, type SlideField, type SlideTexts, type StepGenerator,
} from "./generator.js";
import {
  MAX_PHOTOS, brandLogo, factsOf, loadTheme, mapLimit, measure, readPhoto, buildCarousel, themeFields, extraTexts, tonesOf, type Offer, type Photo,
} from "./generations.js";
import { partsOf, requireScene } from "./scenes.js";
import { isFacts } from "./themes.js";
import { TEXT_LIMITS, lengthWarnings, numberWarnings, slopWarnings, type Warning } from "./quality.js";
import {
  StepError, checkPhotoPlan, describe, guardOpen, invalidateAfter, rowsOf, stepData, syncCarousels, viewOf,
  type PhotosData, type SlidesData, type Step, type StepRow,
} from "./steps.js";

/** Photos decoded at the same time, to bound memory. */
const PHOTO_CONCURRENCY = 4;

export interface StepRunDeps {
  db: Database;
  storage: Storage;
  generator: StepGenerator;
  model?: string;
}

export type RunOptions =
  | { step: "photos"; prefs?: PhotoPrefs }
  | { step: "texts"; field?: RewritableText }
  | { step: "caption"; field?: CaptionField };

/** Gallery pairs to ask for: every photo but the cover (and a closing photo, from four up) in pairs, at most four. */
export function galleryPairsFor(usable: number) {
  const closing = usable >= 4 ? 1 : 0;
  return Math.min(4, Math.max(0, Math.floor((usable - 1 - closing) / 2)));
}

const SLIDE_LIMITS = Object.fromEntries(SLIDE_FIELDS.map((field) => [field, TEXT_LIMITS[field]])) as Record<SlideField, number>;

/** A tagline stays on one line of the cover. A person may write a longer one: it wraps. */
const TAGLINE_LIMIT = 40;

/** What is wrong with Claude's tagline: too long, or repeating a fact that has its own slide. */
export function taglineProblems(offer: Pick<Offer, "price" | "area_m2" | "rooms">, subline: string): string[] {
  const length = [...subline].length;
  const numbers = (subline.match(/\d+(?:[ \u00a0\u202f.,]\d+)*/g) ?? []).map((written) => written.replace(/[^\d]/g, ""));
  const repeated = [offer.price, offer.area_m2, offer.rooms].filter((fact) => fact !== null && numbers.includes(String(fact).replace(/[^\d]/g, "")));
  return [
    ...(length > TAGLINE_LIMIT ? [`subline: ${length} characters, the limit is ${TAGLINE_LIMIT}; shorten it.`] : []),
    ...(repeated.length ? [`subline: ${repeated.join(", ")} is shown on another slide; write a phrase about the property instead.`] : []),
  ];
}

/** Up to three lines, each short enough to stay whole on the slide. */
const HIGHLIGHTS = { max: 3, length: 28 };

/** The place's description: three lines under its name. */
const REGION = { length: 130 };

/** What is wrong with Claude's text about the place. */
export function regionProblems(region = ""): string[] {
  const length = [...region].length;
  return length > REGION.length ? [`region: ${length} characters, the limit is ${REGION.length}; shorten it.`] : [];
}

/** What is wrong with Claude's highlights: too many, or a line that would wrap. */
export function highlightProblems(highlights = ""): string[] {
  const lines = highlights.split("\n").filter(Boolean);
  return [
    ...(lines.length > HIGHLIGHTS.max ? [`highlights: ${lines.length} lines, at most ${HIGHLIGHTS.max}; keep the strongest.`] : []),
    ...lines.filter((line) => [...line].length > HIGHLIGHTS.length).map((line) => `highlights: "${line}" is longer than ${HIGHLIGHTS.length} characters; shorten it.`),
  ];
}

/** Warnings on slide texts: numbers the offer does not have, texts over their limit, stock phrases. */
export function slideTextWarnings(offer: Offer, texts: SlideTexts, language: Language): Warning[] {
  return [...numberWarnings(offer, texts), ...lengthWarnings(texts, SLIDE_LIMITS), ...slopWarnings(language, texts)];
}

/** Warnings on a caption: numbers, length, stock phrases, and alt texts that do not match the slides. */
export function captionWarnings(offer: Offer, texts: CaptionTexts, slideCount: number | null, language: Language): Warning[] {
  return [
    ...numberWarnings(offer, { caption: texts.caption }),
    ...lengthWarnings({ caption: texts.caption }, TEXT_LIMITS),
    ...slopWarnings(language, { caption: texts.caption, alt_texts: texts.alt_texts }),
    ...(slideCount !== null && texts.alt_texts.length !== slideCount
      ? [{ code: "alt_texts_mismatch" as const, expected: slideCount, actual: texts.alt_texts.length }]
      : []),
  ];
}

/**
 * The warnings worth one more request: a number the offer does not have, a
 * text over its limit, a stock phrase, alt texts that do not match the slides.
 * Each is described as a problem for Claude to fix.
 */
export function problemsOf(warnings: Warning[]): string[] {
  return warnings.flatMap((warning) => {
    switch (warning.code) {
      case "number_not_in_offer": return [`${warning.field}: "${warning.value}" is not a number from the offer; use only the offer's numbers.`];
      case "text_too_long": return [`${warning.field}: ${warning.length} characters, the limit is ${warning.limit}; shorten it.`];
      case "banned_phrase": return [`${warning.field}: remove the stock phrase "${warning.phrase}" and say something concrete instead.`];
      case "alt_texts_mismatch": return [`alt_texts: ${warning.actual} given, the carousel has ${warning.expected} slides; write exactly one per slide.`];
      default: return [];
    }
  });
}

async function brandName(db: Database, brandKitId: string | null) {
  if (!brandKitId) return null;
  return (await db.get<{ name: string }>("SELECT name FROM brand_kits WHERE id = ?", [brandKitId]))?.name ?? null;
}

/**
 * Starts Claude on a step in the background. The step shows as generating;
 * when the answer lands it is ready, or stale if something it depends on
 * changed meanwhile. Throws a StepError when the step cannot start.
 */
export async function startStepRun(deps: StepRunDeps, offer: Offer, language: string, options: RunOptions) {
  const { step } = options;
  if (step === "photos") {
    if (offer.photos.length === 0) throw new StepError("Add at least one photo on the object step.", 400);
    if (offer.photos.length > MAX_PHOTOS) throw new StepError(`At most ${MAX_PHOTOS} photos can be chosen from; remove ${offer.photos.length - MAX_PHOTOS} on the object step.`, 400);
  }
  const started = await deps.db.atomic((tx) => {
    const rows = rowsOf(tx, offer);
    const row = guardOpen(rows, step, language);
    if ("field" in options && options.field && !row.data) {
      throw new StepError(`There is no text yet to rewrite one field of; generate ${describe(step, language)} first.`, 409);
    }
    const generation = tx.get<{ id: string }>(
      "INSERT INTO generations (offer_id, status, model, step, language) VALUES (?, 'running', ?, ?, ?) RETURNING id",
      [offer.id, deps.model ?? null, step, language || null])!;
    tx.run("UPDATE offer_steps SET status = 'generating', error = NULL, updated_at = datetime('now') WHERE offer_id = ? AND step = ? AND language = ?",
      [offer.id, step, language]);
    const after = rowsOf(tx, offer);
    return { generationId: generation.id, row, rows: after };
  });
  void runStep(deps, offer, language, options, started.generationId, started.row, started.rows);
  return { generation_id: started.generationId, view: viewOf(started.rows, started.rows.find((r) => r.step === step && r.language === language)!) };
}

async function runStep(deps: StepRunDeps, offer: Offer, language: string, options: RunOptions, generationId: string, row: StepRow, rows: StepRow[]) {
  const { db } = deps;
  const { step } = options;
  try {
    const { data, warnings } = await produce(deps, offer, language, options, row, rows);
    await db.atomic((tx) => {
      // Something it was made from changed while Claude worked: keep the result, but as stale.
      const now = tx.get<{ revision: number }>("SELECT revision FROM offer_steps WHERE offer_id = ? AND step = ? AND language = ?", [offer.id, step, language]);
      if (!now) return;
      tx.run(
        `UPDATE offer_steps SET status = ?, data = ?, warnings = ?, model = ?, error = NULL, approved_at = NULL,
         revision = revision + 1, updated_at = datetime('now') WHERE offer_id = ? AND step = ? AND language = ?`,
        [now.revision === row.revision ? "ready" : "stale", JSON.stringify(data), JSON.stringify(warnings), deps.model ?? null, offer.id, step, language],
      );
      invalidateAfter(tx, offer.id, step, language);
      syncCarousels(tx, offer.id);
      tx.run("UPDATE generations SET status = 'done', plan = ?, finished_at = datetime('now') WHERE id = ?", [JSON.stringify(data), generationId]);
    });
  } catch (error) {
    if (!(error instanceof GenerationError) && !(error instanceof StepError)) console.error(`Step run ${generationId} failed:`, error);
    const message = error instanceof GenerationError || error instanceof StepError
      ? error.message
      : `The generation failed: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`;
    await db.atomic((tx) => {
      tx.run("UPDATE offer_steps SET status = 'failed', error = ?, updated_at = datetime('now') WHERE offer_id = ? AND step = ? AND language = ?",
        [message, offer.id, step, language]);
      tx.run("UPDATE generations SET status = 'failed', error = ?, finished_at = datetime('now') WHERE id = ?", [message, generationId]);
    }).catch(() => {});
  }
}

const rowOf = (rows: StepRow[], step: Step, language = "") => rows.find((row) => row.step === step && row.language === language);

async function produce(deps: StepRunDeps, offer: Offer, language: string, options: RunOptions, row: StepRow, rows: StepRow[]) {
  const { db, storage, generator } = deps;
  const facts = factsOf(offer);
  const lang = language as Language;

  if (options.step === "photos") {
    const prefs = options.prefs ?? stepData<PhotosData>(row)?.prefs ?? { cover: null, excluded: [] };
    for (const index of [...prefs.excluded, ...(prefs.cover === null ? [] : [prefs.cover])]) {
      if (index >= offer.photos.length) throw new StepError(`Photo ${index + 1} is not in the offer any more. Choose the photos again.`, 400);
    }
    if (prefs.cover !== null && prefs.excluded.includes(prefs.cover)) throw new StepError("The pinned cover is also excluded.", 400);
    const photos = await mapLimit(offer.photos, PHOTO_CONCURRENCY, (url, index) => readPhoto(storage, url, index));
    // The theme is chosen after the photos, but an offer always has one: its concept may need a certain cover.
    const theme = await loadTheme(db, offer.theme_design_id);
    const needsSky = !!theme && partsOf(themeFields(theme.pages)).some((part) => part !== "scene_digits");
    const usable = photos.length - prefs.excluded.length;
    if (usable < 1) throw new StepError("Every photo is excluded; keep at least one.", 400);
    const ask = (problems?: string[]) => generator.photos({
      offer: facts,
      photos: photos.map((photo, index) => ({ index, jpeg: photo.jpeg })),
      galleryPairs: galleryPairsFor(usable),
      seamless: offer.seamless,
      needsSky,
      prefs,
      problems,
    });
    // An answer that breaks the rules gets one more request naming the problem, then fails rather than being repaired.
    let plan = await ask();
    try {
      checkPhotoPlan(plan, photos.length, prefs);
    } catch (first) {
      plan = await ask([(first as Error).message]);
      try {
        checkPhotoPlan(plan, photos.length, prefs);
      } catch (error) {
        throw new GenerationError(`Claude's photo plan was not usable: ${(error as Error).message}`, 502);
      }
    }
    const data: PhotosData = { ...plan, panorama: offer.seamless ? plan.panorama : null, prefs };
    return { data, warnings: plan.dropped.length ? [{ code: "photos_dropped" as const, count: plan.dropped.length }] : [] };
  }

  const brand = await brandName(db, offer.brand_kit_id);

  if (options.step === "texts") {
    const plan = stepData<PhotosData>(rowOf(rows, "photos"));
    if (!plan) throw new StepError("Approve the photos first.", 409);
    const current = stepData<SlideTexts>(row) ?? undefined;
    const pages = (await loadTheme(db, offer.theme_design_id))?.pages ?? [];
    const tagline = pages.some((page) => isFacts(page.title));
    const fields = themeFields(pages);
    const highlights = fields.has("highlights") ? HIGHLIGHTS : undefined;
    const region = fields.has("region") && offer.location.trim() ? REGION : undefined;
    const place = extraTexts(fields).includes("place") && !!offer.location.trim();
    const limits = tagline ? { ...SLIDE_LIMITS, subline: TAGLINE_LIMIT } : SLIDE_LIMITS;
    const write = async (problems?: string[], previous = current) => {
      const answer = await generator.texts({
        offer: facts, language: lang, plan, limits, tagline, highlights, region, place, brand, notes: offer.notes,
        current: previous, field: options.field, problems,
      });
      const data: SlideTexts = options.field && current ? { ...current, [options.field]: answer[options.field] } : pickSlideTexts(answer);
      for (const field of SLIDE_FIELDS) {
        if (!data[field].trim()) throw new GenerationError(`Claude left the ${field} empty. Try again.`, 502);
      }
      return { data, warnings: slideTextWarnings(offer, data, lang) };
    };
    // One more request when the quality checks find something Claude can fix; what remains is shown as warnings.
    const first = await write();
    const wrote = (field: RewritableText) => !options.field || options.field === field;
    const problems = [
      ...problemsOf(first.warnings),
      ...(tagline && wrote("subline") ? taglineProblems(offer, first.data.subline) : []),
      ...(highlights && wrote("highlights") ? highlightProblems(first.data.highlights) : []),
      ...(region && wrote("region") ? regionProblems(first.data.region) : []),
    ];
    return problems.length ? write(problems, first.data) : first;
  }

  const texts = stepData<SlideTexts>(rowOf(rows, "texts", language));
  const slides = stepData<SlidesData>(rowOf(rows, "slides", language));
  if (!texts || !slides) throw new StepError("Approve the slides first.", 409);
  const current = stepData<CaptionTexts>(row) ?? undefined;
  const write = async (problems?: string[], previous = current) => {
    const answer = await generator.caption({
      offer: facts, language: lang, texts, slides: slides.slides, brand, notes: offer.notes, limit: TEXT_LIMITS.caption,
      current: previous, field: options.field, problems,
    });
    const data: CaptionTexts = options.field && current ? { ...current, [options.field]: answer[options.field] } : {
      caption: answer.caption, hashtags: answer.hashtags, alt_texts: answer.alt_texts,
    };
    if (!data.caption.trim()) throw new GenerationError("Claude left the caption empty. Try again.", 502);
    return { data, warnings: captionWarnings(offer, data, slides.slides.length, lang) };
  };
  const first = await write();
  const problems = problemsOf(first.warnings);
  return problems.length ? write(problems, first.data) : first;
}

const pickSlideTexts = (texts: SlideTexts): SlideTexts => ({
  ...Object.fromEntries(SLIDE_FIELDS.map((field) => [field, texts[field]])) as Record<SlideField, string>,
  ...Object.fromEntries(EXTRA_TEXTS.flatMap((name) => (texts[name] === undefined ? [] : [[name, texts[name]]]))),
});

// ── Slides ────────────────────────────────────────────────────────────

async function photoSizes(storage: Storage, urls: string[]): Promise<Photo[]> {
  return mapLimit(urls, PHOTO_CONCURRENCY, async (url, index) => {
    const stored = await getUpload(storage, url.slice("/api/uploads/".length));
    if (!stored) throw new StepError(`Photo ${index + 1} is no longer in the uploads. Replace it on the object step.`, 400);
    try {
      const { width, height } = await measure(stored.data);
      if (!width || !height) throw new Error("no size");
      return { url, width, height };
    } catch {
      throw new StepError(`Photo ${index + 1} could not be read as an image. Replace it on the object step.`, 400);
    }
  });
}

/**
 * Builds (or rebuilds) a language's carousel from the approved photos, design
 * and texts. A rebuild replaces the pages of the same design, so the carousel
 * keeps its id; edits made in the editor since are replaced too.
 */
export async function buildSlides(deps: Pick<StepRunDeps, "db" | "storage">, offer: Offer, language: string) {
  const { db, storage } = deps;
  const { rows } = await db.atomic((tx) => {
    const current = rowsOf(tx, offer);
    guardOpen(current, "slides", language);
    return { rows: current };
  });
  const plan = stepData<PhotosData>(rowOf(rows, "photos"));
  const texts = stepData<SlideTexts>(rowOf(rows, "texts", language));
  if (!plan || !texts) throw new StepError("Approve the photos and the texts first.", 409);
  const theme = await loadTheme(db, offer.theme_design_id);
  if (!theme) throw new StepError("The offer's theme is no longer a template with a cover page. Choose another theme on the design step.", 400);
  checkPhotoPlan(plan, offer.photos.length);
  const photos = await photoSizes(storage, offer.photos);
  const logo = await brandLogo(db, storage, offer.brand_kit_id);
  const scene = await requireScene(db, storage, offer, theme);
  const built = buildCarousel(theme, offer, language as Language, plan, texts, photos, logo, scene, await tonesOf(storage, theme, plan, photos));
  const name = `${offer.title} — ${language.toUpperCase()}`;

  return db.atomic((tx) => {
    const current = rowsOf(tx, offer);
    const row = guardOpen(current, "slides", language);
    const previous = stepData<SlidesData>(row);
    const carousel = previous && tx.get<{ id: string; design_id: string }>("SELECT id, design_id FROM carousels WHERE id = ?", [previous.carousel_id]);
    let carouselId: string;
    let designId: string;
    if (carousel) {
      ({ id: carouselId, design_id: designId } = carousel);
      tx.run("DELETE FROM pages WHERE design_id = ?", [designId]);
      tx.run("UPDATE designs SET name = ?, canvas_json = ?, width = ?, height = ?, updated_at = datetime('now') WHERE id = ?",
        [name, built.pages[0].canvas_json, theme.width, theme.height, designId]);
      tx.run("UPDATE carousels SET warnings = ? WHERE id = ?", [JSON.stringify(built.warnings), carouselId]);
    } else {
      const generation = tx.get<{ id: string }>(
        "INSERT INTO generations (offer_id, status, step, language, finished_at) VALUES (?, 'done', 'slides', ?, datetime('now')) RETURNING id",
        [offer.id, language])!;
      designId = crypto.randomUUID();
      tx.run("INSERT INTO designs (id, name, canvas_json, width, height) VALUES (?, ?, ?, ?, ?)",
        [designId, name, built.pages[0].canvas_json, theme.width, theme.height]);
      carouselId = tx.get<{ id: string }>(
        "INSERT INTO carousels (offer_id, generation_id, language, design_id, warnings) VALUES (?, ?, ?, ?, ?) RETURNING id",
        [offer.id, generation.id, language, designId, JSON.stringify(built.warnings)])!.id;
    }
    for (const [index, page] of built.pages.entries()) {
      tx.run("INSERT INTO pages (id, design_id, title, canvas_json, sort_order) VALUES (?, ?, ?, ?, ?)",
        [crypto.randomUUID(), designId, page.title, page.canvas_json, index]);
    }
    const data: SlidesData = { carousel_id: carouselId, design_id: designId, slides: built.kinds };
    tx.run(
      `UPDATE offer_steps SET status = 'ready', data = ?, warnings = ?, error = NULL, approved_at = NULL, revision = revision + 1,
       updated_at = datetime('now') WHERE offer_id = ? AND step = 'slides' AND language = ?`,
      [JSON.stringify(data), JSON.stringify(built.warnings), offer.id, language]);
    invalidateAfter(tx, offer.id, "slides", language);
    syncCarousels(tx, offer.id);
    const after = rowsOf(tx, offer);
    return viewOf(after, rowOf(after, "slides", language)!);
  });
}
