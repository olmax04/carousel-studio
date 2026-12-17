// Contract between the generation pipeline and whatever writes the plan
// (Claude in production, a fake in tests).
// Red-phase stub: types and the error class only. The pipeline is still to be written.

export type Language = "sk" | "ru" | "pl" | "en";

/** Offer facts handed to the generator (lists already parsed). */
export interface OfferFacts {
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
}

/** Text fields the generator writes per language. */
export type TextField = "headline" | "subline" | "price" | "cta_title" | "cta_button" | "caption";

export interface PlanTexts {
  language: Language;
  headline: string;
  subline: string;
  price: string;
  cta_title: string;
  cta_button: string;
  caption: string;
  hashtags: string[];
  /** One per slide, in slide order. */
  alt_texts: string[];
}

/** Photo plan shared by every language, plus the texts per language. Indices point into the offer's photos. */
export interface Plan {
  cover: number;
  pairs: [number, number][];
  cta_photo: number | null;
  dropped: number[];
  languages: PlanTexts[];
}

export interface GenerationInput {
  offer: OfferFacts;
  languages: Language[];
  /** Resized JPEG (long edge ≤ 1024 px); `index` is the photo's position in the offer. */
  photos: { index: number; jpeg: Uint8Array }[];
  /** Number of gallery pairs the theme asks for. */
  galleryPairs: number;
  /**
   * The carousel's slides in order as they will be built: "cover", the titles of the theme's
   * extra pages, "gallery" (repeated once per pair in the plan) and "cta" when the theme has one.
   * `alt_texts` follow this order.
   */
  slides?: string[];
  /** Character limit per text field. */
  limits: Record<TextField, number>;
}

export interface CarouselGenerator {
  generate(input: GenerationInput): Promise<Plan>;
}

/** A generation that could not produce a plan; `message` is shown to the user as is. */
export class GenerationError extends Error {
  constructor(message: string, readonly status: 400 | 502 | 503) {
    super(message);
  }
}
