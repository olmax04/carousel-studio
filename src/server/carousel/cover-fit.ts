// Fits a photo into a template image slot the way CSS object-fit: cover does.
// Filling an image field only swaps `src`, so without this a photo of another
// aspect ratio would be stretched into the slot's box.

/** What cover-fit writes on the image object: the source crop (photo px) and the scale that keeps the slot's box. */
export interface CoverCrop {
  cropX: number;
  cropY: number;
  width: number;
  height: number;
  scaleX: number;
  scaleY: number;
}

interface ImageBox {
  width?: unknown;
  height?: unknown;
  scaleX?: unknown;
  scaleY?: unknown;
}

const num = (value: unknown, fallback: number) => (typeof value === "number" ? value : fallback);

function displayedBox(image: ImageBox) {
  return { width: num(image.width, 0) * num(image.scaleX, 1), height: num(image.height, 0) * num(image.scaleY, 1) };
}

/**
 * Returns the image object with a centred crop of the photo that has the slot's
 * aspect ratio; the displayed box (width·scaleX × height·scaleY) and position stay as they were.
 */
export function coverFit<T extends object>(image: T, photoWidth: number, photoHeight: number): T & CoverCrop {
  const box = displayedBox(image as ImageBox);
  const scale = Math.max(box.width / photoWidth, box.height / photoHeight);
  const width = box.width / scale;
  const height = box.height / scale;
  return { ...image, cropX: (photoWidth - width) / 2, cropY: (photoHeight - height) / 2, width, height, scaleX: scale, scaleY: scale };
}

/** Like object-fit: contain, for logos: the whole image, scaled down to fit inside the slot from its top-left corner. */
export function containFit<T extends object>(image: T, imageWidth: number, imageHeight: number): T & CoverCrop {
  const box = displayedBox(image as ImageBox);
  const scale = Math.min(box.width / imageWidth, box.height / imageHeight);
  return { ...image, cropX: 0, cropY: 0, width: imageWidth, height: imageHeight, scaleX: scale, scaleY: scale };
}
