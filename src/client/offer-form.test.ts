import test from "node:test";
import assert from "node:assert/strict";
import {
  emptyOfferForm,
  fieldFromApiError,
  fromOffer,
  toOfferPayload,
  validateOfferForm,
  type Offer,
  type OfferFormState,
} from "./lib/offer-form";

const photo = (n: number) => `/api/uploads/photo-${n}.jpg`;
const photos = (count: number) => Array.from({ length: count }, (_, i) => photo(i + 1));

const filledForm = (overrides: Partial<OfferFormState> = {}): OfferFormState => ({
  kind: "rent",
  title: "Квартира у моря",
  location: "Bratislava, Staré Mesto",
  price: "250 000",
  currency: "USD",
  area_m2: "85,5",
  rooms: "3",
  rooms_unit: "rooms",
  floor: "4/7",
  features: "Балкон\nПарковка",
  description: "Светлая квартира с видом на Дунай.",
  cta: "Запишитесь на просмотр",
  contact: "+421 900 000 000",
  photos: [photo(1), photo(2)],
  languages: ["sk", "ru"],
  theme_design_id: "theme-estate",
  brand_kit_id: "kit-1",
  format: "4:5",
  seamless: false,
  notes: "",
  ...overrides,
});

const offer = (overrides: Partial<Offer> = {}): Offer => ({
  id: "offer-1",
  kind: "sale",
  title: "Дом с садом",
  location: "Košice",
  price: 1250000,
  currency: "EUR",
  area_m2: 85.5,
  rooms: 4,
  rooms_unit: "rooms",
  floor: "2",
  features: ["Сад", "Гараж на 2 машины"],
  description: "Дом в тихом районе.\nРядом школа.",
  cta: "Позвоните нам",
  contact: "info@example.com",
  photos: [photo(3), photo(1), photo(2)],
  languages: ["sk", "ru", "pl", "en"],
  theme_design_id: "theme-estate",
  brand_kit_id: "kit-1",
  format: "3:4",
  seamless: true,
  notes: "Без восклицательных знаков",
  created_at: "2026-12-01 10:00:00",
  updated_at: "2026-12-02 11:00:00",
  ...overrides,
});

const payloadOf = (record: Offer) =>
  Object.fromEntries(Object.entries(record).filter(([key]) => !["id", "created_at", "updated_at"].includes(key)));

const CYRILLIC = /[А-Яа-яЁё]/;

test("the payload parses numbers typed the Russian or Slovak way, splits features by line and turns empty inputs into null", () => {
  const payload = toOfferPayload(filledForm({
    features: "a\n\n b \n",
    photos: [photo(2), photo(1), photo(3)],
    languages: ["pl", "en"],
  }));

  assert.deepEqual(payload, {
    kind: "rent",
    title: "Квартира у моря",
    location: "Bratislava, Staré Mesto",
    price: 250000,
    currency: "USD",
    area_m2: 85.5,
    rooms: 3,
    rooms_unit: "rooms",
    floor: "4/7",
    features: ["a", "b"],
    description: "Светлая квартира с видом на Дунай.",
    cta: "Запишитесь на просмотр",
    contact: "+421 900 000 000",
    photos: [photo(2), photo(1), photo(3)],
    languages: ["pl", "en"],
    theme_design_id: "theme-estate",
    brand_kit_id: "kit-1",
    format: "4:5",
    seamless: false,
    notes: "",
  });

  // Thousands separators: plain space, no-break space (what ru/sk number formatting and copy-paste produce), several groups.
  assert.equal(toOfferPayload(filledForm({ price: "250\u00a0000" })).price, 250000);
  assert.equal(toOfferPayload(filledForm({ price: "1 250 000" })).price, 1250000);
  assert.equal(toOfferPayload(filledForm({ area_m2: "85.5" })).area_m2, 85.5);

  const blank = toOfferPayload(filledForm({ price: "", area_m2: "  ", rooms: "", floor: "", features: "\n \n", brand_kit_id: "" }));
  assert.equal(blank.price, null);
  assert.equal(blank.area_m2, null);
  assert.equal(blank.rooms, null);
  assert.equal(blank.floor, null);
  assert.deepEqual(blank.features, []);
  assert.equal(blank.brand_kit_id, null);

  // A new offer is a sale in EUR unless changed; a cleared currency falls back to EUR.
  const fresh = toOfferPayload({ ...emptyOfferForm(), title: "Студия", photos: [photo(1)], languages: ["sk"], theme_design_id: "theme-estate" });
  assert.equal(fresh.kind, "sale");
  assert.equal(fresh.currency, "EUR");
  assert.equal(toOfferPayload(filledForm({ currency: "" })).currency, "EUR");
});

test("an offer loaded into the form saves back unchanged, with its numbers shown as text", () => {
  const full = offer();
  const state = fromOffer(full);
  assert.equal(typeof state.price, "string");
  assert.equal(typeof state.area_m2, "string");
  assert.equal(typeof state.rooms, "string");
  assert.deepEqual(toOfferPayload(state), payloadOf(full));

  const sparse = offer({ price: null, area_m2: null, rooms: null, floor: null, features: [], brand_kit_id: null, location: "", cta: "" });
  const sparseState = fromOffer(sparse);
  assert.equal(sparseState.price, "");
  assert.equal(sparseState.area_m2, "");
  assert.equal(sparseState.rooms, "");
  assert.equal(sparseState.floor, "");
  assert.equal(sparseState.features, "");
  assert.equal(sparseState.brand_kit_id, "");
  assert.deepEqual(toOfferPayload(sparseState), payloadOf(sparse));
});

test("the form reports a missing title, no photos, more than 20 photos or no language under the field at fault", () => {
  assert.deepEqual(validateOfferForm(filledForm()), {});
  assert.deepEqual(validateOfferForm(filledForm({ photos: photos(20) })), {}, "20 photos are allowed");

  const cases: Array<[string, Partial<OfferFormState>, string]> = [
    ["empty title", { title: "" }, "title"],
    ["blank title", { title: "   " }, "title"],
    ["no photos", { photos: [] }, "photos"],
    ["21 photos", { photos: photos(21) }, "photos"],
    ["no language", { languages: [] }, "languages"],
  ];
  for (const [label, overrides, field] of cases) {
    const errors = validateOfferForm(filledForm(overrides));
    assert.deepEqual(Object.keys(errors), [field], label);
    const message = errors[field as keyof typeof errors];
    assert.ok(message && CYRILLIC.test(message), `${label}: expected a Russian message, got ${JSON.stringify(message)}`);
  }

  const everything = validateOfferForm(filledForm({ title: "", photos: [], languages: [] }));
  assert.deepEqual(Object.keys(everything).sort(), ["languages", "photos", "title"]);
});

test("a server error that names a form field highlights that field, any other error stays general", () => {
  const named: Array<[string, string]> = [
    ["photos: /api/uploads/missing.jpg is not an uploaded file.", "photos"],
    ["photos: add at least one photo to the offer.", "photos"],
    ["photos: at most 20 photos can be generated from; remove 3.", "photos"],
    ["languages: choose at least one language.", "languages"],
    ["theme_design_id: the theme must be a template design (GET /api/themes).", "theme_design_id"],
    ["theme_design_id: the theme must be a template design with a cover page.", "theme_design_id"],
    ["brand_kit_id: no brand kit with this id.", "brand_kit_id"],
  ];
  for (const [message, field] of named) assert.equal(fieldFromApiError(message), field, message);

  const general = [
    "Carousel generation needs ANTHROPIC_API_KEY in the server's environment.",
    "A generation is already running for this offer. Wait for it to finish.",
    "Not found",
    "Request failed",
    "",
  ];
  for (const message of general) assert.equal(fieldFromApiError(message), null, JSON.stringify(message));
});
