import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { unzipSync } from "fflate";
import sharp from "sharp";
import { createServerApp } from "../app";
import { openDatabase } from "../db";
import { RendererUnavailableError } from "../render";
import { createLocalStorage } from "../storage/local";
import { contentDisposition, slugify, toInstagramJpeg } from "./export";
import type { CarouselGenerator, Language, Plan, PlanTexts } from "./generator";

// Export of approved carousels: JPEG slides for Instagram, caption and alt texts in a ZIP.
// Route tests run the real pipeline (in-memory SQLite, local uploads in a temp dir,
// a fake generator) with a fake renderer that paints each page in its role's colour.

// ── Shapes ──────────────────────────────────────────────────────────────

interface Offer { id: string; title: string; photos: string[]; theme_design_id: string }
interface Generation { id: string; status: "queued" | "running" | "done" | "failed"; error: string | null }
interface Carousel { id: string; offer_id: string; generation_id: string; design_id: string; language: Language; caption: string; hashtags: string[]; status: "draft" | "approved" }
interface Design { id: string; pages: { id: string }[] }
type Rgb = [number, number, number];

// ── Fixtures ────────────────────────────────────────────────────────────

const PLACEHOLDER = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const PHOTO_SIZES = [[400, 300], [300, 400], [400, 300], [500, 200], [200, 500], [300, 450]] as const;

const photoSlot = (fieldName: string, left: number, width: number) =>
  ({ type: "Image", layerId: fieldName, fieldName, src: PLACEHOLDER, left, top: 0, width, height: 1350, scaleX: 1, scaleY: 1 });
const textSlot = (fieldName: string, top: number, fontSize: number, maxLines: number) =>
  ({ type: "Textbox", layerId: fieldName, fieldName, text: fieldName, left: 80, top, width: 420, fontSize, fontFamily: "Inter", maxLines });

/** Cover, Gallery and CTA pages: the default plan below builds cover, two gallery pages and CTA. Drawn 1350 high; see themePages. */
const THEME_PAGES = [
  { title: "Cover", canvas: { objects: [photoSlot("cover_photo", 0, 1080), textSlot("subline", 760, 26, 1), textSlot("headline", 820, 60, 3), textSlot("price", 1120, 40, 1)] } },
  { title: "Gallery", canvas: { objects: [photoSlot("left_photo", 0, 540), photoSlot("right_photo", 540, 540)] } },
  { title: "CTA", canvas: { objects: [photoSlot("cta_photo", 540, 540), textSlot("cta_title", 200, 48, 3), textSlot("cta_button", 900, 32, 1), textSlot("contact", 1080, 26, 2)] } },
];

/** The theme pages for a page height: the photo slots fill it. */
const themePages = (height: number) => THEME_PAGES.map((page) => ({
  ...page, canvas: { objects: page.canvas.objects.map((object) => (object.type === "Image" ? { ...object, height } : object)) },
}));

const OFFER = {
  kind: "sale",
  title: "3-izbový byt, Bratislava – Ružinov",
  location: "Bratislava – Ružinov",
  price: 250000,
  currency: "EUR",
  area_m2: 85,
  rooms: 3,
  floor: "4",
  features: ["balkón", "pivnica"],
  description: "Svetlý byt po kompletnej rekonštrukcii.",
  cta: "Dohodnite si obhliadku",
  contact: "+421 900 000 000",
};
/** slugify(OFFER.title): the start of every export file name. */
const SLUG = "3-izbovy-byt-bratislava-ruzinov";

const TEXTS: Partial<Record<Language, Omit<PlanTexts, "language" | "alt_texts">>> = {
  sk: { headline: "3-izbový byt s balkónom", subline: "Predaj · Bratislava · 85 m²", price: "€250 000", cta_title: "Dohodnite si obhliadku", cta_button: "Napíšte nám", caption: "Svetlý 3-izbový byt, 85 m², 4. poschodie.", hashtags: ["#byt", "#bratislava"] },
  ru: { headline: "Трёхкомнатная квартира", subline: "Продажа · Братислава · 85 м²", price: "€250 000", cta_title: "Запишитесь на просмотр", cta_button: "Написать нам", caption: "Светлая квартира 85 м² на 4 этаже.", hashtags: ["#квартира"] },
};

/** Cover photo 0, gallery pairs [1,2] and [3,4], CTA photo 5: four slides per language. */
function plan(languages: Language[]): Plan {
  return {
    cover: 0,
    pairs: [[1, 2], [3, 4]],
    cta_photo: 5,
    dropped: [],
    languages: languages.map((language) => ({
      language,
      ...TEXTS[language]!,
      alt_texts: [1, 2, 3, 4].map((slide) => `${language} slide ${slide}`),
    })),
  };
}

// The fake renderer paints a page in the colour of its role, so slide order shows in the JPEGs.
const ROLE_COLOURS: Record<"cover" | "gallery" | "cta", Rgb> = { cover: [200, 40, 40], gallery: [40, 170, 60], cta: [50, 60, 200] };
const roleOf = (html: string) => (html.includes('"cover_photo"') ? "cover" : html.includes('"cta_photo"') ? "cta" : "gallery");

async function solidPng(width: number, height: number, [r, g, b]: Rgb): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await sharp({ create: { width, height, channels: 4, background: { r, g, b, alpha: 1 } } }).png().toBuffer());
}

/** Mean RGB of the image or a region of it (sharp's stats() ignores extract, so the pixels are averaged here). */
async function meanColour(image: Uint8Array, region?: { left: number; top: number; width: number; height: number }): Promise<Rgb> {
  const pipeline = sharp(image).removeAlpha();
  if (region) pipeline.extract(region);
  const { data, info } = await pipeline.raw().toBuffer({ resolveWithObject: true });
  const sums = [0, 0, 0];
  for (let offset = 0; offset < data.length; offset += info.channels) {
    for (let channel = 0; channel < 3; channel++) sums[channel] += data[offset + channel];
  }
  const pixels = data.length / info.channels;
  return [sums[0] / pixels, sums[1] / pixels, sums[2] / pixels];
}

function assertColour(actual: Rgb, expected: Rgb, label: string, tolerance = 10) {
  assert.ok(actual.every((value, i) => Math.abs(value - expected[i]) <= tolerance),
    `${label}: expected about rgb(${expected.join(", ")}), got rgb(${actual.map(Math.round).join(", ")})`);
}

const utf8 = (bytes: Uint8Array) => new TextDecoder("utf-8", { fatal: true }).decode(bytes);
const withoutFinalNewline = (text: string) => text.replace(/\n$/, "");

// ── Harness ─────────────────────────────────────────────────────────────

let apps = 0;

async function startApp(t: TestContext, plans: Plan[]) {
  // Photos of a shade of grey unique to this app, so no two tests render byte-identical pages.
  const shade = 60 + (apps++ % 120);
  const root = await mkdtemp(join(tmpdir(), "carousel-export-"));
  const db = await openDatabase(":memory:");
  const storage = await createLocalStorage(join(root, "uploads"));
  const control = {
    output: (html: string, size: { width: number; height: number }) => solidPng(size.width, size.height, ROLE_COLOURS[roleOf(html)]),
  };
  const renderer = {
    async render(html: string, options: { width: number; height: number; selector: string }) {
      return control.output(html, options);
    },
    async close() {},
  };
  const generator: CarouselGenerator = {
    async generate() {
      const answer = plans.shift();
      if (!answer) throw new Error("The fake generator was called more often than the test expected.");
      return answer;
    },
  };
  t.after(async () => {
    await db.close();
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  });
  const app = await createServerApp({ db, storage, renderer, config: {}, generator });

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
  async function createTheme(height = 1350) {
    const pages = themePages(height);
    const created = await json<{ id: string }>("POST", "/api/designs",
      { name: "Export theme", width: 1080, height, canvas_json: JSON.stringify(pages[0].canvas) });
    const design = await json<Design>("GET", `/api/designs/${created.id}`);
    await json("PUT", `/api/pages/${design.pages[0].id}`, { title: pages[0].title });
    for (const page of pages.slice(1)) {
      await json("POST", `/api/designs/${created.id}/pages`, { title: page.title, canvas_json: JSON.stringify(page.canvas) });
    }
    await json("PUT", `/api/designs/${created.id}`, { is_template: true });
    return created.id;
  }
  async function createOffer(languages: Language[], format: "4:5" | "3:4" = "4:5") {
    const photos: string[] = [];
    for (const [width, height] of PHOTO_SIZES) {
      const form = new FormData();
      form.append("file", new File([await solidPng(width, height, [shade, shade, shade])], `photo-${width}x${height}.png`, { type: "image/png" }));
      photos.push((await json<{ url: string }>("POST", "/api/uploads", form)).url);
    }
    return json<Offer>("POST", "/api/offers",
      { ...OFFER, photos, languages, format, theme_design_id: await createTheme(format === "3:4" ? 1440 : 1350), brand_kit_id: null }, 201);
  }
  /** Runs one generation to the end and answers its carousels. */
  async function generate(offerId: string) {
    const { generation } = await json<{ generation: Generation }>("POST", `/api/offers/${offerId}/generate`, undefined, 202);
    const deadline = Date.now() + 10_000;
    for (;;) {
      const current = await json<Generation>("GET", `/api/generations/${generation.id}`);
      if (current.status === "done") break;
      assert.notEqual(current.status, "failed", current.error ?? "generation failed");
      if (Date.now() > deadline) assert.fail(`generation ${generation.id} is still ${current.status}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const carousels = await json<Carousel[]>("GET", `/api/offers/${offerId}/carousels`);
    return carousels.filter((carousel) => carousel.generation_id === generation.id);
  }
  /** The files of a ZIP answer by path, folders left out. */
  async function download(path: string) {
    const res = await call("GET", path);
    if (res.status !== 200) assert.fail(`GET ${path} answered ${res.status}: ${await res.text()}`);
    assert.match(res.headers.get("content-type") ?? "", /^application\/zip\b/);
    const entries = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const files = Object.fromEntries(Object.entries(entries).filter(([name]) => !name.endsWith("/")));
    return { disposition: res.headers.get("content-disposition") ?? "", files };
  }
  return { call, json, createOffer, generate, download, control };
}

const SLIDE_FILES = ["alt-texts.txt", "caption.txt", "slide-01.jpg", "slide-02.jpg", "slide-03.jpg", "slide-04.jpg"];

// ── Slides as JPEG ──────────────────────────────────────────────────────

test("a rendered PNG with transparency becomes a baseline sRGB JPEG of the same 1080×1350 size with 4:4:4 chroma, no EXIF and transparent areas on white", async () => {
  // Left half fully transparent (black underneath), right half opaque red.
  const raw = Buffer.alloc(1080 * 1350 * 4);
  for (let y = 0; y < 1350; y++) {
    for (let x = 540; x < 1080; x++) raw.set([220, 30, 30, 255], (y * 1080 + x) * 4);
  }
  const png = new Uint8Array(await sharp(raw, { raw: { width: 1080, height: 1350, channels: 4 } }).png().toBuffer());

  const jpeg = await toInstagramJpeg(png);

  assert.deepEqual([...jpeg.subarray(0, 3)], [0xff, 0xd8, 0xff], "starts with the JPEG SOI marker");
  const meta = await sharp(jpeg).metadata();
  assert.equal(meta.format, "jpeg");
  assert.deepEqual([meta.width, meta.height], [1080, 1350]);
  assert.equal(meta.space, "srgb");
  assert.equal(meta.channels, 3);
  assert.equal(meta.hasAlpha, false);
  assert.equal(meta.chromaSubsampling, "4:4:4");
  assert.equal(meta.isProgressive, false, "baseline, not progressive");
  assert.equal(meta.exif, undefined, "no EXIF");
  assertColour(await meanColour(jpeg, { left: 100, top: 600, width: 200, height: 100 }), [255, 255, 255], "transparent half");
  assertColour(await meanColour(jpeg, { left: 780, top: 600, width: 200, height: 100 }), [220, 30, 30], "opaque half");
});

test("a slide over the size limit is re-encoded at quality 90, then 85, and one still over the limit is refused with an error naming the limit", async () => {
  const png = await solidPng(1080, 1350, [200, 40, 40]);
  const OVER = 9_000_000; // above Instagram's 8 MB however it is counted
  const UNDER = 7_000_000;
  /** A fake encoder answering bytes filled with the quality, of the size given per quality. */
  const encoder = (sizes: Record<number, number>) => {
    const qualities: number[] = [];
    const encode = async (_png: Uint8Array, quality: number) => {
      qualities.push(quality);
      return new Uint8Array(sizes[quality] ?? OVER).fill(quality);
    };
    return { encode, qualities };
  };

  const fits = encoder({ 95: UNDER });
  const first = await toInstagramJpeg(png, { encode: fits.encode });
  assert.deepEqual(fits.qualities, [95]);
  assert.deepEqual([first.length, first[0]], [UNDER, 95]);

  const at90 = encoder({ 95: OVER, 90: UNDER });
  const second = await toInstagramJpeg(png, { encode: at90.encode });
  assert.deepEqual(at90.qualities, [95, 90]);
  assert.deepEqual([second.length, second[0]], [UNDER, 90]);

  const at85 = encoder({ 95: OVER, 90: OVER, 85: UNDER });
  const third = await toInstagramJpeg(png, { encode: at85.encode });
  assert.deepEqual(at85.qualities, [95, 90, 85]);
  assert.deepEqual([third.length, third[0]], [UNDER, 85]);

  const never = encoder({ 95: OVER, 90: OVER, 85: OVER });
  await assert.rejects(toInstagramJpeg(png, { encode: never.encode }), /8\s?MB/);
  assert.deepEqual(never.qualities, [95, 90, 85]);

  // The limit itself is allowed.
  const exact = encoder({ 95: 101, 90: 100 });
  const limited = await toInstagramJpeg(png, { encode: exact.encode, maxBytes: 100 });
  assert.deepEqual(exact.qualities, [95, 90]);
  assert.deepEqual([limited.length, limited[0]], [100, 90]);
});

// ── File names ──────────────────────────────────────────────────────────

test("offer titles in Russian, Slovak and Polish become ASCII file names, and a title with nothing usable becomes carousel", () => {
  assert.equal(slugify("Трёхкомнатная квартира у Дуная"), "trekhkomnatnaya-kvartira-u-dunaya");
  assert.equal(slugify("Byt ľščťžô"), "byt-lsctzo");
  assert.equal(slugify("Mieszkanie łąęśżź"), "mieszkanie-laeszz");
  assert.equal(slugify("  3-izbový byt, Bratislava – Ružinov!  "), SLUG);
  assert.equal(slugify(""), "carousel");
  assert.equal(slugify("!!!"), "carousel");
});

test("Content-Disposition carries an ASCII filename and the exact UTF-8 name percent-encoded per RFC 5987", () => {
  assert.equal(contentDisposition(`${SLUG}-sk.zip`), `attachment; filename="${SLUG}-sk.zip"; filename*=UTF-8''${SLUG}-sk.zip`);

  const header = /^attachment; filename="([^"\\]*)"; filename\*=UTF-8''((?:[A-Za-z0-9!#$&+\-.^_`|~]|%[0-9A-Fa-f]{2})+)$/;
  for (const name of ["Квартира у Дуная.zip", `Byt "nový" (2) it's.zip`]) {
    const value = contentDisposition(name);
    const match = header.exec(value);
    assert.ok(match, `${name} → ${value}`);
    assert.match(match[1], /^[\x20-\x7e]+\.zip$/, `${name}: the ASCII fallback is printable and keeps the extension`);
    assert.equal(decodeURIComponent(match[2]), name, `${name}: filename* decodes to the exact name`);
  }
});

// ── Routes ──────────────────────────────────────────────────────────────

test("an approved carousel downloads as a ZIP of its slides as 1080×1350 JPEGs in page order with its current caption and alt texts", async (t) => {
  const { json, createOffer, generate, download } = await startApp(t, [plan(["sk"])]);
  const offer = await createOffer(["sk"]);
  const [carousel] = await generate(offer.id);
  const caption = "Nová cena: 245 000 €.\nObhliadky každý deň.";
  await json("PUT", `/api/carousels/${carousel.id}`, { caption, hashtags: ["#novinka", "#ružinov"], status: "approved" });

  const { disposition, files } = await download(`/api/carousels/${carousel.id}/export`);

  assert.match(disposition, new RegExp(`^attachment; filename="${SLUG}-sk\\.zip"`));
  assert.deepEqual(Object.keys(files).sort(), SLIDE_FILES);
  const roles = ["cover", "gallery", "gallery", "cta"] as const;
  for (const [index, role] of roles.entries()) {
    const name = `slide-0${index + 1}.jpg`;
    const jpeg = files[name];
    assert.deepEqual([...jpeg.subarray(0, 2)], [0xff, 0xd8], `${name} is a JPEG`);
    const meta = await sharp(jpeg).metadata();
    assert.equal(meta.format, "jpeg", name);
    assert.deepEqual([meta.width, meta.height], [1080, 1350], `${name} size`);
    assert.equal(meta.chromaSubsampling, "4:4:4", `${name} chroma`);
    assertColour(await meanColour(jpeg), ROLE_COLOURS[role], `${name} shows the ${role} page`);
  }
  const captionText = utf8(files["caption.txt"]);
  assert.ok(!captionText.includes("\r"), "caption.txt uses LF line ends");
  assert.equal(withoutFinalNewline(captionText), `${caption}\n\n#novinka #ružinov`);
  assert.equal(withoutFinalNewline(utf8(files["alt-texts.txt"])), "01: sk slide 1\n02: sk slide 2\n03: sk slide 3\n04: sk slide 4");
});

test("a 3:4 offer is built on a 1080×1440 theme and exports its slides as 1080×1440 JPEGs", async (t) => {
  const { json, createOffer, generate, download } = await startApp(t, [plan(["sk"])]);
  const offer = await createOffer(["sk"], "3:4");
  const [carousel] = await generate(offer.id);
  const design = await json<{ width: number; height: number }>("GET", `/api/designs/${carousel.design_id}`);
  assert.deepEqual([design.width, design.height], [1080, 1440]);
  await json("PUT", `/api/carousels/${carousel.id}`, { status: "approved" });

  const { files } = await download(`/api/carousels/${carousel.id}/export`);
  assert.deepEqual(Object.keys(files).sort(), SLIDE_FILES);
  for (const name of SLIDE_FILES.filter((file) => file.endsWith(".jpg"))) {
    const meta = await sharp(files[name]).metadata();
    assert.deepEqual([meta.width, meta.height], [1080, 1440], `${name} size`);
  }
});

test("a carousel edited past Instagram's 20 slides is refused with 422 naming the limit, before anything is rendered", async (t) => {
  const { json, createOffer, generate, control } = await startApp(t, [plan(["sk"])]);
  const offer = await createOffer(["sk"]);
  const [carousel] = await generate(offer.id);
  const designId = carousel.design_id;
  for (let page = 4; page < 21; page++) {
    await json("POST", `/api/designs/${designId}/pages`, { title: `Extra ${page}`, canvas_json: JSON.stringify({ objects: [] }) });
  }
  await json("PUT", `/api/carousels/${carousel.id}`, { status: "approved" });
  let rendered = 0;
  const paint = control.output;
  control.output = (html, size) => {
    rendered++;
    return paint(html, size);
  };
  const refused = await json<{ error: string }>("GET", `/api/carousels/${carousel.id}/export`, undefined, 422);
  assert.match(refused.error, /21/);
  assert.match(refused.error, /20/);
  assert.equal(rendered, 0);
});

test("exporting a draft carousel answers 409, an unknown carousel 404, and with the renderer down 503 with no ZIP", async (t) => {
  const { call, json, createOffer, generate, control } = await startApp(t, [plan(["sk"])]);
  const offer = await createOffer(["sk"]);
  const [carousel] = await generate(offer.id);

  const draft = await json<{ error: string }>("GET", `/api/carousels/${carousel.id}/export`, undefined, 409);
  assert.ok(typeof draft.error === "string" && draft.error.length > 0, "the 409 says why");

  await json("GET", "/api/carousels/no-such-carousel/export", undefined, 404);

  await json("PUT", `/api/carousels/${carousel.id}`, { status: "approved" });
  control.output = async () => { throw new RendererUnavailableError("Chromium is not installed"); };
  const res = await call("GET", `/api/carousels/${carousel.id}/export`);
  const text = await res.text();
  assert.equal(res.status, 503, text);
  assert.match(res.headers.get("content-type") ?? "", /^application\/json/, "an error, not a partial ZIP");
  assert.equal(res.headers.get("content-disposition"), null);
  const body = JSON.parse(text) as { error: unknown };
  assert.ok(typeof body.error === "string" && body.error.length > 0, "the 503 says why");
});

test("the offer ZIP holds only its approved languages, each in its own folder, and with none approved the offer export answers 409", async (t) => {
  const { json, createOffer, generate, download } = await startApp(t, [plan(["sk", "ru"])]);
  const offer = await createOffer(["sk", "ru"]);
  const carousels = await generate(offer.id);
  const sk = carousels.find((carousel) => carousel.language === "sk")!;
  assert.ok(carousels.some((carousel) => carousel.language === "ru" && carousel.status === "draft"));
  await json("PUT", `/api/carousels/${sk.id}`, { status: "approved" });

  const { disposition, files } = await download(`/api/offers/${offer.id}/export`);

  assert.match(disposition, new RegExp(`^attachment; filename="${SLUG}-carousels\\.zip"`));
  assert.deepEqual(Object.keys(files).sort(), SLIDE_FILES.map((name) => `sk/${name}`));
  assert.equal(withoutFinalNewline(utf8(files["sk/caption.txt"])), `${TEXTS.sk!.caption}\n\n${TEXTS.sk!.hashtags.join(" ")}`);
  const cover = await sharp(files["sk/slide-01.jpg"]).metadata();
  assert.deepEqual([cover.format, cover.width, cover.height], ["jpeg", 1080, 1350]);

  await json("PUT", `/api/carousels/${sk.id}`, { status: "draft" });
  const none = await json<{ error: string }>("GET", `/api/offers/${offer.id}/export`, undefined, 409);
  assert.ok(typeof none.error === "string" && none.error.length > 0, "the 409 says why");

  await json("GET", "/api/offers/no-such-offer/export", undefined, 404);
});

test("when an older and a newer generation both have an approved Slovak carousel, the offer ZIP holds only the newer one", async (t) => {
  const { json, createOffer, generate, download } = await startApp(t, [plan(["sk"]), plan(["sk"])]);
  const offer = await createOffer(["sk"]);
  const [older] = await generate(offer.id);
  await json("PUT", `/api/carousels/${older.id}`, { caption: "Staršia verzia.", status: "approved" });
  const [newer] = await generate(offer.id);
  await json("PUT", `/api/carousels/${newer.id}`, { caption: "Novšia verzia.", status: "approved" });

  const { files } = await download(`/api/offers/${offer.id}/export`);

  assert.deepEqual(Object.keys(files).sort(), SLIDE_FILES.map((name) => `sk/${name}`));
  assert.match(utf8(files["sk/caption.txt"]), /^Novšia verzia\.\n\n/);
});
