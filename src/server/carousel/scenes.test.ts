import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import sharp from "sharp";
import { createServerApp } from "../app";
import { openDatabase } from "../db";
import { createLocalStorage } from "../storage/local";
import { buildCarousel } from "./generations";
import type { StepGenerator } from "./generator";
import type { EditRequest, ImageEditor } from "./image-editor";
import { CLEAR_SKY, SCENE, buildDigits, buildSkyScene, matteOf } from "./scene-image";
import { factTexts, fitValue, standBehind } from "./scene-texts";
import { BEHIND_ID, CREAM_ID, NUMBERS_ID, SEARCH_ID, SKYLINE_ID } from "./scene-themes";
import { seedThemes } from "./themes";

// Scenes with a stand-in for the image model that repaints the whole frame, so
// whatever of the property survives came from the photo.

const SKY = { r: 90, g: 140, b: 210 };
const HOUSE = { r: 200, g: 180, b: 150 };

/** A 1500 × 1000 photo: sky, and a house from `roof` down in the middle columns. */
const facade = (roof = 400) => sharp({ create: { width: 1500, height: 1000, channels: 3, background: SKY } }).composite([
  { input: { create: { width: 900, height: 1000 - roof, channels: 3, background: HOUSE } }, left: 300, top: roof },
  { input: { create: { width: 1500, height: 200, channels: 3, background: { r: 90, g: 110, b: 60 } } }, left: 0, top: 800 },
]).png().toBuffer();

const png = (bytes: Buffer) => ({ mime: "image/png", bytes: new Uint8Array(bytes) });
async function pixel(image: Uint8Array, x: number, y: number) {
  return [...await sharp(image).extract({ left: x, top: y, width: 1, height: 1 }).raw().toBuffer()];
}
const near = (actual: number[], { r, g, b }: typeof SKY, message: string) =>
  [r, g, b].forEach((value, i) => assert.ok(Math.abs(actual[i] - value) <= 6, `${message}: ${actual}`));

function fakeEditor(change: { matte?: (image: Buffer) => Promise<Buffer>; gate?: Promise<void> } = {}) {
  const calls: EditRequest[] = [];
  const editor: ImageEditor = {
    async edit(request) {
      calls.push(request);
      await change.gate;
      const input = Buffer.from(request.image.bytes);
      if (!request.prompt.includes("matte")) {
        return png(await sharp({ create: { ...SCENE, channels: 3, background: SKY } })
          .composite([{ input: { create: { width: 1080, height: 500, channels: 3, background: { r: 255, g: 0, b: 0 } } }, left: 0, top: 850 }]).png().toBuffer());
      }
      if (change.matte) return png(await change.matte(input));
      const { data, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const matte = Buffer.alloc(info.width * info.height);
      for (let i = 0; i < matte.length; i++) matte[i] = data[i * 3 + 2] > data[i * 3] + 40 ? 0 : 255;
      return png(await sharp(matte, { raw: { width: info.width, height: info.height, channels: 1 } }).png().toBuffer());
    },
  };
  return { editor, calls };
}

test("a sky scene keeps the photo's own property and takes only the sky from the model", async () => {
  const { editor, calls } = fakeEditor();
  const scene = await buildSkyScene(editor, await facade());
  assert.equal(calls.length, 2, "one request for the sky, one for the matte");
  near(await pixel(scene.photo, 540, 1000), HOUSE, "the house is the photo's, not the red one the model returned");
  near(await pixel(scene.photo, 540, 100), SKY, "the sky above is the model's");
  // 1500 × 1000 at 1080 px is 720 high, so it starts at 630 and its roof at 630 + 288.
  assert.ok(Math.abs(scene.skyline - 918) <= 2, `skyline ${scene.skyline}`);
  assert.equal((await pixel(scene.subject, 540, 300))[3], 0, "sky is transparent");
  assert.equal((await pixel(scene.subject, 540, 1000))[3], 255, "the house is opaque");
});

test("a cover without sky, with a cut-off roof or without a house is refused, naming what to change", async () => {
  const { editor } = fakeEditor();
  await assert.rejects(buildSkyScene(editor, await facade(0)), /неба нет или крыша обрезана/);
  await assert.rejects(buildSkyScene(editor, await sharp({ create: { width: 1500, height: 1000, channels: 3, background: SKY } }).png().toBuffer()), /не найден дом/);
  const tall = await sharp({ create: { width: 1080, height: 1350, channels: 3, background: SKY } })
    .composite([{ input: { create: { width: 900, height: 1350 - 200, channels: 3, background: HOUSE } }, left: 90, top: 200 }]).png().toBuffer();
  assert.ok(200 < CLEAR_SKY);
  await assert.rejects(buildSkyScene(editor, tall), /мало неба/);
});

test("a grey or misshapen answer is not used, and sky inside the building stays opaque", async () => {
  const flat = (width: number, height: number, value: number) => sharp({ create: { width, height, channels: 3, background: { r: value, g: value, b: value } } });
  await assert.rejects(matteOf(await flat(1080, 1350, 128).png().toBuffer(), SCENE), /не смогла отделить/);
  await assert.rejects(matteOf(await flat(1080, 1080, 0).png().toBuffer(), SCENE), /формат кадра/);
  await assert.rejects(matteOf(new Uint8Array([1, 2, 3]), SCENE), /повреждённую/);
  const window = await flat(1080, 1350, 0).composite([
    { input: await flat(1080, 800, 255).png().toBuffer(), left: 0, top: 550 },
    { input: await flat(200, 200, 0).png().toBuffer(), left: 400, top: 800 },
  ]).png().toBuffer();
  const matte = await matteOf(window, SCENE);
  assert.equal(matte[900 * 1080 + 500], 255);
  assert.equal(matte[100 * 1080 + 500], 0);
});

test("every digit is drawn as a window that runs down to the bottom", async () => {
  for (const number of ["10", "234", "5678", "99"]) {
    const image = await buildDigits(number, await Promise.all([...number].map(() => facade())));
    const { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true });
    const opaque = (y: number) => { let n = 0; for (let x = 0; x < info.width; x++) if (data[(y * info.width + x) * 4 + 3] > 200) n++; return n; };
    assert.equal(info.width, 920);
    assert.ok(opaque(700) > opaque(60) && opaque(60) > 0, number);
  }
});

test("the big word stands on the skyline and is kept clear of the headline", () => {
  const box = { width: 920, lineHeight: 0.84, top: 0 };
  for (const [word, skyline] of [["NA\nPREDAJ", 630], ["ПРОДАЖА", 900], ["NA\nSPRZEDAŻ", CLEAR_SKY]] as const) {
    const placed = standBehind(box, word, skyline) as typeof box & { fontSize: number };
    assert.ok(placed.top > skyline, "its last line reaches behind the roof");
    assert.ok(placed.fontSize >= 90 && placed.fontSize <= 260, `${word}: ${placed.fontSize}`);
  }
});

test("a fact the offer lacks gives an empty text, and the hints close up", () => {
  const offer = { kind: "sale" as const, title: "T", location: "Pernera", price: 485000, currency: "EUR", area_m2: null, rooms: 4, floor: null, features: [], description: "", cta: "", contact: "" };
  const texts = factTexts(offer, "ru", "485 000 €");
  assert.deepEqual([texts.search_hint_1, texts.search_hint_2, texts.search_hint_3], ["Pernera, комнат: 4", "Pernera, 485 000 €", ""]);
  assert.equal(factTexts({ ...offer, location: "" }, "en", "").search_query, "");
});

test("the facts are listed in the slide's language, and a missing one lets the next move up", () => {
  const offer = { kind: "sale" as const, title: "T", location: "", price: null, currency: "EUR", area_m2: null, rooms: 5, floor: "3/8", features: [], description: "", cta: "", contact: "" };
  const ru = factTexts(offer, "ru", "");
  assert.deepEqual([ru.fact_1_value, ru.fact_1_label, ru.fact_2_value, ru.fact_2_label, ru.fact_3_value], ["5", "комнат", "3/8", "этаж", ""]);
  assert.equal(ru.fact_word, "5\u00a0комнат");
  assert.equal(ru.fact_rest, "этаж:\u00a03/8");
  assert.deepEqual([1, 3, 5].map((rooms) => factTexts({ ...offer, rooms }, "sk", "").fact_1_label), ["izba", "izby", "izieb"]);
});

test("a long value is set smaller to stay in its box, a short one keeps its size", () => {
  const box = { width: 446, fontSize: 380, top: 470, originY: "bottom" };
  assert.equal(fitValue(box, "4").fontSize, 380);
  assert.ok(fitValue(box, "3/8").fontSize < 230);
  assert.ok(fitValue(box, "prízemie").fontSize < 90);
  assert.ok(fitValue(box, "3/8").top < 470, "a text standing on its bottom edge moves up, clear of its label");
  assert.ok(fitValue({ ...box, originY: "top" }, "3/8").top > 470);
});

test("facts and details are left out when there is nothing to show, later pairs stay in the gallery, other pages are copied", () => {
  const page = (title: string, ...fieldNames: string[]) => ({ title, canvas_json: JSON.stringify({ objects: fieldNames.map((fieldName) => fieldName.endsWith("photo")
    ? { type: "Image", fieldName, src: "x", width: 100, height: 100 } : { type: "Textbox", fieldName, text: "sample", left: 100, width: 100 }) }) });
  const theme = { width: 1080, height: 1350, pages: [page("Cover", "headline"), page("Facts", "fact_1_value", "price"), page("Our office", "headline"),
    page("Details", "left_photo", "right_photo"), page("Gallery", "left_photo", "right_photo"), page("CTA", "cta_title")] };
  const offer = { kind: "sale" as const, title: "T", location: "", price: null, currency: "EUR", area_m2: 85, rooms: null, floor: null, features: [], description: "", cta: "", contact: "" };
  const photos = Array.from({ length: 5 }, (_, i) => ({ url: `/api/uploads/${i}`, width: 100, height: 100 }));
  const build = (pairs: [number, number][], area_m2: number | null) =>
    buildCarousel(theme, { ...offer, area_m2 }, "sk", { cover: 0, pairs, cta_photo: null, dropped: [] }, TEXTS, photos, null);
  const full = build([[1, 2], [3, 4]], 85);
  assert.deepEqual(full.kinds, ["cover", "Facts", "Our office", "Details", "gallery", "cta"]);
  assert.equal(full.pages[2].canvas_json, theme.pages[2].canvas_json);
  const sources = (index: number) => JSON.parse(full.pages[index].canvas_json).objects.map((object: { src: string }) => object.src);
  assert.deepEqual([sources(3), sources(4)], [["/api/uploads/1", "/api/uploads/2"], ["/api/uploads/3", "/api/uploads/4"]]);
  assert.deepEqual(build([], null).kinds, ["cover", "Our office", "cta"]);
});

// ── Through the routes ────────────────────────────────────────────────

const TEXTS = { headline: "Vila nad morom", subline: "Predaj, 85 m²", price: "485 000 €", cta_title: "Dohodnite si obhliadku", cta_button: "Napíšte nám" };
const generator: StepGenerator = {
  async photos() { return { cover: 0, pairs: [[1, 2]], cta_photo: 3, panorama: null, dropped: [], notes: [] }; },
  async texts() { return TEXTS; },
  async caption() { return { caption: "Text", hashtags: [], alt_texts: [] }; },
};

async function startApp(t: TestContext, imageEditor?: ImageEditor) {
  const root = await mkdtemp(join(tmpdir(), "carousel-scenes-"));
  const db = await openDatabase(":memory:");
  await seedThemes(db);
  const storage = await createLocalStorage(join(root, "uploads"));
  const renderer = { async render(): Promise<Uint8Array> { throw new Error("no render"); }, async close() {} };
  t.after(async () => { await db.close(); await rm(root, { recursive: true, force: true, maxRetries: 3 }); });
  const app = createServerApp({ db, storage, renderer, config: {}, stepGenerator: generator, imageEditor });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- answers of many routes
  async function call(method: string, path: string, body?: unknown, status = 200): Promise<any> {
    const res = await app.request(path, { method, ...(body === undefined ? {} : body instanceof FormData ? { body }
      : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
    const text = await res.text();
    assert.equal(res.status, status, `${method} ${path} answered ${res.status}: ${text}`);
    return JSON.parse(text);
  }
  const photos: string[] = [];
  for (let i = 0; i < 4; i++) {
    const form = new FormData();
    form.append("file", new File([new Uint8Array(await facade())], `photo-${i}.png`, { type: "image/png" }));
    photos.push((await call("POST", "/api/uploads", form)).url);
  }
  /** An offer whose object and photos are approved. */
  async function offerWith(theme_design_id: string, extra: object = {}) {
    const { id } = await call("POST", "/api/offers", { kind: "sale", title: "Vila", location: "Pernera", price: 485000, area_m2: 85, rooms: 4,
      contact: "+421 900 000 000", photos, languages: ["sk"], theme_design_id, ...extra }, 201);
    await call("POST", `/api/offers/${id}/steps/object/approve`);
    await call("POST", `/api/offers/${id}/steps/photos/generate`, {}, 202);
    await until(async () => (await call("GET", `/api/offers/${id}/steps`)).steps[1].status === "ready");
    await call("POST", `/api/offers/${id}/steps/photos/approve`);
    return id as string;
  }
  const settle = async (id: string) => {
    let scene;
    await until(async () => (scene = await call("GET", `/api/offers/${id}/scene`)).status !== "generating");
    return scene!;
  };
  return { call, offerWith, settle };
}
async function until(done: () => Promise<boolean>) {
  for (let i = 0; i < 400; i++) {
    if (await done()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail("timed out");
}

for (const theme of [SKYLINE_ID, CREAM_ID, NUMBERS_ID, BEHIND_ID, SEARCH_ID]) {
  test(`${theme}: the design waits for its scene, and the slides are filled from it`, async (t) => {
    const { call, offerWith, settle } = await startApp(t, fakeEditor().editor);
    const id = await offerWith(theme);
    await call("POST", `/api/offers/${id}/steps/design/approve`, undefined, 409);
    await call("POST", `/api/offers/${id}/scene`, undefined, 202);
    const scene = await settle(id);
    assert.equal(scene.status, "ready", scene.error);
    await call("POST", `/api/offers/${id}/steps/design/approve`);
    await call("PUT", `/api/offers/${id}/steps/texts?language=sk`, TEXTS);
    await call("POST", `/api/offers/${id}/steps/texts/approve?language=sk`);
    const built = await call("POST", `/api/offers/${id}/steps/slides/generate?language=sk`);
    assert.deepEqual(built.warnings, []);
    // The offer's only pair goes to the details slide, so no gallery page is left.
    assert.deepEqual(built.data.slides, ["cover", "Facts", "Details", "cta"]);
    const { pages } = await call("GET", `/api/designs/${built.data.design_id}`);
    assert.equal(pages.length, 4);
    const objects = pages.flatMap((page: { canvas_json: string }) => JSON.parse(page.canvas_json).objects);
    const images = objects.filter((object: { fieldName?: string; type: string }) => object.fieldName && object.type === "Image");
    for (const image of images) assert.match(image.src, /^\/api\/uploads\//, image.fieldName);
    for (const [part, url] of Object.entries(scene.parts)) assert.ok(images.some((image: { src: string }) => image.src === url), part);
    assert.ok(!objects.some((object: { text?: string }) => object.text === ""));
  });
}

test("the scene goes stale with the cover, needs a key, and is made once at a time", async (t) => {
  let release!: () => void;
  const { editor } = fakeEditor({ gate: new Promise((resolve) => (release = resolve)) });
  const { call, offerWith, settle } = await startApp(t, editor);
  const id = await offerWith(BEHIND_ID);
  await call("POST", `/api/offers/${id}/scene`, undefined, 202);
  await call("POST", `/api/offers/${id}/scene`, undefined, 409);
  release();
  assert.equal((await settle(id)).status, "ready");
  await call("POST", `/api/offers/${id}/steps/design/approve`);
  await call("PUT", `/api/offers/${id}/steps/photos`, { cover: 1, pairs: [[0, 2]], cta_photo: 3 });
  assert.equal((await call("GET", `/api/offers/${id}/scene`)).status, "stale");

  const keyless = await startApp(t);
  const other = await keyless.offerWith(BEHIND_ID);
  assert.match((await keyless.call("POST", `/api/offers/${other}/scene`, undefined, 503)).error, /OPENROUTER_API_KEY/);
  const numbers = await keyless.offerWith(NUMBERS_ID);
  await keyless.call("POST", `/api/offers/${numbers}/scene`, undefined, 202);
  assert.equal((await keyless.settle(numbers)).status, "ready", "the numbers need no image model");
});

test("an offer that misses a requirement is told which one", async (t) => {
  const { call, offerWith } = await startApp(t, fakeEditor().editor);
  const noArea = await offerWith(NUMBERS_ID, { area_m2: 84.5 });
  assert.match((await call("POST", `/api/offers/${noArea}/scene`, undefined, 400)).error, /Площадь/);
  const noPlace = await offerWith(SEARCH_ID, { location: "" });
  assert.match((await call("POST", `/api/offers/${noPlace}/scene`, undefined, 400)).error, /локация/);
});
