// Texts of the concept themes that are not written by Claude: they repeat the
// offer's facts in the carousel's language, so they need no quality checks.

import type { Language, OfferFacts } from "./generator.js";

const WORDS: Record<Language, { sale: string; rent: string; query: Record<OfferFacts["kind"], string>; area: string; rooms: string }> = {
  sk: { sale: "NA\nPREDAJ", rent: "NA\nPRENÁJOM", query: { sale: "Na predaj", rent: "Na prenájom" }, area: "m² plochy", rooms: "počet izieb" },
  ru: { sale: "ПРОДАЖА", rent: "АРЕНДА", query: { sale: "Продажа", rent: "Аренда" }, area: "м² площади", rooms: "комнат" },
  pl: { sale: "NA\nSPRZEDAŻ", rent: "NA\nWYNAJEM", query: { sale: "Na sprzedaż", rent: "Na wynajem" }, area: "m² powierzchni", rooms: "liczba pokoi" },
  en: { sale: "FOR\nSALE", rent: "FOR\nRENT", query: { sale: "For sale", rent: "For rent" }, area: "m² of space", rooms: "rooms" },
};
/** Plural forms by Intl.PluralRules category; "many" and "other" also cover fractions. */
const ROOMS: Record<Language, Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }> = {
  sk: { one: "izba", few: "izby", many: "izby", other: "izieb" },
  ru: { one: "комната", few: "комнаты", many: "комнат", other: "комнаты" },
  pl: { one: "pokój", few: "pokoje", many: "pokoi", other: "pokoju" },
  en: { one: "room", other: "rooms" },
};
const FLOOR: Record<Language, string> = { sk: "poschodie", ru: "этаж", pl: "piętro", en: "floor" };
const LOCALES: Record<Language, string> = { sk: "sk-SK", ru: "ru-RU", pl: "pl-PL", en: "en-GB" };

/** Every text a concept theme may ask for; an empty one means the offer lacks the fact, and its object is left off the slide. */
export function factTexts(offer: OfferFacts, language: Language, price: string): Record<string, string> {
  const words = WORDS[language];
  const place = offer.location.trim();
  const unit = language === "ru" ? "м²" : "m²";
  const hints = place ? [
    offer.area_m2 !== null && `${place}, ${offer.area_m2.toLocaleString(LOCALES[language])}\u00a0${unit}`,
    offer.rooms !== null && `${place}, ${words.rooms}: ${offer.rooms}`,
    offer.price !== null && `${place}, ${price}`,
  ].filter((hint) => hint !== false) : [];
  const roomsWord = ROOMS[language][new Intl.PluralRules(language).select(offer.rooms ?? 0)] ?? ROOMS[language].other;
  const floor = offer.floor?.trim();
  // The facts slide lists these in order; a missing one lets the next move up.
  const list = [
    offer.area_m2 !== null && { value: offer.area_m2.toLocaleString(LOCALES[language]), label: words.area, phrase: `${offer.area_m2.toLocaleString(LOCALES[language])}\u00a0${unit}` },
    offer.rooms !== null && { value: offer.rooms.toLocaleString(LOCALES[language]), label: roomsWord, phrase: `${offer.rooms.toLocaleString(LOCALES[language])}\u00a0${roomsWord}` },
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

/** Where the big word starts at the earliest: under the headline and the price. */
const WORD_TOP = 250;
/** How far the last line goes behind the roof, as a share of the font size; a word alone needs more of itself seen. */
const HIDDEN = { alone: 0.1, last: 0.2 };
/** Capitals of Playfair Display with room left for trees at the sides, as a share of the font size. */
const LETTER = 0.9;

/** Stands the big word on the skyline, its last line partly behind the roof, as large as the sky allows. */
export function standBehind<T extends object>(object: T, word: string, skyline: number): T {
  const box = object as { width?: unknown; lineHeight?: unknown };
  const lines = word.split("\n");
  const width = typeof box.width === "number" ? box.width : 920;
  const lineHeight = typeof box.lineHeight === "number" ? box.lineHeight : 1;
  const byWidth = width / (Math.max(...lines.map((line) => line.length)) * LETTER);
  const hidden = lines.length > 1 ? HIDDEN.last : HIDDEN.alone;
  // Visible height: the capitals of the first lines at full line spacing, plus the uncovered part of the last.
  const byHeight = (skyline - WORD_TOP) / ((lines.length - 1) * lineHeight * 1.13 + 0.74 - hidden);
  const fontSize = Math.round(Math.min(260, byWidth, byHeight));
  // Below the baseline a line keeps about 0.25 of the font size empty.
  return { ...object, originY: "bottom", top: Math.round(skyline + (hidden + 0.25) * fontSize), fontSize, fitFontSize: undefined };
}
