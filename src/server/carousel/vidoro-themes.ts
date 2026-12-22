// The VIDORO themes. One family (Commissioner, with Spectral for Limestone) and
// one wordmark, four compositions: Night — photo above, text below; Light —
// text above, photo below; Limestone — photo off the right edge; Obsidian —
// text over a full-bleed photo.

import { VIDORO_LIGHT_THEME_ID, VIDORO_THEME_ID } from "../../shared/carousel-theme-ids.js";
import { H, SAMPLE, W, frame, photo, shade, standing, text, type Frame } from "./theme-parts.js";

export const LIMESTONE_THEME_ID = "theme-vidoro-limestone";
export const OBSIDIAN_THEME_ID = "theme-vidoro-obsidian";

const SANS = { fontFamily: "Commissioner", fontWeight: "600" };
const SERIF = { fontFamily: "Spectral", fontWeight: "500" };
const BODY = { fontFamily: "Commissioner", fontWeight: "500" };

const wordmark = (color: string, box: Frame, textAlign = "left") =>
  text("wordmark", "VIDORO", box, { ...SANS, fontWeight: "700", fill: color, fontSize: 36, charSpacing: 200, textAlign });
/** Bottom right, on the price's or the contact's line. */
const signature = (color: string) => wordmark(color, standing(740, 1264, 260, 42), "right");

function night() {
  const [navy, ivory, muted, copper, ph] = ["#0d1b2a", "#e9e6dd", "#b4bfd4", "#d9965a", "#5d6b7a"];
  const bg = { background: navy };
  return [
    { title: "Cover", canvas: { ...bg, objects: [
      photo("cover_photo", 0, 0, W, 750, ph),
      text("headline", "Svetlý byt s\u00a0výhľadom", standing(80, 1060, 920, 262), { ...SANS, fill: ivory, fontSize: 76, lineHeight: 1, maxLines: 3 }, "headline"),
      text("subline", "Predaj, Bratislava, 85\u00a0m²", frame(80, 1076, 920, 88), { ...BODY, fill: muted, fontSize: 40, maxLines: 2 }, "subline"),
      text("price", SAMPLE.price, standing(80, 1270, 640, 64), { ...SANS, fill: copper, fontSize: 56, maxLines: 1 }, "price"),
      signature(ivory),
    ] } },
    { title: "Gallery", canvas: { ...bg, objects: [
      photo("left_photo", 0, 0, W, 810, ph),
      photo("right_photo", 270, 826, 810, 524, ph),
    ] } },
    { title: "CTA", canvas: { ...bg, objects: [
      photo("cta_photo", 0, 0, W, 640, ph),
      text("cta-title", "Dohodnite si obhliadku", standing(80, 1010, 920, 260), { ...SANS, fill: ivory, fontSize: 88, lineHeight: 1, maxLines: 3 }, "cta_title"),
      text("cta-button", "Napíšte nám", frame(80, 1050, 920, 54), { ...BODY, fill: muted, fontSize: 44, maxLines: 1 }, "cta_button"),
      text("contact", SAMPLE.phone, frame(80, 1112, 920, 108), { ...SANS, fill: copper, fontSize: 48, maxLines: 2 }, "contact"),
      signature(ivory),
    ] } },
  ];
}

function light() {
  const [paper, navy, muted, copper, ph] = ["#f1f3f4", "#0d1b2a", "#3f5066", "#8f4e24", "#b9c2c9"];
  const bg = { background: paper };
  return [
    { title: "Cover", canvas: { ...bg, objects: [
      wordmark(navy, frame(80, 92, 300, 42)),
      text("price", SAMPLE.price, frame(420, 80, 580, 60), { ...SANS, fill: copper, fontSize: 52, textAlign: "right", maxLines: 1 }, "price"),
      text("headline", "Svetlý byt s\u00a0výhľadom", standing(80, 478, 920, 275), { ...SANS, fill: navy, fontSize: 80, lineHeight: 1, maxLines: 3 }, "headline"),
      text("subline", "Predaj, Bratislava, 85\u00a0m²", frame(80, 496, 920, 88), { ...BODY, fill: muted, fontSize: 40, maxLines: 2 }, "subline"),
      photo("cover_photo", 0, 624, W, 726, ph),
    ] } },
    { title: "Gallery", canvas: { ...bg, objects: [
      photo("left_photo", 80, 80, 452, 960, ph),
      photo("right_photo", 548, 310, 452, 960, ph),
    ] } },
    { title: "CTA", canvas: { ...bg, objects: [
      wordmark(navy, frame(80, 92, 300, 42)),
      text("cta-title", "Dohodnite si obhliadku", standing(80, 492, 920, 290), { ...SANS, fill: navy, fontSize: 84, lineHeight: 1, maxLines: 3 }, "cta_title"),
      text("cta-button", "Napíšte nám", frame(80, 528, 920, 54), { ...BODY, fill: muted, fontSize: 44, maxLines: 1 }, "cta_button"),
      text("contact", SAMPLE.phone, frame(80, 590, 920, 108), { ...SANS, fill: copper, fontSize: 48, maxLines: 2 }, "contact"),
      photo("cta_photo", 0, 730, W, 620, ph),
    ] } },
  ];
}

function limestone() {
  const [stone, ink, moss, pale, ph] = ["#d5d3ca", "#1e2620", "#3e4d3d", "#eceadf", "#a5a79b"];
  return [
    { title: "Cover", canvas: { background: stone, objects: [
      photo("cover_photo", 240, 0, 840, 850, ph),
      text("headline", "Vila nad\u00a0morom", standing(80, 1066, 920, 200), { ...SERIF, fill: ink, fontSize: 100, lineHeight: 0.96, maxLines: 2 }, "headline"),
      text("subline", "Pernera, 180\u00a0m²", frame(80, 1082, 920, 88), { ...BODY, fill: moss, fontSize: 40, maxLines: 2 }, "subline"),
      text("price", SAMPLE.price, standing(80, 1270, 640, 62), { ...BODY, fill: ink, fontSize: 52, maxLines: 1 }, "price"),
      signature(ink),
    ] } },
    { title: "Gallery", canvas: { background: stone, objects: [
      photo("left_photo", 0, 0, 760, 850, ph),
      photo("right_photo", 460, 866, 620, 484, ph),
    ] } },
    { title: "CTA", canvas: { background: moss, objects: [
      photo("cta_photo", 240, 0, 840, 600, ph),
      text("cta-title", "Súkromná obhliadka", standing(80, 990, 920, 320), { ...SERIF, fill: pale, fontSize: 108, lineHeight: 0.96, maxLines: 3 }, "cta_title"),
      text("cta-button", "Dohodnite si termín", frame(80, 1042, 920, 54), { ...BODY, fill: pale, fontSize: 44, maxLines: 1 }, "cta_button"),
      text("contact", SAMPLE.phone, frame(80, 1104, 920, 108), { ...SANS, fill: pale, fontSize: 48, maxLines: 2 }, "contact"),
      signature(pale),
    ] } },
  ];
}

function obsidian() {
  const [dark, white, silver, ph] = ["#111417", "#f4f0e9", "#c8d0d2", "#515e64"];
  const bg = { background: dark };
  return [
    { title: "Cover", canvas: { ...bg, objects: [
      photo("cover_photo", 0, 0, W, H, ph),
      shade("shade-top", 0, 760, "17,20,23", [[0, 0.86], [0.55, 0.68], [1, 0]]),
      shade("shade-bottom", 960, 390, "17,20,23", [[0, 0], [0.38, 0.7], [1, 0.9]]),
      text("headline", "Vila nad\u00a0morom", frame(80, 88, 920, 320), { ...SANS, fill: white, fontSize: 104, lineHeight: 1, maxLines: 3 }, "headline"),
      text("subline", "Pernera, 180\u00a0m²", standing(80, 1190, 920, 88), { ...BODY, fill: silver, fontSize: 40, maxLines: 2 }, "subline"),
      text("price", SAMPLE.price, standing(80, 1270, 640, 64), { ...SANS, fill: white, fontSize: 56, maxLines: 1 }, "price"),
      signature(white),
    ] } },
    { title: "Gallery", canvas: { ...bg, objects: [
      photo("left_photo", 80, 80, 920, 587, ph),
      photo("right_photo", 80, 683, 920, 587, ph),
    ] } },
    { title: "CTA", canvas: { ...bg, objects: [
      text("cta-title", "Súkromná obhliadka", frame(80, 88, 920, 330), { ...SANS, fill: white, fontSize: 96, lineHeight: 1, maxLines: 3 }, "cta_title"),
      photo("cta_photo", 80, 470, 920, 570, ph),
      text("cta-button", "Dohodnite si termín", frame(80, 1078, 920, 54), { ...BODY, fill: silver, fontSize: 44, maxLines: 1 }, "cta_button"),
      text("contact", SAMPLE.phone, frame(80, 1138, 920, 60), { ...SANS, fill: white, fontSize: 48, maxLines: 1 }, "contact"),
      signature(silver),
    ] } },
  ];
}

export const vidoroThemes = () => [
  { id: VIDORO_THEME_ID, name: "VIDORO · Night", pages: night() },
  { id: VIDORO_LIGHT_THEME_ID, name: "VIDORO · Light", pages: light() },
  { id: LIMESTONE_THEME_ID, name: "VIDORO · Limestone", pages: limestone() },
  { id: OBSIDIAN_THEME_ID, name: "VIDORO · Obsidian", pages: obsidian() },
];
