// Export of approved carousels: Instagram-ready JPEG slides, caption and alt texts in a ZIP.

import { strToU8, zipSync, type Zippable } from "fflate";
import sharp from "sharp";
import type { Database } from "../db.js";
import { RenderInputError, type RenderPage } from "../render-design.js";

/** Instagram's limit for one image. */
const INSTAGRAM_MAX_BYTES = 8_000_000;
const QUALITIES = [95, 90, 85];

/** An export the request cannot get: 404 unknown, 409 nothing approved, 422 a slide that cannot be made. */
export class ExportError extends Error {
  constructor(message: string, readonly status: 404 | 409 | 422) {
    super(message);
  }
}

export interface ExportDeps {
  db: Database;
  renderPage: RenderPage;
}

export interface InstagramJpegOptions {
  /** Largest allowed file in bytes; Instagram's 8 MB limit when left out. */
  maxBytes?: number;
  /** Encodes the PNG as JPEG at the given quality; the sharp pipeline when left out (tests inject it). */
  encode?: (png: Uint8Array, quality: number) => Promise<Uint8Array>;
}

const encodeJpeg = async (png: Uint8Array, quality: number) => new Uint8Array(await sharp(png)
  .flatten({ background: "#ffffff" })
  .toColourspace("srgb")
  .jpeg({ quality, chromaSubsampling: "4:4:4", progressive: false, mozjpeg: false })
  .toBuffer());

/**
 * The rendered PNG as a baseline sRGB JPEG of the same size: quality 95, 4:4:4 chroma,
 * no metadata, transparency on white. Over the size limit it is re-encoded at 90, then 85;
 * still over, it is refused with an error naming the limit.
 */
export async function toInstagramJpeg(png: Uint8Array, { maxBytes = INSTAGRAM_MAX_BYTES, encode = encodeJpeg }: InstagramJpegOptions = {}): Promise<Uint8Array> {
  for (const quality of QUALITIES) {
    const jpeg = await encode(png, quality);
    if (jpeg.length <= maxBytes) return jpeg;
  }
  throw new ExportError(`больше ${+(maxBytes / 1_000_000).toFixed(1)} MB даже при качестве ${QUALITIES.at(-1)} — упростите его.`, 422);
}

const CYRILLIC: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m",
  н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch",
  ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};
/** Latin letters that do not decompose into a base letter and a mark. */
const LATIN: Record<string, string> = { ł: "l", đ: "d", ø: "o", ß: "ss" };

/** Russian by the common scheme, Slovak and Polish letters without their marks; the case is kept. */
function transliterate(text: string): string {
  return [...text.normalize("NFC")].map((char) => {
    const lower = char.toLowerCase();
    const ascii = CYRILLIC[lower] ?? LATIN[lower];
    if (ascii === undefined) return char;
    return char === lower ? ascii : ascii.charAt(0).toUpperCase() + ascii.slice(1);
  }).join("").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/** An offer title as a file name part: transliterated to [a-z0-9-], "carousel" when nothing is left. */
export function slugify(title: string): string {
  return transliterate(title.toLowerCase()).replace(/[^a-z0-9]+/g, "-").slice(0, 80).replace(/^-+|-+$/g, "") || "carousel";
}

/** `attachment` with an ASCII filename and the exact name as RFC 5987 `filename*=UTF-8''…`. */
export function contentDisposition(filename: string): string {
  const ascii = transliterate(filename).replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

export interface CarouselRow {
  id: string;
  offer_id: string;
  language: string;
  design_id: string;
  caption: string;
  hashtags: string;
  alt_texts: string;
  status: string;
}

export const list = (raw: string): string[] => {
  try {
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value.map(String) : [];
  } catch {
    return [];
  }
};

/** The caption as posted: the text, a blank line and the hashtags separated by spaces, LF line ends. */
export function postText(carousel: Pick<CarouselRow, "caption" | "hashtags">): string {
  const caption = carousel.caption.replace(/\r\n?/g, "\n");
  const hashtags = list(carousel.hashtags).join(" ");
  return hashtags ? `${caption}\n\n${hashtags}` : caption;
}

/** One alt text per page, whitespace collapsed; a page without one gets "". */
export function slideAltTexts(carousel: Pick<CarouselRow, "alt_texts">, count: number): string[] {
  const altTexts = list(carousel.alt_texts);
  return Array.from({ length: count }, (_, index) => (altTexts[index] ?? "").replace(/\s+/g, " ").trim());
}

/** The number of pages (slides) of a carousel's design. */
export async function slideCount(db: Database, carousel: Pick<CarouselRow, "design_id">): Promise<number> {
  return (await db.get<{ count: number }>("SELECT COUNT(*) AS count FROM pages WHERE design_id = ?", [carousel.design_id]))?.count ?? 0;
}

/** A carousel's slides as Instagram-ready JPEGs in page order (see toInstagramJpeg). */
export async function renderCarouselSlides({ db, renderPage }: ExportDeps, carousel: Pick<CarouselRow, "design_id">): Promise<Uint8Array[]> {
  const design = await db.get<{ width: number; height: number; canvas_json: string }>(
    "SELECT width, height, canvas_json FROM designs WHERE id = ?", [carousel.design_id]);
  if (!design) throw new ExportError("Дизайн этой карусели удалён.", 404);
  const pages = await db.query<{ canvas_json: string }>("SELECT canvas_json FROM pages WHERE design_id = ? ORDER BY sort_order", [carousel.design_id]);
  const slides: Uint8Array[] = [];
  for (const [index, page] of pages.entries()) {
    try {
      const { png } = await renderPage({ design, page, scale: 1 });
      slides.push(await toInstagramJpeg(png));
    } catch (error) {
      if (error instanceof ExportError || error instanceof RenderInputError) {
        throw new ExportError(`Слайд ${index + 1}: ${error.message}`, 422);
      }
      throw error;
    }
  }
  return slides;
}

/** One carousel's files: its slides as JPEG in page order, caption.txt and alt-texts.txt. */
async function carouselFiles(deps: ExportDeps, carousel: CarouselRow): Promise<Zippable> {
  const slides = await renderCarouselSlides(deps, carousel);
  const files: Zippable = {};
  slides.forEach((jpeg, index) => {
    files[`slide-${String(index + 1).padStart(2, "0")}.jpg`] = [jpeg, { level: 0 }];
  });
  files["caption.txt"] = strToU8(`${postText(carousel)}\n`);
  files["alt-texts.txt"] = strToU8(slideAltTexts(carousel, slides.length).map((text, index) =>
    `${String(index + 1).padStart(2, "0")}: ${text}\n`).join(""));
  return files;
}

const offerTitle = async (db: Database, offerId: string) =>
  (await db.get<{ title: string }>("SELECT title FROM offers WHERE id = ?", [offerId]))?.title;

/** An approved carousel as `<slug>-<language>.zip`. */
export async function exportCarousel(deps: ExportDeps, carouselId: string): Promise<{ filename: string; zip: Uint8Array }> {
  const carousel = await deps.db.get<CarouselRow>("SELECT * FROM carousels WHERE id = ?", [carouselId]);
  if (!carousel) throw new ExportError("Not found", 404);
  if (carousel.status !== "approved") throw new ExportError("Карусель не утверждена — утвердите её, чтобы скачать.", 409);
  const files = await carouselFiles(deps, carousel);
  return { filename: `${slugify(await offerTitle(deps.db, carousel.offer_id) ?? "")}-${carousel.language}.zip`, zip: zipSync(files) };
}

/**
 * The offer's newest carousel per language, each in a folder named by its language,
 * as `<slug>-carousels.zip`. A language whose newest carousel is a draft is left out.
 */
export async function exportOffer(deps: ExportDeps, offerId: string): Promise<{ filename: string; zip: Uint8Array }> {
  const title = await offerTitle(deps.db, offerId);
  if (title === undefined) throw new ExportError("Not found", 404);
  const carousels = await deps.db.query<CarouselRow>(
    `SELECT c.* FROM carousels c JOIN generations g ON g.id = c.generation_id
     WHERE c.offer_id = ? ORDER BY g.rowid DESC, c.rowid`, [offerId]);
  const newest = carousels.filter((carousel, index) => carousels.findIndex((other) => other.language === carousel.language) === index);
  const approved = newest.filter((carousel) => carousel.status === "approved");
  if (approved.length === 0) throw new ExportError("Нет утверждённых каруселей.", 409);
  const folders: Zippable = {};
  for (const carousel of approved) folders[carousel.language] = await carouselFiles(deps, carousel);
  return { filename: `${slugify(title)}-carousels.zip`, zip: zipSync(folders) };
}
