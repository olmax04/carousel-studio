// Alternate editorial treatments for the same offer fields. Coordinates are
// Fabric canvas pixels drawn for 1080 × 1350; for a taller page (3:4, 1440)
// what hangs from the bottom moves down by the extra height `d` and the photo
// above it grows by as much. The text keeps an 80px safe zone.

import { LIMESTONE_THEME_ID, OBSIDIAN_THEME_ID } from "../../shared/carousel-theme-ids.js";

export { LIMESTONE_THEME_ID, OBSIDIAN_THEME_ID };

const W = 1080;
const BASE_H = 1350;
const INK = "#222823";
const PAPER = "#eee9de";
const MOSS = "#526250";
const DARK = "#111417";
const WHITE = "#f4f0e9";
const SILVER = "#bdc7c9";

export const frame = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });
export const rect = (layerId: string, left: number, top: number, width: number, height: number, fill: unknown) =>
  ({ type: "Rect", layerId, ...frame(left, top, width, height), fill, strokeWidth: 0 });
const gradient = (height: number) => ({
  type: "linear", gradientUnits: "pixels", coords: { x1: 0, y1: 0, x2: 0, y2: height },
  colorStops: [{ offset: 0, color: "rgba(17,20,23,0)" }, { offset: 1, color: "rgba(17,20,23,0.96)" }],
});
export const text = (layerId: string, label: string, box: ReturnType<typeof frame>,
  style: { fill: string; fontSize: number; fontFamily?: string; maxLines?: number; fontWeight?: string; charSpacing?: number; textAlign?: string },
  fieldName?: string) => ({
  type: "Textbox", layerId, ...(fieldName ? { fieldName } : {}), text: label, ...box,
  scaleX: 1, scaleY: 1, fontFamily: "Inter", lineHeight: 1.04, ...style,
});

export function photo(fieldName: string, left: number, top: number, width: number, height: number, color: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${color}"/></svg>`;
  return { type: "Image", layerId: fieldName, fieldName, ...frame(left, top, width, height),
    src: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`, scaleX: 1, scaleY: 1, cropX: 0, cropY: 0 };
}

const lettermark = (color: string) => text("wordmark", "VIDORO", frame(80, 84, 300, 34),
  { fill: color, fontSize: 24, fontWeight: "600", charSpacing: 285 });
const accentLine = (color: string) => rect("brand-accent", 922, 101, 78, 3, color);
const serif = { fontFamily: "Playfair Display", fontWeight: "500" };

function limestone(H: number) {
  const d = H - BASE_H;
  const ph = "#c9c4b8";
  const bg = { background: PAPER };
  const top = () => [lettermark(INK), accentLine(MOSS), rect("rule", 80, 137, 920, 2, MOSS)];
  return [
    { title: "Cover", canvas: { ...bg, objects: [
      ...top(),
      photo("cover_photo", 80, 176, 920, 624 + d, ph),
      text("subline", "PERNERA · 180 M²", frame(80, 844 + d, 920, 61),
        { fill: MOSS, fontSize: 26, fontWeight: "600", charSpacing: 105, maxLines: 2 }, "subline"),
      text("headline", "Villa nad morom", frame(80, 917 + d, 920, 230),
        { ...serif, fill: INK, fontSize: 92, maxLines: 2 }, "headline"),
      rect("price-rule", 80, 1170 + d, 920, 2, MOSS),
      text("price", "€485 000", frame(80, 1205 + d, 920, 61),
        { fill: INK, fontSize: 47, maxLines: 1, textAlign: "right" }, "price"),
    ] } },
    { title: "Gallery", canvas: { ...bg, objects: [
      ...top(),
      photo("left_photo", 80, 180, 638, 792 + d, ph),
      rect("photo-mat", 554, 799 + d, 446, 431, PAPER),
      photo("right_photo", 578, 823 + d, 422, 407, ph),
      rect("folio-rule", 80, 1218 + d, 226, 2, MOSS),
    ] } },
    { title: "CTA", canvas: { ...bg, objects: [
      ...top(),
      photo("cta_photo", 80, 180, 920, 502 + d, ph),
      text("cta-title", "Súkromná obhliadka", frame(80, 750 + d, 920, 235),
        { ...serif, fill: INK, fontSize: 85, maxLines: 2 }, "cta_title"),
      rect("cta-bar", 80, 1019 + d, 920, 93, INK),
      text("cta-button", "Dohodnite si termín", frame(104, 1045 + d, 872, 40),
        { fill: WHITE, fontSize: 31, fontWeight: "600", charSpacing: 55, maxLines: 1 }, "cta_button"),
      text("contact", "+421 900 000 000", frame(80, 1186 + d, 920, 75),
        { fill: MOSS, fontSize: 27, maxLines: 2 }, "contact"),
    ] } },
  ];
}

function obsidian(H: number) {
  const d = H - BASE_H;
  const ph = "#515e64";
  const bg = { background: DARK };
  const keyline = (name: string, top: number) => rect(name, 80, top, 920, 2, SILVER);
  return [
    { title: "Cover", canvas: { ...bg, objects: [
      photo("cover_photo", 0, 0, W, H, ph),
      rect("shade-bottom", 0, 380, W, 970 + d, gradient(970 + d)),
      rect("shade-top", 0, 0, W, 240, {
        ...gradient(240), colorStops: [{ offset: 0, color: "rgba(17,20,23,0.8)" }, { offset: 1, color: "rgba(17,20,23,0)" }],
      }),
      lettermark(WHITE), accentLine(WHITE),
      text("subline", "PERNERA · 180 M²", frame(80, 790 + d, 920, 67),
        { fill: SILVER, fontSize: 27, fontWeight: "600", charSpacing: 110, maxLines: 2 }, "subline"),
      text("headline", "Villa nad morom", frame(80, 871 + d, 920, 220),
        { fill: WHITE, fontSize: 94, fontWeight: "600", maxLines: 2 }, "headline"),
      keyline("price-rule", 1164 + d),
      text("price", "€485 000", frame(80, 1202 + d, 920, 66),
        { fill: WHITE, fontSize: 48, maxLines: 1 }, "price"),
    ] } },
    { title: "Gallery", canvas: { ...bg, objects: [
      lettermark(WHITE), accentLine(WHITE), keyline("header-rule", 140),
      photo("left_photo", 80, 183, 920, 551 + d / 2, ph),
      photo("right_photo", 382, 758 + d / 2, 618, 484 + d / 2, ph),
      rect("folio-rule", 80, 1241 + d, 240, 2, SILVER),
    ] } },
    { title: "CTA", canvas: { ...bg, objects: [
      lettermark(WHITE), accentLine(WHITE), keyline("header-rule", 140),
      photo("cta_photo", 80, 184, 920, 550 + d, ph),
      text("cta-title", "Súkromná obhliadka", frame(80, 787 + d, 920, 212),
        { fill: WHITE, fontSize: 86, fontWeight: "600", maxLines: 2 }, "cta_title"),
      keyline("cta-rule", 1023 + d),
      text("cta-button", "Dohodnite si termín", frame(80, 1055 + d, 830, 64),
        { fill: WHITE, fontSize: 40, fontWeight: "500", maxLines: 1 }, "cta_button"),
      text("cta-arrow", "↗", frame(927, 1051 + d, 73, 62),
        { fill: SILVER, fontSize: 43, textAlign: "right" }),
      text("contact", "+421 900 000 000", frame(80, 1190 + d, 920, 75),
        { fill: SILVER, fontSize: 27, maxLines: 2 }, "contact"),
    ] } },
    // Full-bleed panorama under the same dark shade, a silver keyline running across every seam.
    { title: "Panorama", canvas: { ...bg, objects: [
      photo("panorama_photo", 0, 0, W, H, ph),
      rect("shade-bottom", 0, 380, W, 970 + d, gradient(970 + d)),
      rect("seam-keyline", 0, 1164 + d, W, 2, SILVER),
    ] } },
  ];
}

export const luxuryThemes = (H = BASE_H) => [
  { id: LIMESTONE_THEME_ID, name: "VIDORO · Limestone", pages: limestone(H) },
  { id: OBSIDIAN_THEME_ID, name: "VIDORO · Obsidian", pages: obsidian(H) },
];
