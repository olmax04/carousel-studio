// Quality gates run on every built carousel. They only warn, never block.

import bannedPhrases from "../../../skills/anti-slop-editor/banned-phrases.json";
import type { ExtraText, Language, TextField } from "./generator.js";

export type Warning =
  | { code: "number_not_in_offer"; field: CheckedField; value: string }
  | { code: "text_too_long"; field: CheckedField; length: number; limit: number }
  | { code: "outside_safe_zone"; page: number; layerId: string }
  | { code: "photos_dropped"; count: number }
  | { code: "alt_texts_mismatch"; expected: number; actual: number }
  | { code: "banned_phrase"; field: string; phrase: string };

/** Where the numbers a text may quote come from: the offer's fields and its own wording. */
export interface NumberFacts {
  price: number | null;
  area_m2: number | null;
  rooms: number | null;
  floor: string | null;
  title?: string;
  location?: string;
  features?: string[];
  description?: string;
}

/** Every text that is checked; the extra ones belong to the step-by-step flow only. */
type CheckedField = TextField | ExtraText;
export type Texts = Partial<Record<CheckedField, string>>;

const TEXT_FIELDS: CheckedField[] = ["headline", "subline", "price", "cta_title", "cta_button", "highlights", "place", "region", "caption"];

/** Character limits the generator is asked to keep, sized for the Estate theme. */
export const TEXT_LIMITS: Record<TextField, number> = {
  headline: 60,
  subline: 80,
  price: 24,
  cta_title: 60,
  cta_button: 24,
  caption: 1500,
};

/** Side margin, in px, that text must keep from the page's left and right edges. */
export const SAFE_ZONE = 80;

// A number as written in a text: "250 000", "250.000", "250,000", "85", "85,5".
// Digits only (no ², so "m²" never reads as 2).
const NUMBER = /\d{1,3}(?:[ \u00a0\u202f.,]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?/g;

/** Every value a written number may stand for: separators as thousands, or the last one as the decimal point. */
function readings(written: string): number[] {
  const values = [Number(written.replace(/[^\d]/g, ""))];
  const decimal = written.match(/^(.*)[.,](\d+)$/);
  if (decimal) values.push(Number(`${decimal[1].replace(/[^\d]/g, "")}.${decimal[2]}`));
  return values;
}

/**
 * A `number_not_in_offer` warning for every number in the texts that the offer does not have.
 * Numbers in the offer's wording ("800 m from the beach") count too, except in the price field:
 * an old price left in the description must not pass there.
 */
export function numberWarnings(offer: NumberFacts, texts: Texts): Warning[] {
  const known = new Set<number>();
  for (const value of [offer.price, offer.area_m2, offer.rooms]) if (value !== null) known.add(value);
  for (const digits of offer.floor?.match(/\d+/g) ?? []) known.add(Number(digits));
  const wording = [offer.title, offer.location, offer.description, ...(offer.features ?? [])].join("\n");
  const described = new Set([...wording.matchAll(NUMBER)].flatMap(([value]) => readings(value)));

  const warnings: Warning[] = [];
  for (const field of TEXT_FIELDS) {
    const seen = new Set<string>();
    const has = (reading: number) => known.has(reading) || (described.has(reading) && (field !== "price" || offer.price === null));
    for (const [value] of (texts[field] ?? "").matchAll(NUMBER)) {
      if (seen.has(value) || readings(value).some(has)) continue;
      seen.add(value);
      warnings.push({ code: "number_not_in_offer", field, value });
    }
  }
  return warnings;
}

/** A `text_too_long` warning for every text longer than its field's limit. */
export function lengthWarnings(texts: Texts, limits: Partial<Record<CheckedField, number>>): Warning[] {
  const warnings: Warning[] = [];
  for (const field of TEXT_FIELDS) {
    const text = texts[field];
    const limit = limits[field];
    if (text === undefined || limit === undefined) continue;
    const length = [...text].length;
    if (length > limit) warnings.push({ code: "text_too_long", field, length, limit });
  }
  return warnings;
}

const TEXT_TYPES = new Set(["text", "i-text", "itext", "textbox"]);
const num = (value: unknown, fallback: number) => (typeof value === "number" ? value : fallback);

/** An `outside_safe_zone` warning for every top-level text object that reaches into the side margins. Pages count from 1. */
export function safeZoneWarnings(pages: { objects: Record<string, unknown>[] }[], pageWidth: number): Warning[] {
  const warnings: Warning[] = [];
  pages.forEach((page, index) => {
    for (const object of page.objects) {
      if (!TEXT_TYPES.has(String(object.type).toLowerCase())) continue;
      const width = num(object.width, 0) * num(object.scaleX, 1);
      const left = num(object.left, 0) - (object.originX === "center" ? width / 2 : object.originX === "right" ? width : 0);
      if (left < SAFE_ZONE || left + width > pageWidth - SAFE_ZONE) {
        warnings.push({ code: "outside_safe_zone", page: index + 1, layerId: String(object.layerId) });
      }
    }
  });
  return warnings;
}

/** Stock phrases per language, shared with the anti-slop-editor skill. */
export const BANNED_PHRASES: Record<Language, string[]> = bannedPhrases;

/** A `banned_phrase` warning for every stock phrase (skills/anti-slop-editor/banned-phrases.json) found in a text. */
export function slopWarnings(language: Language, texts: Record<string, string | string[] | undefined>): Warning[] {
  const phrases = BANNED_PHRASES[language] ?? [];
  const warnings: Warning[] = [];
  for (const [field, value] of Object.entries(texts)) {
    const text = (Array.isArray(value) ? value.join("\n") : value ?? "").toLocaleLowerCase(language);
    for (const phrase of phrases) {
      if (text.includes(phrase.toLocaleLowerCase(language))) warnings.push({ code: "banned_phrase", field, phrase });
    }
  }
  return warnings;
}
