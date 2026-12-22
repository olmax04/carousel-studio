// Concept themes: covers built around a generated scene. Their image fields
// scene_cutout, scene_poster, scene_object and scene_digits are filled from the
// offer's scene (scenes.ts), and a few texts come straight from the offer's
// facts (scene-texts.ts).
//
//   Full Frame   real photos edge to edge, the title in their sky or below; needs no scene
//   Cream & Gold paper, gold and pills; the house without its sky closes the set
//   Numbers      the area as tall windows into the property
//   Behind Roof  a huge word stands behind the house
//   Search       a search box in the photo's sky, the house in front of it, the listing as its result

import { digitWindows } from "./scene-image.js";
import { H, SAMPLE, W, frame, photo, rect, shade, standing, text, type Frame } from "./theme-parts.js";

export const SKYLINE_ID = "theme-concept-skyline";
export const CREAM_ID = "theme-concept-cream";
export const NUMBERS_ID = "theme-concept-numbers";
export const BEHIND_ID = "theme-concept-behind";
export const SEARCH_ID = "theme-concept-search";

const WHITE = "#ffffff";
const SANS = { fontFamily: "Montserrat", fontWeight: "500" };
const TEXT = { fontFamily: "Commissioner", fontWeight: "500" };
const SERIF = { fontFamily: "Spectral", fontWeight: "500" };
const centred = { textAlign: "center" };

const svg = (width: number, height: number, body: string) =>
  `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`).toString("base64")}`;
const picture = (layerId: string, box: Frame, src: string, fieldName?: string) =>
  ({ type: "Image", layerId, ...(fieldName ? { fieldName } : {}), ...box, src, scaleX: 1, scaleY: 1, cropX: 0, cropY: 0 });
const pill = (layerId: string, left: number, top: number, width: number, height: number, fill: string, radius = height / 2) =>
  ({ ...rect(layerId, left, top, width, height, fill), rx: radius, ry: radius });

// Until a scene is generated, the slots show a drawn house, so the theme's preview explains the idea.
const SKY = `<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5f83b4"/><stop offset="1" stop-color="#b9cbdc"/></linearGradient></defs>`;
const HOUSE = '<path d="M0 960H90V880H200V960H1080V1350H0Z" fill="#6f7f66"/><path d="M200 700H430V620H520V760H840V840H960V1130H200Z" fill="#d9d2c5"/>' +
  '<path d="M200 700H430V1130H200Z" fill="#8d867c"/><path d="M250 780H380V900H250ZM560 820H800V930H560ZM560 990H900V1130H560Z" fill="#3b4148"/><path d="M0 1130H1080V1350H0Z" fill="#4b4d4c"/>';

/** The brand kit's logo; without a kit the slot is removed. */
const logo = (left: number, top: number, color: string) => picture("logo", frame(left, top, 200, 80), svg(200, 80,
  `<rect x="1" y="1" width="198" height="78" fill="none" stroke="${color}" stroke-width="2" stroke-dasharray="6 6"/>` +
  `<text x="100" y="49" fill="${color}" font-family="sans-serif" font-size="26" text-anchor="middle">Logo</text>`), "logo");

const NIGHT = "18,30,48";

/** An object that leaves the slide together with the fact it belongs to. */
const withFact = <T extends object>(n: number, object: T) => ({ ...object, layerId: `fact_${n}_value-back` });
const FACTS = [["180", "m² plochy"], ["4", "izby"], ["2", "poschodie"]];

/** Strongest behind the smaller text under the title; buildCarousel sets its opacity to what the sky needs. */
const skyShade = (height: number) => ({ ...shade("sky-shade", 0, height, NIGHT, [[0, 0.6], [0.35, 0.9], [0.62, 1], [1, 0]]), opacity: 0.35 });

function skyline() {
  const bg = { background: "#1a2430" };
  const ph = "#8b98a5";
  const signature = () => [
    logo(80, 1190, WHITE),
    text("location", "Pernera", standing(420, 1212, 580, 44), { ...TEXT, fill: WHITE, fontSize: 38, textAlign: "right", maxLines: 1 }, "location"),
    text("price", SAMPLE.price, standing(420, 1274, 580, 56), { ...TEXT, fontWeight: "600", fill: WHITE, fontSize: 48, textAlign: "right", maxLines: 1 }, "price"),
  ];
  return [
    { title: "Cover", canvas: { ...bg, objects: [
      photo("cover_photo", 0, 0, W, H, ph),
      shade("title-shade", 600, 750, NIGHT, [[0, 0], [0.4, 0.66], [1, 0.92]]),
      text("headline", "Vila nad\u00a0morom", standing(80, 1064, 920, 260), { ...SANS, fill: WHITE, fontSize: 86, lineHeight: 1, maxLines: 3 }, "headline"),
      text("subline", "Pokojná geometria a\u00a0výhľad na\u00a0more", frame(80, 1078, 920, 50), { ...TEXT, fill: WHITE, fontSize: 40, maxLines: 1 }, "subline"),
      ...signature(),
    ] } },
    // The same with the title in the photo's own sky, where there is room for it.
    { title: "Cover sky", canvas: { ...bg, objects: [
      photo("cover_photo", 0, 0, W, H, ph),
      skyShade(520),
      shade("ground-shade", 1000, 350, NIGHT, [[0, 0], [0.5, 0.6], [1, 0.85]]),
      text("headline", "Vila nad\u00a0morom", frame(100, 90, 880, 170), { ...SANS, ...centred, fill: WHITE, fontSize: 82, lineHeight: 1, maxLines: 2 }, "headline"),
      text("subline", "Pokojná geometria a\u00a0výhľad na\u00a0more", frame(100, 300, 880, 50), { ...TEXT, ...centred, fill: WHITE, fontSize: 40, maxLines: 1 }, "subline"),
      ...signature(),
    ] } },
    // The first pair is split: one photo carries the facts, the other the place.
    { title: "Facts", canvas: { ...bg, objects: [
      photo("right_photo", 0, 0, W, H, ph),
      shade("facts-shade", 480, 870, NIGHT, [[0, 0], [0.45, 0.64], [1, 0.9]]),
      ...FACTS.flatMap(([value, label], i) => [
        text(`fact_${i + 1}_value`, value, standing(80 + i * 315, 1016, 290, 140), { ...SANS, fill: WHITE, fontSize: 124, maxLines: 1 }, `fact_${i + 1}_value`),
        text(`fact_${i + 1}_label`, label, frame(80 + i * 315, 1012, 290, 44), { ...TEXT, fill: WHITE, fontSize: 38, maxLines: 1 }, `fact_${i + 1}_label`),
      ]),
      text("highlights", "Výhľad na more\nKrytá terasa\nParkovanie", standing(80, 1274, 560, 170), { ...TEXT, fill: WHITE, fontSize: 40, lineHeight: 1.2, maxLines: 3 }, "highlights"),
      text("price", SAMPLE.price, standing(650, 1274, 350, 66), { ...TEXT, fontWeight: "600", fill: WHITE, fontSize: 56, textAlign: "right", maxLines: 1 }, "price"),
    ] } },
    { title: "Details", canvas: { ...bg, objects: [
      photo("left_photo", 0, 0, W, H, ph),
      shade("place-shade", 700, 650, NIGHT, [[0, 0], [0.5, 0.6], [1, 0.88]]),
      text("location", "Pernera", standing(80, 1104, 920, 84), { ...SANS, fill: WHITE, fontSize: 72, maxLines: 1 }, "location"),
      text("region", "Pokojná prímorská štvrť pri\u00a0Protarase s\u00a0malými plážami a\u00a0zátokami.", frame(80, 1118, 920, 152), { ...TEXT, fill: WHITE, fontSize: 40, lineHeight: 1.16, maxLines: 3 }, "region"),
    ] } },
    { title: "Gallery", canvas: { ...bg, objects: [
      photo("left_photo", 0, 0, W, 671, ph),
      photo("right_photo", 0, 679, W, 671, ph),
    ] } },
    { title: "CTA", canvas: { ...bg, objects: [
      photo("cta_photo", 0, 0, W, H, ph),
      shade("cta-shade", 700, 650, NIGHT, [[0, 0], [0.38, 0.68], [1, 0.92]]),
      text("cta-title", "Dohodnite si obhliadku", standing(100, 1110, 880, 240), { ...SANS, ...centred, fill: WHITE, fontSize: 78, lineHeight: 1, maxLines: 3 }, "cta_title"),
      text("cta-button", "Napíšte nám", standing(100, 1196, 880, 54), { ...TEXT, ...centred, fill: WHITE, fontSize: 42, maxLines: 1 }, "cta_button"),
      text("contact", SAMPLE.phone, standing(100, 1270, 880, 60), { ...TEXT, ...centred, fontWeight: "600", fill: WHITE, fontSize: 46, maxLines: 1 }, "contact"),
    ] } },
    // The same with the title in the photo's own sky, so the house stays bright.
    { title: "CTA sky", canvas: { ...bg, objects: [
      photo("cta_photo", 0, 0, W, H, ph),
      skyShade(480),
      shade("ground-shade", 950, 400, NIGHT, [[0, 0], [0.5, 0.6], [1, 0.85]]),
      text("cta-title", "Dohodnite si obhliadku", frame(100, 90, 880, 240), { ...SANS, ...centred, fill: WHITE, fontSize: 78, lineHeight: 1, maxLines: 3 }, "cta_title"),
      text("cta-button", "Napíšte nám", standing(100, 1196, 880, 54), { ...TEXT, ...centred, fill: WHITE, fontSize: 42, maxLines: 1 }, "cta_button"),
      text("contact", SAMPLE.phone, standing(100, 1270, 880, 60), { ...TEXT, ...centred, fontWeight: "600", fill: WHITE, fontSize: 46, maxLines: 1 }, "contact"),
    ] } },
  ];
}

function cream() {
  const [paper, gold, ink, ph] = ["#fdfaf4", "#96661a", "#1c1a17", "#cbb795"];
  const bg = { background: paper };
  const TITLE = { ...SANS, fontWeight: "700", fill: gold };
  const PLACE = { ...SANS, fontWeight: "700", fill: WHITE, fontSize: 72, maxLines: 1 };
  /** The facts in columns: the card for three belongs to the third fact, the one for two stands in without it. */
  const factsCard = (part: "back" | "else", columns: number) => {
    const step = 852 / columns;
    return [
      pill(`fact_3_value-${part}-0`, 80, 676, 920, 216, "#f3e8d3", 44),
      ...FACTS.slice(0, columns).flatMap(([value, label], i) => [
        text(`fact_3_value-${part}-${i * 2 + 1}`, value, standing(124 + i * step, 826, step - 20, 120), { ...TITLE, fontSize: 104, maxLines: 1 }, `fact_${i + 1}_value`),
        text(`fact_3_value-${part}-${i * 2 + 2}`, label, frame(124 + i * step, 818, step - 20, 44), { ...SERIF, fill: ink, fontSize: 38, maxLines: 1 }, `fact_${i + 1}_label`),
      ]),
    ];
  };
  const footer = () => [
    rect("footer", 0, 1230, W, 120, paper),
    text("footer-contact", SAMPLE.phone, frame(80, 1270, 920, 42), { ...SERIF, ...centred, fill: ink, fontSize: 34, maxLines: 1 }, "contact"),
  ];
  return [
    { title: "Cover", canvas: { ...bg, objects: [
      photo("cover_photo", 0, 350, W, 880, ph),
      text("headline", "Dom so záhradou", standing(80, 208, 920, 150), { ...TITLE, ...centred, fontSize: 68, lineHeight: 1, maxLines: 2 }, "headline"),
      text("subline", "Vlastná záhrada a\u00a0terasa", frame(80, 220, 920, 50), { ...SERIF, ...centred, fill: ink, fontSize: 42, maxLines: 1 }, "subline"),
      pill("price-pill", 330, 304, 420, 92, gold),
      text("price", SAMPLE.price, frame(364, 326, 352, 50), { ...SANS, ...centred, fontWeight: "600", fill: WHITE, fontSize: 42, maxLines: 1 }, "price"),
      ...footer(),
    ] } },
    // Layers named "<field>-back" leave with an empty field, "<field>-else" stay only without it (generations.ts).
    { title: "Facts", canvas: { ...bg, objects: [
      photo("right_photo", 0, 0, W, 590, ph),
      pill("price-pill", 80, 544, 420, 92, gold),
      text("price", SAMPLE.price, frame(114, 566, 352, 50), { ...SANS, ...centred, fontWeight: "600", fill: WHITE, fontSize: 42, maxLines: 1 }, "price"),
      ...factsCard("else", 2),
      ...factsCard("back", 3),
      { ...photo("cover_photo", 80, 916, 920, 290, ph), layerId: "highlights-else" },
      rect("highlights-back", 80, 916, 920, 290, paper),
      text("highlights", "Výhľad na more\nKrytá terasa\nParkovanie", { ...frame(124, 1061, 832, 240), originY: "center" }, { ...SERIF, fill: ink, fontSize: 50, lineHeight: 1.3, maxLines: 3 }, "highlights"),
      ...footer(),
    ] } },
    { title: "Details", canvas: { ...bg, objects: [
      { ...photo("left_photo", 0, 0, W, 1050, ph), layerId: "region-else-1" },
      rect("region-else-2", 0, 1050, W, 180, gold),
      text("region-else-3", "Pernera", { ...frame(80, 1140, 920, 84), originY: "center" }, PLACE, "location"),
      { ...photo("left_photo", 0, 0, W, 850, ph), layerId: "region-back-1" },
      rect("region-back-2", 0, 850, W, 380, gold),
      text("region-back-3", "Pernera", standing(80, 1000, 920, 84), PLACE, "location"),
      text("region", "Pokojná prímorská štvrť pri\u00a0Protarase s\u00a0malými plážami a\u00a0zátokami.", frame(80, 1012, 920, 180), { ...SERIF, fill: WHITE, fontSize: 44, lineHeight: 1.16, maxLines: 3 }, "region"),
      ...footer(),
    ] } },
    { title: "Gallery", canvas: { ...bg, objects: [
      photo("left_photo", 0, 0, W, 607, ph),
      photo("right_photo", 0, 623, W, 607, ph),
      ...footer(),
    ] } },
    { title: "CTA", canvas: { ...bg, objects: [
      text("cta-title", "Dohodnite si obhliadku", standing(80, 344, 920, 260), { ...TITLE, fontSize: 80, lineHeight: 1, maxLines: 3 }, "cta_title"),
      text("cta-button", "Napíšte nám", frame(80, 366, 920, 60), { ...SERIF, fill: ink, fontSize: 48, maxLines: 1 }, "cta_button"),
      pill("contact-pill", 80, 452, 620, 92, gold),
      text("contact", SAMPLE.phone, frame(116, 475, 548, 50), { ...SANS, ...centred, fontWeight: "600", fill: WHITE, fontSize: 40, maxLines: 1 }, "contact"),
      picture("scene_cutout", frame(0, 540, W, 810), svg(W, 810, `<g transform="translate(0 -540)">${HOUSE}</g>`), "scene_cutout"),
    ] } },
  ];
}

function numbers() {
  const [green, gold, ph] = ["#13231a", "#f2b65a", "#51685a"];
  const bg = { background: green };
  const GOLD = { ...SANS, ...centred, fontWeight: "700", fill: gold };
  const PLACE = { ...GOLD, textAlign: "left", fontSize: 76, maxLines: 1 };
  const LIST = "Výhľad na more\nKrytá terasa\nParkovanie";
  /** A fact as a gold number over its label, in the layout with ("back") or without ("else") the third fact. */
  const big = (part: "back" | "else", n: number, left: number, bottom: number, width: number, fontSize: number) => [
    text(`fact_3_value-${part}-${n * 10}`, FACTS[n - 1][0], standing(left, bottom, width, fontSize), { ...SANS, fontWeight: "700", fill: gold, fontSize, lineHeight: 1, maxLines: 1 }, `fact_${n}_value`),
    text(`fact_3_value-${part}-${n * 10 + 1}`, FACTS[n - 1][1], frame(left, bottom - Math.round(fontSize * 0.1), width, 58), { ...SANS, fontWeight: "700", fill: WHITE, fontSize: 46, maxLines: 1 }, `fact_${n}_label`),
  ];
  const digits = svg(920, 720, digitWindows("180", ph).map(({ left, svg: window }) => `<g transform="translate(${left} 0)">${window}</g>`).join(""));
  return [
    { title: "Cover", canvas: { ...bg, objects: [
      text("headline", "Dom, kde je miesto pre\u00a0všetkých", standing(80, 238, 920, 160), { ...SANS, ...centred, fontWeight: "700", fill: WHITE, fontSize: 70, lineHeight: 1.02, maxLines: 2 }, "headline"),
      picture("scene_digits", frame(80, 282, 920, 720), digits, "scene_digits"),
      text("area_label", "m² plochy", frame(80, 1024, 920, 48), { ...GOLD, fontSize: 40, maxLines: 1 }, "area_label"),
      text("subline", "Vlastná záhrada a\u00a0terasa", frame(80, 1088, 920, 88), { ...TEXT, ...centred, fill: WHITE, fontSize: 38, maxLines: 2 }, "subline"),
      text("price", SAMPLE.price, standing(80, 1278, 920, 62), { ...GOLD, fontSize: 54, maxLines: 1 }, "price"),
    ] } },
    // The cover already shows the first fact, the area. With a floor the numbers stand in a row, without one the rooms get the space.
    { title: "Facts", canvas: { ...bg, objects: [
      photo("right_photo", 80, 80, 920, 580, ph),
      ...big("else", 2, 80, 1080, 380, 360),
      text("fact_3_value-else-3", LIST, { ...frame(500, 930, 500, 170), originY: "center" }, { ...TEXT, fill: WHITE, fontSize: 44, lineHeight: 1.3, maxLines: 3 }, "highlights"),
      ...big("back", 2, 80, 960, 446, 240),
      ...big("back", 3, 554, 960, 446, 240),
      text("fact_3_value-back-3", LIST, standing(80, 1278, 540, 170), { ...TEXT, fill: WHITE, fontSize: 40, lineHeight: 1.2, maxLines: 3 }, "highlights"),
      text("price", SAMPLE.price, standing(640, 1278, 360, 64), { ...GOLD, textAlign: "right", fontSize: 54, maxLines: 1 }, "price"),
    ] } },
    { title: "Details", canvas: { ...bg, objects: [
      { ...photo("left_photo", 80, 80, 920, 1010, ph), layerId: "region-else-1" },
      text("region-else-2", "Pernera", standing(80, 1240, 920, 84), PLACE, "location"),
      { ...photo("left_photo", 80, 80, 920, 800, ph), layerId: "region-back-1" },
      text("region-back-2", "Pernera", standing(80, 1040, 920, 84), PLACE, "location"),
      text("region", "Pokojná prímorská štvrť pri\u00a0Protarase s\u00a0malými plážami a\u00a0zátokami.", frame(80, 1056, 920, 180), { ...TEXT, fill: WHITE, fontSize: 44, lineHeight: 1.2, maxLines: 3 }, "region"),
    ] } },
    { title: "Gallery", canvas: { ...bg, objects: [
      photo("left_photo", 80, 80, 920, 581, ph),
      photo("right_photo", 80, 689, 920, 581, ph),
    ] } },
    { title: "CTA", canvas: { ...bg, objects: [
      photo("cta_photo", 80, 80, 920, 730, ph),
      text("cta-title", "Dohodnite si obhliadku", standing(80, 1090, 920, 240), { ...SANS, ...centred, fontWeight: "700", fill: WHITE, fontSize: 78, lineHeight: 1.02, maxLines: 3 }, "cta_title"),
      text("cta-button", "Napíšte nám", frame(80, 1112, 920, 54), { ...TEXT, ...centred, fill: WHITE, fontSize: 42, maxLines: 1 }, "cta_button"),
      text("contact", SAMPLE.phone, standing(80, 1270, 920, 66), { ...GOLD, fontSize: 52, maxLines: 1 }, "contact"),
    ] } },
  ];
}

function behind() {
  const color = "#1f5a7d";
  const bg = { background: color };
  const ph = "#7f9db0";
  const DISPLAY = { fontFamily: "Playfair Display", fontWeight: "400" };
  /** buildCarousel gives it the colour that goes with the photo's sky. */
  const ground = () => rect("ground", 0, 0, W, H, color);
  return [
    { title: "Cover", canvas: { ...bg, objects: [
      picture("scene_poster", frame(0, 0, W, H), svg(W, H, `${SKY}<rect width="1080" height="1350" fill="url(#s)"/>${HOUSE}`), "scene_poster"),
      // Moved to its line behind the house and sized to it when the slide is built.
      text("status_word", "NA\nPREDAJ", standing(80, 760, 920, 420), { ...DISPLAY, ...centred, fill: WHITE, fontSize: 218, lineHeight: 0.84 }, "status_word"),
      picture("scene_object", frame(0, 0, W, H), svg(W, H, HOUSE), "scene_object"),
      shade("ground-shade", 900, 450, NIGHT, [[0, 0], [0.45, 0.62], [1, 0.9]]),
      text("headline", "Dom pri\u00a0mori", standing(80, 1146, 920, 76), { ...SANS, fontWeight: "700", fill: WHITE, fontSize: 60, maxLines: 1 }, "headline"),
      text("subline", "Vlastná záhrada a\u00a0terasa", standing(80, 1202, 920, 52), { ...SANS, fill: WHITE, fontSize: 40, maxLines: 1 }, "subline"),
      text("price", SAMPLE.price, standing(80, 1280, 660, 68), { ...SANS, fontWeight: "700", fill: WHITE, fontSize: 56, maxLines: 1 }, "price"),
      logo(800, 1196, WHITE),
    ] } },
    { title: "Facts", canvas: { ...bg, objects: [
      ground(),
      photo("right_photo", 0, 0, W, 700, ph),
      // Not Playfair: its old-style digits jump up and down.
      text("fact_word", "180\u00a0m²", standing(80, 930, 920, 190), { ...SANS, fontWeight: "700", fill: WHITE, fontSize: 180, lineHeight: 1, maxLines: 1 }, "fact_word"),
      text("fact_rest", "4 izby, poschodie: 2", frame(80, 920, 920, 66), { ...SANS, fill: WHITE, fontSize: 52, maxLines: 1 }, "fact_rest"),
      text("highlights", "Výhľad na more\nKrytá terasa\nParkovanie", standing(80, 1278, 560, 180), { ...TEXT, fill: WHITE, fontSize: 42, lineHeight: 1.25, maxLines: 3 }, "highlights"),
      text("price", SAMPLE.price, standing(640, 1278, 360, 66), { ...SANS, fontWeight: "700", textAlign: "right", fill: WHITE, fontSize: 56, maxLines: 1 }, "price"),
    ] } },
    { title: "Details", canvas: { ...bg, objects: [
      ground(),
      { ...photo("left_photo", 0, 0, W, 1110, ph), layerId: "region-else-1" },
      text("region-else-2", "Pernera", standing(80, 1280, 920, 120), { ...DISPLAY, fill: WHITE, fontSize: 104, lineHeight: 1, maxLines: 1 }, "location"),
      { ...photo("left_photo", 0, 0, W, 880, ph), layerId: "region-back-1" },
      text("region-back-2", "Pernera", standing(80, 1060, 920, 120), { ...DISPLAY, fill: WHITE, fontSize: 104, lineHeight: 1, maxLines: 1 }, "location"),
      text("region", "Pokojná prímorská štvrť pri\u00a0Protarase s\u00a0malými plážami a\u00a0zátokami.", frame(80, 1084, 920, 180), { ...TEXT, fill: WHITE, fontSize: 44, lineHeight: 1.25, maxLines: 3 }, "region"),
    ] } },
    { title: "Gallery", canvas: { ...bg, objects: [
      ground(),
      photo("left_photo", 0, 0, W, 667, ph),
      photo("right_photo", 0, 683, W, 667, ph),
    ] } },
    { title: "CTA", canvas: { ...bg, objects: [
      ground(),
      photo("cta_photo", 0, 0, W, 740, ph),
      text("cta-title", "Dohodnite si obhliadku", standing(80, 1100, 920, 300), { ...DISPLAY, ...centred, fill: WHITE, fontSize: 90, lineHeight: 0.98, maxLines: 3 }, "cta_title"),
      text("cta-button", "Napíšte nám", frame(80, 1122, 920, 54), { ...SANS, ...centred, fill: WHITE, fontSize: 40, maxLines: 1 }, "cta_button"),
      text("contact", SAMPLE.phone, standing(80, 1278, 920, 66), { ...SANS, ...centred, fontWeight: "700", fill: WHITE, fontSize: 50, maxLines: 1 }, "contact"),
    ] } },
  ];
}

function search() {
  const [ink, grey, ph, page] = ["#17352c", "#5d6763", "#8fa3ae", "#e6ebe8"];
  const bg = { background: page };
  const lens = (layerId: string, left: number, top: number, size: number, color: string) => picture(layerId, frame(left, top, size, size),
    svg(size, size, `<g fill="none" stroke="${color}" stroke-width="${size / 11}" stroke-linecap="round"><circle cx="${size * 0.42}" cy="${size * 0.42}" r="${size * 0.3}"/><path d="M${size * 0.64} ${size * 0.64}L${size * 0.92} ${size * 0.92}"/></g>`));
  const pin = (layerId: string, left: number, top: number, size: number) => picture(layerId, frame(left, top, size, size),
    svg(size, size, `<g transform="scale(${size / 24})"><path d="M12 2C8 2 5 5 5 9C5 14 12 22 12 22S19 14 19 9C19 5 16 2 12 2Z" fill="${ink}"/><circle cx="12" cy="9" r="2.6" fill="#fff"/></g>`));
  /** Rounds the corners of a photo by laying what is around it over them. */
  const corners = (layerId: string, { left, top, width: w, height: h }: ReturnType<typeof frame>, r: number, color: string) => picture(layerId, frame(left, top, w, h),
    svg(w, h, `<path fill="${color}" fill-rule="evenodd" d="M-1 -1H${w + 1}V${h + 1}H-1ZM${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z"/>`));
  const hint = (n: number, label: string) => [
    lens(`search_hint_${n}-icon`, 118, 191 + (n - 1) * 62, 34, grey),
    text(`search_hint_${n}`, label, frame(182, 186 + (n - 1) * 62, 780, 44), { ...TEXT, fill: grey, fontSize: 38, maxLines: 1 }, `search_hint_${n}`),
  ];
  const chip = (n: number, left: number) => [
    withFact(n, pill("", left, 850, 296, 146, page, 28)),
    text(`fact_${n}_value`, FACTS[n - 1][0], frame(left + 28, 872, 240, 62), { ...TEXT, fontWeight: "700", fill: ink, fontSize: 54, maxLines: 1 }, `fact_${n}_value`),
    text(`fact_${n}_label`, FACTS[n - 1][1], frame(left + 28, 936, 250, 40), { ...TEXT, fill: grey, fontSize: 34, maxLines: 1 }, `fact_${n}_label`),
  ];
  return [
    { title: "Cover", canvas: { ...bg, objects: [
      picture("scene_poster", frame(0, 0, W, H), svg(W, H, `${SKY}<rect width="1080" height="1350" fill="url(#s)"/>${HOUSE}`), "scene_poster"),
      pill("query", 80, 60, 920, 96, WHITE),
      lens("query-icon", 116, 86, 44, ink),
      text("search_query", "Na predaj, Pernera", frame(182, 85, 780, 50), { ...TEXT, fontWeight: "600", fill: ink, fontSize: 42, maxLines: 1 }, "search_query"),
      // buildCarousel lets it reach behind the roof.
      pill("hints", 80, 168, 920, 260, WHITE, 40),
      ...hint(1, "Pernera, 180\u00a0m²"), ...hint(2, "Pernera, 4\u00a0izby"),
      picture("scene_object", frame(0, 0, W, H), svg(W, H, HOUSE), "scene_object"),
      pill("result", 80, 1030, 920, 250, WHITE, 40),
      photo("cta_photo", 110, 1060, 190, 190, ph),
      corners("thumb-corners", frame(110, 1060, 190, 190), 26, WHITE),
      text("headline", "Vila nad\u00a0morom", standing(334, 1158, 636, 98), { ...TEXT, fontWeight: "600", fill: ink, fontSize: 45, lineHeight: 1, maxLines: 2 }, "headline"),
      text("subline", "Pokojná ulica, vlastný bazén", frame(334, 1164, 636, 38), { ...TEXT, fill: grey, fontSize: 34, maxLines: 1 }, "subline"),
      text("price", SAMPLE.price, frame(334, 1206, 636, 50), { ...TEXT, fontWeight: "700", fill: ink, fontSize: 44, maxLines: 1 }, "price"),
    ] } },
    // The found listing, opened.
    { title: "Facts", canvas: { ...bg, objects: [
      photo("right_photo", 0, 0, W, 740, ph),
      pill("listing", 0, 680, W, 760, WHITE, 48),
      text("price", SAMPLE.price, standing(80, 830, 920, 92), { ...TEXT, fontWeight: "700", fill: ink, fontSize: 80, maxLines: 1 }, "price"),
      ...chip(1, 80), ...chip(2, 392), ...chip(3, 704),
      text("highlights", "Výhľad na more\nKrytá terasa\nParkovanie", { ...frame(80, 1140, 920, 210), originY: "center" }, { ...TEXT, fill: ink, fontSize: 46, lineHeight: 1.35, maxLines: 3 }, "highlights"),
    ] } },
    // A search for the place.
    { title: "Details", canvas: { ...bg, objects: [
      photo("left_photo", 0, 0, W, H, ph),
      pill("location-back", 80, 60, 920, 116, WHITE),
      pin("location-icon", 112, 90, 56),
      text("location", "Pernera", frame(190, 88, 770, 62), { ...TEXT, fontWeight: "700", fill: ink, fontSize: 54, maxLines: 1 }, "location"),
      pill("region-back", 80, 1050, 920, 230, WHITE, 40),
      text("region", "Pokojná prímorská štvrť pri\u00a0Protarase s\u00a0malými plážami a\u00a0zátokami.", { ...frame(124, 1165, 832, 170), originY: "center" }, { ...TEXT, fill: ink, fontSize: 42, lineHeight: 1.22, maxLines: 3 }, "region"),
    ] } },
    { title: "Gallery", canvas: { ...bg, objects: (["left_photo", "right_photo"] as const).flatMap((name, i) => {
      const box = frame(60, 60 + i * 625, 960, 605);
      return [photo(name, box.left, box.top, box.width, box.height, ph), corners(`corners-${i + 1}`, box, 40, page)];
    }) } },
    { title: "CTA", canvas: { ...bg, objects: [
      photo("cta_photo", 0, 0, W, H, ph),
      pill("result", 80, 860, 920, 420, WHITE, 40),
      text("cta-title", "Dohodnite si obhliadku", standing(130, 1040, 820, 140), { ...TEXT, fontWeight: "600", fill: ink, fontSize: 62, lineHeight: 1.02, maxLines: 2 }, "cta_title"),
      text("cta-button", "Napíšte nám", frame(130, 1056, 820, 48), { ...TEXT, fill: grey, fontSize: 40, maxLines: 1 }, "cta_button"),
      pill("contact-pill", 130, 1126, 820, 110, ink),
      text("contact", SAMPLE.phone, frame(170, 1155, 740, 58), { ...TEXT, ...centred, fontWeight: "600", fill: WHITE, fontSize: 48, maxLines: 1 }, "contact"),
    ] } },
  ];
}

export const sceneThemes = () => [
  { id: SKYLINE_ID, name: "Концепт · Полный кадр", pages: skyline() },
  { id: CREAM_ID, name: "Концепт · Крем и золото", pages: cream() },
  { id: NUMBERS_ID, name: "Концепт · Цифры", pages: numbers() },
  { id: BEHIND_ID, name: "Концепт · За крышей", pages: behind() },
  { id: SEARCH_ID, name: "Концепт · Поиск", pages: search() },
];
