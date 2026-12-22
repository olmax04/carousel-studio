// The approval flow of an offer: a carousel is made one step at a time, and a
// person approves each step before the next one opens.
//
//   object → photos → design → texts[lang] → slides[lang] → caption[lang]
//
// object and design are the offer's own fields; the other steps keep their
// result in offer_steps.data. Changing a step (an edit, a new generation)
// unapproves it and marks every later step that has a result as stale: the
// later ones were made from what was there before. A change to a per-language
// step only touches the later steps of that language.
//
// Every state change runs inside db.atomic, so a cascade is never half written.

import { z } from "@hono/zod-openapi";
import type { Database, SyncDatabase } from "../db.js";
import { SLIDE_FIELDS, type CaptionTexts, type Language, type PhotoPlan, type PhotoPrefs } from "./generator.js";
import type { Offer } from "./generations.js";
import type { Warning } from "./quality.js";

export const STEPS = ["object", "photos", "design", "texts", "slides", "caption"] as const;
export type Step = (typeof STEPS)[number];
export const PER_LANGUAGE_STEPS: readonly Step[] = ["texts", "slides", "caption"];
export const isPerLanguage = (step: Step) => PER_LANGUAGE_STEPS.includes(step);
/** Steps whose result lives in the offer itself: never empty, never generated. */
const OFFER_STEPS: readonly Step[] = ["object", "design"];

export type StepStatus = "empty" | "generating" | "ready" | "approved" | "stale" | "failed";

export interface StepRow {
  offer_id: string;
  step: Step;
  /** '' for the steps every language shares. */
  language: string;
  status: StepStatus;
  data: string | null;
  warnings: string;
  error: string | null;
  model: string | null;
  revision: number;
  updated_at: string;
  approved_at: string | null;
}

/** Data of the slides step: the carousel it built and the kinds of its slides, in order. */
export interface SlidesData {
  carousel_id: string;
  design_id: string;
  slides: string[];
}

/** Data of the photos step: the plan, and what the person fixed before asking for it. */
export interface PhotosData extends PhotoPlan {
  prefs: PhotoPrefs;
}

/** A step error; `message` is shown to the user as is. */
export class StepError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409 | 502 | 503) {
    super(message);
  }
}

// ── Data schemas (edits through the API) ──────────────────────────────

const Index = z.number().int().nonnegative();

export const PhotoPrefsSchema = z.object({
  cover: Index.nullable().default(null).describe("This photo must be the cover"),
  excluded: z.array(Index).max(100).default([]).describe("These photos must not be used"),
});

export const PhotosDataSchema = z.object({
  cover: Index,
  pairs: z.array(z.tuple([Index, Index])).max(8),
  cta_photo: Index.nullable(),
  panorama: z.object({ photo: Index, pages: z.number().int().min(2).max(3) }).nullable().default(null),
  dropped: z.array(Index).default([]),
  notes: z.array(z.object({ photo: Index, note: z.string().max(300) })).max(100).default([]),
  prefs: PhotoPrefsSchema.default({ cover: null, excluded: [] }),
});

export const SlideTextsSchema = z.object(Object.fromEntries(SLIDE_FIELDS.map((field) => [field, z.string().max(300)])) as Record<(typeof SLIDE_FIELDS)[number], z.ZodString>)
  .extend({ highlights: z.string().max(300).optional(), place: z.string().max(300).optional(), region: z.string().max(300).optional() });

export const CaptionTextsSchema = z.object({
  caption: z.string().max(2200),
  hashtags: z.array(z.string().max(100)).max(30),
  alt_texts: z.array(z.string().max(1000)).max(20),
});

/** Photo indices a photo plan uses, with the error naming the first problem. */
export function checkPhotoPlan(plan: Omit<PhotoPlan, "notes">, photoCount: number, prefs: PhotoPrefs = { cover: null, excluded: [] }) {
  const used = new Map<number, string>();
  const use = (index: number, where: string) => {
    if (index >= photoCount) throw new StepError(`The photo plan points to photo ${index + 1} for ${where}, but the offer has ${photoCount}. Choose the photos again.`, 400);
    const before = used.get(index);
    if (before) throw new StepError(`Photo ${index + 1} is used twice (${before} and ${where}).`, 400);
    if (prefs.excluded.includes(index)) throw new StepError(`Photo ${index + 1} is excluded but used for ${where}.`, 400);
    used.set(index, where);
  };
  use(plan.cover, "the cover");
  plan.pairs.forEach(([left, right], i) => {
    use(left, `gallery page ${i + 1}`);
    use(right, `gallery page ${i + 1}`);
  });
  if (plan.cta_photo !== null) use(plan.cta_photo, "the closing slide");
  if (plan.panorama) use(plan.panorama.photo, "the panorama");
  if (prefs.cover !== null && plan.cover !== prefs.cover) throw new StepError(`Photo ${prefs.cover + 1} is pinned as the cover, but the plan uses photo ${plan.cover + 1}.`, 400);
  for (const index of plan.dropped) if (index >= photoCount) throw new StepError(`The photo plan drops photo ${index + 1}, but the offer has ${photoCount}.`, 400);
  return used;
}

// ── Reading ───────────────────────────────────────────────────────────

const parse = <T>(raw: string | null, fallback: T): T => {
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

export const stepData = <T>(row: StepRow | undefined): T | null => (row ? parse<T | null>(row.data, null) : null);

const hasResult = (row: StepRow) => row.data !== null || OFFER_STEPS.includes(row.step);

/** The steps a step needs approved before it opens, in order. */
function requirements(step: Step, language: string): { step: Step; language: string }[] {
  const before = STEPS.slice(0, STEPS.indexOf(step));
  return before.map((earlier) => ({ step: earlier, language: isPerLanguage(earlier) ? language : "" }));
}

/** The rows of an offer, created when missing (see ensureSteps). */
export function rowsOf(tx: SyncDatabase, offer: Pick<Offer, "id" | "languages">): StepRow[] {
  ensureSteps(tx, offer);
  return tx.query<StepRow>("SELECT * FROM offer_steps WHERE offer_id = ?", [offer.id]);
}

const find = (rows: StepRow[], step: Step, language: string) => rows.find((row) => row.step === step && row.language === language);

/** The first earlier step that is not approved, or null when the step is open. */
export function blockedBy(rows: StepRow[], step: Step, language: string) {
  for (const need of requirements(step, language)) {
    if (find(rows, need.step, need.language)?.status !== "approved") return need;
  }
  return null;
}

export interface StepView {
  step: Step;
  language: Language | null;
  status: StepStatus;
  data: unknown;
  warnings: Warning[];
  error: string | null;
  model: string | null;
  updated_at: string;
  approved_at: string | null;
  /** The earlier step to approve first; null when this one is open. */
  blocked_by: { step: Step; language: Language | null } | null;
}

export function viewOf(rows: StepRow[], row: StepRow): StepView {
  const blocked = blockedBy(rows, row.step, row.language);
  return {
    step: row.step,
    language: (row.language || null) as Language | null,
    status: row.status,
    data: parse(row.data, null),
    warnings: parse<Warning[]>(row.warnings, []),
    error: row.error,
    model: row.model,
    updated_at: row.updated_at,
    approved_at: row.approved_at,
    blocked_by: blocked && { step: blocked.step, language: (blocked.language || null) as Language | null },
  };
}

/** Every step of the offer in flow order, the per-language ones for the offer's languages only. */
export async function readSteps(db: Database, offer: Pick<Offer, "id" | "languages">): Promise<StepView[]> {
  return db.atomic((tx) => {
    const rows = rowsOf(tx, offer);
    return STEPS.flatMap((step) => (isPerLanguage(step) ? offer.languages : [""]).flatMap((language) => {
      const row = find(rows, step, language);
      return row ? [viewOf(rows, row)] : [];
    }));
  });
}

// ── Creating the rows ─────────────────────────────────────────────────

const insertRow = (tx: SyncDatabase, offerId: string, step: Step, language: string, status: StepStatus, data: unknown = null,
  extra: { warnings?: unknown[]; approved?: boolean } = {}) => {
  tx.run(
    `INSERT OR IGNORE INTO offer_steps (offer_id, step, language, status, data, warnings, approved_at)
     VALUES (?, ?, ?, ?, ?, ?, CASE WHEN ? THEN datetime('now') END)`,
    [offerId, step, language, status, data === null ? null : JSON.stringify(data), JSON.stringify(extra.warnings ?? []), extra.approved ?? false],
  );
};

/**
 * Makes sure the offer has a row for every step and every language. An offer
 * made before the step flow gets its newest finished generation as approved
 * steps, so its carousels carry on where they were.
 */
export function ensureSteps(tx: SyncDatabase, offer: Pick<Offer, "id" | "languages">) {
  const existing = tx.get<{ n: number }>("SELECT count(*) AS n FROM offer_steps WHERE offer_id = ?", [offer.id])!.n;
  if (existing === 0) adoptLegacy(tx, offer.id);
  for (const step of STEPS) {
    for (const language of isPerLanguage(step) ? offer.languages : [""]) {
      insertRow(tx, offer.id, step, language, OFFER_STEPS.includes(step) ? "ready" : "empty");
    }
  }
}

interface LegacyPlan {
  cover: number;
  pairs: [number, number][];
  cta_photo: number | null;
  dropped: number[];
  languages: ({ language: string } & Record<string, unknown>)[];
}

function adoptLegacy(tx: SyncDatabase, offerId: string) {
  const generation = tx.get<{ id: string; plan: string | null }>(
    "SELECT id, plan FROM generations WHERE offer_id = ? AND status = 'done' AND step IS NULL AND plan IS NOT NULL ORDER BY rowid DESC LIMIT 1", [offerId]);
  const plan = generation && parse<LegacyPlan | null>(generation.plan, null);
  if (!generation || !plan) return;
  const carousels = tx.query<{ id: string; language: string; design_id: string; caption: string; hashtags: string; alt_texts: string; warnings: string; status: string }>(
    "SELECT id, language, design_id, caption, hashtags, alt_texts, warnings, status FROM carousels WHERE generation_id = ? ORDER BY rowid", [generation.id]);
  if (carousels.length === 0) return;

  insertRow(tx, offerId, "object", "", "approved", null, { approved: true });
  insertRow(tx, offerId, "photos", "", "approved", {
    cover: plan.cover, pairs: plan.pairs, cta_photo: plan.cta_photo, panorama: null, dropped: plan.dropped, notes: [],
    prefs: { cover: null, excluded: [] },
  } satisfies PhotosData, { approved: true });
  insertRow(tx, offerId, "design", "", "approved", null, { approved: true });
  for (const carousel of carousels) {
    const texts = plan.languages.find((entry) => entry.language === carousel.language);
    if (!texts) continue;
    insertRow(tx, offerId, "texts", carousel.language, "approved",
      Object.fromEntries(SLIDE_FIELDS.map((field) => [field, String(texts[field] ?? "")])), { approved: true });
    const pages = tx.query<{ title: string }>("SELECT title FROM pages WHERE design_id = ? ORDER BY sort_order", [carousel.design_id]);
    insertRow(tx, offerId, "slides", carousel.language, "approved",
      { carousel_id: carousel.id, design_id: carousel.design_id, slides: pages.map((page) => page.title.toLowerCase()) } satisfies SlidesData,
      { approved: true });
    const approved = carousel.status === "approved";
    insertRow(tx, offerId, "caption", carousel.language, approved ? "approved" : "ready", {
      caption: carousel.caption, hashtags: parse<string[]>(carousel.hashtags, []), alt_texts: parse<string[]>(carousel.alt_texts, []),
    } satisfies CaptionTexts, { approved, warnings: parse<unknown[]>(carousel.warnings, []) });
  }
}

// ── Changing ──────────────────────────────────────────────────────────

/** Marks every later step that has a result as stale (generating ones just move on a revision). */
export function invalidateAfter(tx: SyncDatabase, offerId: string, step: Step, language: string) {
  const later = STEPS.slice(STEPS.indexOf(step) + 1);
  if (later.length === 0) return;
  const rows = tx.query<StepRow>(
    `SELECT * FROM offer_steps WHERE offer_id = ? AND step IN (${later.map(() => "?").join(", ")})`, [offerId, ...later]);
  for (const row of rows) {
    // A per-language change only reaches its own language.
    if (language && row.language && row.language !== language) continue;
    if (row.status === "generating") {
      tx.run("UPDATE offer_steps SET revision = revision + 1 WHERE offer_id = ? AND step = ? AND language = ?", [offerId, row.step, row.language]);
    } else if (OFFER_STEPS.includes(row.step) && row.status !== "approved") {
      // Object and design are the offer's own fields, not made from earlier steps:
      // only an approval is taken back, a step nobody approved yet stays as it is.
      continue;
    } else if (hasResult(row) && row.status !== "empty") {
      tx.run(
        `UPDATE offer_steps SET status = 'stale', approved_at = NULL, revision = revision + 1, updated_at = datetime('now')
         WHERE offer_id = ? AND step = ? AND language = ?`, [offerId, row.step, row.language]);
    }
  }
  syncCarousels(tx, offerId);
}

/** A step's result changed: it needs approving again, and so does everything made from it. */
export function touch(tx: SyncDatabase, offerId: string, step: Step, language: string,
  change: { data?: unknown; warnings?: unknown[]; model?: string | null } = {}) {
  const sets = ["status = 'ready'", "approved_at = NULL", "error = NULL", "revision = revision + 1", "updated_at = datetime('now')"];
  const params: unknown[] = [];
  if (change.data !== undefined) {
    sets.push("data = ?");
    params.push(JSON.stringify(change.data));
  }
  if (change.warnings !== undefined) {
    sets.push("warnings = ?");
    params.push(JSON.stringify(change.warnings));
  }
  if (change.model !== undefined) {
    sets.push("model = ?");
    params.push(change.model);
  }
  tx.run(`UPDATE offer_steps SET ${sets.join(", ")} WHERE offer_id = ? AND step = ? AND language = ?`, [...params, offerId, step, language]);
  invalidateAfter(tx, offerId, step, language);
}

/** The groups of offer fields: object fields belong to the object step, the rest to design. */
const OBJECT_FIELDS = ["kind", "title", "location", "price", "currency", "area_m2", "rooms", "rooms_unit", "floor", "features", "description", "cta", "contact", "photos"] as const;
const DESIGN_FIELDS = ["languages", "theme_design_id", "brand_kit_id", "format", "seamless", "notes"] as const;

/** After an offer's fields changed: unapproves the object or design step they belong to. */
export async function offerChanged(db: Database, before: Offer, after: Offer) {
  const differs = (fields: readonly (keyof Offer)[]) => fields.some((field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]));
  await db.atomic((tx) => {
    ensureSteps(tx, after);
    if (differs(OBJECT_FIELDS)) touch(tx, after.id, "object", "");
    if (differs(DESIGN_FIELDS)) touch(tx, after.id, "design", "");
  });
}

/**
 * Approves a step. `check` validates its result first (it may read the database);
 * the step must still be open and not generating when the approval is written.
 */
export async function approveStep(db: Database, offer: Offer, step: Step, language: string, check?: (row: StepRow) => void | Promise<void>) {
  const before = await db.atomic((tx) => {
    const rows = rowsOf(tx, offer);
    return { rows, row: guardOpen(rows, step, language) };
  });
  if (!hasResult(before.row)) throw new StepError(`There is nothing to approve yet: ${describe(step, language)} has no result.`, 409);
  await check?.(before.row);
  return db.atomic((tx) => {
    const rows = rowsOf(tx, offer);
    const row = guardOpen(rows, step, language);
    if (row.revision !== before.row.revision) throw new StepError(`${describe(step, language)} changed while it was being approved. Check it again.`, 409);
    tx.run(`UPDATE offer_steps SET status = 'approved', approved_at = datetime('now'), error = NULL WHERE offer_id = ? AND step = ? AND language = ?`,
      [offer.id, step, language]);
    syncCarousels(tx, offer.id);
    const after = rowsOf(tx, offer);
    return viewOf(after, find(after, step, language)!);
  });
}

/** The row, when the step exists for the offer, is open and is not generating. */
export function guardOpen(rows: StepRow[], step: Step, language: string) {
  const row = find(rows, step, language);
  if (!row) throw new StepError(language ? `The offer has no ${language} carousel. Add the language on the design step.` : "Not found", 404);
  const blocked = blockedBy(rows, step, language);
  if (blocked) throw new StepError(`Approve ${describe(blocked.step, blocked.language)} first.`, 409);
  if (row.status === "generating") throw new StepError(`${describe(step, language)} is being generated. Wait for it to finish.`, 409);
  return row;
}

export const describe = (step: Step, language: string) => (language ? `the ${step} step (${language})` : `the ${step} step`);

/** Edits a step's result by hand: it becomes ready (not approved) and later steps stale. */
export async function editStep(db: Database, offer: Offer, step: Step, language: string, data: unknown, warnings: unknown[]) {
  return db.atomic((tx) => {
    const rows = rowsOf(tx, offer);
    guardOpen(rows, step, language);
    touch(tx, offer.id, step, language, { data, warnings });
    syncCarousels(tx, offer.id);
    const after = rowsOf(tx, offer);
    return viewOf(after, find(after, step, language)!);
  });
}

/**
 * Keeps each language's carousel row in step with its caption step: the caption,
 * hashtags and alt texts come from it, and the carousel is approved (exportable,
 * publishable) exactly when the caption step is.
 */
export function syncCarousels(tx: SyncDatabase, offerId: string) {
  const slides = tx.query<StepRow>("SELECT * FROM offer_steps WHERE offer_id = ? AND step = 'slides' AND data IS NOT NULL", [offerId]);
  for (const row of slides) {
    const built = stepData<SlidesData>(row);
    if (!built) continue;
    const caption = tx.get<StepRow>("SELECT * FROM offer_steps WHERE offer_id = ? AND step = 'caption' AND language = ?", [offerId, row.language]);
    const texts = stepData<CaptionTexts>(caption);
    const approved = row.status === "approved" && caption?.status === "approved";
    tx.run(
      `UPDATE carousels SET
         caption = COALESCE(?, caption), hashtags = COALESCE(?, hashtags), alt_texts = COALESCE(?, alt_texts),
         status = ?, approved_at = CASE WHEN ? THEN COALESCE(approved_at, datetime('now')) END
       WHERE id = ?`,
      [texts?.caption ?? null, texts ? JSON.stringify(texts.hashtags) : null, texts ? JSON.stringify(texts.alt_texts) : null,
        approved ? "approved" : "draft", approved, built.carousel_id],
    );
  }
}

