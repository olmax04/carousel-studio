import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { unzipSync } from "fflate";
import sharp from "sharp";
import { createServerApp, type ServerDeps } from "./app";
import { VIDORO_THEME_ID } from "../shared/carousel-theme-ids";
import { seedThemes } from "./carousel/themes";
import { openDatabase } from "./db";
import { createLocalStorage } from "./storage/local";
import { VidoroUnavailableError, type VidoroClient, type VidoroOffer } from "./vidoro/client";

// Importing VIDORO CRM objects as offers, through the routes: in-memory SQLite,
// a local uploads folder in a temp dir and a fake VidoroClient standing in for
// api.vidoro.net. The fake answers photos with real (tiny) JPEGs, a different
// one per URL, so a test can tell which VIDORO photo an upload came from.

// ── Response shapes the routes answer with ──────────────────────────────

type Language = "sk" | "ru" | "pl" | "en";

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

interface Summary {
  id: string;
  title: string;
  location: string;
  deal: "sale" | "rent";
  property_type: string | null;
  price: number | null;
  currency: string;
  beds: number | null;
  area_m2: number | null;
  photo: string | null;
  photo_count: number;
  imported_offer_id: string | null;
}

interface Objects { items: Summary[]; total: number }
interface Imported { offer: Offer; created: boolean; photos_failed: number }
interface Theme { id: string; name: string }

const ALL_LANGUAGES: Language[] = ["sk", "ru", "pl", "en"];
const SUMMARY_KEYS = ["id", "title", "location", "deal", "property_type", "price", "currency", "beds", "area_m2", "photo", "photo_count", "imported_offer_id"] as const;
const OFFER_KEYS = ["id", "kind", "title", "location", "price", "currency", "area_m2", "rooms", "floor", "features", "description", "cta", "contact", "photos",
  "languages", "theme_design_id", "brand_kit_id", "created_at", "updated_at"] as const;

const pick = <T extends object>(value: T, keys: readonly string[]) =>
  Object.fromEntries(keys.map((key) => [key, (value as Record<string, unknown>)[key]]));

// ── VIDORO fixtures ─────────────────────────────────────────────────────

/** An offer as GET https://api.vidoro.net/api/v1/offers lists it (raw JSON). */
type RawOffer = Record<string, unknown> & { offerId: string };

const ORGANIZATION = "6f1c2a7e-3b0d-4c55-9a8e-1d2f3a4b5c6d";

function photoUrls(offerId: string, count: number, version = "v1") {
  return Array.from({ length: count }, (_, index) => `https://cyprus357.com/media/${offerId}/${version}/${index + 1}.jpg`);
}

function rawOffer(offerId: string, fields: Record<string, unknown> = {}): RawOffer {
  return {
    offerId,
    title: `Apartment ${offerId}`,
    location: "Limassol",
    type: "sale-ready",
    kind: "apartment",
    priceAmount: 250000,
    priceCurrency: "EUR",
    beds: 2,
    baths: 1,
    area: "95 m²",
    areaM2: 95,
    plotM2: null,
    features: ["Balcony"],
    photos: photoUrls(offerId, 3),
    exteriorPhotos: [],
    interiorPhotos: [],
    description: "Close to the sea.",
    broker: null,
    organizationId: ORGANIZATION,
    createdAt: "2026-11-02T09:00:00.000Z",
    updatedAt: "2026-12-01T09:00:00.000Z",
    ...fields,
  };
}

const LKV = rawOffer("LKV", {
  title: "Sea-view villa in Pernera",
  location: "Pernera, Famagusta",
  type: "sale-ready",
  kind: "villa",
  priceAmount: 485000,
  priceCurrency: "EUR",
  beds: 3,
  areaM2: 180,
  features: ["Private pool", "Sea view"],
  description: "Three-bedroom villa 200 m from the beach.",
  photos: photoUrls("LKV", 25),
});

const HAL = rawOffer("HAL-014", {
  title: "Halcyon apartment",
  location: "Limassol, Germasogeia",
  type: "resale-ready",
  kind: "apartment",
  priceAmount: 0,
  priceCurrency: "EUR",
  beds: 2,
  areaM2: null,
  photos: photoUrls("HAL-014", 4),
});

const GRD = rawOffer("GRD-7", {
  title: "Garden house",
  location: "Paphos",
  type: "sale-offplan",
  kind: "Detached Villa",
  priceAmount: 320000,
  priceCurrency: "GBP",
  beds: 4,
  areaM2: 210,
  photos: [],
});

/** A VidoroClient over the given offers; photo downloads are recorded and can fail or be held. */
function fakeVidoro(...offers: RawOffer[]) {
  const byId = new Map(offers.map((offer) => [offer.offerId, { ...offer }]));
  const jpegs = new Map<string, Promise<Buffer>>();
  const fake = {
    /** Every URL fetchPhoto was asked for, in call order. */
    photoCalls: [] as string[],
    /** How often the offers were looked up (listOffers or getOffer). */
    lookups: 0,
    /** Photo URLs that answer with an error. */
    failing: new Set<string>(),
    /** Every call throws VidoroUnavailableError, as when api.vidoro.net is down. */
    unavailable: false,
    /** Awaited before each photo answer, so a test can hold downloads. */
    beforePhoto: (async () => {}) as (url: string) => Promise<void>,
    /** Changes an offer in VIDORO. */
    update(offerId: string, fields: Record<string, unknown>) {
      byId.set(offerId, { ...byId.get(offerId)!, ...fields });
    },
    /** The bytes the fake answers for a photo URL: a JPEG whose width is unique to the URL. */
    jpeg(url: string) {
      let jpeg = jpegs.get(url);
      if (!jpeg) {
        jpeg = sharp({ create: { width: 8 + jpegs.size, height: 6, channels: 3, background: "#7a8b9c" } }).jpeg().toBuffer();
        jpegs.set(url, jpeg);
      }
      return jpeg;
    },
  };
  const client: VidoroClient = {
    async listOffers() {
      fake.lookups += 1;
      if (fake.unavailable) throw new VidoroUnavailableError("VIDORO answered HTTP 503.");
      return [...byId.values()].map((offer) => ({ ...offer })) as unknown as VidoroOffer[];
    },
    async getOffer(id) {
      fake.lookups += 1;
      if (fake.unavailable) throw new VidoroUnavailableError("VIDORO answered HTTP 503.");
      const offer = byId.get(id);
      return offer ? ({ ...offer } as unknown as VidoroOffer) : null;
    },
    async fetchPhoto(url) {
      fake.photoCalls.push(url);
      await fake.beforePhoto(url);
      if (fake.failing.has(url)) throw new Error(`${url} answered HTTP 404.`);
      return { data: new Uint8Array(await fake.jpeg(url)), contentType: "image/jpeg" };
    },
  };
  return Object.assign(fake, { client });
}

// ── Harness ─────────────────────────────────────────────────────────────

async function startApp(t: TestContext, vidoro?: VidoroClient, {
  seed = true,
  generator,
  renderer = {
    async render(): Promise<Uint8Array> { throw new Error("This test does not render."); },
    async close() {},
  },
}: { seed?: boolean; generator?: ServerDeps["generator"]; renderer?: ServerDeps["renderer"] } = {}) {
  const root = await mkdtemp(join(tmpdir(), "carousel-vidoro-"));
  const db = await openDatabase(":memory:");
  const storage = await createLocalStorage(join(root, "uploads"));
  t.after(async () => {
    await db.close();
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  });
  if (seed) await seedThemes(db);
  // No vidoro client = no VIDORO_API_URL configured.
  const deps = { db, storage, renderer, config: {}, vidoro, generator };
  const app = await createServerApp(deps);

  async function call(method: string, path: string, body?: unknown) {
    const init: RequestInit = { method };
    if (body !== undefined) {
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
  const objects = (query?: string) =>
    json<Objects>("GET", query === undefined ? "/api/vidoro/objects" : `/api/vidoro/objects?query=${encodeURIComponent(query)}`);
  const importPath = (id: string) => `/api/vidoro/objects/${encodeURIComponent(id)}/import`;
  const importObject = (id: string, status: number, body?: unknown) => json<Imported>("POST", importPath(id), body, status);

  /** A user template design with a cover page, i.e. a theme. */
  async function createTheme(name: string) {
    const created = await json<{ id: string }>("POST", "/api/designs", { name, width: 1080, height: 1350 });
    const design = await json<{ pages: { id: string }[] }>("GET", `/api/designs/${created.id}`);
    await json("PUT", `/api/pages/${design.pages[0].id}`, { title: "Cover" });
    await json("PUT", `/api/designs/${created.id}`, { is_template: true });
    return created.id;
  }

  /** Each offer photo is an upload served as image/jpeg with the bytes VIDORO answered for the matching source URL. */
  async function assertPhotosFrom(offer: Offer, sources: string[], jpeg: (url: string) => Promise<Buffer>) {
    assert.equal(offer.photos.length, sources.length, `${offer.photos.length} photos, expected ${sources.length}`);
    for (const [index, url] of offer.photos.entries()) {
      assert.match(url, /^\/api\/uploads\/[A-Za-z0-9._-]+$/, `photo ${index + 1} is an upload URL`);
      const res = await call("GET", url);
      assert.equal(res.status, 200, `photo ${index + 1} (${url}) exists in storage`);
      assert.equal(res.headers.get("content-type"), "image/jpeg", `photo ${index + 1} keeps VIDORO's content type`);
      const bytes = Buffer.from(await res.arrayBuffer());
      assert.ok(bytes.equals(await jpeg(sources[index])), `photo ${index + 1} is ${sources[index]}`);
    }
  }

  return { app, db, call, json, objects, importPath, importObject, createTheme, assertPhotosFrom };
}

test("a VIDORO listing can be imported, generated, approved and exported as an Instagram ZIP", async (t) => {
  const fixture = rawOffer("E2E", { photos: photoUrls("E2E", 4) });
  const { client } = fakeVidoro(fixture);
  const { objects, importObject, json, call } = await startApp(t, client, {
    generator: {
      async generate(input) {
        assert.equal(input.offer.title, fixture.title);
        assert.equal(input.offer.price, fixture.priceAmount);
        assert.deepEqual(input.languages, ["en"]);
        assert.deepEqual(input.photos.map(({ index }) => index), [0, 1, 2, 3]);
        assert.equal(input.galleryPairs, 1);
        return {
          cover: 0, pairs: [[1, 2]], cta_photo: 3, dropped: [],
          languages: [{
            language: "en", headline: "Apartment in Limassol", subline: "Limassol · 95 m²",
            price: "€250,000", cta_title: "Book a viewing", cta_button: "Contact us",
            caption: "Close to the sea.", hashtags: ["#limassol"],
            alt_texts: ["Apartment exterior", "Apartment interior", "Book a viewing"],
          }],
        };
      },
    },
    renderer: {
      async render(html, { width, height }) {
        assert.match(html, /data:image\/jpeg;base64,/);
        return new Uint8Array(await sharp({ create: { width, height, channels: 3, background: "#7a8b9c" } }).png().toBuffer());
      },
      async close() {},
    },
  });
  const result = await objects("E2E");
  assert.deepEqual(result.items.map(({ id }) => id), ["E2E"]);
  const { offer, photos_failed } = await importObject(result.items[0].id, 201, { languages: ["en"] });
  assert.equal(photos_failed, 0);
  assert.equal(offer.theme_design_id, VIDORO_THEME_ID);
  const { generation } = await json<{ generation: { id: string } }>("POST", `/api/offers/${offer.id}/generate`, undefined, 202);
  const deadline = Date.now() + 10_000;
  for (;;) {
    const current = await json<{ status: string; error: string | null }>("GET", `/api/generations/${generation.id}`);
    if (current.status === "done") break;
    assert.notEqual(current.status, "failed", current.error ?? "generation failed");
    assert.ok(Date.now() < deadline, `Generation is still ${current.status}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const carousels = await json<{ id: string; status: string; language: string }[]>("GET", `/api/offers/${offer.id}/carousels`);
  assert.equal(carousels.length, 1);
  const [carousel] = carousels;
  assert.equal(carousel.status, "draft");
  assert.equal(carousel.language, "en");
  const path = `/api/carousels/${carousel.id}/export`;
  assert.equal((await call("GET", path)).status, 409);
  await json("PUT", `/api/carousels/${carousel.id}`, { status: "approved" });
  const response = await call("GET", path);
  if (response.status !== 200) assert.fail(`GET ${path}: ${response.status} ${await response.text()}`);
  assert.equal(response.headers.get("content-type"), "application/zip");
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
  assert.deepEqual(Object.keys(files).sort(), ["alt-texts.txt", "caption.txt", "slide-01.jpg", "slide-02.jpg", "slide-03.jpg"]);
  for (const [name, bytes] of Object.entries(files).filter(([name]) => name.endsWith(".jpg"))) {
    const { width, height, format } = await sharp(bytes).metadata();
    assert.deepEqual([width, height, format], [1080, 1350, "jpeg"], name);
  }
  assert.equal(new TextDecoder().decode(files["caption.txt"]).trim(), "Close to the sea.\n\n#limassol");
  assert.equal(new TextDecoder().decode(files["alt-texts.txt"]).trim(), "01: Apartment exterior\n02: Apartment interior\n03: Book a viewing");
});

// ── Not configured ──────────────────────────────────────────────────────

test("without VIDORO_API_URL, listing VIDORO objects answers 503 with an error that names VIDORO_API_URL", async (t) => {
  const { json } = await startApp(t);
  const refused = await json<{ error: string }>("GET", "/api/vidoro/objects", undefined, 503);
  assert.match(refused.error, /VIDORO_API_URL/);
});

test("without VIDORO_API_URL, importing a VIDORO object answers 503 and creates no offer", async (t) => {
  const { json } = await startApp(t);
  const refused = await json<{ error: string }>("POST", "/api/vidoro/objects/LKV/import", undefined, 503);
  assert.match(refused.error, /VIDORO_API_URL/);
  assert.deepEqual(await json("GET", "/api/offers"), []);
});

// ── Listing ─────────────────────────────────────────────────────────────

test("listing without a query returns every VIDORO object as a summary in VIDORO order, with an unknown price as null and no import yet", async (t) => {
  const { client } = fakeVidoro(LKV, HAL, GRD);
  const { objects } = await startApp(t, client);

  const listed = await objects();

  assert.equal(listed.total, 3);
  assert.deepEqual(listed.items.map((item) => pick(item, SUMMARY_KEYS)), [
    {
      id: "LKV", title: "Sea-view villa in Pernera", location: "Pernera, Famagusta", deal: "sale", property_type: "villa",
      price: 485000, currency: "EUR", beds: 3, area_m2: 180, photo: photoUrls("LKV", 1)[0], photo_count: 25, imported_offer_id: null,
    },
    {
      id: "HAL-014", title: "Halcyon apartment", location: "Limassol, Germasogeia", deal: "sale", property_type: "apartment",
      price: null, currency: "EUR", beds: 2, area_m2: null, photo: photoUrls("HAL-014", 1)[0], photo_count: 4, imported_offer_id: null,
    },
    {
      id: "GRD-7", title: "Garden house", location: "Paphos", deal: "sale", property_type: "Detached Villa",
      price: 320000, currency: "GBP", beds: 4, area_m2: 210, photo: null, photo_count: 0, imported_offer_id: null,
    },
  ]);
});

test("a query matches the VIDORO id, title, location and property type case-insensitively after trimming, and total counts the matches", async (t) => {
  const { client } = fakeVidoro(LKV, HAL, GRD);
  const { objects } = await startApp(t, client);
  const ids = async (query: string) => {
    const found = await objects(query);
    assert.equal(found.total, found.items.length, `total for ${JSON.stringify(query)}`);
    return found.items.map((item) => item.id);
  };

  assert.deepEqual(await ids("pern"), ["LKV"], "location «Pernera»");
  assert.deepEqual(await ids("  PERN  "), ["LKV"], "trimmed, any case");
  assert.deepEqual(await ids("hal-014"), ["HAL-014"], "VIDORO id");
  assert.deepEqual(await ids("GARDEN"), ["GRD-7"], "title");
  assert.deepEqual(await ids("detached"), ["GRD-7"], "property type");
  assert.deepEqual(await ids("villa"), ["LKV", "GRD-7"], "several matches keep VIDORO order");
  assert.deepEqual(await ids("nowhere-to-be-found"), []);
});

test("more than 60 matching objects answer the first 60 in VIDORO order with total counting all matches", async (t) => {
  const many = Array.from({ length: 75 }, (_, index) => rawOffer(`OBJ-${String(index + 1).padStart(3, "0")}`, { photos: photoUrls(`OBJ-${index + 1}`, 1) }));
  const { client } = fakeVidoro(...many);
  const { objects } = await startApp(t, client);

  for (const query of [undefined, "obj"]) {
    const listed = await objects(query);
    assert.equal(listed.total, 75, `total for ${JSON.stringify(query)}`);
    assert.equal(listed.items.length, 60, `items for ${JSON.stringify(query)}`);
    assert.deepEqual(listed.items.map((item) => item.id), many.slice(0, 60).map((offer) => offer.offerId));
  }
});

test("when VIDORO is unavailable, listing answers 502 with an error", async (t) => {
  const vidoro = fakeVidoro(LKV);
  vidoro.unavailable = true;
  const { json } = await startApp(t, vidoro.client);

  const failed = await json<{ error: string }>("GET", "/api/vidoro/objects", undefined, 502);
  assert.equal(typeof failed.error, "string");
  assert.ok(failed.error.length > 0, "the error says something");
  assert.doesNotMatch(failed.error, /\n\s+at /, "no stack trace");
});

// ── Importing a new object ──────────────────────────────────────────────

test("importing an id VIDORO does not know answers 404 and creates no offer", async (t) => {
  const vidoro = fakeVidoro(LKV);
  const { json, importPath } = await startApp(t, vidoro.client);

  const missing = await json<{ error: string }>("POST", importPath("NOPE-404"), undefined, 404);
  assert.equal(typeof missing.error, "string");
  assert.ok(vidoro.lookups > 0, "VIDORO was asked for the object");
  assert.deepEqual(await json("GET", "/api/offers"), []);
});

test("when VIDORO is unavailable, importing answers 502 and creates no offer", async (t) => {
  const vidoro = fakeVidoro(LKV);
  vidoro.unavailable = true;
  const { json } = await startApp(t, vidoro.client);

  const failed = await json<{ error: string }>("POST", "/api/vidoro/objects/LKV/import", undefined, 502);
  assert.equal(typeof failed.error, "string");
  assert.deepEqual(await json("GET", "/api/offers"), []);
});

test("importing a VIDORO object with 25 photos creates an offer with its mapped fields, its first 20 photos as uploads in VIDORO order, all four languages and the VIDORO Night theme", async (t) => {
  const vidoro = fakeVidoro(LKV, HAL);
  const { json, createTheme, importObject, assertPhotosFrom } = await startApp(t, vidoro.client);
  // A newer theme lists first; the import still prefers the built-in VIDORO Night theme.
  const agency = await createTheme("Agency look");
  assert.equal((await json<Theme[]>("GET", "/api/themes"))[0].id, agency);

  const imported = await importObject("LKV", 201);

  assert.equal(imported.created, true);
  assert.equal(imported.photos_failed, 0);
  const { offer } = imported;
  assert.equal(typeof offer.id, "string");
  assert.deepEqual(pick(offer, ["kind", "title", "location", "price", "currency", "area_m2", "rooms", "floor", "features", "description", "cta", "contact",
    "languages", "theme_design_id", "brand_kit_id"]), {
    kind: "sale",
    title: "Sea-view villa in Pernera",
    location: "Pernera, Famagusta",
    price: 485000,
    currency: "EUR",
    area_m2: 180,
    rooms: 3,
    floor: null,
    features: ["Private pool", "Sea view"],
    description: "Three-bedroom villa 200 m from the beach.",
    cta: "",
    contact: "",
    languages: ALL_LANGUAGES,
    theme_design_id: VIDORO_THEME_ID,
    brand_kit_id: null,
  });

  const first20 = photoUrls("LKV", 20);
  await assertPhotosFrom(offer, first20, vidoro.jpeg);
  assert.deepEqual([...vidoro.photoCalls].sort(), [...first20].sort(), "only the first 20 photos are downloaded, each once");

  const fetched = await json<Offer>("GET", `/api/offers/${offer.id}`);
  assert.deepEqual(pick(fetched, OFFER_KEYS), pick(offer, OFFER_KEYS), "the answer is the stored offer");
  const listed = (await json<Offer[]>("GET", "/api/offers")).map((entry) => entry.id);
  assert.deepEqual(listed, [offer.id]);
});

test("a photo that fails to download is skipped and counted, the other photos keep VIDORO order", async (t) => {
  const sources = photoUrls("LKV", 5);
  const vidoro = fakeVidoro({ ...LKV, photos: sources });
  vidoro.failing.add(sources[2]);
  const { importObject, assertPhotosFrom } = await startApp(t, vidoro.client);

  const imported = await importObject("LKV", 201);

  assert.equal(imported.created, true);
  assert.equal(imported.photos_failed, 1);
  await assertPhotosFrom(imported.offer, [sources[0], sources[1], sources[3], sources[4]], vidoro.jpeg);
});

test("when every photo fails to download, the offer is still created without photos and the failures are counted", async (t) => {
  const sources = photoUrls("LKV", 3);
  const vidoro = fakeVidoro({ ...LKV, photos: sources });
  for (const url of sources) vidoro.failing.add(url);
  const { json, importObject } = await startApp(t, vidoro.client);

  const imported = await importObject("LKV", 201);

  assert.equal(imported.created, true);
  assert.equal(imported.photos_failed, 3);
  assert.deepEqual(imported.offer.photos, []);
  assert.deepEqual((await json<Offer>("GET", `/api/offers/${imported.offer.id}`)).photos, []);
});

test("an import naming a design that is not a template, or a language outside sk, ru, pl, en, is refused with 400 and creates no offer", async (t) => {
  const { client } = fakeVidoro(LKV);
  const { json, importPath } = await startApp(t, client);
  const plain = await json<{ id: string }>("POST", "/api/designs", { name: "Not a template", width: 1080, height: 1350 });

  const cases: [string, Record<string, unknown>][] = [
    ["theme_design_id", { theme_design_id: plain.id }],
    ["theme_design_id", { theme_design_id: "no-such-design" }],
    ["languages", { languages: ["de"] }],
  ];
  for (const [field, body] of cases) {
    const refused = await json<{ error: string }>("POST", importPath("LKV"), body, 400);
    assert.match(refused.error, new RegExp(field), `the 400 for ${JSON.stringify(body)} names ${field}`);
  }
  assert.deepEqual(await json("GET", "/api/offers"), []);
});

test("with no theme at all and none given, an import is refused with 400 that names the theme", async (t) => {
  const { client } = fakeVidoro(LKV);
  const { json, importPath } = await startApp(t, client, { seed: false });
  assert.deepEqual(await json("GET", "/api/themes"), []);

  const refused = await json<{ error: string }>("POST", importPath("LKV"), undefined, 400);
  assert.match(refused.error, /theme/i);
  assert.deepEqual(await json("GET", "/api/offers"), []);
});

test("without a theme named Estate, an import takes the first theme from the theme list", async (t) => {
  const { client } = fakeVidoro(LKV);
  const { json, createTheme, importObject } = await startApp(t, client, { seed: false });
  await createTheme("Agency look");
  await createTheme("Minimal");
  const [first] = await json<Theme[]>("GET", "/api/themes");

  const imported = await importObject("LKV", 201);
  assert.equal(imported.offer.theme_design_id, first.id);
});

test("a theme and languages given in the body are used for a new offer and replace the kept ones when the object is imported again", async (t) => {
  const { client } = fakeVidoro(LKV);
  const { createTheme, importObject } = await startApp(t, client);
  const agency = await createTheme("Agency look");
  const minimal = await createTheme("Minimal");

  const created = await importObject("LKV", 201, { theme_design_id: agency, languages: ["ru", "en"] });
  assert.equal(created.offer.theme_design_id, agency);
  assert.deepEqual(created.offer.languages, ["ru", "en"]);

  const again = await importObject("LKV", 200, { theme_design_id: minimal, languages: ["pl"] });
  assert.equal(again.offer.id, created.offer.id);
  assert.equal(again.offer.theme_design_id, minimal);
  assert.deepEqual(again.offer.languages, ["pl"]);
});

// ── Already imported ────────────────────────────────────────────────────

test("after an import, the object's summary names the offer it was imported as, and the other objects none", async (t) => {
  const { client } = fakeVidoro(LKV, HAL);
  const { objects, importObject } = await startApp(t, client);
  const { offer } = await importObject("LKV", 201);

  const listed = await objects();
  assert.deepEqual(listed.items.map((item) => [item.id, item.imported_offer_id]), [["LKV", offer.id], ["HAL-014", null]]);
});

test("importing again updates the CRM fields of the same offer and keeps the user's languages, texts and photos when VIDORO's photos did not change", async (t) => {
  const vidoro = fakeVidoro(LKV);
  const { db, json, importObject } = await startApp(t, vidoro.client);
  const first = await importObject("LKV", 201);
  const downloads = vidoro.photoCalls.length;

  // The user edits the offer: languages, texts, floor, and drops the second photo.
  const userPhotos = first.offer.photos.filter((_, index) => index !== 1);
  const edits = { languages: ["sk", "en"], cta: "Book a viewing", contact: "+357 99 000 000", floor: "2", photos: userPhotos };
  await json<Offer>("PUT", `/api/offers/${first.offer.id}`, edits);
  await db.run("UPDATE offers SET updated_at = '2000-01-01 00:00:00' WHERE id = ?", [first.offer.id]);

  // In VIDORO the title and price change; the photos stay the same.
  vidoro.update("LKV", { title: "Sea-view villa in Pernera, reduced", priceAmount: 455000 });

  const again = await importObject("LKV", 200);

  assert.equal(again.created, false);
  assert.equal(again.photos_failed, 0);
  assert.equal(again.offer.id, first.offer.id, "the same offer");
  assert.equal(again.offer.title, "Sea-view villa in Pernera, reduced");
  assert.equal(again.offer.price, 455000);
  assert.deepEqual(pick(again.offer, Object.keys(edits)), edits, "the user's edits stay");
  assert.equal(again.offer.theme_design_id, VIDORO_THEME_ID);
  assert.notEqual(again.offer.updated_at, "2000-01-01 00:00:00", "updated_at moves");
  assert.equal(vidoro.photoCalls.length, downloads, "no photo was downloaded again");

  const stored = await json<Offer>("GET", `/api/offers/${first.offer.id}`);
  assert.deepEqual(pick(stored, OFFER_KEYS), pick(again.offer, OFFER_KEYS));
  assert.equal((await json<Offer[]>("GET", "/api/offers")).length, 1, "no second offer");
});

test("importing again after VIDORO's photos changed downloads the new photos and replaces the offer's photos", async (t) => {
  const vidoro = fakeVidoro({ ...LKV, photos: photoUrls("LKV", 5) });
  const { importObject, assertPhotosFrom } = await startApp(t, vidoro.client);
  const first = await importObject("LKV", 201);

  const changed = photoUrls("LKV", 4, "v2");
  vidoro.update("LKV", { photos: changed });
  vidoro.photoCalls.length = 0;

  const again = await importObject("LKV", 200);

  assert.equal(again.created, false);
  assert.equal(again.offer.id, first.offer.id);
  assert.deepEqual([...vidoro.photoCalls].sort(), [...changed].sort(), "the new photos are downloaded");
  await assertPhotosFrom(again.offer, changed, vidoro.jpeg);

  // The new list is now the one remembered: a third import downloads nothing.
  vidoro.photoCalls.length = 0;
  const third = await importObject("LKV", 200);
  assert.deepEqual(vidoro.photoCalls, []);
  assert.deepEqual(third.offer.photos, again.offer.photos);
});

test("importing again when only photos past the first 20 changed in VIDORO downloads nothing and keeps the offer's photos", async (t) => {
  const vidoro = fakeVidoro(LKV);
  const { importObject } = await startApp(t, vidoro.client);
  const first = await importObject("LKV", 201);

  const photos = photoUrls("LKV", 25);
  photos[22] = "https://cyprus357.com/media/LKV/v2/23.jpg";
  vidoro.update("LKV", { photos });
  vidoro.photoCalls.length = 0;

  const again = await importObject("LKV", 200);
  assert.deepEqual(vidoro.photoCalls, []);
  assert.deepEqual(again.offer.photos, first.offer.photos);
});

test("after the imported offer is deleted, importing the object again creates a new offer", async (t) => {
  const { client } = fakeVidoro(LKV);
  const { json, objects, importObject } = await startApp(t, client);
  const first = await importObject("LKV", 201);

  assert.deepEqual(await json("DELETE", `/api/offers/${first.offer.id}`), { ok: true });
  assert.equal((await objects()).items[0].imported_offer_id, null, "the deleted offer is no longer linked");

  const again = await importObject("LKV", 201);
  assert.equal(again.created, true);
  assert.notEqual(again.offer.id, first.offer.id);
  assert.equal((await objects()).items[0].imported_offer_id, again.offer.id);
  assert.deepEqual((await json<Offer[]>("GET", "/api/offers")).map((offer) => offer.id), [again.offer.id]);
});

// An import that ran its downloads without the in-process lock would answer the second call too.
test("importing an object while its import is still downloading photos answers 409, other objects still import", { timeout: 30_000 }, async (t) => {
  const vidoro = fakeVidoro(LKV, HAL);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let started!: () => void;
  const downloading = new Promise<void>((resolve) => { started = resolve; });
  vidoro.beforePhoto = async (url) => {
    if (!url.includes("/LKV/")) return;
    started();
    await gate;
  };
  const { call, json, importPath, importObject } = await startApp(t, vidoro.client);

  const first = call("POST", importPath("LKV"));
  const settled = await Promise.race([downloading.then(() => "downloading" as const), first.then(() => "answered" as const)]);
  if (settled === "answered") {
    const res = await first;
    assert.fail(`the first import answered ${res.status} before downloading any photo: ${await res.text()}`);
  }

  const conflict = await json<{ error: string }>("POST", importPath("LKV"), undefined, 409);
  assert.equal(typeof conflict.error, "string");
  await importObject("HAL-014", 201);

  release();
  const res = await first;
  assert.equal(res.status, 201, await res.clone().text());
  const done = await res.json() as Imported;
  assert.equal(done.created, true);

  // Once finished, the object can be imported again.
  const again = await importObject("LKV", 200);
  assert.equal(again.offer.id, done.offer.id);
  assert.equal((await json<Offer[]>("GET", "/api/offers")).length, 2);
});

// ── Incomplete downloads ────────────────────────────────────────────────

test("photos that failed on the first import are downloaded by the next import of the same VIDORO list", async (t) => {
  const sources = photoUrls("LKV", 5);
  const vidoro = fakeVidoro({ ...LKV, photos: sources });
  vidoro.failing.add(sources[2]);
  const { importObject, assertPhotosFrom } = await startApp(t, vidoro.client);
  const first = await importObject("LKV", 201);
  assert.equal(first.photos_failed, 1);

  vidoro.failing.clear();
  vidoro.photoCalls.length = 0;
  const again = await importObject("LKV", 200);

  assert.equal(again.offer.id, first.offer.id);
  assert.equal(again.photos_failed, 0);
  assert.ok(vidoro.photoCalls.includes(sources[2]), "the failed photo is asked for again");
  await assertPhotosFrom(again.offer, sources, vidoro.jpeg);

  // Complete now: a third import downloads nothing.
  vidoro.photoCalls.length = 0;
  await importObject("LKV", 200);
  assert.deepEqual(vidoro.photoCalls, []);
});

test("when VIDORO's photos changed but none of the new ones downloads, the offer keeps its photos and the next import tries again", async (t) => {
  const vidoro = fakeVidoro({ ...LKV, photos: photoUrls("LKV", 5) });
  const { importObject, assertPhotosFrom } = await startApp(t, vidoro.client);
  const first = await importObject("LKV", 201);

  const changed = photoUrls("LKV", 4, "v2");
  vidoro.update("LKV", { photos: changed });
  for (const url of changed) vidoro.failing.add(url);
  const failed = await importObject("LKV", 200);

  assert.equal(failed.photos_failed, 4);
  assert.deepEqual(failed.offer.photos, first.offer.photos, "the old photos stay");

  vidoro.failing.clear();
  vidoro.photoCalls.length = 0;
  const retried = await importObject("LKV", 200);
  assert.deepEqual([...vidoro.photoCalls].sort(), [...changed].sort());
  await assertPhotosFrom(retried.offer, changed, vidoro.jpeg);
});

test("an offer deleted while its re-import downloads photos answers 410, not 409", { timeout: 30_000 }, async (t) => {
  const vidoro = fakeVidoro({ ...LKV, photos: photoUrls("LKV", 3) });
  const { call, json, importPath, importObject } = await startApp(t, vidoro.client);
  const first = await importObject("LKV", 201);

  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let started!: () => void;
  const downloading = new Promise<void>((resolve) => { started = resolve; });
  vidoro.beforePhoto = async () => {
    started();
    await gate;
  };
  vidoro.update("LKV", { photos: photoUrls("LKV", 3, "v2") });

  const again = call("POST", importPath("LKV"));
  await downloading;
  await json("DELETE", `/api/offers/${first.offer.id}`);
  release();

  const res = await again;
  const text = await res.text();
  assert.equal(res.status, 410, text);
  assert.equal(typeof (JSON.parse(text) as { error: string }).error, "string");
  assert.deepEqual(await json("GET", "/api/offers"), []);
});

test("a CRM deep link resolves exactly one offer without loading the catalogue or importing it", async (t) => {
  const mock = fakeVidoro(LKV, HAL);
  const { json, importObject } = await startApp(t, mock.client);
  const first = await json<Summary>("GET", "/api/vidoro/objects/HAL-014");
  assert.equal(first.id, "HAL-014");
  assert.equal(first.imported_offer_id, null);
  assert.equal(mock.lookups, 1);
  assert.equal(mock.photoCalls.length, 0);
  assert.deepEqual(await json("GET", "/api/offers"), []);
  const { offer } = await importObject("HAL-014", 201);
  const second = await json<Summary>("GET", "/api/vidoro/objects/HAL-014");
  assert.equal(second.imported_offer_id, offer.id);
  await json("GET", "/api/vidoro/objects/unknown", undefined, 404);
});
