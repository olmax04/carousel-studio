// Offer form: form state <-> API payload, client-side checks, server errors -> fields.

export type Language = "sk" | "ru" | "pl" | "en";
export type OfferKind = "sale" | "rent";
export type RoomsUnit = "rooms" | "bedrooms";
/** Slide format: 4:5 is 1080×1350, 3:4 is 1080×1440. */
export type SlideFormat = "4:5" | "3:4";

/** Body of POST /api/offers and PUT /api/offers/{id}. */
export interface OfferPayload {
  kind: OfferKind;
  title: string;
  location: string;
  price: number | null;
  currency: string;
  area_m2: number | null;
  rooms: number | null;
  /** What rooms counts. */
  rooms_unit: RoomsUnit;
  floor: string | null;
  features: string[];
  description: string;
  cta: string;
  contact: string;
  /** /api/uploads/<key> URLs, in carousel order. */
  photos: string[];
  languages: Language[];
  theme_design_id: string;
  brand_kit_id: string | null;
  format: SlideFormat;
  /** One wide photo runs across consecutive slides. */
  seamless: boolean;
  /** Directions for Claude when it writes the texts. */
  notes: string;
}

export interface Offer extends OfferPayload {
  id: string;
  created_at: string;
  updated_at: string;
}

/** What the inputs hold: numbers as typed ("250 000", "85,5"), features one per line, "" for empty. */
export interface OfferFormState {
  kind: OfferKind;
  title: string;
  location: string;
  price: string;
  currency: string;
  area_m2: string;
  rooms: string;
  rooms_unit: RoomsUnit;
  floor: string;
  features: string;
  description: string;
  cta: string;
  contact: string;
  photos: string[];
  languages: Language[];
  theme_design_id: string;
  /** "" when no brand kit is chosen. */
  brand_kit_id: string;
  format: SlideFormat;
  seamless: boolean;
  notes: string;
}

export type OfferField = keyof OfferFormState;

/** Only the fields that fail, each with a Russian message. */
export type OfferFormErrors = Partial<Record<OfferField, string>>;

/** Photos one generation can use. */
export const MAX_OFFER_PHOTOS = 20;

/** A blank form for a new offer: sale, EUR, everything else empty. */
export function emptyOfferForm(): OfferFormState {
  return {
    kind: "sale",
    title: "",
    location: "",
    price: "",
    currency: "EUR",
    area_m2: "",
    rooms: "",
    rooms_unit: "rooms",
    floor: "",
    features: "",
    description: "",
    cta: "",
    contact: "",
    photos: [],
    languages: [],
    theme_design_id: "",
    brand_kit_id: "",
    format: "4:5",
    seamless: false,
    notes: "",
  };
}

/** "250 000" / "85,5" as typed: spaces (also no-break) group thousands, a comma is the decimal point. */
const normalizeNumber = (text: string) => text.replace(/[\s\u00a0\u202f]/g, "").replace(",", ".");

/** The typed number, or null when empty or not a number. */
function parseNumber(text: string): number | null {
  const normalized = normalizeNumber(text);
  if (!normalized) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

export function toOfferPayload(state: OfferFormState): OfferPayload {
  return {
    kind: state.kind,
    title: state.title.trim(),
    location: state.location.trim(),
    price: parseNumber(state.price),
    currency: state.currency.trim().toUpperCase() || "EUR",
    area_m2: parseNumber(state.area_m2),
    rooms: parseNumber(state.rooms),
    rooms_unit: state.rooms_unit,
    floor: state.floor.trim() || null,
    features: state.features.split("\n").map((line) => line.trim()).filter(Boolean),
    description: state.description.trim(),
    cta: state.cta.trim(),
    contact: state.contact.trim(),
    photos: state.photos,
    languages: state.languages,
    theme_design_id: state.theme_design_id,
    brand_kit_id: state.brand_kit_id || null,
    format: state.format,
    seamless: state.seamless,
    notes: state.notes.trim(),
  };
}

/** A stored number as a person types it here: "250 000", "85,5". */
const numberText = (value: number | null) =>
  value === null ? "" : new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 20 }).format(value).replace(/[\u00a0\u202f]/g, " ");

export function fromOffer(offer: Offer): OfferFormState {
  return {
    kind: offer.kind,
    title: offer.title,
    location: offer.location,
    price: numberText(offer.price),
    currency: offer.currency,
    area_m2: numberText(offer.area_m2),
    rooms: numberText(offer.rooms),
    rooms_unit: offer.rooms_unit ?? "rooms",
    floor: offer.floor ?? "",
    features: offer.features.join("\n"),
    description: offer.description,
    cta: offer.cta,
    contact: offer.contact,
    photos: offer.photos,
    languages: offer.languages,
    theme_design_id: offer.theme_design_id,
    brand_kit_id: offer.brand_kit_id ?? "",
    format: offer.format ?? "4:5",
    seamless: offer.seamless ?? false,
    notes: offer.notes ?? "",
  };
}

const DECIMAL = /^\d+(\.\d+)?$/;
const INTEGER = /^\d+$/;

export function validateOfferForm(state: OfferFormState): OfferFormErrors {
  const errors: OfferFormErrors = {};
  if (!state.title.trim()) errors.title = "Введите заголовок оффера.";
  const price = normalizeNumber(state.price);
  if (price && !DECIMAL.test(price)) errors.price = "Цена — число, например 250 000.";
  const area = normalizeNumber(state.area_m2);
  if (area && (!DECIMAL.test(area) || Number(area) === 0)) errors.area_m2 = "Площадь — число больше нуля, например 85,5.";
  const rooms = normalizeNumber(state.rooms);
  if (rooms && !INTEGER.test(rooms)) errors.rooms = "Комнаты или спальни — целое число, например 3.";
  if (state.photos.length === 0) errors.photos = "Добавьте хотя бы одно фото.";
  else if (state.photos.length > MAX_OFFER_PHOTOS) {
    errors.photos = `Не больше ${MAX_OFFER_PHOTOS} фото — уберите ${state.photos.length - MAX_OFFER_PHOTOS}.`;
  }
  if (state.languages.length === 0) errors.languages = "Выберите хотя бы один язык.";
  if (!state.theme_design_id) errors.theme_design_id = "Выберите тему карусели.";
  return errors;
}

const FIELDS = new Set<string>(Object.keys(emptyOfferForm()));

/** The form field a server error message names, or null for a general error. */
export function fieldFromApiError(message: string): OfferField | null {
  const named = message.match(/^([a-z0-9_]+)[.:]/)?.[1];
  return named && FIELDS.has(named) ? (named as OfferField) : null;
}

/** Whether the form differs from its baseline: what was last saved, or the blank form a new offer started as. */
export function isOfferFormDirty(form: OfferFormState, baseline: OfferFormState): boolean {
  return JSON.stringify(toOfferPayload(form)) !== JSON.stringify(toOfferPayload(baseline));
}
