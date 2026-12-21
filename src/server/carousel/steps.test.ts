import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { crc32, deflateSync } from "node:zlib";
import { createServerApp } from "../app";
import { openDatabase } from "../db";
import { createLocalStorage } from "../storage/local";
import { ESTATE_ID, THEME_FAMILIES } from "../../shared/carousel-theme-ids";
import type { CaptionStepInput, CaptionTexts, CarouselGenerator, Language, PhotoPlan, PhotosStepInput, SlideTexts, StepGenerator, TextsStepInput } from "./generator";
import { seedThemes } from "./themes";

// The approval flow through its routes: in-memory SQLite, local uploads and a
// fake StepGenerator standing in for Claude.

interface StepView {
  step: string;
  language: Language | null;
  status: "empty" | "generating" | "ready" | "approved" | "stale" | "failed";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each step has its own data shape
  data: any;
  warnings: { code: string }[];
  error: string | null;
  blocked_by: { step: string; language: Language | null } | null;
}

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
  header[8] = 8;
  header[9] = 2;
  return new Uint8Array(Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.alloc((width * 3 + 1) * height))),
    chunk("IEND", Buffer.alloc(0)),
  ]));
}

const PLACEHOLDER = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const image = (fieldName: string, left: number, width: number) =>
  ({ type: "Image", layerId: fieldName, fieldName, src: PLACEHOLDER, left, top: 0, width, height: 1350, scaleX: 1, scaleY: 1 });
const textbox = (fieldName: string, top: number) =>
  ({ type: "Textbox", layerId: fieldName, fieldName, text: fieldName, left: 80, top, width: 900, fontSize: 40, fontFamily: "Inter" });
const THEME_PAGES = [
  { title: "Cover", canvas: { objects: [image("cover_photo", 0, 1080), textbox("subline", 700), textbox("headline", 800), textbox("price", 1100)] } },
  { title: "Gallery", canvas: { objects: [image("left_photo", 0, 540), image("right_photo", 540, 540)] } },
  { title: "CTA", canvas: { objects: [image("cta_photo", 540, 540), textbox("cta_title", 200), textbox("cta_button", 900), textbox("contact", 1080)] } },
];

const OFFER = {
  kind: "sale", title: "3-izbový byt, Ružinov", location: "Bratislava – Ružinov", price: 250000, currency: "EUR", area_m2: 85, rooms: 3,
  floor: "4", features: ["balkón"], description: "Svetlý byt.", cta: "Dohodnite si obhliadku", contact: "+421 900 000 000",
};

const TEXTS: Record<Language, SlideTexts> = {
  sk: { headline: "Byt s balkónom v Ružinove", subline: "Predaj · 85 m² · 3 izby", price: "€250 000", cta_title: "Dohodnite si obhliadku", cta_button: "Napíšte nám" },
  ru: { headline: "Квартира с балконом", subline: "Продажа · 85 м² · 3 комнаты", price: "€250 000", cta_title: "Запишитесь на просмотр", cta_button: "Написать" },
  pl: { headline: "Mieszkanie z balkonem", subline: "Sprzedaż · 85 m²", price: "€250 000", cta_title: "Umów oglądanie", cta_button: "Napisz" },
  en: { headline: "Flat with a balcony", subline: "For sale · 85 m²", price: "€250 000", cta_title: "Book a viewing", cta_button: "Message us" },
};

/** A controllable stand-in for Claude: records inputs, answers at once unless a gate is set. */
function fakeSteps() {
  const calls = { photos: [] as PhotosStepInput[], texts: [] as TextsStepInput[], caption: [] as CaptionStepInput[] };
  let gate: Promise<void> | null = null;
  const control = {
    calls,
    photoPlan: { cover: 0, pairs: [[1, 2], [3, 4]], cta_photo: 5, panorama: null, dropped: [], notes: [{ photo: 0, note: "facade" }] } as PhotoPlan,
    fail: null as Error | null,
    /** Holds the next answers until the returned function is called. */
    hold() {
      let release!: () => void;
      gate = new Promise((resolve) => (release = resolve));
      return () => {
        gate = null;
        release();
      };
    },
  };
  const wait = async () => {
    if (gate) await gate;
    if (control.fail) throw control.fail;
  };
  const generator: StepGenerator = {
    async photos(input) {
      calls.photos.push(input);
      await wait();
      return input.prefs.cover !== null ? { ...control.photoPlan, cover: input.prefs.cover, pairs: [[1, 2], [3, 4]] } : control.photoPlan;
    },
    async texts(input) {
      calls.texts.push(input);
      await wait();
      const texts = { ...TEXTS[input.language] };
      if (input.field) texts[input.field] = `${texts[input.field]} (new)`;
      return texts;
    },
    async caption(input): Promise<CaptionTexts> {
      calls.caption.push(input);
      await wait();
      return { caption: `${input.language} caption, 85 m²`, hashtags: ["#byt"], alt_texts: input.slides.map((kind, i) => `${kind} ${i + 1}`) };
    },
  };
  return { generator, control };
}

async function startApp(t: TestContext, options: { steps?: StepGenerator | null; generator?: CarouselGenerator; dbPath?: string } = {}) {
  const root = await mkdtemp(join(tmpdir(), "carousel-steps-"));
  const db = await openDatabase(options.dbPath ?? ":memory:");
  const storage = await createLocalStorage(join(root, "uploads"));
  const renderer = { async render(): Promise<Uint8Array> { throw new Error("no render"); }, async close() {} };
  t.after(async () => {
    await db.close();
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  });
  const fake = fakeSteps();
  const stepGenerator = options.steps === null ? undefined : options.steps ?? fake.generator;
  const app = await createServerApp({ db, storage, renderer, config: {}, generator: options.generator, stepGenerator });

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
  async function createTheme(pages: { title: string; canvas: unknown }[] = THEME_PAGES, height = 1350) {
    const created = await json<{ id: string }>("POST", "/api/designs", { name: "Theme", width: 1080, height, canvas_json: JSON.stringify(pages[0].canvas) });
    const design = await json<{ pages: { id: string }[] }>("GET", `/api/designs/${created.id}`);
    await json("PUT", `/api/pages/${design.pages[0].id}`, { title: pages[0].title });
    for (const page of pages.slice(1)) await json("POST", `/api/designs/${created.id}/pages`, { title: page.title, canvas_json: JSON.stringify(page.canvas) });
    await json("PUT", `/api/designs/${created.id}`, { is_template: true });
    return created.id;
  }
  async function offerFor(languages: Language[], photoCount = 6,
    options: { theme_design_id?: string; format?: "4:5" | "3:4"; seamless?: boolean } = {}) {
    const theme_design_id = options.theme_design_id ?? await createTheme();
    const photos: string[] = [];
    for (let i = 0; i < photoCount; i++) {
      const form = new FormData();
      form.append("file", new File([png(300 + i * 10, 400)], `p${i}.png`, { type: "image/png" }));
      photos.push((await json<{ url: string }>("POST", "/api/uploads", form)).url);
    }
    const res = await call("POST", "/api/offers", { ...OFFER, photos, languages, theme_design_id, brand_kit_id: null, format: options.format, seamless: options.seamless });
    const text = await res.text();
    assert.ok(res.status === 200 || res.status === 201, text);
    return JSON.parse(text) as { id: string; photos: string[]; theme_design_id: string };
  }
  const q = (language?: Language) => (language ? `?language=${language}` : "");
  const steps = async (offerId: string) => (await json<{ steps: StepView[] }>("GET", `/api/offers/${offerId}/steps`)).steps;
  const step = async (offerId: string, name: string, language?: Language) => {
    const found = (await steps(offerId)).find((s) => s.step === name && (s.language ?? undefined) === language);
    assert.ok(found, `step ${name} ${language ?? ""}`);
    return found;
  };
  const approve = (offerId: string, name: string, language?: Language, status = 200) =>
    json<StepView>("POST", `/api/offers/${offerId}/steps/${name}/approve${q(language)}`, undefined, status);
  /** Starts Claude on a step and waits until it is no longer generating. */
  async function run(offerId: string, name: string, language?: Language, body?: unknown) {
    await json("POST", `/api/offers/${offerId}/steps/${name}/generate${q(language)}`, body ?? {}, 202);
    return settle(offerId, name, language);
  }
  async function settle(offerId: string, name: string, language?: Language) {
    const deadline = Date.now() + 10_000;
    for (;;) {
      const current = await step(offerId, name, language);
      if (current.status !== "generating") return current;
      if (Date.now() > deadline) assert.fail(`${name} is still generating`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  const build = (offerId: string, language: Language) => json<StepView>("POST", `/api/offers/${offerId}/steps/slides/generate${q(language)}`, {});

  /** Approves everything up to and including the given language's caption. */
  async function approveAll(offerId: string, languages: Language[]) {
    await approve(offerId, "object");
    await run(offerId, "photos");
    await approve(offerId, "photos");
    await approve(offerId, "design");
    for (const language of languages) {
      await run(offerId, "texts", language);
      await approve(offerId, "texts", language);
      await build(offerId, language);
      await approve(offerId, "slides", language);
      await run(offerId, "caption", language);
      await approve(offerId, "caption", language);
    }
  }
  /** Approves the object, photos, design and one language's texts, so its slides can be built. */
  async function readyForSlides(offerId: string, language: Language) {
    await approve(offerId, "object");
    await run(offerId, "photos");
    await approve(offerId, "photos");
    await approve(offerId, "design");
    await run(offerId, "texts", language);
    await approve(offerId, "texts", language);
  }
  return { db, call, json, offerFor, createTheme, steps, step, approve, run, settle, build, approveAll, readyForSlides, fake, q };
}

test("a new offer starts with object and design ready, photos empty, and every later step blocked by the one before", async (t) => {
  const { offerFor, steps } = await startApp(t);
  const offer = await offerFor(["sk", "ru"]);
  const all = await steps(offer.id);
  assert.deepEqual(all.map((s) => [s.step, s.language, s.status]), [
    ["object", null, "ready"], ["photos", null, "empty"], ["design", null, "ready"],
    ["texts", "sk", "empty"], ["texts", "ru", "empty"],
    ["slides", "sk", "empty"], ["slides", "ru", "empty"],
    ["caption", "sk", "empty"], ["caption", "ru", "empty"],
  ]);
  assert.equal(all[0].blocked_by, null);
  assert.deepEqual(all[1].blocked_by, { step: "object", language: null });
  assert.deepEqual(all[5].blocked_by, { step: "object", language: null });
});

test("the whole flow: each step opens once the one before is approved, and the approved caption approves its carousel", async (t) => {
  const { offerFor, approve, run, build, step, json, fake } = await startApp(t);
  const offer = await offerFor(["sk"]);

  // Photos cannot start before the object is approved.
  const blocked = await approve(offer.id, "photos", undefined, 409);
  assert.match((blocked as unknown as { error: string }).error, /object/);

  await approve(offer.id, "object");
  const photos = await run(offer.id, "photos");
  assert.equal(photos.status, "ready");
  assert.deepEqual(photos.data.pairs, [[1, 2], [3, 4]]);
  assert.equal(fake.control.calls.photos[0].galleryPairs, 2, "six usable photos: cover, two pairs, a closing photo");
  await approve(offer.id, "photos");
  await approve(offer.id, "design");

  const texts = await run(offer.id, "texts", "sk");
  assert.deepEqual(texts.data, TEXTS.sk);
  assert.deepEqual(fake.control.calls.texts[0].plan.cover, 0, "texts are written from the approved photo plan");
  await approve(offer.id, "texts", "sk");

  const slides = await build(offer.id, "sk");
  assert.equal(slides.status, "ready");
  assert.deepEqual(slides.data.slides, ["cover", "gallery", "gallery", "cta"]);
  const design = await json<{ pages: { title: string; canvas_json: string }[] }>("GET", `/api/designs/${slides.data.design_id}`);
  assert.equal(design.pages.length, 4);
  assert.ok(design.pages[0].canvas_json.includes(TEXTS.sk.headline), "the cover carries the approved headline");
  await approve(offer.id, "slides", "sk");

  await run(offer.id, "caption", "sk");
  assert.deepEqual(fake.control.calls.caption[0].slides, ["cover", "gallery", "gallery", "cta"]);
  let carousel = (await json<{ id: string; status: string; caption: string }[]>("GET", `/api/offers/${offer.id}/carousels`))[0];
  assert.equal(carousel.status, "draft");
  assert.equal(carousel.caption, "sk caption, 85 m²", "the carousel mirrors the caption step");

  await approve(offer.id, "caption", "sk");
  carousel = (await json<{ id: string; status: string; caption: string }[]>("GET", `/api/offers/${offer.id}/carousels`))[0];
  assert.equal(carousel.status, "approved");
  assert.equal((await step(offer.id, "caption", "sk")).status, "approved");
});

test("changing a fact on an approved offer unapproves the object and makes every later step stale; the carousel goes back to draft", async (t) => {
  const { offerFor, approveAll, json, steps } = await startApp(t);
  const offer = await offerFor(["sk"]);
  await approveAll(offer.id, ["sk"]);

  await json("PUT", `/api/offers/${offer.id}`, { price: 240000 });
  const all = await steps(offer.id);
  assert.deepEqual(all.map((s) => [s.step, s.status]), [
    ["object", "ready"], ["photos", "stale"], ["design", "stale"], ["texts", "stale"], ["slides", "stale"], ["caption", "stale"],
  ]);
  const [carousel] = await json<{ status: string }[]>("GET", `/api/offers/${offer.id}/carousels`);
  assert.equal(carousel.status, "draft");
});

test("a design change leaves the object and photos approved; an unchanged save changes nothing", async (t) => {
  const { offerFor, approveAll, json, steps } = await startApp(t);
  const offer = await offerFor(["sk"]);
  await approveAll(offer.id, ["sk"]);

  await json("PUT", `/api/offers/${offer.id}`, { price: OFFER.price });
  assert.ok((await steps(offer.id)).every((s) => s.status === "approved"), "saving the same values keeps every approval");

  await json("PUT", `/api/offers/${offer.id}`, { notes: "Stress the balcony" });
  const all = await steps(offer.id);
  assert.deepEqual(all.map((s) => [s.step, s.status]), [
    ["object", "approved"], ["photos", "approved"], ["design", "ready"], ["texts", "stale"], ["slides", "stale"], ["caption", "stale"],
  ]);
});

test("editing one language's texts makes only that language's slides and caption stale", async (t) => {
  const { offerFor, approveAll, json, steps, q } = await startApp(t);
  const offer = await offerFor(["sk", "ru"]);
  await approveAll(offer.id, ["sk", "ru"]);

  const edited = await json<StepView>("PUT", `/api/offers/${offer.id}/steps/texts${q("sk")}`, { headline: "Nový titulok" });
  assert.equal(edited.status, "ready");
  assert.equal(edited.data.headline, "Nový titulok");
  assert.equal(edited.data.price, TEXTS.sk.price, "fields left out keep their text");

  const status = Object.fromEntries((await steps(offer.id)).map((s) => [`${s.step}:${s.language ?? ""}`, s.status]));
  assert.equal(status["slides:sk"], "stale");
  assert.equal(status["caption:sk"], "stale");
  assert.equal(status["texts:ru"], "approved");
  assert.equal(status["slides:ru"], "approved");
  assert.equal(status["caption:ru"], "approved");
});

test("rewriting one field keeps the others, and an approved step can be approved again as it is once stale", async (t) => {
  const { offerFor, approve, run, json, fake, steps } = await startApp(t);
  const offer = await offerFor(["sk"]);
  await approve(offer.id, "object");
  await run(offer.id, "photos");
  await approve(offer.id, "photos");
  await approve(offer.id, "design");
  await run(offer.id, "texts", "sk");
  await json("PUT", `/api/offers/${offer.id}/steps/texts?language=sk`, { subline: "Ručne" });

  const rewritten = await run(offer.id, "texts", "sk", { field: "headline" });
  assert.equal(fake.control.calls.texts[1].field, "headline");
  assert.equal(rewritten.data.headline, `${TEXTS.sk.headline} (new)`);
  assert.equal(rewritten.data.subline, "Ručne", "the hand-edited field stays");

  // Touch the design: texts become stale and can be approved without regenerating.
  await approve(offer.id, "texts", "sk");
  await json("PUT", `/api/offers/${offer.id}`, { notes: "x" });
  await approve(offer.id, "design");
  assert.equal((await steps(offer.id)).find((s) => s.step === "texts")!.status, "stale");
  const again = await approve(offer.id, "texts", "sk");
  assert.equal(again.status, "approved");
});

test("a result that lands after something it depends on changed is kept as stale", async (t) => {
  const { offerFor, approve, run, json, settle, fake } = await startApp(t);
  const offer = await offerFor(["sk"]);
  await approve(offer.id, "object");
  await run(offer.id, "photos");
  await approve(offer.id, "photos");
  await approve(offer.id, "design");

  const release = fake.control.hold();
  await json("POST", `/api/offers/${offer.id}/steps/texts/generate?language=sk`, {}, 202);
  // While Claude writes, the step cannot be started again, edited or approved.
  await json("POST", `/api/offers/${offer.id}/steps/texts/generate?language=sk`, {}, 409);
  await json("PUT", `/api/offers/${offer.id}/steps/texts?language=sk`, { headline: "x" }, 409);
  // Meanwhile the facts change.
  await json("PUT", `/api/offers/${offer.id}`, { rooms: 4 });
  release();
  const landed = await settle(offer.id, "texts", "sk");
  assert.equal(landed.status, "stale");
  assert.deepEqual(landed.data, TEXTS.sk);
});

test("a failed generation shows its error and keeps the earlier result", async (t) => {
  const { offerFor, approve, run, fake } = await startApp(t);
  const offer = await offerFor(["sk"]);
  await approve(offer.id, "object");
  const first = await run(offer.id, "photos");
  fake.control.fail = new Error("overloaded");
  const failed = await run(offer.id, "photos");
  assert.equal(failed.status, "failed");
  assert.match(failed.error ?? "", /overloaded/);
  assert.deepEqual(failed.data, first.data);
});

test("a photo plan that breaks the pinned cover or uses a photo twice is refused", async (t) => {
  const { offerFor, approve, run, json, fake } = await startApp(t);
  const offer = await offerFor(["sk"]);
  await approve(offer.id, "object");

  const pinned = await run(offer.id, "photos", undefined, { prefs: { cover: 3, excluded: [] } });
  assert.equal(fake.control.calls.photos[0].prefs.cover, 3);
  // The fake answers with cover 3 but keeps photo 3 in a pair: used twice.
  assert.equal(pinned.status, "failed");
  assert.match(pinned.error ?? "", /twice/);

  const bad = await json<{ error: string }>("PUT", `/api/offers/${offer.id}/steps/photos`,
    { cover: 0, pairs: [[1, 0]], cta_photo: null, panorama: null, dropped: [], notes: [] }, 400);
  assert.match(bad.error, /twice/);
  const outOfRange = await json<{ error: string }>("PUT", `/api/offers/${offer.id}/steps/photos`,
    { cover: 9, pairs: [], cta_photo: null }, 400);
  assert.match(outOfRange.error, /has 6/);
  const ok = await json<StepView>("PUT", `/api/offers/${offer.id}/steps/photos`,
    { cover: 2, pairs: [[0, 1]], cta_photo: 3, dropped: [4, 5] });
  assert.equal(ok.status, "ready");
  assert.deepEqual(ok.warnings, [{ code: "photos_dropped", count: 2 }]);
});

test("rebuilding the slides replaces the pages of the same carousel instead of adding one", async (t) => {
  const { offerFor, approveAll, build, json, approve, q } = await startApp(t);
  const offer = await offerFor(["sk"]);
  await approveAll(offer.id, ["sk"]);
  const before = await json<{ id: string; design_id: string }[]>("GET", `/api/offers/${offer.id}/carousels`);

  await json("PUT", `/api/offers/${offer.id}/steps/texts${q("sk")}`, { headline: "Iný titulok" });
  await approve(offer.id, "texts", "sk");
  const rebuilt = await build(offer.id, "sk");
  const after = await json<{ id: string; design_id: string }[]>("GET", `/api/offers/${offer.id}/carousels`);
  assert.equal(after.length, 1);
  assert.equal(after[0].id, before[0].id);
  assert.equal(rebuilt.data.carousel_id, before[0].id);
  const design = await json<{ pages: { canvas_json: string }[] }>("GET", `/api/designs/${after[0].design_id}`);
  assert.equal(design.pages.length, 4);
  assert.ok(design.pages[0].canvas_json.includes("Iný titulok"));
});

test("per-language steps need a language the offer has; shared steps refuse one", async (t) => {
  const { offerFor, json } = await startApp(t);
  const offer = await offerFor(["sk"]);
  await json("POST", `/api/offers/${offer.id}/steps/texts/approve`, undefined, 400);
  await json("POST", `/api/offers/${offer.id}/steps/texts/approve?language=ru`, undefined, 404);
  await json("POST", `/api/offers/${offer.id}/steps/object/approve?language=sk`, undefined, 400);
  await json("GET", "/api/offers/missing/steps", undefined, 404);
});

test("without ANTHROPIC_API_KEY, generating answers 503 but approving and building still work", async (t) => {
  const { offerFor, approve, json } = await startApp(t, { steps: null });
  const offer = await offerFor(["sk"]);
  await approve(offer.id, "object");
  await json("POST", `/api/offers/${offer.id}/steps/photos/generate`, {}, 503);
  await json("PUT", `/api/offers/${offer.id}/steps/photos`, { cover: 0, pairs: [[1, 2]], cta_photo: 3 });
  await approve(offer.id, "photos");
});

test("an offer generated the old way is shown as approved steps, its caption following the carousel's status", async (t) => {
  const plan = {
    cover: 0, pairs: [[1, 2], [3, 4]] as [number, number][], cta_photo: 5, dropped: [],
    languages: [{ language: "sk" as Language, ...TEXTS.sk, caption: "Popis", hashtags: ["#byt"], alt_texts: ["a", "b", "c", "d"] }],
  };
  const generator: CarouselGenerator = { async generate() { return plan; } };
  const { offerFor, json, steps } = await startApp(t, { generator });
  const offer = await offerFor(["sk"]);
  const { generation } = await json<{ generation: { id: string } }>("POST", `/api/offers/${offer.id}/generate`, undefined, 202);
  const deadline = Date.now() + 10_000;
  while ((await json<{ status: string }>("GET", `/api/generations/${generation.id}`)).status !== "done") {
    if (Date.now() > deadline) assert.fail("the legacy generation did not finish");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  const all = await steps(offer.id);
  assert.deepEqual(all.map((s) => [s.step, s.status]), [
    ["object", "approved"], ["photos", "approved"], ["design", "approved"], ["texts", "approved"], ["slides", "approved"], ["caption", "ready"],
  ]);
  assert.equal(all[3].data.headline, TEXTS.sk.headline);
  assert.equal(all[5].data.caption, "Popis");
});

test("opening an older database adds the new columns in place", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "carousel-migrate-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "old.db");
  const old = new DatabaseSync(path);
  old.exec("CREATE TABLE offers (id TEXT PRIMARY KEY, title TEXT NOT NULL)");
  old.exec("INSERT INTO offers (id, title) VALUES ('o1', 'Old')");
  old.close();

  const db = await openDatabase(path);
  t.after(() => db.close());
  const row = await db.get<{ format: string; seamless: number; notes: string }>("SELECT format, seamless, notes FROM offers WHERE id = 'o1'");
  assert.deepEqual({ ...row }, { format: "4:5", seamless: 0, notes: "" });
  // A second open finds the columns there and adds nothing.
  const again = await openDatabase(path);
  await again.close();
});

test("db.atomic rolls back every statement when its callback throws", async () => {
  const db = await openDatabase(":memory:");
  await db.run("CREATE TABLE t (n INTEGER)");
  await assert.rejects(db.atomic((tx) => {
    tx.run("INSERT INTO t (n) VALUES (1)");
    throw new Error("stop");
  }));
  assert.equal((await db.get<{ c: number }>("SELECT count(*) AS c FROM t"))!.c, 0);
  await db.atomic((tx) => tx.run("INSERT INTO t (n) VALUES (2)"));
  assert.equal((await db.get<{ c: number }>("SELECT count(*) AS c FROM t"))!.c, 1);
  await db.close();
});

// ── Formats and seamless panoramas ────────────────────────────────────

type Page = { title: string; canvas_json: string };
type Canvas = { objects: Record<string, unknown>[] };
const objectsOf = (page: Page) => (JSON.parse(page.canvas_json) as Canvas).objects;
const field = (page: Page, name: string) => objectsOf(page).find((object) => object.fieldName === name);

test("a 3:4 offer on a built-in 4:5 theme is built with the theme's 3:4 variant: 1080×1440 pages with full-height photos", async (t) => {
  const { db, offerFor, readyForSlides, build, json } = await startApp(t);
  await seedThemes(db);
  const offer = await offerFor(["sk"], 6, { theme_design_id: ESTATE_ID, format: "3:4" });
  await readyForSlides(offer.id, "sk");

  const slides = await build(offer.id, "sk");
  assert.equal(slides.status, "ready", slides.error ?? "");
  assert.deepEqual(slides.data.slides, ["cover", "gallery", "gallery", "cta"]);
  const design = await json<{ width: number; height: number; pages: Page[] }>("GET", `/api/designs/${slides.data.design_id}`);
  assert.deepEqual([design.width, design.height], [1080, 1440]);
  const cover = field(design.pages[0], "cover_photo")!;
  assert.equal(Number(cover.height) * Number(cover.scaleY), 1440, "the cover photo fills the taller page");
  assert.ok(design.pages[0].canvas_json.includes(TEXTS.sk.headline));

  const variant = await json<{ width: number; height: number; name: string }>("GET", `/api/designs/${THEME_FAMILIES.estate["3:4"]}`);
  assert.deepEqual([variant.width, variant.height, variant.name], [1080, 1440, "Estate · 3:4"]);
});

test("building a 3:4 offer on a 4:5 theme of the user's own, which has no 3:4 variant, answers 400 saying so", async (t) => {
  const { offerFor, readyForSlides, json, q, step } = await startApp(t);
  const offer = await offerFor(["sk"], 6, { format: "3:4" });
  await readyForSlides(offer.id, "sk");
  const refused = await json<{ error: string }>("POST", `/api/offers/${offer.id}/steps/slides/generate${q("sk")}`, {}, 400);
  assert.match(refused.error, /1080×1350/);
  assert.match(refused.error, /3:4/);
  assert.equal((await step(offer.id, "slides", "sk")).status, "empty");
});

test("a seamless offer spreads its panorama over consecutive panorama pages at one scale, each moved left by a page width", async (t) => {
  const { db, offerFor, readyForSlides, build, json, run, approve, fake } = await startApp(t);
  await seedThemes(db);
  fake.control.photoPlan = { cover: 0, pairs: [[1, 2]], cta_photo: 5, panorama: { photo: 3, pages: 3 }, dropped: [], notes: [] };
  const offer = await offerFor(["sk"], 6, { theme_design_id: ESTATE_ID, format: "3:4", seamless: true });
  await readyForSlides(offer.id, "sk");

  const slides = await build(offer.id, "sk");
  assert.deepEqual(slides.data.slides, ["cover", "gallery", "panorama", "panorama", "panorama", "cta"]);
  const design = await json<{ pages: Page[] }>("GET", `/api/designs/${slides.data.design_id}`);
  const spread = design.pages.slice(2, 5).map((page) => field(page, "panorama_photo")!);
  assert.equal(spread.length, 3);
  for (const [index, image] of spread.entries()) {
    assert.equal(image.src, offer.photos[3], `panorama page ${index + 1} shows the planned photo`);
    assert.equal(image.left, 0 - index * 1080, `panorama page ${index + 1} is moved left by ${index} page widths`);
    for (const key of ["scaleX", "scaleY", "cropX", "cropY", "width", "height", "top"]) {
      assert.equal(image[key], spread[0][key], `${key} is the same on every panorama page`);
    }
    assert.ok(Math.abs(Number(image.width) * Number(image.scaleX) - 3 * 1080) < 1e-6, "the frame spans the three pages");
    assert.ok(Math.abs(Number(image.height) * Number(image.scaleY) - 1440) < 1e-6, "and the slot's full height");
  }
  // The seam band runs edge to edge on every panorama page.
  for (const page of design.pages.slice(2, 5)) {
    const band = objectsOf(page).find((object) => object.layerId === "seam-band")!;
    assert.deepEqual([band.left, band.width], [0, 1080]);
  }

  await approve(offer.id, "slides", "sk");
  await run(offer.id, "caption", "sk");
  assert.deepEqual(fake.control.calls.caption[0].slides, ["cover", "gallery", "panorama", "panorama", "panorama", "cta"]);
});

test("a seamless offer whose theme has no panorama page is built without one and warns that the panorama was left out", async (t) => {
  const { offerFor, readyForSlides, build, fake } = await startApp(t);
  fake.control.photoPlan = { cover: 0, pairs: [[1, 2]], cta_photo: 5, panorama: { photo: 3, pages: 2 }, dropped: [], notes: [] };
  const offer = await offerFor(["sk"], 6, { seamless: true });
  await readyForSlides(offer.id, "sk");

  const slides = await build(offer.id, "sk");
  assert.deepEqual(slides.data.slides, ["cover", "gallery", "cta"]);
  assert.deepEqual(slides.warnings.filter((warning) => warning.code === "panorama_ignored"), [{ code: "panorama_ignored", photo: 3 }]);
});

test("slides that would pass Instagram's 20 are refused with 400 and nothing is built", async (t) => {
  const { offerFor, createTheme, readyForSlides, json, q, step } = await startApp(t);
  // Cover, 17 extra pages, two gallery pages and the CTA: 21 slides.
  const extras = Array.from({ length: 17 }, (_, i) => ({ title: `Extra ${i + 1}`, canvas: { objects: [] } }));
  const theme = await createTheme([THEME_PAGES[0], ...extras, ...THEME_PAGES.slice(1)]);
  const offer = await offerFor(["sk"], 6, { theme_design_id: theme });
  await readyForSlides(offer.id, "sk");

  const refused = await json<{ error: string }>("POST", `/api/offers/${offer.id}/steps/slides/generate${q("sk")}`, {}, 400);
  assert.match(refused.error, /20/);
  assert.match(refused.error, /21/);
  assert.equal((await step(offer.id, "slides", "sk")).status, "empty");
  assert.deepEqual(await json("GET", `/api/offers/${offer.id}/carousels`), []);
});
