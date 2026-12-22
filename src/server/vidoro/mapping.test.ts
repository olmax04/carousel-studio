import assert from "node:assert/strict";
import test from "node:test";
import type { VidoroOffer } from "./client";
import { resolvePhotoUrl, toOfferFields, toSummary } from "./mapping";

// VIDORO offer JSON → our offer fields and the picker's summaries. Pure
// functions over untrusted JSON: every field may be missing, null or odd.

const OFFER_FIELDS = ["kind", "title", "location", "price", "currency", "area_m2", "rooms", "floor", "features", "description"] as const;
const SUMMARY_FIELDS = ["id", "title", "location", "deal", "property_type", "price", "currency", "beds", "area_m2", "photo", "photo_count"] as const;

const pick = <T extends object>(value: T, keys: readonly string[]) =>
  Object.fromEntries(keys.map((key) => [key, (value as Record<string, unknown>)[key]]));

const photoUrls = (count: number) => Array.from({ length: count }, (_, index) => `https://cyprus357.com/media/LKV/${index + 1}.jpg`);

/** An offer as GET https://api.vidoro.net/api/v1/offers lists it, with the given fields changed. */
function vidoroOffer(fields: Record<string, unknown> = {}): VidoroOffer {
  return {
    offerId: "LKV",
    title: "Sea-view villa in Pernera",
    location: "Pernera, Famagusta",
    type: "sale-ready",
    kind: "villa",
    priceAmount: 485000,
    priceCurrency: "EUR",
    beds: 3,
    baths: 3,
    area: "180 m²",
    areaM2: 180,
    plotM2: 400,
    features: ["Private pool", "Sea view"],
    photos: photoUrls(25),
    exteriorPhotos: [],
    interiorPhotos: [],
    description: "Three-bedroom villa 200 m from the beach.",
    broker: null,
    organizationId: "6f1c2a7e-3b0d-4c55-9a8e-1d2f3a4b5c6d",
    createdAt: "2026-11-02T09:00:00.000Z",
    updatedAt: "2026-12-01T09:00:00.000Z",
    ...fields,
  } as unknown as VidoroOffer;
}

test("a typical VIDORO offer maps to a sale with its title, location, price, currency, area, beds as rooms, features, description and no floor", () => {
  assert.deepEqual(pick(toOfferFields(vidoroOffer({ title: "  Sea-view villa in Pernera  " })), OFFER_FIELDS), {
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
  });
});

test("the deal is rent when the VIDORO type mentions rent and sale for every other type", () => {
  const cases: [string, "sale" | "rent"][] = [
    ["sale-ready", "sale"],
    ["sale-offplan", "sale"],
    ["resale-ready", "sale"],
    ["long-term-rent", "rent"],
    ["rent", "rent"],
  ];
  for (const [type, deal] of cases) {
    assert.equal(toOfferFields(vidoroOffer({ type })).kind, deal, `offer kind for ${type}`);
    assert.equal(toSummary(vidoroOffer({ type })).deal, deal, `summary deal for ${type}`);
  }
});

test("a price of 0, meaning unknown in VIDORO, or below becomes null, a positive price is kept", () => {
  for (const priceAmount of [0, -100, null]) {
    assert.equal(toOfferFields(vidoroOffer({ priceAmount })).price, null, `offer price for ${priceAmount}`);
    assert.equal(toSummary(vidoroOffer({ priceAmount })).price, null, `summary price for ${priceAmount}`);
  }
  assert.equal(toOfferFields(vidoroOffer({ priceAmount: 1250 })).price, 1250);
  assert.equal(toSummary(vidoroOffer({ priceAmount: 1250 })).price, 1250);
});

test("a currency that is not a three-letter code falls back to EUR, a code like GBP is kept", () => {
  for (const priceCurrency of [null, "", "€", "EURO"]) {
    assert.equal(toOfferFields(vidoroOffer({ priceCurrency })).currency, "EUR", `currency for ${JSON.stringify(priceCurrency)}`);
  }
  assert.equal(toOfferFields(vidoroOffer({ priceCurrency: "GBP" })).currency, "GBP");
});

test("rooms take beds only when it is a whole number of zero or more", () => {
  const cases: [unknown, number | null][] = [[3, 3], [0, 0], [2.5, null], [-1, null], [null, null], ["3", null]];
  for (const [beds, rooms] of cases) {
    assert.equal(toOfferFields(vidoroOffer({ beds })).rooms_unit, "bedrooms");
    assert.equal(toOfferFields(vidoroOffer({ beds })).rooms, rooms, `rooms for beds ${JSON.stringify(beds)}`);
  }
});

test("the area takes areaM2 only when it is above zero", () => {
  const cases: [unknown, number | null][] = [[120.5, 120.5], [0, null], [-5, null], [null, null]];
  for (const [areaM2, area] of cases) {
    assert.equal(toOfferFields(vidoroOffer({ areaM2 })).area_m2, area, `area for ${JSON.stringify(areaM2)}`);
  }
});

test("features keep only trimmed non-empty strings of at most 120 characters, at most 40 of them", () => {
  const many = Array.from({ length: 50 }, (_, index) => `Feature ${index + 1}`);
  const { features } = toOfferFields(vidoroOffer({ features: [" Private pool ", 5, null, "", "   ", { name: "Gym" }, true, ...many] }));
  assert.deepEqual(features, ["Private pool", ...many.slice(0, 39)]);

  const long = toOfferFields(vidoroOffer({ features: ["x".repeat(130), "Garden"] })).features;
  assert.ok(long.every((feature) => typeof feature === "string" && feature.length > 0 && feature.length <= 120), JSON.stringify(long));
  assert.ok(long.includes("Garden"));

  assert.deepEqual(toOfferFields(vidoroOffer({ features: null })).features, []);
});

test("a missing description becomes empty and a long one is cut to at most 5000 characters", () => {
  assert.equal(toOfferFields(vidoroOffer({ description: null })).description, "");
  const long = toOfferFields(vidoroOffer({ description: "x".repeat(6000) })).description;
  assert.ok(long.length > 0 && long.length <= 5000, `${long.length} characters`);
  assert.ok(long.startsWith("xxx"));
});

test("an empty or missing title falls back to the VIDORO id and a long one is cut to at most 200 characters", () => {
  for (const title of ["", "   ", null]) {
    assert.equal(toOfferFields(vidoroOffer({ offerId: "HAL-014", title })).title, "HAL-014", `title for ${JSON.stringify(title)}`);
  }
  const long = toOfferFields(vidoroOffer({ title: "y".repeat(250) })).title;
  assert.ok(long.length > 0 && long.length <= 200, `${long.length} characters`);
  assert.ok(long.startsWith("yyy"));
});

test("a missing location becomes empty and a long one is cut to at most 200 characters", () => {
  assert.equal(toOfferFields(vidoroOffer({ location: null })).location, "");
  const long = toOfferFields(vidoroOffer({ location: "z".repeat(250) })).location;
  assert.ok(long.length > 0 && long.length <= 200, `${long.length} characters`);
});

test("a summary carries the VIDORO id, title, location, deal, kind as property type, price, currency, beds, area, the first photo and the photo count", () => {
  assert.deepEqual(pick(toSummary(vidoroOffer()), SUMMARY_FIELDS), {
    id: "LKV",
    title: "Sea-view villa in Pernera",
    location: "Pernera, Famagusta",
    deal: "sale",
    property_type: "villa",
    price: 485000,
    currency: "EUR",
    beds: 3,
    area_m2: 180,
    photo: "https://cyprus357.com/media/LKV/1.jpg",
    photo_count: 25,
  });

  const bare = toSummary(vidoroOffer({ photos: [], priceAmount: 0, areaM2: null }));
  assert.equal(bare.photo, null);
  assert.equal(bare.photo_count, 0);
  assert.equal(bare.price, null);
  assert.equal(bare.area_m2, null);
});

test("a photo URL is kept when https, a path starting with / is resolved against https://cms.cyprusglobal.eu, anything else is dropped", () => {
  const cases: [string, string | null][] = [
    ["https://cyprus357.com/media/LKV/1.jpg", "https://cyprus357.com/media/LKV/1.jpg"],
    ["https://pub-0a1b2c.r2.dev/offers/2.webp", "https://pub-0a1b2c.r2.dev/offers/2.webp"],
    ["/uploads/a.jpg", "https://cms.cyprusglobal.eu/uploads/a.jpg"],
    ["http://x", null],
    ["http://cyprus357.com/media/LKV/1.jpg", null],
    ["ftp://cyprus357.com/media/LKV/1.jpg", null],
    ["data:image/png;base64,iVBORw0KGgo=", null],
    ["uploads/a.jpg", null],
    ["", null],
  ];
  for (const [raw, resolved] of cases) assert.equal(resolvePhotoUrl(raw), resolved, `resolvePhotoUrl(${JSON.stringify(raw)})`);
});
