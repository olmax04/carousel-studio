// An offer's scene: the pictures its concept theme needs beyond the photos.
//
// A theme asks for them by its image fields (scene_cutout, scene_poster,
// scene_object, scene_digits), so a copied or edited theme keeps its scene.
// The scene has no texts and is shared by every language. It is made on the
// design step, seen by a person, and approved with that step.

import { createHash } from "node:crypto";
import type { Database } from "../db.js";
import type { Storage } from "../storage/index.js";
import { getUpload, putUpload } from "../uploads.js";
import { measure, themeFields, type Offer, type Theme } from "./generations.js";
import { GenerationError, type PhotoPlan } from "./generator.js";
import type { ImageEditor } from "./image-editor.js";
import { SCENE_SIZES, buildCutout, buildDigits, buildPoster, type Scene, type ScenePart } from "./scene-image.js";
import { StepError, guardOpen, rowsOf, stepData, touch } from "./steps.js";

const PARTS = Object.keys(SCENE_SIZES) as ScenePart[];

/** Narrower photos would be visibly soft at the slide's 1080 px. */
const MIN_WIDTH = 1000;

const PAINTED_SKY = "Над домом мало неба, поэтому верх дорисовала нейросеть. Чтобы фото было целиком настоящим, выберите на шаге «Фото» обложку, где над крышей больше неба.";

export interface Requirement {
  text: string;
  /** null: only seen once the scene is made (the matte shows it). */
  ok: boolean | null;
}

export interface SceneView {
  needed: boolean;
  /** Whether making it calls the image model (and so needs OPENROUTER_API_KEY). */
  uses_ai: boolean;
  status: "none" | "generating" | "ready" | "stale" | "failed";
  requirements: Requirement[];
  parts: Scene["parts"];
  error: string | null;
  /** Advice about the finished scene. */
  note: string | null;
}

interface SceneRow { offer_id: string; signature: string; status: "generating" | "ready" | "failed"; data: string | null; error: string | null }

// ── What a theme needs ────────────────────────────────────────────────

export const partsOf = (fields: Set<string>) => PARTS.filter((part) => fields.has(part));
const usesAi = (parts: ScenePart[]) => parts.some((part) => part !== "scene_digits");

/** What a theme asks of the offer, in words; empty for a theme without a scene. */
export function themeRequirements(fields: Set<string>): string[] {
  const parts = partsOf(fields);
  return [
    ...(usesAi(parts) ? [parts.some((part) => part === "scene_cutout") ? "Обложка — фасад целиком, над крышей видно небо" : "Обложка — дом целиком, крыша не обрезана", `Фото обложки не уже ${MIN_WIDTH} px`] : []),
    ...(parts.includes("scene_digits") ? ["Площадь — целое число от 10 до 9999 м²", "Фото в плане не меньше, чем цифр в площади"] : []),
    ...(fields.has("search_query") ? ["Указана локация", "Заполнены хотя бы два поля: площадь, комнаты, цена"] : []),
  ];
}

const areaDigits = (offer: Offer) => {
  const area = offer.area_m2;
  return area !== null && Number.isInteger(area) && area >= 10 && area <= 9999 ? String(area) : null;
};
const plannedPhotos = (plan: PhotoPlan) => [...new Set([plan.cover, ...plan.pairs.flat(), ...(plan.cta_photo === null ? [] : [plan.cta_photo])])];

/** The same list as themeRequirements, checked against the offer and its photo plan. */
function checkRequirements(fields: Set<string>, offer: Offer, plan: PhotoPlan | null, coverWidth: number | null): Requirement[] {
  const digits = areaDigits(offer);
  const facts = [offer.area_m2, offer.rooms || null, offer.price].filter((value) => value !== null).length;
  const parts = partsOf(fields);
  const results: (boolean | null)[] = [
    ...(usesAi(parts) ? [null, coverWidth === null ? null : coverWidth >= MIN_WIDTH] : []),
    ...(parts.includes("scene_digits") ? [digits !== null, digits === null ? null : !!plan && plannedPhotos(plan).length >= digits.length] : []),
    ...(fields.has("search_query") ? [offer.location.trim() !== "", facts >= 2] : []),
  ];
  return themeRequirements(fields).map((text, i) => ({ text, ok: results[i] }));
}

/** What the scene was made from; when it changes, the scene is stale. */
function signatureOf(parts: ScenePart[], offer: Offer, plan: PhotoPlan) {
  const digits = parts.includes("scene_digits") ? areaDigits(offer) : null;
  return createHash("sha256").update(JSON.stringify({
    parts, cover: offer.photos[plan.cover],
    ...(digits ? { digits, photos: plannedPhotos(plan).map((index) => offer.photos[index]) } : {}),
  })).digest("hex");
}

// ── Reading ───────────────────────────────────────────────────────────

const photoPlan = (db: Database, offer: Offer) => db.atomic((tx) =>
  stepData<PhotoPlan>(rowsOf(tx, offer).find((row) => row.step === "photos")));
const planFits = (plan: PhotoPlan | null, offer: Offer): plan is PhotoPlan =>
  !!plan && plannedPhotos(plan).every((index) => index < offer.photos.length);
const parseScene = (row: SceneRow | undefined): Scene | null => (row?.data ? JSON.parse(row.data) as Scene : null);
const readRow = (db: Database, offerId: string) => db.get<SceneRow>("SELECT * FROM offer_scenes WHERE offer_id = ?", [offerId]);

async function photoWidth(storage: Storage, url: string) {
  const stored = await getUpload(storage, url.slice("/api/uploads/".length));
  return stored ? (await measure(stored.data).catch(() => null))?.width ?? null : null;
}

export async function readScene(db: Database, storage: Storage, offer: Offer, theme: Theme): Promise<SceneView> {
  const fields = themeFields(theme.pages);
  const parts = partsOf(fields);
  const stored = await photoPlan(db, offer);
  const plan = planFits(stored, offer) ? stored : null;
  const row = parts.length ? await readRow(db, offer.id) : undefined;
  const coverWidth = plan && usesAi(parts) ? await photoWidth(storage, offer.photos[plan.cover]) : null;
  const current = !!row && !!plan && row.signature === signatureOf(parts, offer, plan);
  return {
    needed: parts.length > 0,
    uses_ai: usesAi(parts),
    status: !row ? "none" : row.status === "generating" || current ? row.status : "stale",
    requirements: checkRequirements(fields, offer, plan, coverWidth),
    parts: parseScene(row)?.parts ?? {},
    error: row?.status === "failed" ? row.error : null,
    note: current && row.status === "ready" && parseScene(row)?.poster?.painted ? PAINTED_SKY : null,
  };
}

/**
 * The scene to build the slides with; null when the theme needs none. Throws a
 * StepError when the theme needs one that is missing or no longer matches, or
 * when the offer lacks a fact the theme shows.
 */
export async function requireScene(db: Database, storage: Storage, offer: Offer, theme: Theme): Promise<Scene | null> {
  const view = await readScene(db, storage, offer, theme);
  const unmet = view.requirements.find(({ ok }) => ok === false);
  if (unmet) throw new StepError(`Для этой темы не выполнено требование: ${unmet.text}.`, 400);
  if (!view.needed) return null;
  if (view.status !== "ready") {
    throw new StepError(view.status === "generating"
      ? "Сцена для обложки ещё создаётся. Дождитесь её на шаге «Дизайн»."
      : view.status === "stale"
        ? "Сцена устарела: тема, обложка или площадь изменились. Создайте её заново на шаге «Дизайн»."
        : "Этой теме нужна сцена. Создайте её на шаге «Дизайн».", 409);
  }
  return parseScene(await readRow(db, offer.id));
}

// ── Making ────────────────────────────────────────────────────────────

export interface SceneDeps { db: Database; storage: Storage; editor?: ImageEditor }

/** Starts making the offer's scene in the background; poll readScene. */
export async function startScene({ db, storage, editor }: SceneDeps, offer: Offer, theme: Theme): Promise<SceneView> {
  const parts = partsOf(themeFields(theme.pages));
  if (parts.length === 0) throw new StepError("Этой теме сцена не нужна.", 400);
  const plan = await photoPlan(db, offer);
  await db.atomic((tx) => { guardOpen(rowsOf(tx, offer), "design", ""); });
  if (!planFits(plan, offer)) throw new StepError("Сначала утвердите фото.", 409);
  const unmet = (await readScene(db, storage, offer, theme)).requirements.find(({ ok }) => ok === false);
  if (unmet) throw new StepError(`Не выполнено требование: ${unmet.text}.`, 400);
  if (usesAi(parts) && !editor) throw new StepError("Для сцены нужен ключ OpenRouter: добавьте OPENROUTER_API_KEY в .env и перезапустите сервер.", 503);

  const signature = signatureOf(parts, offer, plan);
  const started = await db.get(
    `INSERT INTO offer_scenes (offer_id, signature, status) VALUES (?, ?, 'generating')
     ON CONFLICT (offer_id) DO UPDATE SET signature = excluded.signature, status = 'generating', error = NULL, updated_at = datetime('now')
     WHERE offer_scenes.status <> 'generating' RETURNING offer_id`, [offer.id, signature]);
  if (!started) throw new StepError("Сцена уже создаётся. Дождитесь результата.", 409);
  void run({ db, storage, editor }, offer, plan, parts);
  return readScene(db, storage, offer, theme);
}

async function run({ db, storage, editor }: SceneDeps, offer: Offer, plan: PhotoPlan, parts: ScenePart[]) {
  try {
    const scene = await make(storage, editor, offer, plan, parts);
    await db.atomic((tx) => {
      tx.run("UPDATE offer_scenes SET status = 'ready', data = ?, error = NULL, updated_at = datetime('now') WHERE offer_id = ?", [JSON.stringify(scene), offer.id]);
      // A new scene is a new design: it needs a person's approval, and slides made with the old one are stale.
      touch(tx, offer.id, "design", "");
    });
  } catch (error) {
    if (!(error instanceof GenerationError)) console.error(`Scene of offer ${offer.id} failed:`, error);
    const message = error instanceof GenerationError ? error.message : "Не удалось собрать сцену из этих фото. Проверьте, что они открываются, и попробуйте ещё раз.";
    await db.run("UPDATE offer_scenes SET status = 'failed', error = ?, updated_at = datetime('now') WHERE offer_id = ?", [message, offer.id]).catch(() => {});
  }
}

async function make(storage: Storage, editor: ImageEditor | undefined, offer: Offer, plan: PhotoPlan, parts: ScenePart[]): Promise<Scene> {
  const read = async (index: number) => {
    const stored = await getUpload(storage, offer.photos[index].slice("/api/uploads/".length));
    if (!stored) throw new GenerationError(`Фото ${index + 1} больше нет в загрузках. Замените его на шаге «Объект».`, 400);
    return stored.data;
  };
  const files: Partial<Record<ScenePart, Buffer>> = {};
  let look: Scene["poster"];
  if (parts.includes("scene_cutout")) files.scene_cutout = await buildCutout(editor!, await read(plan.cover));
  if (parts.includes("scene_poster") || parts.includes("scene_object")) {
    const poster = await buildPoster(editor!, await read(plan.cover));
    files.scene_poster = poster.photo;
    files.scene_object = poster.object;
    look = poster.look;
  }
  if (parts.includes("scene_digits")) {
    const digits = areaDigits(offer)!;
    files.scene_digits = await buildDigits(digits, await Promise.all(plannedPhotos(plan).map(read)));
  }
  const urls: Scene["parts"] = {};
  for (const part of parts) {
    const [ext, type] = part === "scene_poster" ? ["jpg", "image/jpeg"] : ["webp", "image/webp"];
    urls[part] = await putUpload(storage, `scene-${crypto.randomUUID()}.${ext}`, files[part]!, type, `${offer.title}: ${part}`);
  }
  return { parts: urls, ...(look && { poster: look }) };
}
