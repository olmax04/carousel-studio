// The pieces built-in themes are made of. Coordinates are 1080 × 1350 Fabric
// canvas pixels.

export const W = 1080;
export const H = 1350;

export interface Frame { left: number; top: number; width: number; height: number; originY?: "bottom" | "center" }

export const frame = (left: number, top: number, width: number, height: number): Frame => ({ left, top, width, height });
/** A text frame that stands on `bottom` and grows upwards, so a one-line title leaves no hole under it. */
export const standing = (left: number, bottom: number, width: number, height: number): Frame =>
  ({ left, top: bottom, width, height, originY: "bottom" });

export const rect = (layerId: string, left: number, top: number, width: number, height: number, fill: unknown) =>
  ({ type: "Rect", layerId, ...frame(left, top, width, height), fill, strokeWidth: 0 });

/** A full-width vertical shade over a photo; stops are [offset, opacity]. */
export const shade = (layerId: string, top: number, height: number, rgb: string, stops: [number, number][]) =>
  rect(layerId, 0, top, W, height, {
    type: "linear", gradientUnits: "pixels", coords: { x1: 0, y1: 0, x2: 0, y2: height },
    colorStops: stops.map(([offset, opacity]) => ({ offset, color: `rgba(${rgb},${opacity})` })),
  });

export interface TextStyle {
  fill: string; fontSize: number; fontFamily?: string; fontWeight?: string; lineHeight?: number;
  maxLines?: number; charSpacing?: number; textAlign?: string;
}

export const text = (layerId: string, label: string, box: Frame, style: TextStyle, fieldName?: string) => ({
  type: "Textbox", layerId, ...(fieldName ? { fieldName } : {}), text: label, ...box,
  scaleX: 1, scaleY: 1, fontFamily: "Inter", lineHeight: 1.08, ...style,
});

/** A photo slot, a flat colour until it is filled. */
export function photo(fieldName: string, left: number, top: number, width: number, height: number, color: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${color}"/></svg>`;
  return { type: "Image", layerId: fieldName, fieldName, ...frame(left, top, width, height),
    src: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`, scaleX: 1, scaleY: 1, cropX: 0, cropY: 0 };
}

/** What the sample texts of the themes say, with the no-break spaces real texts have. */
export const SAMPLE = {
  price: "485\u00a0000\u00a0€",
  phone: "+421\u00a0900\u00a0000\u00a0000",
};
