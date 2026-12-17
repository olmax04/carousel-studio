// Offer form: form state <-> API payload, client-side checks, server errors -> fields.

export type Language = "sk" | "ru" | "pl" | "en";
export type OfferKind = "sale" | "rent";

/** Body of POST /api/offers and PUT /api/offers/{id}. */
export interface OfferPayload {
  kind: OfferKind;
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
  /** /api/uploads/<key> URLs, in carousel order. */
  photos: string[];
  languages: Language[];
  theme_design_id: string;
  brand_kit_id: string | null;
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
}

export type OfferField = keyof OfferFormState;

/** Only the fields that fail, each with a Russian message. */
export type OfferFormErrors = Partial<Record<OfferField, string>>;

/** Photos one generation can use. */
export const MAX_OFFER_PHOTOS = 20;

/** A blank form for a new offer: sale, EUR, everything else empty. */
export function emptyOfferForm(): OfferFormState {
  throw new Error("Not implemented");
}

export function toOfferPayload(state: OfferFormState): OfferPayload {
  throw new Error("Not implemented");
}

export function fromOffer(offer: Offer): OfferFormState {
  throw new Error("Not implemented");
}

export function validateOfferForm(state: OfferFormState): OfferFormErrors {
  throw new Error("Not implemented");
}

/** The form field a server error message names, or null for a general error. */
export function fieldFromApiError(message: string): OfferField | null {
  throw new Error("Not implemented");
}
