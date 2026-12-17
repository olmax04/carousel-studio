// Fits a photo into a template image slot the way CSS object-fit: cover does.
// Red-phase stub: signature only.

/** What cover-fit writes on the image object: the source crop (photo px) and the scale that keeps the slot's box. */
export interface CoverCrop {
  cropX: number;
  cropY: number;
  width: number;
  height: number;
  scaleX: number;
  scaleY: number;
}

/**
 * Returns the image object with a centred crop of the photo that has the slot's
 * aspect ratio; the displayed box (width·scaleX × height·scaleY) and position stay as they were.
 */
export function coverFit<T extends object>(image: T, photoWidth: number, photoHeight: number): T & CoverCrop {
  void image;
  void photoWidth;
  void photoHeight;
  throw new Error("Not implemented: coverFit");
}
