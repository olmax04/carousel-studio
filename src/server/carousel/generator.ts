// Contract between the generation pipeline and whatever writes the plan
// (Claude in production, a fake in tests).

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
  /** What `rooms` counts; plain rooms when left out. */
  rooms_unit?: "rooms" | "bedrooms";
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

// ── Step-by-step generation ──────────────────────────────────────────
// The approval flow (steps.ts) asks for one part at a time, each checked and
// approved by a person before the next: the photo plan, the slide texts of one
// language, then that language's caption.

/** A wide photo that runs across consecutive slides (seamless carousels). */
export interface Panorama {
  photo: number;
  /** Slides it spans, 2 or 3. */
  pages: number;
}

/** The photo choice every language shares. Indices point into the offer's photos. */
export interface PhotoPlan {
  cover: number;
  pairs: [number, number][];
  cta_photo: number | null;
  panorama: Panorama | null;
  dropped: number[];
  /** Why a photo was chosen, paired or left out; shown next to it. */
  notes: { photo: number; note: string }[];
}

/** What a person fixed before asking for a photo plan. */
export interface PhotoPrefs {
  /** This photo must be the cover. */
  cover: number | null;
  /** These photos must not be used. */
  excluded: number[];
}

export const SLIDE_FIELDS = ["headline", "subline", "price", "cta_title", "cta_button"] as const;
export type SlideField = (typeof SLIDE_FIELDS)[number];
/**
 * Texts only some themes show, by a field of the same name; any may be empty.
 * highlights: up to three selling points, one per line. region: a sentence or two about the place.
 * place: the offer's location as the slide's language writes it; the offer's own spelling stands in for an empty one.
 */
export const EXTRA_TEXTS = ["highlights", "place", "region"] as const;
export type ExtraText = (typeof EXTRA_TEXTS)[number];
export type SlideTexts = Record<SlideField, string> & Partial<Record<ExtraText, string>>;
/** The texts that can be rewritten on their own. */
export const REWRITABLE_TEXTS = [...SLIDE_FIELDS, ...EXTRA_TEXTS] as const;
export type RewritableText = (typeof REWRITABLE_TEXTS)[number];

export const CAPTION_FIELDS = ["caption", "hashtags", "alt_texts"] as const;
export type CaptionField = (typeof CAPTION_FIELDS)[number];
export interface CaptionTexts {
  caption: string;
  hashtags: string[];
  /** One per slide, in slide order. */
  alt_texts: string[];
}

export interface PhotosStepInput {
  offer: OfferFacts;
  photos: { index: number; jpeg: Uint8Array }[];
  /** Gallery pairs to aim for. */
  galleryPairs: number;
  /** Whether a panorama across slides is wanted. */
  seamless: boolean;
  /** The theme sets its cover in open sky: the cover must be a whole facade with sky above the roof. */
  needsSky?: boolean;
  prefs: PhotoPrefs;
  /** Problems found in a previous answer, to be fixed this time. */
  problems?: string[];
}

export interface TextsStepInput {
  offer: OfferFacts;
  language: Language;
  plan: PhotoPlan;
  limits: Record<SlideField, number>;
  /** The theme shows the facts on a slide of their own: the subline is a phrase about the property, not a line of facts. */
  tagline?: boolean;
  /** The theme lists the property's strongest features: how many lines, and how long each may be. */
  highlights?: { max: number; length: number };
  /** The theme describes the place: how long the text may be. */
  region?: { length: number };
  /** The theme names the place: write it the way the slide's language does. */
  place?: boolean;
  /** The brand kit's name, which selects the brand voice; null without a kit. */
  brand: string | null;
  notes: string;
  /** The texts as they are now; with `field`, only that field is rewritten. */
  current?: SlideTexts;
  field?: RewritableText;
  problems?: string[];
}

export interface CaptionStepInput {
  offer: OfferFacts;
  language: Language;
  texts: SlideTexts;
  /** Slide kinds in order: "cover", the theme's own page titles, "gallery" per pair, "panorama", "cta". */
  slides: string[];
  brand: string | null;
  notes: string;
  limit: number;
  current?: CaptionTexts;
  field?: CaptionField;
  problems?: string[];
}

export interface StepGenerator {
  photos(input: PhotosStepInput): Promise<PhotoPlan>;
  texts(input: TextsStepInput): Promise<SlideTexts>;
  caption(input: CaptionStepInput): Promise<CaptionTexts>;
}

/** A generation that could not produce a plan; `message` is shown to the user as is. */
export class GenerationError extends Error {
  constructor(message: string, readonly status: 400 | 502 | 503) {
    super(message);
  }
}
