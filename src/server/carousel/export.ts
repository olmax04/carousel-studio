// Export of approved carousels: Instagram-ready JPEG slides, caption and alt texts in a ZIP.
// Red-phase stub: signatures only. The export is still to be written.

export interface InstagramJpegOptions {
  /** Largest allowed file in bytes; Instagram's 8 MB limit when left out. */
  maxBytes?: number;
  /** Encodes the PNG as JPEG at the given quality; the sharp pipeline when left out (tests inject it). */
  encode?: (png: Uint8Array, quality: number) => Promise<Uint8Array>;
}

/**
 * The rendered PNG as a baseline sRGB JPEG of the same size: quality 95, 4:4:4 chroma,
 * no metadata, transparency on white. Over the size limit it is re-encoded at 90, then 85;
 * still over, it is refused with an error naming the limit.
 */
export async function toInstagramJpeg(png: Uint8Array, options: InstagramJpegOptions = {}): Promise<Uint8Array> {
  void png;
  void options;
  throw new Error("toInstagramJpeg is not implemented yet.");
}

/** An offer title as a file name part: transliterated to [a-z0-9-], "carousel" when nothing is left. */
export function slugify(title: string): string {
  void title;
  throw new Error("slugify is not implemented yet.");
}

/** `attachment` with an ASCII filename and the exact name as RFC 5987 `filename*=UTF-8''…`. */
export function contentDisposition(filename: string): string {
  void filename;
  throw new Error("contentDisposition is not implemented yet.");
}
