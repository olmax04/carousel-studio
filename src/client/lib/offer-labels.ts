// How offers and carousels read on screen: language names, prices, hashtags.

import type { Language } from "./offer-form";

export const LANGUAGES: Array<{ code: Language; name: string }> = [
  { code: "sk", name: "Словацкий" },
  { code: "ru", name: "Русский" },
  { code: "pl", name: "Польский" },
  { code: "en", name: "Английский" },
];

export const languageName = (code: string) => LANGUAGES.find((language) => language.code === code)?.name ?? code;

/** "250 000 €" in Russian number style; "" when there is no price. */
export function formatPrice(price: number | null, currency: string): string {
  if (price === null) return "";
  try {
    return new Intl.NumberFormat("ru-RU", { style: "currency", currency, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(price);
  } catch {
    return `${new Intl.NumberFormat("ru-RU").format(price)} ${currency}`;
  }
}

/** Hashtags as typed: separated by spaces, commas or lines, each with one leading #. */
export function parseHashtags(text: string): string[] {
  return text.split(/[\s,]+/).map((tag) => tag.replace(/^#+/, "")).filter(Boolean).map((tag) => `#${tag}`);
}
