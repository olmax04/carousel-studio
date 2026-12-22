import { rocsLogo } from "./rocs-global-logo.js";
import { H, SAMPLE, W, frame, photo, shade, standing, text } from "./theme-parts.js";

// Based on visible public covers from @rocsglobal.sk, not on unseen slides:
// navy, ivory and gold, Playfair Display next to the logo's own high-contrast
// letters. The profile grid crops the sides, so the brand and headline sit inboard.
export const ROCS_SIGNATURE_ID = "theme-rocs-signature";
export const ROCS_OFFER_ID = "theme-rocs-offer";

const NAVY = "#102a4c";
const NAVY_RGB = "10,21,36";
const IVORY = "#f7f1e7";
const GOLD = "#d3b26a";
const SERIF = { fontFamily: "Playfair Display", fontWeight: "500" };
const BODY = { fontFamily: "Inter", fontWeight: "500" };

function mark(onDark: boolean, left: number, top: number, width: number) {
  // Fabric's width and height are the source crop. Keep the whole SVG and
  // scale the object to its visual size to avoid cutting off the wordmark.
  const scale = width / 360;
  return { type: "Image", layerId: "rocs-global-logo", ...frame(left, top, 360, 330),
    scaleX: scale, scaleY: scale, src: rocsLogo(onDark) };
}

/** Centred like the brand's covers: logo and headline above, facts below, the photo clear between them. */
function signature() {
  const bg = { background: NAVY };
  const ph = "#6d8491";
  const centred = { textAlign: "center" };
  return [
    { title: "Cover", canvas: { ...bg, objects: [
      photo("cover_photo", 0, 0, W, H, ph),
      shade("top-shade", 0, 800, NAVY_RGB, [[0, 0.86], [0.62, 0.66], [1, 0]]),
      shade("bottom-shade", 930, 420, NAVY_RGB, [[0, 0], [0.35, 0.7], [1, 0.92]]),
      mark(true, 465, 84, 150),
      text("headline", "Vila nad\u00a0morom", frame(80, 254, 920, 220), { ...SERIF, ...centred, fill: IVORY, fontSize: 100, lineHeight: 1, maxLines: 2 }, "headline"),
      text("subline", "Severný Cyprus, výhľad na\u00a0more", standing(80, 1184, 920, 88), { ...BODY, ...centred, fill: IVORY, fontSize: 40, maxLines: 2 }, "subline"),
      text("price", SAMPLE.price, standing(80, 1268, 920, 66), { ...BODY, ...centred, fontWeight: "600", fill: GOLD, fontSize: 56, maxLines: 1 }, "price"),
    ] } },
    { title: "Gallery", canvas: { ...bg, objects: [
      photo("left_photo", 0, 0, W, 667, ph),
      photo("right_photo", 0, 683, W, 667, ph),
    ] } },
    { title: "CTA", canvas: { ...bg, objects: [
      photo("cta_photo", 0, 0, W, H, ph),
      shade("cta-shade", 250, 1100, NAVY_RGB, [[0, 0], [0.36, 0.72], [1, 0.95]]),
      mark(true, 465, 640, 150),
      text("cta-title", "Dohodnite si obhliadku", standing(80, 1040, 920, 220), { ...SERIF, ...centred, fill: IVORY, fontSize: 92, lineHeight: 1, maxLines: 2 }, "cta_title"),
      text("cta-button", "Napíšte nám", frame(80, 1082, 920, 54), { ...BODY, ...centred, fill: IVORY, fontSize: 44, maxLines: 1 }, "cta_button"),
      text("contact", "rocsglobal.eu", frame(80, 1146, 920, 108), { ...BODY, ...centred, fontWeight: "600", fill: GOLD, fontSize: 48, maxLines: 2 }, "contact"),
    ] } },
  ];
}

/**
 * The price as the loudest thing on an ivory sheet. Every slide opens with a
 * 1080 × 720 photo (3:2, so a camera photo is not cropped) and has the logo in
 * the same corner: swiping changes the content, not the frame.
 */
function offer() {
  const bg = { background: IVORY };
  const ph = "#c4bcae";
  const LEAD = 720;
  const logo = (onDark: boolean) => mark(onDark, 860, 1136, 140);
  return [
    { title: "Cover", canvas: { ...bg, objects: [
      photo("cover_photo", 0, 0, W, LEAD, ph),
      text("headline", "Apartmán pri\u00a0mori", standing(80, 980, 920, 200), { ...SERIF, fill: NAVY, fontSize: 88, lineHeight: 1, maxLines: 2 }, "headline"),
      text("subline", "Severný Cyprus, výhľad na\u00a0more", frame(80, 1000, 920, 88), { ...BODY, fill: NAVY, fontSize: 40, maxLines: 2 }, "subline"),
      text("price", SAMPLE.price, standing(80, 1270, 740, 124), { ...BODY, fontWeight: "700", fill: NAVY, fontSize: 108, lineHeight: 1, maxLines: 1 }, "price"),
      logo(false),
    ] } },
    { title: "Gallery", canvas: { ...bg, objects: [
      photo("left_photo", 0, 0, W, LEAD, ph),
      photo("right_photo", 0, LEAD + 16, 800, H - LEAD - 16, ph),
      logo(false),
    ] } },
    { title: "CTA", canvas: { background: NAVY, objects: [
      photo("cta_photo", 0, 0, W, LEAD, "#6d8491"),
      text("cta-title", "Dohodnite si obhliadku", standing(80, 1010, 920, 200), { ...SERIF, fill: IVORY, fontSize: 88, lineHeight: 1, maxLines: 2 }, "cta_title"),
      text("cta-button", "Napíšte nám", frame(80, 1054, 740, 54), { ...BODY, fill: IVORY, fontSize: 44, maxLines: 1 }, "cta_button"),
      text("contact", "rocsglobal.eu", frame(80, 1118, 740, 120), { ...BODY, fontWeight: "600", fill: GOLD, fontSize: 52, maxLines: 2 }, "contact"),
      logo(true),
    ] } },
  ];
}

export const rocsThemes = () => [
  { id: ROCS_SIGNATURE_ID, name: "ROCS Global · Signature", pages: signature() },
  { id: ROCS_OFFER_ID, name: "ROCS Global · Offer", pages: offer() },
];
