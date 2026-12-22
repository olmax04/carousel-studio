import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { crc32, deflateSync } from "node:zlib";
import { VIDORO_LIGHT_THEME_ID, VIDORO_THEME_ID } from "../shared/carousel-theme-ids";
import { createServerApp } from "./app";
import { bindShortWords, failInterruptedGenerations } from "./carousel/generations";
import { GenerationError, type CarouselGenerator, type GenerationInput, type Language, type Plan, type PlanTexts } from "./carousel/generator";
import { LIMESTONE_THEME_ID, OBSIDIAN_THEME_ID } from "./carousel/vidoro-themes";
import { ROCS_OFFER_ID, ROCS_SIGNATURE_ID } from "./carousel/rocs-themes";
import { seedThemes } from "./carousel/themes";
import { openDatabase } from "./db";
import { createLocalStorage } from "./storage/local";

// The offer → carousel pipeline through its routes: in-memory SQLite, a local
// uploads folder in a temp dir and a fake CarouselGenerator standing in for Claude.
// Generations run in the background, so tests poll GET /api/generations/{id}.

// ── Response shapes the routes answer with ──────────────────────────────

interface Offer {
  id: string;
  kind: "sale" | "rent";
  title: string;
  location: string;
  price: number | null;
  currency: string;
  area_m2: number | null;
  rooms: number | null;
  floor: string | null;
  features: string[];
  description: string;
  cta: string;
  contact: string;
  photos: string[];
  languages: Language[];
  theme_design_id: string;
  brand_kit_id: string | null;
  created_at: string;
  updated_at: string;
}
interface Generation { id: string; offer_id: string; status: "queued" | "running" | "done" | "failed"; error: string | null; carousel_ids: string[] }
interface Carousel {
  id: string;
  offer_id: string;
  generation_id: string;
  language: Language;
  design_id: string;
  caption: string;
  hashtags: string[];
  alt_texts: string[];
  warnings: ({ code: string } & Record<string, unknown>)[];
  status: "draft" | "approved";
  approved_at: string | null;
  created_at: string;
}
interface Theme { id: string; name: string; width: number; height: number; roles: string[] }
interface Page { id: string; design_id: string; title: string; canvas_json: string; sort_order: number }
interface Design { id: string; name: string; width: number; height: number; pages: Page[] }
type FabricObject = Record<string, unknown> & { type: string; layerId?: string; fieldName?: string };

// ── Fixtures ────────────────────────────────────────────────────────────

/** A real (black) RGB PNG of the given size, so image metadata reads true dimensions. */
function png(width: number, height: number): Uint8Array<ArrayBuffer> {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), data.length + 8);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // truecolour RGB
  const scanlines = Buffer.alloc((width * 3 + 1) * height); // filter byte 0 + black pixels per row
  return new Uint8Array(Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(scanlines)),
    chunk("IEND", Buffer.alloc(0)),
  ]));
}

const PLACEHOLDER = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

/** Photo sizes in offer order; the default plan uses all six. */
const PHOTO_SIZES = [
  { width: 400, height: 300 },
  { width: 300, height: 400 },
  { width: 400, height: 300 },
  { width: 500, height: 200 },
  { width: 200, height: 500 },
  { width: 300, height: 450 },
];

const LOGO = { type: "Image", layerId: "logo", fieldName: "logo", src: PLACEHOLDER, left: 820, top: 1190, width: 180, height: 80, scaleX: 1, scaleY: 1 };
const text = (layerId: string, fieldName: string, left: number, top: number, width: number, fontSize: number, maxLines: number) =>
  ({ type: "Textbox", layerId, fieldName, text: fieldName, left, top, width, fontSize, fontFamily: "Inter", maxLines });

const COVER = {
  objects: [
    { type: "Image", layerId: "cover-photo", fieldName: "cover_photo", src: PLACEHOLDER, left: 0, top: 0, width: 1080, height: 1350, scaleX: 1, scaleY: 1 },
    text("subline", "subline", 80, 760, 920, 26, 1),
    text("headline", "headline", 80, 820, 920, 90, 3),
    text("price", "price", 80, 1120, 400, 40, 1),
    LOGO,
  ],
};
const GALLERY = {
  objects: [
    { type: "Image", layerId: "left-photo", fieldName: "left_photo", src: PLACEHOLDER, left: 0, top: 0, width: 540, height: 1350, scaleX: 1, scaleY: 1 },
    { type: "Image", layerId: "right-photo", fieldName: "right_photo", src: PLACEHOLDER, left: 540, top: 0, width: 540, height: 1350, scaleX: 1, scaleY: 1 },
    LOGO,
  ],
};
const CTA = {
  objects: [
    // Stored at half size and scaled up: the displayed box is 540×1350.
    { type: "Image", layerId: "cta-photo", fieldName: "cta_photo", src: PLACEHOLDER, left: 540, top: 0, width: 270, height: 675, scaleX: 2, scaleY: 2 },
    text("cta-title", "cta_title", 80, 200, 420, 64, 3),
    text("cta-button", "cta_button", 80, 900, 420, 32, 1),
    text("contact", "contact", 80, 1080, 420, 26, 2),
    LOGO,
  ],
};
const THEME_PAGES = [{ title: "Cover", canvas: COVER }, { title: "Gallery", canvas: GALLERY }, { title: "CTA", canvas: CTA }];

const OFFER = {
  kind: "sale",
  title: "3-izbový byt, Bratislava – Ružinov",
  location: "Bratislava – Ružinov",
  price: 250000,
  currency: "EUR",
  area_m2: 85,
  rooms: 3,
  floor: "4",
  features: ["balkón", "pivnica", "výťah"],
  description: "Svetlý byt po kompletnej rekonštrukcii.",
  cta: "Dohodnite si obhliadku",
  contact: "+421 900 000 000",
} as const;

const TEXTS: Record<Language, Omit<PlanTexts, "language" | "alt_texts">> = {
  sk: { headline: "3-izbový byt s balkónom v Ružinove", subline: "Predaj · Bratislava · 85 m² · 3 izby", price: "€250 000", cta_title: "Dohodnite si obhliadku", cta_button: "Napíšte nám", caption: "Svetlý 3-izbový byt, 85 m², 4. poschodie. Cena 250 000 €.", hashtags: ["#byt", "#bratislava"] },
  ru: { headline: "Трёхкомнатная квартира с балконом", subline: "Продажа · Братислава · 85 м² · 3 комнаты", price: "€250 000", cta_title: "Запишитесь на просмотр", cta_button: "Написать нам", caption: "Светлая квартира 85 м² на 4 этаже. Цена 250 000 €.", hashtags: ["#квартира", "#братислава"] },
  pl: { headline: "Mieszkanie 3-pokojowe z balkonem", subline: "Sprzedaż · Bratysława · 85 m² · 3 pokoje", price: "€250 000", cta_title: "Umów się na oglądanie", cta_button: "Napisz do nas", caption: "Jasne mieszkanie 85 m² na 4 piętrze. Cena 250 000 €.", hashtags: ["#mieszkanie"] },
  en: { headline: "3-room flat with a balcony", subline: "For sale · Bratislava · 85 m² · 3 rooms", price: "€250 000", cta_title: "Book a viewing", cta_button: "Message us", caption: "Bright 85 m² flat on the 4th floor. €250 000.", hashtags: ["#flat"] },
};

/** A plan over the six default photos: cover 0, gallery pairs [1,2] and [3,4], CTA photo 5. */
function plan(languages: Language[], layout: Partial<Pick<Plan, "cover" | "pairs" | "cta_photo" | "dropped">> = {}, texts: Partial<PlanTexts> = {}): Plan {
  const shape = { cover: 0, pairs: [[1, 2], [3, 4]] as [number, number][], cta_photo: 5 as number | null, dropped: [] as number[], ...layout };
  const slides = shape.pairs.length + 2;
  return {
    ...shape,
    languages: languages.map((language) => ({
      language,
      ...TEXTS[language],
      alt_texts: Array.from({ length: slides }, (_, slide) => `${language} slide ${slide + 1}`),
      ...texts,
    })),
  };
}

/** Answers with the given plans (or throws the given errors) in order. */
function fakeGenerator(...answers: (Plan | Error)[]) {
  const inputs: GenerationInput[] = [];
  const generator: CarouselGenerator = {
    async generate(input) {
      inputs.push(input);
      const answer = answers.shift();
      if (!answer) throw new Error("The fake generator was called more often than the test expected.");
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  return { generator, inputs };
}

// ── Harness ─────────────────────────────────────────────────────────────

async function startApp(t: TestContext, generator?: CarouselGenerator) {
  const root = await mkdtemp(join(tmpdir(), "carousel-offers-"));
  const db = await openDatabase(":memory:");
  const storage = await createLocalStorage(join(root, "uploads"));
  const renderer = {
    async render(): Promise<Uint8Array> { throw new Error("These tests do not render."); },
    async close() {},
  };
  t.after(async () => {
    await db.close();
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  });
  // No generator = no ANTHROPIC_API_KEY configured.
  const deps = { db, storage, renderer, config: {}, generator };
  const app = await createServerApp(deps);

  async function call(method: string, path: string, body?: unknown) {
    const init: RequestInit = { method };
    if (body instanceof FormData) init.body = body;
    else if (body !== undefined) {
      init.headers = { "Content-Type": "application/json" };
      init.body = JSON.stringify(body);
    }
    return app.request(path, init);
  }
  async function json<T>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
    const res = await call(method, path, body);
    const text = await res.text();
    assert.equal(res.status, status, `${method} ${path} answered ${res.status}: ${text}`);
    return JSON.parse(text) as T;
  }
  async function uploadPhoto(width: number, height: number) {
    const form = new FormData();
    form.append("file", new File([png(width, height)], `photo-${width}x${height}.png`, { type: "image/png" }));
    return (await json<{ url: string }>("POST", "/api/uploads", form)).url;
  }
  async function uploadPhotos(sizes = PHOTO_SIZES) {
    const urls: string[] = [];
    for (const { width, height } of sizes) urls.push(await uploadPhoto(width, height));
    return urls;
  }
  /** A user template design whose pages are titled by role. */
  async function createTheme(name: string, pages: { title: string; canvas: unknown }[] = THEME_PAGES) {
    const created = await json<{ id: string }>("POST", "/api/designs", { name, width: 1080, height: 1350, canvas_json: JSON.stringify(pages[0].canvas) });
    const design = await json<Design>("GET", `/api/designs/${created.id}`);
    await json("PUT", `/api/pages/${design.pages[0].id}`, { title: pages[0].title });
    for (const page of pages.slice(1)) {
      await json("POST", `/api/designs/${created.id}/pages`, { title: page.title, canvas_json: JSON.stringify(page.canvas) });
    }
    await json("PUT", `/api/designs/${created.id}`, { is_template: true });
    return created.id;
  }
  async function createOffer(body: Record<string, unknown>) {
    const res = await call("POST", "/api/offers", body);
    const text = await res.text();
    assert.ok(res.status === 200 || res.status === 201, `POST /api/offers answered ${res.status}: ${text}`);
    return JSON.parse(text) as Offer;
  }
  /** An offer over freshly uploaded photos and a fresh test theme. */
  async function offerFor(languages: Language[], extra: Record<string, unknown> = {}) {
    const theme_design_id = await createTheme("Test theme");
    const photos = await uploadPhotos();
    return createOffer({ ...OFFER, photos, languages, theme_design_id, brand_kit_id: null, ...extra });
  }
  async function generate(offerId: string) {
    const { generation } = await json<{ generation: Generation }>("POST", `/api/offers/${offerId}/generate`, undefined, 202);
    return generation;
  }
  /** Polls until the background generation is done or failed. */
  async function settle(generationId: string) {
    const deadline = Date.now() + 10_000;
    for (;;) {
      const generation = await json<Generation>("GET", `/api/generations/${generationId}`);
      if (generation.status === "done" || generation.status === "failed") return generation;
      if (Date.now() > deadline) assert.fail(`generation ${generationId} is still ${generation.status}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  async function carouselsOf(offerId: string) {
    return json<Carousel[]>("GET", `/api/offers/${offerId}/carousels`);
  }
  async function pagesOf(designId: string) {
    const design = await json<Design>("GET", `/api/designs/${designId}`);
    return { design, pages: design.pages.map((page) => (JSON.parse(page.canvas_json).objects ?? []) as FabricObject[]) };
  }
  return { app, db, call, json, uploadPhoto, uploadPhotos, createTheme, createOffer, offerFor, generate, settle, carouselsOf, pagesOf };
}

const byField = (objects: FabricObject[], fieldName: string) => objects.filter((object) => object.fieldName === fieldName);
function only(objects: FabricObject[], fieldName: string) {
  const found = byField(objects, fieldName);
  assert.equal(found.length, 1, `exactly one ${fieldName} on the page`);
  return found[0];
}
const num = (value: unknown, fallback: number) => (typeof value === "number" ? value : fallback);

function close(actual: unknown, expected: number, label: string, tolerance = 1e-6) {
  assert.equal(typeof actual, "number", `${label} is a number`);
  assert.ok(Math.abs((actual as number) - expected) <= tolerance, `${label}: expected ${expected}, got ${actual}`);
}

/** The filled image keeps the theme slot's box and shows a centred crop of the photo at that box's aspect ratio. */
function assertCoverFitted(filled: FabricObject, slot: FabricObject, photo: { width: number; height: number }, label: string) {
  const boxWidth = num(slot.width, 0) * num(slot.scaleX, 1);
  const boxHeight = num(slot.height, 0) * num(slot.scaleY, 1);
  const cropWidth = num(filled.width, NaN);
  const cropHeight = num(filled.height, NaN);
  close(cropWidth * num(filled.scaleX, 1), boxWidth, `${label} displayed width`, 1e-3);
  close(cropHeight * num(filled.scaleY, 1), boxHeight, `${label} displayed height`, 1e-3);
  close(filled.scaleX, num(filled.scaleY, NaN), `${label} scaleX equals scaleY`, 1e-6);
  close(cropWidth / cropHeight, boxWidth / boxHeight, `${label} crop aspect ratio`, 1e-6);
  assert.ok(Math.abs(cropWidth - photo.width) < 1e-6 || Math.abs(cropHeight - photo.height) < 1e-6, `${label} crop spans the photo in one direction`);
  close(num(filled.cropX, 0), (photo.width - cropWidth) / 2, `${label} cropX centred`, 1e-6);
  close(num(filled.cropY, 0), (photo.height - cropHeight) / 2, `${label} cropY centred`, 1e-6);
  close(filled.left, num(slot.left, 0), `${label} left`);
  close(filled.top, num(slot.top, 0), `${label} top`);
}

// ── Offers ──────────────────────────────────────────────────────────────

test("an offer created with uploaded photos comes back from the API with its lists as arrays", async (t) => {
  const { json, createTheme, uploadPhotos, createOffer } = await startApp(t);
  const theme_design_id = await createTheme("Test theme");
  const photos = await uploadPhotos(PHOTO_SIZES.slice(0, 2));
  const body = { ...OFFER, photos, languages: ["sk", "ru"], theme_design_id, brand_kit_id: null };

  const created = await createOffer(body);
  assert.equal(typeof created.id, "string");
  for (const [key, value] of Object.entries(body)) assert.deepEqual(created[key as keyof Offer], value, `created.${key}`);

  const fetched = await json<Offer>("GET", `/api/offers/${created.id}`);
  for (const [key, value] of Object.entries(body)) assert.deepEqual(fetched[key as keyof Offer], value, `fetched.${key}`);

  const listed = (await json<Offer[]>("GET", "/api/offers")).find((offer) => offer.id === created.id);
  assert.ok(listed, "the offer is listed");
  assert.deepEqual(listed.photos, photos);
  assert.deepEqual(listed.languages, ["sk", "ru"]);
  assert.deepEqual(listed.features, OFFER.features);
});

test("an offer with a photo that is not an upload, no or unknown languages, or a theme that is not a template is refused with 400 naming the field", async (t) => {
  const { call, json, createTheme, uploadPhotos } = await startApp(t);
  const theme_design_id = await createTheme("Test theme");
  const plainDesign = await json<{ id: string }>("POST", "/api/designs", { name: "Not a template", width: 1080, height: 1350 });
  const body = { ...OFFER, photos: await uploadPhotos(PHOTO_SIZES.slice(0, 1)), languages: ["sk"], theme_design_id, brand_kit_id: null };

  const cases: [string, Record<string, unknown>][] = [
    ["photos", { photos: ["/api/uploads/0-0000000000000000-missing.png"] }],
    ["photos", { photos: ["https://images.example.com/flat.jpg"] }],
    ["languages", { languages: [] }],
    ["languages", { languages: ["sk", "de"] }],
    ["theme_design_id", { theme_design_id: plainDesign.id }],
  ];
  for (const [field, patch] of cases) {
    const res = await call("POST", "/api/offers", { ...body, ...patch });
    const text = await res.text();
    assert.equal(res.status, 400, `${JSON.stringify(patch)} answered ${res.status}: ${text}`);
    assert.match(text, new RegExp(field), `the 400 for ${JSON.stringify(patch)} names ${field}`);
  }
  assert.deepEqual(await json("GET", "/api/offers"), []);
});

test("a body that fails schema validation is refused with 400 and a plain error string that starts with the field", async (t) => {
  const { call, createTheme, uploadPhotos } = await startApp(t);
  const theme_design_id = await createTheme("Test theme");
  const body = { ...OFFER, photos: await uploadPhotos(PHOTO_SIZES.slice(0, 1)), languages: ["sk"], theme_design_id, brand_kit_id: null };

  const res = await call("POST", "/api/offers", { ...body, title: "x".repeat(300) });
  assert.equal(res.status, 400);
  const data = await res.json() as { error: unknown };
  assert.equal(typeof data.error, "string", `error is a string: ${JSON.stringify(data)}`);
  assert.match(data.error as string, /^title/);
});

test("deleting an offer deletes its generations and carousels but keeps the carousel designs", async (t) => {
  const { db, json, offerFor, generate, settle, carouselsOf } = await startApp(t, fakeGenerator(plan(["sk", "ru"])).generator);
  const offer = await offerFor(["sk", "ru"]);
  const generation = await settle((await generate(offer.id)).id);
  assert.equal(generation.status, "done", generation.error ?? "");
  const designIds = (await carouselsOf(offer.id)).map((carousel) => carousel.design_id);
  assert.equal(designIds.length, 2);

  assert.deepEqual(await json("DELETE", `/api/offers/${offer.id}`), { ok: true });

  await json("GET", `/api/offers/${offer.id}`, undefined, 404);
  assert.deepEqual(await db.query("SELECT id FROM generations WHERE offer_id = ?", [offer.id]), []);
  assert.deepEqual(await db.query("SELECT id FROM carousels WHERE offer_id = ?", [offer.id]), []);
  for (const designId of designIds) await json("GET", `/api/designs/${designId}`);
});

// ── Themes ──────────────────────────────────────────────────────────────

async function estateTheme(json: <T>(method: string, path: string, body?: unknown, status?: number) => Promise<T>) {
  const estates = (await json<Theme[]>("GET", "/api/themes")).filter((theme) => theme.name === "Estate");
  assert.equal(estates.length, 1, "exactly one Estate theme");
  return estates[0];
}

test("the Estate theme is seeded at startup as a 1080×1350 cover/gallery/cta theme, and a restart neither duplicates nor overwrites an edited copy", async (t) => {
  const { db, json } = await startApp(t);
  await seedThemes(db);

  const estate = await estateTheme(json);
  assert.equal(estate.width, 1080);
  assert.equal(estate.height, 1350);
  assert.deepEqual([...estate.roles].sort(), ["cover", "cta", "gallery"]);

  // The user edits the headline on the cover page in the editor.
  const design = await json<Design>("GET", `/api/designs/${estate.id}`);
  const cover = design.pages.find((page) => page.title.toLowerCase() === "cover");
  assert.ok(cover, "Estate has a cover page");
  const canvas = JSON.parse(cover.canvas_json) as { objects: FabricObject[] };
  const edited = JSON.stringify({ ...canvas, objects: canvas.objects.map((object) => (object.fieldName === "headline" ? { ...object, text: "Moja verzia" } : object)) });
  await json("PUT", `/api/pages/${cover.id}`, { base_canvas_json: cover.canvas_json, canvas_json: edited });

  await seedThemes(db); // the next start

  const again = await estateTheme(json);
  assert.equal(again.id, estate.id);
  const after = await json<Design>("GET", `/api/designs/${estate.id}`);
  assert.equal(after.pages.length, design.pages.length);
  const coverAfter = after.pages.find((page) => page.id === cover.id)!;
  const headlines = (JSON.parse(coverAfter.canvas_json).objects as FabricObject[]).filter((object) => object.fieldName === "headline");
  assert.deepEqual(headlines.map((object) => object.text), ["Moja verzia"]);
});

test("a built-in theme still as first shipped is replaced by the current one on the next start; an edited one is not", async (t) => {
  const { db } = await startApp(t);
  await seedThemes(db);
  const read = async () => (await db.query<{ canvas_json: string }>("SELECT canvas_json FROM pages WHERE design_id = 'theme-estate' ORDER BY sort_order"))
    .map((page) => page.canvas_json);
  const current = await read();
  const old = current.map((_, index) => JSON.stringify({ background: "#000000", objects: [], version: String(index) }));
  for (const [index, canvas] of old.entries()) {
    await db.run("UPDATE pages SET canvas_json = ? WHERE design_id = 'theme-estate' AND sort_order = ?", [canvas, index]);
  }

  await seedThemes(db);
  assert.deepEqual(await read(), old, "an unknown version is the user's");

  await seedThemes(db, { "theme-estate": createHash("sha256").update(old.join("\n")).digest("hex") });
  assert.deepEqual(await read(), current, "the shipped version is upgraded");
});

test("bindShortWords ties one- and two-letter words to the next one and leaves numbers and longer words alone", () => {
  assert.equal(bindShortWords("Квартира с балконом и видом на Дунай"), "Квартира с\u00a0балконом и\u00a0видом на\u00a0Дунай");
  assert.equal(bindShortWords("Byt v Ružinove, 85 m² s balkónom"), "Byt v\u00a0Ružinove, 85 m² s\u00a0balkónom");
});

const TEXT_TYPES = new Set(["text", "i-text", "itext", "textbox"]);
const isText = (object: FabricObject) => TEXT_TYPES.has(String(object.type).toLowerCase());
const isImage = (object: FabricObject) => String(object.type).toLowerCase() === "image";

/** [start, end] along one axis, honouring Fabric's origin. */
function span(position: unknown, size: unknown, scale: unknown, origin: unknown, far: string): [number, number] {
  const length = num(size, 0) * num(scale, 1);
  const start = num(position, 0) - (origin === "center" ? length / 2 : origin === far ? length : 0);
  return [start, start + length];
}

const NATIVE_WORDMARK_THEMES = new Set([VIDORO_THEME_ID, VIDORO_LIGHT_THEME_ID, LIMESTONE_THEME_ID, OBSIDIAN_THEME_ID, ROCS_SIGNATURE_ID, ROCS_OFFER_ID]);
for (const theme of ["Estate", ...NATIVE_WORDMARK_THEMES]) {
  test(`${theme}: text fits the 80 px safe zone; layer IDs are unique and pipeline fields exist`, async (t) => {
    const { db, json } = await startApp(t);
    await seedThemes(db);
    const id = theme === "Estate" ? (await estateTheme(json)).id : theme;
    const design = await json<Design>("GET", `/api/designs/${id}`);
    assert.equal(design.width, 1080);
    assert.equal(design.height, 1350);

    const byRole = new Map<string, FabricObject[]>();
    for (const page of design.pages) {
      const objects = (JSON.parse(page.canvas_json).objects ?? []) as FabricObject[];
      byRole.set(page.title.toLowerCase(), objects);

      const layerIds = objects.map((object) => object.layerId);
      assert.ok(layerIds.every((id) => typeof id === "string" && id.length > 0), `${page.title}: every object has a layerId`);
      assert.equal(new Set(layerIds).size, layerIds.length, `${page.title}: layer ids are unique`);

      for (const object of objects.filter(isText)) {
        const label = `${page.title}/${object.layerId}`;
        const [left, right] = span(object.left, object.width, object.scaleX, object.originX, "right");
        assert.ok(left >= 80, `${label} starts at x=${left}, inside the 80 px side margin`);
        assert.ok(right <= 1000, `${label} ends at x=${right}, inside the 80 px side margin`);
        const [top, bottom] = span(object.top, object.height, object.scaleY, object.originY, "bottom");
        assert.ok(top >= 80, `${label} starts at y=${top}, inside the 80 px top margin`);
        assert.ok(bottom <= 1270, `${label} ends at y=${bottom}, inside the 80 px bottom margin`);
      }
    }

    const required: Record<string, { text: string[]; image: string[] }> = {
      cover: { text: ["headline", "subline", "price"], image: ["cover_photo", "logo"] },
      gallery: { text: [], image: ["left_photo", "right_photo"] },
      cta: { text: ["cta_title", "cta_button"], image: ["cta_photo", "logo"] },
    };
    for (const [role, fields] of Object.entries(required)) {
      const objects = byRole.get(role);
      assert.ok(objects, `${theme} has a ${role} page`);
      for (const name of fields.text) assert.ok(byField(objects, name).some(isText), `${role} has a text field ${name}`);
      for (const name of fields.image) {
        if (name === "logo" && NATIVE_WORDMARK_THEMES.has(theme)) continue;
        assert.ok(byField(objects, name).some(isImage), `${role} has an image field ${name}`);
      }
    }
  });
}

test("a user template with Cover, Gallery and CTA pages is offered as a theme, a template without a cover page is not", async (t) => {
  const { json, createTheme } = await startApp(t);
  const agency = await createTheme("Agency look");
  const galleryOnly = await createTheme("Gallery only", [{ title: "Gallery", canvas: GALLERY }]);

  const themes = await json<Theme[]>("GET", "/api/themes");
  const listed = themes.find((theme) => theme.id === agency);
  assert.ok(listed, "the user template is listed");
  assert.equal(listed.name, "Agency look");
  assert.equal(listed.width, 1080);
  assert.equal(listed.height, 1350);
  assert.deepEqual([...listed.roles].sort(), ["cover", "cta", "gallery"]);
  assert.equal(themes.some((theme) => theme.id === galleryOnly), false);
});

// ── Generation ──────────────────────────────────────────────────────────

test("without an Anthropic key, starting a generation answers 503 and records no generation", async (t) => {
  const { db, json, offerFor } = await startApp(t);
  const offer = await offerFor(["sk"]);

  const refused = await json<{ error: string }>("POST", `/api/offers/${offer.id}/generate`, undefined, 503);
  assert.match(refused.error, /ANTHROPIC_API_KEY/);
  assert.deepEqual(await db.query("SELECT id FROM generations"), []);
});

test("a finished generation leaves one draft carousel per language, built from the theme pages in order with the planned photos cover-fitted", async (t) => {
  const planned = plan(["sk", "ru"]);
  const { offerFor, generate, settle, carouselsOf, pagesOf } = await startApp(t, fakeGenerator(planned).generator);
  const offer = await offerFor(["sk", "ru"]);
  const theme = await pagesOf(offer.theme_design_id);
  const slot = (role: number, fieldName: string) => only(theme.pages[role], fieldName);

  const started = await generate(offer.id);
  const finished = await settle(started.id);
  assert.equal(finished.status, "done", finished.error ?? "");
  assert.equal(finished.error, null);

  const carousels = await carouselsOf(offer.id);
  assert.deepEqual(carousels.map((carousel) => carousel.language).sort(), ["ru", "sk"]);
  assert.deepEqual([...finished.carousel_ids].sort(), carousels.map((carousel) => carousel.id).sort());

  for (const carousel of carousels) {
    const texts = planned.languages.find((entry) => entry.language === carousel.language)!;
    const lang = carousel.language;
    assert.equal(carousel.offer_id, offer.id);
    assert.equal(carousel.generation_id, started.id);
    assert.equal(carousel.status, "draft");
    assert.equal(carousel.approved_at, null);
    assert.equal(carousel.caption, texts.caption);
    assert.deepEqual(carousel.hashtags, texts.hashtags);
    assert.deepEqual(carousel.alt_texts, texts.alt_texts);

    const { design, pages } = await pagesOf(carousel.design_id);
    assert.equal(design.name, `${OFFER.title} — ${lang.toUpperCase()}`);
    assert.equal(design.width, 1080);
    assert.equal(design.height, 1350);
    // cover, one gallery page per pair, cta
    assert.equal(pages.length, 4, `${lang}: 4 pages`);
    const [cover, firstPair, secondPair, cta] = pages;

    assert.equal(only(cover, "headline").text, bindShortWords(texts.headline), `${lang} headline`);
    assert.equal(only(cover, "subline").text, texts.subline, `${lang} subline`);
    assert.equal(only(cover, "price").text, texts.price, `${lang} price`);
    assert.equal(only(cta, "cta_title").text, bindShortWords(texts.cta_title), `${lang} cta_title`);
    assert.equal(only(cta, "cta_button").text, texts.cta_button, `${lang} cta_button`);

    const photos: [FabricObject, FabricObject, number, string][] = [
      [only(cover, "cover_photo"), slot(0, "cover_photo"), planned.cover, "cover_photo"],
      [only(firstPair, "left_photo"), slot(1, "left_photo"), planned.pairs[0][0], "gallery 1 left_photo"],
      [only(firstPair, "right_photo"), slot(1, "right_photo"), planned.pairs[0][1], "gallery 1 right_photo"],
      [only(secondPair, "left_photo"), slot(1, "left_photo"), planned.pairs[1][0], "gallery 2 left_photo"],
      [only(secondPair, "right_photo"), slot(1, "right_photo"), planned.pairs[1][1], "gallery 2 right_photo"],
      [only(cta, "cta_photo"), slot(2, "cta_photo"), planned.cta_photo!, "cta_photo"],
    ];
    for (const [filled, themeSlot, index, label] of photos) {
      assert.equal(filled.src, offer.photos[index], `${lang} ${label} shows photo ${index}`);
      assertCoverFitted(filled, themeSlot, PHOTO_SIZES[index], `${lang} ${label}`);
    }
  }
});

test("logo slots take the brand kit's first logo, and are removed when the offer has no brand kit or the kit has no logo", async (t) => {
  const { json, uploadPhoto, offerFor, generate, settle, carouselsOf, pagesOf } = await startApp(t,
    fakeGenerator(plan(["sk"]), plan(["sk"]), plan(["sk"])).generator);
  const logo = await uploadPhoto(200, 100);
  const secondLogo = await uploadPhoto(100, 100);
  const withLogo = await json<{ id: string }>("POST", "/api/brand-kits", { name: "Agency", logos: [logo, secondLogo] });
  const withoutLogo = await json<{ id: string }>("POST", "/api/brand-kits", { name: "No logo yet", logos: [] });

  async function builtPages(brand_kit_id: string | null) {
    const offer = await offerFor(["sk"], { brand_kit_id });
    const generation = await settle((await generate(offer.id)).id);
    assert.equal(generation.status, "done", generation.error ?? "");
    const [carousel] = await carouselsOf(offer.id);
    return (await pagesOf(carousel.design_id)).pages;
  }

  const branded = await builtPages(withLogo.id);
  for (const [index, objects] of branded.entries()) {
    const logos = byField(objects, "logo");
    assert.ok(logos.length > 0, `page ${index + 1} keeps its logo slot`);
    for (const object of logos) assert.equal(object.src, logo, `page ${index + 1} shows the kit's first logo`);
  }

  for (const brand_kit_id of [null, withoutLogo.id]) {
    const pages = await builtPages(brand_kit_id);
    for (const [index, objects] of pages.entries()) {
      assert.deepEqual(byField(objects, "logo"), [], `page ${index + 1} has no logo object (brand kit ${brand_kit_id})`);
    }
    assert.equal(byField(pages[0], "headline").length, 1, "the rest of the page stays");
  }
});

// A generation that ran inside the request would wait here forever, hence the timeout.
test("starting a generation while one is running for the same offer answers 409", { timeout: 30_000 }, async (t) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const generator: CarouselGenerator = {
    async generate() {
      await gate;
      return plan(["sk"]);
    },
  };
  const { json, offerFor, generate, settle } = await startApp(t, generator);
  const offer = await offerFor(["sk"]);

  const first = await generate(offer.id);
  assert.ok(first.status === "queued" || first.status === "running", `the first generation is ${first.status}`);
  const conflict = await json<{ error: string }>("POST", `/api/offers/${offer.id}/generate`, undefined, 409);
  assert.equal(typeof conflict.error, "string");

  release();
  assert.equal((await settle(first.id)).status, "done");
});

test("a plan that reuses a photo, misses a requested language or points past the photos fails the generation with a clear error and builds nothing", async (t) => {
  const { db, offerFor, generate, settle, carouselsOf } = await startApp(t, fakeGenerator(
    plan(["sk", "ru"], { pairs: [[0, 2], [3, 4]] }), // photo 0 is also the cover
    plan(["sk"]), // ru was requested
    plan(["sk", "ru"], { pairs: [[1, 2], [3, 9]] }), // the offer has photos 0–5
  ).generator);
  const offer = await offerFor(["sk", "ru"]);
  const designsBefore = (await db.query("SELECT id FROM designs")).length;

  const expected: [string, RegExp][] = [
    ["a photo used twice", /twice|more than once|reused|duplicate|already used/i],
    ["a missing language", /\bru\b/],
    ["an index past the photos", /\b9\b/],
  ];
  for (const [label, message] of expected) {
    const generation = await settle((await generate(offer.id)).id);
    assert.equal(generation.status, "failed", `${label}: generation failed`);
    assert.ok(generation.error, `${label}: generation has an error`);
    assert.match(generation.error, message, `${label}: ${generation.error}`);
    assert.doesNotMatch(generation.error, /\n\s+at /, `${label}: no stack trace`);
    assert.deepEqual(generation.carousel_ids ?? [], [], `${label}: no carousel ids`);
    assert.deepEqual(await carouselsOf(offer.id), [], `${label}: no carousels`);
    assert.equal((await db.query("SELECT id FROM designs")).length, designsBefore, `${label}: no designs`);
  }
});

test("when the generator is unavailable or upstream fails, the generation fails with the generator's message and no stack", async (t) => {
  const errors = [
    new GenerationError("The Anthropic API rejected the key. Check ANTHROPIC_API_KEY.", 503),
    new GenerationError("Claude did not answer in time. Try again.", 502),
  ];
  const { offerFor, generate, settle, carouselsOf } = await startApp(t, fakeGenerator(...errors).generator);
  const offer = await offerFor(["sk"]);

  for (const error of errors) {
    const generation = await settle((await generate(offer.id)).id);
    assert.equal(generation.status, "failed");
    assert.equal(generation.error, error.message);
  }
  assert.deepEqual(await carouselsOf(offer.id), []);
});

test("generations left queued or running by a stopped server are marked failed at the next start", async (t) => {
  const { db, json, offerFor } = await startApp(t);
  const offer = await offerFor(["sk"]);
  const rows: [string, string][] = [["gen-running", "running"], ["gen-queued", "queued"], ["gen-done", "done"]];
  for (const [id, status] of rows) {
    await db.run("INSERT INTO generations (id, offer_id, status, model) VALUES (?, ?, ?, ?)", [id, offer.id, status, "claude-sonnet-5-5"]);
  }

  await failInterruptedGenerations(db);

  for (const id of ["gen-running", "gen-queued"]) {
    const generation = await json<Generation>("GET", `/api/generations/${id}`);
    assert.equal(generation.status, "failed", id);
    assert.match(generation.error ?? "", /restart/i, id);
  }
  const done = await json<Generation>("GET", "/api/generations/gen-done");
  assert.equal(done.status, "done");
  assert.equal(done.error, null);
});

// ── Quality gates on built carousels ────────────────────────────────────

test("a carousel built from a user theme with text outside the 80 px side margin, or with an over-long headline, is still built and carries the warnings", async (t) => {
  const offside = { ...COVER, objects: COVER.objects.map((object) => (object.layerId === "subline" ? { ...object, left: 20 } : object)) };
  const longHeadline = "Veľkorysý ".repeat(60).trim();
  const { offerFor, createTheme, generate, settle, carouselsOf } = await startApp(t,
    fakeGenerator(plan(["sk", "ru"], {}, { headline: longHeadline })).generator);
  const theme_design_id = await createTheme("Offside theme", [{ title: "Cover", canvas: offside }, { title: "Gallery", canvas: GALLERY }, { title: "CTA", canvas: CTA }]);
  const offer = await offerFor(["sk", "ru"], { theme_design_id });

  const generation = await settle((await generate(offer.id)).id);
  assert.equal(generation.status, "done", "warnings never block a generation");

  const carousels = await carouselsOf(offer.id);
  assert.equal(carousels.length, 2);
  for (const carousel of carousels) {
    const offsideWarnings = carousel.warnings.filter((warning) => warning.code === "outside_safe_zone");
    assert.equal(offsideWarnings.length, 1, `${carousel.language}: only the offside text is flagged, not the full-bleed photo`);
    assert.equal(offsideWarnings[0].layerId, "subline");
    assert.ok(carousel.warnings.some((warning) => warning.code === "text_too_long" && warning.field === "headline"),
      `${carousel.language}: the over-long headline is flagged`);
  }
});

// ── Approval ────────────────────────────────────────────────────────────

test("approving a draft carousel stamps approved_at, moving it back to draft clears it, and caption edits persist", async (t) => {
  const { json, offerFor, generate, settle, carouselsOf } = await startApp(t, fakeGenerator(plan(["sk"])).generator);
  const offer = await offerFor(["sk"]);
  assert.equal((await settle((await generate(offer.id)).id)).status, "done");
  const [carousel] = await carouselsOf(offer.id);
  assert.equal(carousel.status, "draft");

  const approved = await json<Carousel>("PUT", `/api/carousels/${carousel.id}`, { status: "approved" });
  assert.equal(approved.status, "approved");
  assert.ok(typeof approved.approved_at === "string" && approved.approved_at.length > 0, "approved_at is set");
  assert.equal((await carouselsOf(offer.id))[0].status, "approved");

  const draft = await json<Carousel>("PUT", `/api/carousels/${carousel.id}`, { status: "draft" });
  assert.equal(draft.status, "draft");
  assert.equal(draft.approved_at, null);

  const caption = "Nová cena: 245 000 €. Obhliadky každý deň.";
  const edited = await json<Carousel>("PUT", `/api/carousels/${carousel.id}`, { caption, hashtags: ["#novinka", "#ruzinov"] });
  assert.equal(edited.caption, caption);
  const [stored] = await carouselsOf(offer.id);
  assert.equal(stored.caption, caption);
  assert.deepEqual(stored.hashtags, ["#novinka", "#ruzinov"]);
  assert.equal(stored.status, "draft");
  assert.equal(stored.approved_at, null);
});

test("starting a generation for an offer with no photos or more than 20 answers 400 naming photos and records no generation", async (t) => {
  const { db, json, uploadPhotos, offerFor } = await startApp(t, fakeGenerator().generator);

  const empty = await offerFor(["sk"], { photos: [] });
  const tooMany = await offerFor(["sk"], { photos: await uploadPhotos(Array.from({ length: 21 }, () => ({ width: 8, height: 10 }))) });

  for (const offer of [empty, tooMany]) {
    const refused = await json<{ error: string }>("POST", `/api/offers/${offer.id}/generate`, undefined, 400);
    assert.match(refused.error, /photos/);
  }
  assert.deepEqual(await db.query("SELECT id FROM generations"), []);
});

// ── Writing carousels safely ────────────────────────────────────────────

test("an offer deleted while its generation waits for the generator leaves no designs or carousels behind", async (t) => {
  let release!: () => void;
  let asked!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const generating = new Promise<void>((resolve) => { asked = resolve; });
  const generator: CarouselGenerator = {
    async generate() {
      asked();
      await gate;
      return plan(["sk"]);
    },
  };
  const { db, json, offerFor, generate } = await startApp(t, generator);
  const offer = await offerFor(["sk"]);
  const designsBefore = (await db.query("SELECT id FROM designs")).length;

  await generate(offer.id);
  await generating;
  await json("DELETE", `/api/offers/${offer.id}`);
  release();
  await new Promise((resolve) => setTimeout(resolve, 200));

  assert.equal((await db.query("SELECT id FROM designs")).length, designsBefore, "no design was written for the deleted offer");
  assert.deepEqual(await db.query("SELECT id FROM carousels"), []);
  assert.deepEqual(await db.query("SELECT id FROM generations"), []);
});

test("a failure while writing the second language's carousel removes the design already written for the first and fails the generation", async (t) => {
  const { db, offerFor, generate, settle, carouselsOf } = await startApp(t, fakeGenerator(plan(["sk", "ru"])).generator);
  const offer = await offerFor(["sk", "ru"]);
  await db.run("CREATE TRIGGER fail_ru BEFORE INSERT ON carousels WHEN NEW.language = 'ru' BEGIN SELECT RAISE(ABORT, 'disk full'); END");
  const designsBefore = (await db.query("SELECT id FROM designs")).length;

  const generation = await settle((await generate(offer.id)).id);

  assert.equal(generation.status, "failed");
  assert.match(generation.error ?? "", /disk full/);
  assert.deepEqual(generation.carousel_ids, []);
  assert.deepEqual(await carouselsOf(offer.id), []);
  assert.equal((await db.query("SELECT id FROM designs")).length, designsBefore, "the sk design was removed again");
});

test("a theme with an extra page and no cta page builds cover, extra page and gallery pages, tells the generator that slide order, and flags alt texts that do not match the slides", async (t) => {
  const about = { objects: [text("about", "about_text", 80, 200, 920, 40, 2)] };
  const { generator, inputs } = fakeGenerator(
    plan(["sk"], { cta_photo: null }),
    plan(["sk"], { cta_photo: null }, { alt_texts: ["only one"] }),
  );
  const { offerFor, createTheme, generate, settle, carouselsOf, pagesOf } = await startApp(t, generator);
  const theme_design_id = await createTheme("No CTA", [{ title: "Cover", canvas: COVER }, { title: "About", canvas: about }, { title: "Gallery", canvas: GALLERY }]);
  const offer = await offerFor(["sk"], { theme_design_id });

  assert.equal((await settle((await generate(offer.id)).id)).status, "done");
  assert.deepEqual(inputs[0].slides, ["cover", "About", "gallery"]);
  const [first] = await carouselsOf(offer.id);
  const { design, pages } = await pagesOf(first.design_id);
  assert.deepEqual(design.pages.map((page) => page.title), ["Cover", "About", "Gallery", "Gallery"]);
  assert.equal(byField(pages[1], "about_text").length, 1, "the extra page is copied as it is");
  assert.equal(first.alt_texts.length, pages.length);
  assert.equal(first.warnings.some((warning) => warning.code === "alt_texts_mismatch"), false);

  assert.equal((await settle((await generate(offer.id)).id)).status, "done", "a mismatch only warns");
  const [newest] = await carouselsOf(offer.id);
  const mismatch = newest.warnings.find((warning) => warning.code === "alt_texts_mismatch");
  assert.ok(mismatch, "the alt text count that does not match the slides is flagged");
  assert.equal(mismatch.expected, 4);
  assert.equal(mismatch.actual, 1);
});

test("an image field named like an Object property (constructor) is left alone instead of breaking the build", async (t) => {
  const odd = { objects: [...COVER.objects, { type: "Image", layerId: "odd", fieldName: "constructor", src: PLACEHOLDER, left: 0, top: 0, width: 10, height: 10, scaleX: 1, scaleY: 1 }] };
  const { offerFor, createTheme, generate, settle, carouselsOf, pagesOf } = await startApp(t, fakeGenerator(plan(["sk"])).generator);
  const theme_design_id = await createTheme("Odd field", [{ title: "Cover", canvas: odd }, { title: "Gallery", canvas: GALLERY }, { title: "CTA", canvas: CTA }]);
  const offer = await offerFor(["sk"], { theme_design_id });

  const generation = await settle((await generate(offer.id)).id);
  assert.equal(generation.status, "done", generation.error ?? "");
  const [carousel] = await carouselsOf(offer.id);
  const { pages } = await pagesOf(carousel.design_id);
  assert.equal(only(pages[0], "constructor").src, PLACEHOLDER);
});
