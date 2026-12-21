import { ROCS_OFFER_ID, ROCS_SIGNATURE_ID } from "../../shared/carousel-theme-ids.js";
import { frame, photo, rect, text } from "./luxury-themes.js";
import { rocsLogo } from "./rocs-global-logo.js";

// Based on visible public covers from @rocsglobal.sk, not on unseen slides.
// The CROPPED grid can hide edges, so the cover's brand and headline sit inboard.
// Drawn for 1080 × 1350; on a taller page (3:4) the bottom block moves down by `d`.
export { ROCS_OFFER_ID, ROCS_SIGNATURE_ID };

const W = 1080;
const BASE_H = 1350;
const NAVY = "#102a4c";
const IVORY = "#f7f1e7";
const GOLD = "#c5a45d";
const INSET = "#d5cdc0";
const SERIF = { fontFamily: "Playfair Display", fontWeight: "500" };

function mark(onDark: boolean, left: number, top: number, width: number) {
  // Fabric's width and height are the source crop. Keep the whole SVG and
  // scale the object to its visual size to avoid cutting off the wordmark.
  const scale = width / 360;
  return { type: "Image", layerId: "rocs-global-logo", ...frame(left, top, 360, 330),
    scaleX: scale, scaleY: scale, src: rocsLogo(onDark) };
}

function shade(layerId: string, top: number, height: number, from: number, to: number) {
  return rect(layerId, 0, top, W, height, {
    type: "linear", gradientUnits: "pixels", coords: { x1: 0, y1: 0, x2: 0, y2: height },
    colorStops: [{ offset: 0, color: `rgba(10,21,36,${from})` }, { offset: 1, color: `rgba(10,21,36,${to})` }],
  });
}

function signature(H: number) {
  const d = H - BASE_H;
  const half = (H - 8) / 2;
  const bg = { background: NAVY };
  return [
    { title: "Cover", canvas: { ...bg, objects: [
      photo("cover_photo", 0, 0, W, H, "#6d8491"), shade("top-shade", 0, 740, 0.83, 0),
      mark(true, 476, 116, 128),
      text("headline", "Vila nad morom", frame(80, 270, 920, 224),
        { ...SERIF, fill: IVORY, fontSize: 93, textAlign: "center", charSpacing: 42, maxLines: 2 }, "headline"),
      rect("gold-rule", 500, 515, 80, 3, GOLD),
      text("subline", "SEVERNÝ CYPRUS · VÝHĽAD NA MORE", frame(100, 549, 880, 68),
        { fill: IVORY, fontSize: 27, textAlign: "center", charSpacing: 125, maxLines: 2 }, "subline"),
      shade("price-shade", 1020 + d, 330, 0, 0.93),
      text("price", "£485 000", frame(80, 1170 + d, 920, 69),
        { fill: IVORY, fontSize: 48, textAlign: "center", maxLines: 1 }, "price"),
    ] } },
    { title: "Gallery", canvas: { ...bg, objects: [
      photo("left_photo", 0, 0, W, half, "#6d8491"),
      photo("right_photo", 0, half + 8, W, half, "#6d8491"),
      rect("gold-divider", 0, half, W, 8, GOLD),
    ] } },
    { title: "CTA", canvas: { ...bg, objects: [
      photo("cta_photo", 0, 0, W, H, "#6d8491"),
      shade("cta-shade", 340, 1010 + d, 0.06, 0.99),
      mark(true, 484, 657 + d, 112),
      text("cta-title", "Dohodnite si obhliadku", frame(80, 790 + d, 920, 214),
        { ...SERIF, fill: IVORY, fontSize: 78, textAlign: "center", maxLines: 2 }, "cta_title"),
      rect("cta-bar", 210, 1040 + d, 660, 84, GOLD),
      text("cta-button", "Napíšte nám", frame(230, 1063 + d, 620, 43),
        { fill: NAVY, fontSize: 35, fontWeight: "700", textAlign: "center", maxLines: 1 }, "cta_button"),
      text("contact", "rocsglobal.eu", frame(80, 1184 + d, 920, 75),
        { fill: IVORY, fontSize: 27, textAlign: "center", maxLines: 2 }, "contact"),
    ] } },
    // Full-bleed panorama with a gold rule running across the seams near the bottom.
    { title: "Panorama", canvas: { ...bg, objects: [
      photo("panorama_photo", 0, 0, W, H, "#6d8491"),
      shade("panorama-shade", 1020 + d, 330, 0, 0.6),
      rect("seam-rule", 0, 1180 + d, W, 3, GOLD),
    ] } },
  ];
}

function offer(H: number) {
  const d = H - BASE_H;
  const bg = { background: IVORY };
  return [
    { title: "Cover", canvas: { ...bg, objects: [
      photo("cover_photo", 0, 0, W, 854 + d, INSET), shade("logo-shade", 0, 470, 0.76, 0),
      mark(true, 89, 105, 121),
      rect("copper-divider", 0, 850 + d, W, 6, GOLD),
      text("subline", "SEVERNÝ CYPRUS · VÝHĽAD NA MORE", frame(80, 892 + d, 920, 60),
        { fill: NAVY, fontSize: 25, fontWeight: "600", charSpacing: 118, maxLines: 2 }, "subline"),
      text("headline", "Apartmán pri mori", frame(80, 968 + d, 920, 158),
        { ...SERIF, fill: NAVY, fontSize: 70, maxLines: 2 }, "headline"),
      text("price", "£485 000", frame(80, 1170 + d, 920, 92),
        { fill: NAVY, fontSize: 72, fontWeight: "700", maxLines: 1 }, "price"),
    ] } },
    { title: "Gallery", canvas: { ...bg, objects: [
      mark(false, 80, 93, 88),
      rect("header-rule", 212, 150, 788, 3, GOLD),
      photo("left_photo", 80, 213, 920, 502 + d / 2, INSET),
      photo("right_photo", 80, 738 + d / 2, 920, 512 + d / 2, INSET),
    ] } },
    { title: "CTA", canvas: { ...bg, objects: [
      photo("cta_photo", 0, 0, W, 644 + d, INSET),
      mark(false, 80, 681 + d, 114),
      rect("logo-rule", 234, 748 + d, 766, 3, GOLD),
      text("cta-title", "Dohodnite si obhliadku", frame(80, 810 + d, 920, 156),
        { ...SERIF, fill: NAVY, fontSize: 69, maxLines: 2 }, "cta_title"),
      rect("navy-bar", 80, 1014 + d, 920, 91, NAVY),
      text("cta-button", "Napíšte nám", frame(110, 1039 + d, 860, 46),
        { fill: IVORY, fontSize: 35, fontWeight: "600", maxLines: 1 }, "cta_button"),
      text("contact", "rocsglobal.eu", frame(80, 1170 + d, 920, 85),
        { fill: NAVY, fontSize: 30, maxLines: 2 }, "contact"),
    ] } },
  ];
}

export const rocsThemes = (H = BASE_H) => [
  { id: ROCS_SIGNATURE_ID, name: "ROCS Global · Signature", pages: signature(H) },
  { id: ROCS_OFFER_ID, name: "ROCS Global · Offer", pages: offer(H) },
];
