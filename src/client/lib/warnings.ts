// Carousel quality warnings (server: src/server/carousel/quality.ts) as Russian sentences.

import type { Language } from "./offer-form";

export type TextField = "headline" | "subline" | "price" | "cta_title" | "cta_button" | "caption";

export type CarouselWarning =
  | { code: "number_not_in_offer"; field: TextField; value: string }
  | { code: "text_too_long"; field: TextField; length: number; limit: number }
  | { code: "outside_safe_zone"; page: number; layerId: string }
  | { code: "photos_dropped"; count: number }
  | { code: "alt_texts_mismatch"; expected: number; actual: number };

/** A warning as the API returns it: a known code, or any other code from a newer server. */
export type AnyWarning = CarouselWarning | { code: string; [key: string]: unknown };

export function describeWarning(warning: AnyWarning, language?: Language): string {
  throw new Error("Not implemented");
}
