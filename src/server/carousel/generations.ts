// Generation runs: offer → plan from the generator → one carousel design per language.
//
// A run is an in-process promise started by POST /api/offers/{id}/generate; its
// row in `generations` is the only state, so a restart marks unfinished runs failed.

import sharp from "sharp";
import { readCanvas } from "../../shared/canvas-merge.js";
import type { Database } from "../db.js";
import { fillPages } from "../fields.js";
import type { Storage } from "../storage/index.js";
import { getUpload } from "../uploads.js";
import { containFit, coverFit } from "./cover-fit.js";
import { GenerationError, type CarouselGenerator, type Language, type OfferFacts, type Plan, type PlanTexts, type SlideTexts, type ExtraText, type TextField, EXTRA_TEXTS, SLIDE_FIELDS } from "./generator.js";
import { TEXT_LIMITS, lengthWarnings, numberWarnings, safeZoneWarnings, type Warning } from "./quality.js";
import { SCENE_SIZES, type Scene, type ScenePart } from "./scene-image.js";
import { factTexts, fitValue, standBehind } from "./scene-texts.js";
import { isDetails, isExtra, isFacts, roleOf, skyOf } from "./themes.js";
import { measureTone, type Tone } from "./tone.js";

/** The generator sees at most this many photos; an offer with more cannot be generated. */
export const MAX_PHOTOS = 20;
/** Long edge of the JPEG copies sent to the generator. */
const GENERATOR_EDGE = 1024;
/** Photos decoded and resized at the same time, to bound memory. */
const PHOTO_CONCURRENCY = 4;

export interface Offer extends OfferFacts {
  id: string;
  rooms_unit: "rooms" | "bedrooms";
  photos: string[];
  languages: Language[];
  theme_design_id: string;
  brand_kit_id: string | null;
  format: "4:5" | "3:4";
  seamless: boolean;
  notes: string;
}

/** The facts handed to a generator, without the offer's ids and settings. */
export const factsOf = (offer: Offer): OfferFacts => ({
  kind: offer.kind, title: offer.title, location: offer.location, price: offer.price, currency: offer.currency,
  area_m2: offer.area_m2, rooms: offer.rooms || null, rooms_unit: offer.rooms_unit ?? "rooms", floor: offer.floor, features: offer.features,
  description: offer.description, cta: offer.cta, contact: offer.contact,
});

export interface GenerationRow {
  id: string;
  offer_id: string;
  status: "queued" | "running" | "done" | "failed";
  error: string | null;
  model: string | null;
  created_at: string;
  finished_at: string | null;
}

export interface GenerationDeps {
  db: Database;
  storage: Storage;
  generator: CarouselGenerator;
  /** Recorded on the generation row. */
  model?: string;
}

interface ThemePage {
  title: string;
  canvas_json: string;
}

/** At startup: generations still queued or running were cut off by a restart, so mark them failed. */
export async function failInterruptedGenerations(db: Database): Promise<void> {
  const message = "The server restarted before this generation finished. Start it again.";
  await db.run("UPDATE generations SET status = 'failed', error = ?, finished_at = datetime('now') WHERE status IN ('queued', 'running')", [message]);
  await db.run("UPDATE offer_steps SET status = 'failed', error = ?, updated_at = datetime('now') WHERE status = 'generating'", [message]);
  await db.run("UPDATE offer_scenes SET status = 'failed', error = ? WHERE status = 'generating'", ["Сервер перезапустился, пока сцена создавалась. Создайте её ещё раз."]);
}

/**
 * Records a queued generation and runs it in the background. Returns undefined
 * when one is already queued or running for the offer (checked in the same statement).
 */
export async function startGeneration(deps: GenerationDeps, offer: Offer): Promise<GenerationRow | undefined> {
  const row = await deps.db.get<GenerationRow>(
    `INSERT INTO generations (offer_id, status, model)
     SELECT ?, 'queued', ? WHERE NOT EXISTS (SELECT 1 FROM generations WHERE offer_id = ? AND status IN ('queued', 'running'))
     RETURNING id, offer_id, status, error, model, created_at, finished_at`,
    [offer.id, deps.model ?? null, offer.id],
  );
  if (row) void runGeneration(deps, offer, row.id);
  return row;
}

/** Theme pages in order, or null when the design is not a template with a cover page. */
export async function loadTheme(db: Database, designId: string) {
  const design = await db.get<{ width: number; height: number }>("SELECT width, height FROM designs WHERE id = ? AND is_template = 1", [designId]);
  if (!design) return null;
  const pages = await db.query<ThemePage>("SELECT title, canvas_json FROM pages WHERE design_id = ? ORDER BY sort_order", [designId]);
  if (!pages.some((page) => roleOf(page.title) === "cover")) return null;
  return { ...design, pages };
}

type Node = Record<string, unknown>;

const fieldNameOf = (object: Node) => (typeof object.fieldName === "string" ? object.fieldName.trim() : "");
const isImage = (object: Node) => String(object.type).toLowerCase() === "image";

/** The names of the pages' fields, groups included. */
export function themeFields(pages: { canvas_json: string }[]): Set<string> {
  const names = new Set<string>();
  const queue = pages.flatMap((page) => readCanvas(page.canvas_json).objects as Node[]);
  for (let i = 0; i < queue.length; i++) {
    if (fieldNameOf(queue[i])) names.add(fieldNameOf(queue[i]));
    if (Array.isArray(queue[i].objects)) queue.push(...(queue[i].objects as Node[]));
  }
  return names;
}

/** The optional texts a theme with these fields shows. */
export const extraTexts = (fields: Set<string>): ExtraText[] =>
  EXTRA_TEXTS.filter((name) => (name === "place" ? fields.has("location") || fields.has("search_query") : fields.has(name)));

/** Whether any object on the page (groups included) is an image field with this name. */
function hasImageField(canvasJson: string, name: string) {
  const queue: Node[] = [...(readCanvas(canvasJson).objects as Node[])];
  for (let i = 0; i < queue.length; i++) {
    if (isImage(queue[i]) && fieldNameOf(queue[i]) === name) return true;
    if (Array.isArray(queue[i].objects)) queue.push(...(queue[i].objects as Node[]));
  }
  return false;
}

/**
 * Gallery pages the theme asks for: every photo but the cover (and the CTA photo,
 * when the theme's cta page has one) goes into side-by-side pairs, at most four.
 */
function galleryPairs(pages: ThemePage[], photoCount: number) {
  if (!pages.some((page) => roleOf(page.title) === "gallery")) return 0;
  const cta = pages.find((page) => roleOf(page.title) === "cta");
  const ctaPhoto = cta && hasImageField(cta.canvas_json, "cta_photo") ? 1 : 0;
  return Math.min(4, Math.max(0, Math.floor((photoCount - 1 - ctaPhoto) / 2)));
}

/** The slides a theme asks for, in order, "gallery" standing for one page per pair; BuiltPages.kinds has the ones really built. */
export function slideOrder(pages: ThemePage[]) {
  const has = (role: string) => pages.some((page) => roleOf(page.title) === role);
  return [
    "cover",
    ...pages.filter((page) => isExtra(page.title)).map((page) => page.title),
    ...(has("gallery") ? ["gallery"] : []),
    ...(has("cta") ? ["cta"] : []),
  ];
}

export async function mapLimit<T, R>(items: T[], limit: number, map: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await map(items[index], index);
    }
  }));
  return results;
}

export interface Photo {
  url: string;
  width: number;
  height: number;
}

export async function measure(data: Uint8Array) {
  const meta = await sharp(data).metadata();
  // Browsers draw photos upright by their EXIF orientation, so crop in those dimensions.
  return { width: meta.autoOrient?.width ?? meta.width, height: meta.autoOrient?.height ?? meta.height };
}

export async function readPhoto(storage: Storage, url: string, index: number): Promise<Photo & { jpeg: Uint8Array }> {
  const stored = await getUpload(storage, url.slice("/api/uploads/".length));
  if (!stored) throw new GenerationError(`Photo ${index + 1} is no longer in the uploads. Replace it in the offer.`, 400);
  try {
    const { width, height } = await measure(stored.data);
    const jpeg = await sharp(stored.data).rotate()
      .resize({ width: GENERATOR_EDGE, height: GENERATOR_EDGE, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 80 }).toBuffer();
    return { url, width, height, jpeg: new Uint8Array(jpeg) };
  } catch {
    throw new GenerationError(`Photo ${index + 1} could not be read as an image. Replace it in the offer.`, 400);
  }
}

/** The brand kit's first logo, measured when it is an upload; null when the offer has no kit or the kit no logo. */
export async function brandLogo(db: Database, storage: Storage, brandKitId: string | null): Promise<{ url: string; size?: { width: number; height: number } } | null> {
  if (!brandKitId) return null;
  const kit = await db.get<{ logos: string }>("SELECT logos FROM brand_kits WHERE id = ?", [brandKitId]);
  let url: unknown;
  try {
    url = kit ? (JSON.parse(kit.logos) as unknown[])[0] : undefined;
  } catch {
    url = undefined;
  }
  if (typeof url !== "string" || !url) return null;
  const stored = url.startsWith("/api/uploads/") ? await getUpload(storage, url.slice("/api/uploads/".length)) : null;
  const size = stored ? await measure(stored.data).catch(() => undefined) : undefined;
  return { url, size };
}

/** Checks a plan before anything is built; a bad plan fails the generation rather than being repaired. */
export function validatePlan(plan: Plan, photoCount: number, languages: Language[]) {
  const used = new Map<number, string>();
  const use = (index: number, where: string) => {
    if (!Number.isInteger(index) || index < 0 || index >= photoCount) {
      throw new GenerationError(`The plan points to photo ${index} for ${where}, but the offer has photos 0–${photoCount - 1}.`, 502);
    }
    const before = used.get(index);
    if (before) throw new GenerationError(`The plan uses photo ${index} more than once (${before} and ${where}).`, 502);
    used.set(index, where);
  };
  use(plan.cover, "the cover");
  plan.pairs.forEach(([left, right], i) => {
    use(left, `gallery page ${i + 1}`);
    use(right, `gallery page ${i + 1}`);
  });
  if (plan.cta_photo !== null) use(plan.cta_photo, "the CTA page");

  for (const language of languages) {
    const entries = plan.languages.filter((entry) => entry.language === language);
    if (entries.length === 0) throw new GenerationError(`The plan has no texts for ${language}.`, 502);
    if (entries.length > 1) throw new GenerationError(`The plan has texts for ${language} more than once.`, 502);
    for (const field of ["headline", "subline", "price", "cta_title", "cta_button", "caption"] as const) {
      if (!entries[0][field].trim()) throw new GenerationError(`The plan's ${field} for ${language} is empty.`, 502);
    }
  }
}

export interface BuiltPages {
  pages: { title: string; canvas_json: string }[];
  /** What each page is: "cover", an extra page's title, "gallery" or "cta". */
  kinds: string[];
  warnings: Warning[];
}

export type Theme = NonNullable<Awaited<ReturnType<typeof loadTheme>>>;
export type Logo = Awaited<ReturnType<typeof brandLogo>>;
/** The photo choice a carousel is built from (a whole-offer Plan or a step's PhotoPlan). */
export type BuildPlan = Pick<Plan, "cover" | "pairs" | "cta_photo" | "dropped">;

/** How the photos behind the cover's and the cta's title look. */
export interface Tones { cover?: Tone; cta?: Tone }

/** The title of a sky page (on the cover, with its subline) ends above this line. */
const TITLE_SKY = { cover: 380, cta: 340 };
/** Only a sky deep enough to need next to no shade: a darkened band over a bright one looks dirty. */
const MOST_SHADE = 0.15;

/** Measures only what the theme makes use of. */
export async function tonesOf(storage: Storage, theme: Theme, plan: BuildPlan, photos: Photo[]): Promise<Tones> {
  const tone = async (role: "cover" | "cta", index: number) => {
    if (!theme.pages.some((page) => skyOf(page.title) === role)) return undefined;
    const stored = await getUpload(storage, photos[index].url.slice("/api/uploads/".length));
    return stored ? measureTone(stored.data) : undefined;
  };
  const [cover, cta] = await Promise.all([tone("cover", plan.cover), tone("cta", plan.cta_photo ?? plan.cover)]);
  return { cover, cta };
}

/** A title with its one- and two-letter words (s, na, с, и, w, of) tied to the next word, so no line ends on one. */
export const bindShortWords = (title: string) => title.replace(/(?<![\p{L}\p{N}])(\p{L}{1,2}) (?=\S)/gu, "$1\u00a0");

/**
 * One carousel's pages: cover, the theme's other pages (facts and details filled, the rest as they are),
 * one gallery page per pair the details page has not taken, cta.
 * `scene` fills the picture fields of a concept theme (scenes.ts); null for the others.
 */
export function buildCarousel(theme: Theme, offer: OfferFacts, language: Language, plan: BuildPlan, texts: SlideTexts,
  photos: Photo[], logo: Logo, scene: Scene | null = null, tones: Tones = {}): BuiltPages {
  const byRole = (role: string) => theme.pages.find((page) => roleOf(page.title) === role);
  const cover = byRole("cover")!;
  const gallery = byRole("gallery");
  const cta = byRole("cta");
  const extras = theme.pages.filter((page) => isExtra(page.title));

  const facts: Record<string, string> = {
    ...factTexts({ ...offer, location: texts.place?.trim() || offer.location }, language, texts.price),
    highlights: (texts.highlights ?? "").split("\n").map((line) => line.trim()).filter(Boolean).join("\n"),
    region: bindShortWords((texts.region ?? "").trim()),
  };
  const common: Record<string, number> = { cover_photo: plan.cover, cta_photo: plan.cta_photo ?? plan.cover };
  const fill = (page: ThemePage, images: Record<string, number>, tone?: Tone) => {
    const values: Record<string, string> = {
      ...facts,
      ...scene?.parts,
      headline: bindShortWords(texts.headline),
      subline: bindShortWords(texts.subline),
      price: texts.price,
      cta_title: bindShortWords(texts.cta_title),
      cta_button: texts.cta_button,
      contact: offer.contact,
      ...Object.fromEntries(Object.entries(images).map(([name, index]) => [name, photos[index].url])),
    };
    if (logo) values.logo = logo.url;
    const [filled] = fillPages([{ id: "", canvas_json: page.canvas_json }], values).pages;

    const fit = (objects: Node[]): Node[] => objects.flatMap((object) => {
      const name = fieldNameOf(object);
      if (name === "logo" && !logo) return [];
      // A fact the offer does not have leaves no empty line, and takes its "-icon" and "-back" objects along;
      // "-else" objects are the layout without it.
      if (facts[name] === "") return [];
      const [, owner, part] = /^(.+)-(icon|back|else)(?:-\d+)?$/.exec(String(object.layerId)) ?? [];
      if (owner && Object.hasOwn(facts, owner) && (facts[owner] === "") !== (part === "else")) return [];
      let out = object;
      if (object.layerId === "sky-shade" && tone) out = { ...object, opacity: tone.shade };
      if (object.layerId === "ground" && scene?.poster) out = { ...object, fill: scene.poster.ground };
      if (object.layerId === "hints" && scene?.poster) out = { ...object, height: Math.max(150, Math.min(300, scene.poster.line - Number(object.top))) };
      if (name === "status_word" && scene?.poster) out = standBehind(object, facts[name], scene.poster.line);
      if (/^fact_\d_value$/.test(name)) out = fitValue(object, facts[name]);
      if (isImage(object) && scene?.parts[name as ScenePart]) {
        const size = SCENE_SIZES[name as ScenePart];
        out = coverFit(object, size.width, size.height);
      }
      if (isImage(object) && Object.hasOwn(images, name)) out = coverFit(object, photos[images[name]].width, photos[images[name]].height);
      else if (isImage(object) && name === "logo" && logo?.size) out = containFit(object, logo.size.width, logo.size.height);
      if (Array.isArray(out.objects)) out = { ...out, objects: fit(out.objects as Node[]) };
      return [out];
    });
    const canvas = readCanvas(filled.canvas_json);
    return { title: page.title, canvas_json: JSON.stringify({ ...canvas, objects: fit(canvas.objects) }) };
  };

  const pairs = [...plan.pairs];
  const withPair = (page: ThemePage, [left, right]: [number, number]) => fill(page, { ...common, left_photo: left, right_photo: right });
  const extra = (page: ThemePage) => {
    if (isDetails(page.title)) {
      const pair = pairs.shift();
      return pair ? [withPair(page, pair)] : [];
    }
    if (isFacts(page.title)) {
      const shown = [...themeFields([page])].filter((name) => name.startsWith("fact_") || name === "highlights");
      // It may share the pair the details page takes next, each showing one photo of it; without a pair it shows the cover.
      return shown.some((name) => facts[name]) ? [withPair(page, pairs[0] ?? [plan.cover, plan.cover])] : [];
    }
    return [{ title: page.title, canvas_json: page.canvas_json }];
  };
  /** The page of the role, or the one with the title in the sky where the photo has room for it. */
  const titled = (role: "cover" | "cta", page: ThemePage) => {
    const tone = tones[role];
    const sky = tone && tone.calm >= TITLE_SKY[role] && tone.shade <= MOST_SHADE ? theme.pages.find((other) => skyOf(other.title) === role) : undefined;
    return sky ? { ...fill(sky, common, tone), title: page.title } : fill(page, common);
  };
  const slides = [
    { kind: "cover", page: titled("cover", cover) },
    ...extras.flatMap(extra).map((page) => ({ kind: page.title, page })),
    ...(gallery ? pairs.map((pair) => ({ kind: "gallery", page: withPair(gallery, pair) })) : []),
    ...(cta ? [{ kind: "cta", page: titled("cta", cta) }] : []),
  ];
  const pages = slides.map(({ page }) => page);

  const written: Partial<Record<TextField, string>> = Object.fromEntries(SLIDE_FIELDS.map((field) => [field, texts[field]]));
  const warnings: Warning[] = [
    ...numberWarnings(offer, written),
    ...lengthWarnings(written, TEXT_LIMITS),
    ...safeZoneWarnings(pages.map((page) => readCanvas(page.canvas_json) as { objects: Node[] }), theme.width),
    ...(plan.dropped.length ? [{ code: "photos_dropped" as const, count: plan.dropped.length }] : []),
  ];
  return { pages, kinds: slides.map(({ kind }) => kind), warnings };
}

interface Built extends BuiltPages {
  language: Language;
  texts: PlanTexts;
}

async function runGeneration({ db, storage, generator }: GenerationDeps, offer: Offer, id: string) {
  // Designs written so far; removed again (with their pages and carousels) if the run fails.
  const designs: string[] = [];
  try {
    await db.run("UPDATE generations SET status = 'running' WHERE id = ?", [id]);
    const theme = await loadTheme(db, offer.theme_design_id);
    if (!theme) throw new GenerationError("The offer's theme is no longer a template with a cover page. Choose another theme.", 400);
    const photos = await mapLimit(offer.photos, PHOTO_CONCURRENCY, (url, index) => readPhoto(storage, url, index));

    const { languages } = offer;
    const plan = await generator.generate({
      offer: factsOf(offer),
      languages,
      photos: photos.map((photo, index) => ({ index, jpeg: photo.jpeg })),
      galleryPairs: galleryPairs(theme.pages, photos.length),
      slides: slideOrder(theme.pages),
      limits: TEXT_LIMITS,
    });
    validatePlan(plan, photos.length, languages);

    const logo = await brandLogo(db, storage, offer.brand_kit_id);
    // Everything is built before anything is written, so a failure leaves no half carousel.
    const built: Built[] = languages.map((language) => {
      const texts = plan.languages.find((entry) => entry.language === language)!;
      const { pages, kinds, warnings } = buildCarousel(theme, offer, language, plan, texts, photos, logo);
      return {
        language, texts, pages, kinds,
        warnings: [
          ...warnings,
          ...numberWarnings(offer, { caption: texts.caption }),
          ...lengthWarnings({ caption: texts.caption }, TEXT_LIMITS),
          ...(texts.alt_texts.length !== pages.length
            ? [{ code: "alt_texts_mismatch" as const, expected: pages.length, actual: texts.alt_texts.length }]
            : []),
        ],
      };
    });

    // The offer may have been deleted while Claude was writing: then there is nothing to write to.
    const alive = await db.get("SELECT 1 FROM generations g JOIN offers o ON o.id = g.offer_id WHERE g.id = ?", [id]);
    if (!alive) return;
    for (const carousel of built) {
      const designId = crypto.randomUUID();
      await db.run("INSERT INTO designs (id, name, canvas_json, width, height) VALUES (?, ?, ?, ?, ?)",
        [designId, `${offer.title} — ${carousel.language.toUpperCase()}`, carousel.pages[0].canvas_json, theme.width, theme.height]);
      designs.push(designId);
      for (const [index, page] of carousel.pages.entries()) {
        await db.run("INSERT INTO pages (id, design_id, title, canvas_json, sort_order) VALUES (?, ?, ?, ?, ?)",
          [crypto.randomUUID(), designId, page.title, page.canvas_json, index]);
      }
      await db.run(
        `INSERT INTO carousels (offer_id, generation_id, language, design_id, caption, hashtags, alt_texts, warnings)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [offer.id, id, carousel.language, designId, carousel.texts.caption, JSON.stringify(carousel.texts.hashtags),
          JSON.stringify(carousel.texts.alt_texts), JSON.stringify(carousel.warnings)],
      );
    }
    await db.run("UPDATE generations SET status = 'done', plan = ?, finished_at = datetime('now') WHERE id = ?", [JSON.stringify(plan), id]);
  } catch (error) {
    if (!(error instanceof GenerationError)) console.error(`Generation ${id} failed:`, error);
    if (designs.length) {
      await db.run(`DELETE FROM designs WHERE id IN (${designs.map(() => "?").join(", ")})`, designs).catch(() => {});
    }
    const message = error instanceof GenerationError
      ? error.message
      : `The generation failed: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`;
    await db.run("UPDATE generations SET status = 'failed', error = ?, finished_at = datetime('now') WHERE id = ?", [message, id])
      .catch(() => {});
  }
}
