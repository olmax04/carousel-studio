// Texts of the concept themes that are not written by Claude: they repeat the
// offer's facts in the carousel's language, so they need no quality checks.

import type { Language, OfferFacts } from "./generator.js";

const WORDS: Record<Language, { sale: string; rent: string; query: Record<OfferFacts["kind"], string>; area: string }> = {
  sk: { sale: "NA\nPREDAJ", rent: "NA\nPRENÁJOM", query: { sale: "Na predaj", rent: "Na prenájom" }, area: "m² plochy" },
  ru: { sale: "ПРОДАЖА", rent: "АРЕНДА", query: { sale: "Продажа", rent: "Аренда" }, area: "м² площади" },
  pl: { sale: "NA\nSPRZEDAŻ", rent: "NA\nWYNAJEM", query: { sale: "Na sprzedaż", rent: "Na wynajem" }, area: "m² powierzchni" },
  en: { sale: "FOR\nSALE", rent: "FOR\nRENT", query: { sale: "For sale", rent: "For rent" }, area: "m² of space" },
};
/** Plural forms by Intl.PluralRules category; "many" and "other" also cover fractions. */
type Plurals = Record<Language, Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }>;
const ROOMS: Plurals = {
  sk: { one: "izba", few: "izby", many: "izby", other: "izieb" },
  ru: { one: "комната", few: "комнаты", many: "комнат", other: "комнаты" },
  pl: { one: "pokój", few: "pokoje", many: "pokoi", other: "pokoju" },
  en: { one: "room", other: "rooms" },
};
const BEDROOMS: Plurals = {
  sk: { one: "spálňa", few: "spálne", many: "spálne", other: "spální" },
  ru: { one: "спальня", few: "спальни", many: "спален", other: "спальни" },
  pl: { one: "sypialnia", few: "sypialnie", many: "sypialni", other: "sypialni" },
  en: { one: "bedroom", other: "bedrooms" },
};
const FLOOR: Record<Language, string> = { sk: "poschodie", ru: "этаж", pl: "piętro", en: "floor" };
const LOCALES: Record<Language, string> = { sk: "sk-SK", ru: "ru-RU", pl: "pl-PL", en: "en-GB" };

const unitOf = (offer: OfferFacts) => offer.rooms_unit ?? "rooms";

/** Every text a concept theme may ask for; an empty one means the offer lacks the fact, and its object is left off the slide. */
export function factTexts(offer: OfferFacts, language: Language, price: string): Record<string, string> {
  const words = WORDS[language];
  const place = offer.location.trim();
  const unit = language === "ru" ? "м²" : "m²";
  const forms = (unitOf(offer) === "bedrooms" ? BEDROOMS : ROOMS)[language];
  const roomsWord = forms[new Intl.PluralRules(language).select(offer.rooms ?? 0)] ?? forms.other;
  const hints = place ? [
    offer.area_m2 !== null && `${place}, ${offer.area_m2.toLocaleString(LOCALES[language])}\u00a0${unit}`,
    !!offer.rooms && `${place}, ${offer.rooms.toLocaleString(LOCALES[language])}\u00a0${roomsWord}`,
    offer.price !== null && `${place}, ${price}`,
  ].filter((hint) => hint !== false) : [];
  const floor = offer.floor?.trim();
  // The facts slide lists these in order; a missing one lets the next move up.
  const list = [
    offer.area_m2 !== null && { value: offer.area_m2.toLocaleString(LOCALES[language]), label: words.area, phrase: `${offer.area_m2.toLocaleString(LOCALES[language])}\u00a0${unit}` },
    // 0 is VIDORO's way of not telling.
    !!offer.rooms && { value: offer.rooms.toLocaleString(LOCALES[language]), label: roomsWord, phrase: `${offer.rooms.toLocaleString(LOCALES[language])}\u00a0${roomsWord}` },
    !!floor && { value: floor, label: FLOOR[language], phrase: `${FLOOR[language]}:\u00a0${floor}` },
  ].filter((fact) => fact !== false);
  return {
    ...Object.fromEntries([0, 1, 2].flatMap((i) => [[`fact_${i + 1}_value`, list[i]?.value ?? ""], [`fact_${i + 1}_label`, list[i]?.label ?? ""]])),
    fact_word: list[0]?.phrase ?? "",
    fact_rest: list.slice(1).map((fact) => fact.phrase).join(", "),
    status_word: words[offer.kind],
    area_label: words.area,
    location: place,
    search_query: place ? `${words.query[offer.kind]}, ${place}` : "",
    search_hint_1: hints[0] ?? "",
    search_hint_2: hints[1] ?? "",
    search_hint_3: hints[2] ?? "",
  };
}

/** The widest digits and letters of the themes' bold sans, as a share of the font size. */
const GLYPH = 0.66;

/** Shrinks a fact's value to its box: one long word ("prízemie", "12/14") cannot wrap, so it would run over the edge. The baseline stays put. */
export function fitValue<T extends object>(object: T, value: string): T {
  const { width, fontSize, top, originY } = object as Record<string, unknown>;
  if (typeof width !== "number" || typeof fontSize !== "number" || typeof top !== "number" || !value) return object;
  const fits = Math.floor(width / (value.length * GLYPH));
  if (fits >= fontSize) return object;
  // A line has about 0.9 of the font size above its baseline and 0.25 below.
  const shift = (originY === "bottom" ? -0.25 : 0.9) * (fontSize - fits);
  return { ...object, fontSize: fits, top: Math.round(top + shift), fitFontSize: undefined };
}

/** Where the big word starts at the earliest. */
const WORD_TOP = 80;
/** Capitals of Playfair Display, as a share of the font size. */
const LETTER = 0.74;

/** Stands the big word on the line found behind the house, as large as the ground above it allows. */
export function standBehind<T extends object>(object: T, word: string, line: number): T {
  const box = object as { width?: unknown; lineHeight?: unknown };
  const lines = word.split("\n");
  const width = typeof box.width === "number" ? box.width : 920;
  const lineHeight = typeof box.lineHeight === "number" ? box.lineHeight : 1;
  const byWidth = width / (Math.max(...lines.map((text) => text.length)) * LETTER);
  // The first lines at full line spacing, plus the capitals of the last.
  const byHeight = (line - WORD_TOP) / ((lines.length - 1) * lineHeight * 1.13 + 0.74);
  const fontSize = Math.round(Math.min(300, byWidth, byHeight));
  // Below the baseline a line keeps about 0.25 of the font size empty.
  return { ...object, originY: "bottom", top: Math.round(line + 0.25 * fontSize), fontSize, fitFontSize: undefined };
}
