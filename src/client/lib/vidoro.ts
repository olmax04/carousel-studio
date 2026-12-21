// The VIDORO picker's wording: object summaries, the search count, import errors.

import { formatPrice } from "./offer-labels";

/** A VIDORO object as GET /api/vidoro/objects lists it. */
export interface VidoroSummary {
  id: string;
  title: string;
  location: string;
  deal: "sale" | "rent";
  property_type: string | null;
  price: number | null;
  currency: string;
  beds: number | null;
  area_m2: number | null;
  photo: string | null;
  photo_count: number;
  imported_offer_id: string | null;
}

/** The photos an import downloads, as the server counts them. */
export const IMPORTED_PHOTOS = 20;

export function objectsPath(query: string): string {
  const trimmed = query.trim();
  return trimmed ? `/api/vidoro/objects?query=${encodeURIComponent(trimmed)}` : "/api/vidoro/objects";
}

/** 1 спальня, 2 спальни, 5 спален. */
function bedrooms(count: number) {
  const tens = count % 100;
  const ones = count % 10;
  const word = tens >= 11 && tens <= 14 ? "спален" : ones === 1 ? "спальня" : ones >= 2 && ones <= 4 ? "спальни" : "спален";
  return `${count} ${word}`;
}

/** "Продажа, 485 000 €, 3 спальни, 180 м²": what is known about the object, unknown parts left out. */
export function summaryMeta(summary: VidoroSummary): string {
  return [
    summary.deal === "rent" ? "Аренда" : "Продажа",
    formatPrice(summary.price, summary.currency),
    summary.beds !== null && summary.beds > 0 ? bedrooms(summary.beds) : "",
    summary.area_m2 !== null ? `${new Intl.NumberFormat("ru-RU").format(summary.area_m2)} м²` : "",
  ].filter(Boolean).join(", ");
}

/** The line under the search: how many objects match and whether the list is cut. */
export function countLine(shown: number, total: number, query: string): string {
  if (total === 0) return query.trim() ? "Ничего не найдено. Попробуйте код объекта, город или тип." : "В VIDORO пока нет объектов.";
  if (shown < total) return `Найдено ${total}, показаны первые ${shown}. Уточните поиск, чтобы увидеть остальные.`;
  return `Найдено ${total}`;
}

/** Why an import failed, in the picker's words, from the server's status. */
export function importErrorText(status: number, message: string): string {
  if (status === 404) return "Этого объекта больше нет в VIDORO. Обновите список.";
  if (status === 409) return "Этот объект уже импортируется. Дождитесь окончания.";
  if (status === 410) return "Оффер удалили во время импорта — импортируйте заново.";
  if (status === 502) return "VIDORO не ответил. Попробуйте ещё раз.";
  if (status === 503) return "VIDORO не подключён: задайте VIDORO_API_URL в .env и перезапустите сервер.";
  return `Не удалось импортировать: ${message}`;
}


export function partialImportText(failed: number, available: number): string {
  return `Оффер сохранён. Не удалось загрузить фото из VIDORO: ${failed}. ` +
    (available ? `В оффере доступно фото: ${available}.` : "Без фото карусель не сгенерируется.");
}
