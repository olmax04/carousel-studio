// Carousel quality warnings (server: src/server/carousel/quality.ts) as Russian sentences.

export type TextField = "headline" | "subline" | "price" | "cta_title" | "cta_button" | "caption";

export type CarouselWarning =
  | { code: "number_not_in_offer"; field: TextField; value: string }
  | { code: "text_too_long"; field: TextField; length: number; limit: number }
  | { code: "outside_safe_zone"; page: number; layerId: string }
  | { code: "photos_dropped"; count: number }
  | { code: "alt_texts_mismatch"; expected: number; actual: number }
  | { code: "panorama_ignored"; photo: number };

/** A warning as the API returns it: a known code, or any other code from a newer server. */
export type AnyWarning = CarouselWarning | { code: string; [key: string]: unknown };

/** Where the text sits: «в заголовке». */
const WHERE: Record<TextField, string> = {
  headline: "в заголовке",
  subline: "в подзаголовке",
  price: "в цене",
  cta_title: "в заголовке последнего слайда",
  cta_button: "на кнопке",
  caption: "в подписи",
};

const where = (field: unknown) => WHERE[field as TextField] ?? "в тексте";

export function describeWarning(warning: AnyWarning): string {
  const w = warning as CarouselWarning;
  switch (w.code) {
    case "number_not_in_offer":
      return `Число ${w.value} ${where(w.field)} не найдено в оффере — проверьте, не придумано ли оно.`;
    case "text_too_long":
      return `Слишком длинный текст ${where(w.field)}: длина ${w.length}, лимит ${w.limit}.`;
    case "outside_safe_zone":
      return `На слайде ${w.page} слой ${w.layerId} заходит за безопасное поле у края.`;
    case "photos_dropped":
      return `Не вошли в карусель фото: ${w.count}.`;
    case "alt_texts_mismatch":
      return `Альт-тексты не совпадают со слайдами: слайдов ${w.expected}, описаний ${w.actual}.`;
    case "panorama_ignored":
      return `Панорама из фото ${w.photo + 1} не собрана: в теме нет страницы Panorama.`;
    default:
      return `Предупреждение ${warning.code}: проверьте карусель вручную.`;
  }
}
