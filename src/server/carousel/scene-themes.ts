// Concept themes: covers built around a generated scene. Their image fields
// scene_photo, scene_subject, scene_cutout and scene_digits are filled from the
// offer's scene (scenes.ts), and a few texts come straight from the offer's
// facts (scene-texts.ts).
//
//   Skyline      a calm sky above the house carries the headline
//   Cream & Gold paper, gold and pills; the house without its sky closes the set
//   Numbers      the area as tall windows into the property
//   Behind Roof  a huge word stands behind the house
//   Search       a search box behind the house, the listing as its result

import { CLEAR_SKY, digitWindows } from "./scene-image.js";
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
const scenePhoto = () => picture("scene_photo", frame(0, 0, W, H), svg(W, H, `${SKY}<rect width="1080" height="1350" fill="url(#s)"/>${HOUSE}`), "scene_photo");
const sceneSubject = () => picture("scene_subject", frame(0, 0, W, H), svg(W, H, HOUSE), "scene_subject");

/** The brand kit's logo; without a kit the slot is removed. */
const logo = (left: number, top: number, color: string) => picture("logo", frame(left, top, 200, 80), svg(200, 80,
  `<rect x="1" y="1" width="198" height="78" fill="none" stroke="${color}" stroke-width="2" stroke-dasharray="6 6"/>` +
  `<text x="100" y="49" fill="${color}" font-family="sans-serif" font-size="26" text-anchor="middle">Logo</text>`), "logo");

const NIGHT = "18,30,48";

/** The clear top of the scene's sky (scene-image.ts keeps CLEAR_SKY px free) blown up to the whole slide. */
const openSky = () => {
  const scale = H / CLEAR_SKY;
  return { ...scenePhoto(), left: (W - W * scale) / 2, scaleX: scale, scaleY: scale };
};
/** An object that leaves the slide together with the fact it belongs to. */
const withFact = <T extends object>(n: number, object: T, part: "icon" | "back" = "icon") => ({ ...object, layerId: `fact_${n}_value-${part}` });
const FACTS = [["180", "m² plochy"], ["4", "izby"], ["2", "poschodie"]];

function skyline() {
  const bg = { background: "#1a2430" };
  const ph = "#8b98a5";
  return [
    { title: "Cover", canvas: { ...bg, objects: [
      scenePhoto(),
      shade("sky-shade", 0, 700, NIGHT, [[0, 0.5], [0.6, 0.34], [1, 0]]),
      shade("ground-shade", 1000, 350, NIGHT, [[0, 0], [0.5, 0.6], [1, 0.85]]),
      text("headline", "Vila nad\u00a0morom", standing(100, 330, 880, 200), { ...SANS, ...centred, fill: WHITE, fontSize: 82, lineHeight: 1, maxLines: 2 }, "headline"),
      text("subline", "Pokojná geometria a\u00a0výhľad na\u00a0more", frame(160, 356, 760, 90), { ...TEXT, ...centred, fill: WHITE, fontSize: 38, lineHeight: 1.1, maxLines: 2 }, "subline"),
      logo(80, 1190, WHITE),
      text("location", "Pernera", standing(420, 1212, 580, 44), { ...TEXT, fill: WHITE, fontSize: 38, textAlign: "right", maxLines: 1 }, "location"),
      text("price", SAMPLE.price, standing(420, 1274, 580, 56), { ...TEXT, fontWeight: "600", fill: WHITE, fontSize: 48, textAlign: "right", maxLines: 1 }, "price"),
    ] } },
    { title: "Facts", canvas: { ...bg, objects: [
      openSky(),
      shade("sky-shade", 0, H, NIGHT, [[0, 0.5], [1, 0.36]]),
      ...FACTS.flatMap(([value, label], i) => [
        text(`fact_${i + 1}_value`, value, frame(100, 200 + i * 320, 880, 190), { ...SANS, ...centred, fill: WHITE, fontSize: 168, maxLines: 1 }, `fact_${i + 1}_value`),
        text(`fact_${i + 1}_label`, label, frame(100, 392 + i * 320, 880, 50), { ...TEXT, ...centred, fill: WHITE, fontSize: 42, maxLines: 1 }, `fact_${i + 1}_label`),
      ]),
      text("price", SAMPLE.price, standing(100, 1270, 880, 74), { ...TEXT, ...centred, fontWeight: "600", fill: WHITE, fontSize: 64, maxLines: 1 }, "price"),
    ] } },
    { title: "Details", canvas: { ...bg, objects: [
      openSky(),
      shade("sky-shade", 0, H, NIGHT, [[0, 0.3], [1, 0.5]]),
      photo("left_photo", 0, 0, W, 800, ph),
      rect("frame", 392, 672, 616, 476, WHITE),
      photo("right_photo", 400, 680, 600, 460, ph),
      text("location", "Pernera", standing(80, 1270, 920, 72), { ...SANS, fill: WHITE, fontSize: 60, maxLines: 1 }, "location"),
    ] } },
    { title: "Gallery", canvas: { ...bg, objects: [
      photo("left_photo", 0, 0, W, 671, ph),
      photo("right_photo", 0, 679, W, 671, ph),
    ] } },
    { title: "CTA", canvas: { ...bg, objects: [
      photo("cta_photo", 0, 0, W, H, ph),
      shade("cta-shade", 350, 1000, NIGHT, [[0, 0], [0.42, 0.74], [1, 0.92]]),
      text("cta-title", "Dohodnite si obhliadku", standing(100, 1000, 880, 260), { ...SANS, ...centred, fill: WHITE, fontSize: 82, lineHeight: 1.02, maxLines: 3 }, "cta_title"),
      text("cta-button", "Napíšte nám", frame(100, 1036, 880, 54), { ...TEXT, ...centred, fill: WHITE, fontSize: 42, maxLines: 1 }, "cta_button"),
      text("contact", SAMPLE.phone, frame(100, 1104, 880, 108), { ...TEXT, ...centred, fontWeight: "600", fill: WHITE, fontSize: 46, maxLines: 2 }, "contact"),
    ] } },
  ];
}

function cream() {
  const [paper, gold, ink, ph] = ["#fdfaf4", "#96661a", "#1c1a17", "#cbb795"];
  const bg = { background: paper };
  const TITLE = { ...SANS, fontWeight: "700", fill: gold };
  const footer = () => [
    rect("footer", 0, 1230, W, 120, paper),
    text("footer-contact", SAMPLE.phone, frame(80, 1270, 920, 42), { ...SERIF, ...centred, fill: ink, fontSize: 34, maxLines: 1 }, "contact"),
  ];
  return [
    { title: "Cover", canvas: { ...bg, objects: [
      photo("cover_photo", 0, 350, W, 880, ph),
      text("headline", "Dom so záhradou", standing(80, 208, 920, 150), { ...TITLE, ...centred, fontSize: 68, lineHeight: 1, maxLines: 2 }, "headline"),
      text("subline", "Predaj, Pernera, 180\u00a0m²", frame(80, 220, 920, 50), { ...SERIF, ...centred, fill: ink, fontSize: 42, maxLines: 1 }, "subline"),
      pill("price-pill", 330, 304, 420, 92, gold),
      text("price", SAMPLE.price, frame(350, 326, 380, 50), { ...SANS, ...centred, fontWeight: "600", fill: WHITE, fontSize: 42, maxLines: 1 }, "price"),
      ...footer(),
    ] } },
    { title: "Facts", canvas: { ...bg, objects: [
      pill("price-card", 80, 80, 920, 300, gold, 44),
      text("price", SAMPLE.price, frame(120, 170, 840, 124), { ...SANS, ...centred, fontWeight: "700", fill: WHITE, fontSize: 112, maxLines: 1 }, "price"),
      // Fills the third row until the offer has a third fact, which covers it.
      photo("cover_photo", 80, 936, 920, 270, ph),
      withFact(3, rect("", 76, 932, 928, 278, paper), "back"),
      ...FACTS.flatMap(([value, label], i) => [
        withFact(i + 1, pill("", 80, 404 + i * 266, 920, 242, "#f3e8d3", 44)),
        text(`fact_${i + 1}_value`, value, frame(130, 455 + i * 266, 420, 140), { ...TITLE, fontSize: 128, maxLines: 1 }, `fact_${i + 1}_value`),
        text(`fact_${i + 1}_label`, label, frame(560, 497 + i * 266, 390, 60), { ...SERIF, fill: ink, fontSize: 50, textAlign: "right", maxLines: 1 }, `fact_${i + 1}_label`),
      ]),
      ...footer(),
    ] } },
    { title: "Details", canvas: { ...bg, objects: [
      photo("left_photo", 0, 0, W, 700, ph),
      withFact(1, rect("", 0, 716, 380, 514, gold)),
      text("fact_1_value", FACTS[0][0], standing(80, 980, 260, 130), { ...SANS, fontWeight: "700", fill: WHITE, fontSize: 112, maxLines: 1 }, "fact_1_value"),
      text("fact_1_label", FACTS[0][1], frame(80, 996, 260, 100), { ...SERIF, fill: WHITE, fontSize: 40, maxLines: 2 }, "fact_1_label"),
      photo("right_photo", 396, 716, 684, 514, ph),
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
      text("contact", SAMPLE.phone, frame(116, 475, 548, 50), { ...SANS, fontWeight: "600", fill: WHITE, fontSize: 40, maxLines: 1 }, "contact"),
      picture("scene_cutout", frame(0, 540, W, 810), svg(W, 810, `<g transform="translate(0 -540)">${HOUSE}</g>`), "scene_cutout"),
    ] } },
  ];
}

function numbers() {
  const [green, gold, ph] = ["#13231a", "#f2b65a", "#51685a"];
  const bg = { background: green };
  const GOLD = { ...SANS, ...centred, fontWeight: "700", fill: gold };
  const digits = svg(920, 720, digitWindows("180", ph).map(({ left, svg: window }) => `<g transform="translate(${left} 0)">${window}</g>`).join(""));
  return [
    { title: "Cover", canvas: { ...bg, objects: [
      text("headline", "Dom, kde je miesto pre\u00a0všetkých", standing(80, 238, 920, 160), { ...SANS, ...centred, fontWeight: "700", fill: WHITE, fontSize: 70, lineHeight: 1.02, maxLines: 2 }, "headline"),
      picture("scene_digits", frame(80, 282, 920, 720), digits, "scene_digits"),
      text("area_label", "m² plochy", frame(80, 1024, 920, 48), { ...GOLD, fontSize: 40, maxLines: 1 }, "area_label"),
      text("subline", "Predaj, Pernera, 4 izby", frame(80, 1088, 920, 88), { ...TEXT, ...centred, fill: WHITE, fontSize: 38, maxLines: 2 }, "subline"),
      text("price", SAMPLE.price, standing(80, 1278, 920, 62), { ...GOLD, fontSize: 54, maxLines: 1 }, "price"),
    ] } },
    // The cover already shows the first fact, the area.
    { title: "Facts", canvas: { ...bg, objects: [
      ...FACTS.slice(1).flatMap(([value, label], i) => [
        text(`fact_${i + 2}_value`, value, standing(80 + i * 474, 470, 446, 400), { ...SANS, fontWeight: "700", fill: gold, fontSize: 380, lineHeight: 1, maxLines: 1 }, `fact_${i + 2}_value`),
        text(`fact_${i + 2}_label`, label, frame(80 + i * 474, 420, 446, 60), { ...SANS, fontWeight: "700", fill: WHITE, fontSize: 48, maxLines: 1 }, `fact_${i + 2}_label`),
      ]),
      photo("cover_photo", 80, 530, 920, 630, ph),
      text("price", SAMPLE.price, standing(80, 1278, 920, 82), { ...GOLD, textAlign: "left", fontSize: 72, maxLines: 1 }, "price"),
    ] } },
    { title: "Details", canvas: { ...bg, objects: [
      photo("left_photo", 80, 80, 446, 960, ph),
      photo("right_photo", 554, 310, 446, 960, ph),
      text("price", SAMPLE.price, standing(554, 270, 446, 62), { ...GOLD, textAlign: "left", fontSize: 54, maxLines: 1 }, "price"),
      text("location", "Pernera", frame(80, 1076, 446, 180), { ...SANS, fontWeight: "700", fill: WHITE, fontSize: 50, maxLines: 3 }, "location"),
    ] } },
    { title: "Gallery", canvas: { ...bg, objects: [
      photo("left_photo", 80, 80, 446, 1190, ph),
      photo("right_photo", 554, 80, 446, 1190, ph),
    ] } },
    { title: "CTA", canvas: { ...bg, objects: [
      photo("cta_photo", 80, 80, 920, 620, ph),
      text("cta-title", "Dohodnite si obhliadku", standing(80, 1000, 920, 240), { ...SANS, ...centred, fontWeight: "700", fill: WHITE, fontSize: 78, lineHeight: 1.02, maxLines: 3 }, "cta_title"),
      text("cta-button", "Napíšte nám", frame(80, 1036, 920, 54), { ...TEXT, ...centred, fill: WHITE, fontSize: 42, maxLines: 1 }, "cta_button"),
      text("contact", SAMPLE.phone, frame(80, 1104, 920, 108), { ...GOLD, fontSize: 48, maxLines: 2 }, "contact"),
    ] } },
  ];
}

function behind() {
  const bg = { background: "#1c2a3a" };
  const ph = "#7f8f9d";
  const DISPLAY = { fontFamily: "Playfair Display", fontWeight: "400" };
  return [
    { title: "Cover", canvas: { ...bg, objects: [
      scenePhoto(),
      shade("sky-shade", 0, 900, NIGHT, [[0, 0.5], [0.7, 0.34], [1, 0]]),
      text("headline", "Dom pri\u00a0mori", frame(80, 80, 920, 64), { ...SANS, ...centred, fill: WHITE, fontSize: 56, maxLines: 1 }, "headline"),
      text("price", SAMPLE.price, frame(80, 154, 920, 58), { ...SANS, ...centred, fontWeight: "700", fill: WHITE, fontSize: 48, maxLines: 1 }, "price"),
      // Moved to the building's skyline and sized to its longest line when the slide is built.
      text("status_word", "NA\nPREDAJ", standing(80, 760, 920, 420), { ...DISPLAY, ...centred, fill: WHITE, fontSize: 218, lineHeight: 0.84 }, "status_word"),
      sceneSubject(),
      shade("ground-shade", 1000, 350, NIGHT, [[0, 0], [0.5, 0.62], [1, 0.88]]),
      logo(80, 1190, WHITE),
      text("subline", "Pernera, 180\u00a0m²", standing(320, 1270, 680, 92), { ...TEXT, fill: WHITE, fontSize: 40, textAlign: "right", maxLines: 2 }, "subline"),
    ] } },
    { title: "Facts", canvas: { ...bg, objects: [
      scenePhoto(),
      shade("sky-shade", 0, 900, NIGHT, [[0, 0.5], [0.7, 0.34], [1, 0]]),
      text("fact_rest", "4 izby, poschodie: 2", frame(80, 80, 920, 64), { ...SANS, ...centred, fill: WHITE, fontSize: 52, maxLines: 1 }, "fact_rest"),
      // Like the cover's word: placed and sized when the slide is built. Not Playfair: its old-style digits sink behind the roof.
      text("fact_word", "180\u00a0m²", standing(80, 760, 920, 260), { ...SANS, ...centred, fontWeight: "700", fill: WHITE, fontSize: 200, lineHeight: 0.84 }, "fact_word"),
      sceneSubject(),
      shade("ground-shade", 1000, 350, NIGHT, [[0, 0], [0.5, 0.62], [1, 0.88]]),
      text("price", SAMPLE.price, standing(80, 1270, 920, 82), { ...SANS, ...centred, fontWeight: "700", fill: WHITE, fontSize: 72, maxLines: 1 }, "price"),
    ] } },
    { title: "Details", canvas: { ...bg, objects: [
      photo("left_photo", 0, 0, W, H, ph),
      shade("photo-shade", 600, 750, NIGHT, [[0, 0], [0.5, 0.6], [1, 0.9]]),
      rect("frame", 552, 772, 456, 506, WHITE),
      photo("right_photo", 560, 780, 440, 490, ph),
      text("location", "Pernera", standing(80, 1270, 440, 280), { ...DISPLAY, fill: WHITE, fontSize: 84, lineHeight: 1, maxLines: 3 }, "location"),
    ] } },
    { title: "Gallery", canvas: { ...bg, objects: [
      photo("left_photo", 0, 0, W, 810, ph),
      photo("right_photo", 0, 818, W, 532, ph),
    ] } },
    { title: "CTA", canvas: { ...bg, objects: [
      photo("cta_photo", 0, 0, W, H, ph),
      shade("cta-shade", 300, 1050, NIGHT, [[0, 0], [0.42, 0.74], [1, 0.94]]),
      text("cta-title", "Dohodnite si obhliadku", standing(80, 1060, 920, 320), { ...DISPLAY, ...centred, fill: WHITE, fontSize: 100, lineHeight: 0.98, maxLines: 3 }, "cta_title"),
      text("cta-button", "Napíšte nám", frame(80, 1096, 920, 54), { ...SANS, ...centred, fill: WHITE, fontSize: 40, maxLines: 1 }, "cta_button"),
      text("contact", SAMPLE.phone, frame(80, 1160, 920, 104), { ...SANS, ...centred, fontWeight: "700", fill: WHITE, fontSize: 44, maxLines: 2 }, "contact"),
    ] } },
  ];
}

function search() {
  const [ink, grey, ph] = ["#17352c", "#66706c", "#8fa3ae"];
  const bg = { background: "#2b3a42" };
  const lens = (layerId: string, left: number, top: number, size: number, color: string) => picture(layerId, frame(left, top, size, size),
    svg(size, size, `<g fill="none" stroke="${color}" stroke-width="${size / 11}" stroke-linecap="round"><circle cx="${size * 0.42}" cy="${size * 0.42}" r="${size * 0.3}"/><path d="M${size * 0.64} ${size * 0.64}L${size * 0.92} ${size * 0.92}"/></g>`));
  /** White corners over a photo that lies on a white card. */
  const corners = (left: number, top: number, size: number, r: number) => picture("thumb-corners", frame(left, top, size, size),
    svg(size, size, `<path fill="#fff" fill-rule="evenodd" d="M-1 -1H${size + 1}V${size + 1}H-1ZM${r} 0H${size - r}A${r} ${r} 0 0 1 ${size} ${r}V${size - r}A${r} ${r} 0 0 1 ${size - r} ${size}H${r}A${r} ${r} 0 0 1 0 ${size - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z"/>`));
  const card = { ...pill("hints", 120, 216, 840, 520, WHITE, 44), fill: {
    type: "linear", gradientUnits: "pixels", coords: { x1: 0, y1: 0, x2: 0, y2: 520 },
    colorStops: [{ offset: 0, color: "rgba(255,255,255,1)" }, { offset: 0.5, color: "rgba(255,255,255,1)" }, { offset: 1, color: "rgba(255,255,255,0)" }],
  } };
  const hint = (n: number, label: string) => [
    lens(`search_hint_${n}-icon`, 160, 250 + (n - 1) * 76, 38, grey),
    text(`search_hint_${n}`, label, frame(232, 246 + (n - 1) * 76, 690, 46), { ...TEXT, fill: grey, fontSize: 40, maxLines: 1 }, `search_hint_${n}`),
  ];
  return [
    { title: "Cover", canvas: { ...bg, objects: [
      scenePhoto(),
      pill("query", 120, 88, 840, 108, WHITE),
      lens("query-icon", 160, 120, 46, ink),
      text("search_query", "Vila na predaj, Pernera", frame(232, 119, 690, 50), { ...TEXT, fill: ink, fontSize: 42, maxLines: 1 }, "search_query"),
      card,
      ...hint(1, "Pernera, 180\u00a0m²"), ...hint(2, "Pernera, 4 izby"), ...hint(3, `Pernera, ${SAMPLE.price}`),
      sceneSubject(),
      shade("ground-shade", 850, 500, "20,28,32", [[0, 0], [0.5, 0.45], [1, 0.8]]),
      pill("result", 120, 1030, 840, 250, WHITE, 44),
      photo("cover_photo", 150, 1060, 190, 190, ph),
      corners(150, 1060, 190, 26),
      text("headline", "Vila nad\u00a0morom", standing(370, 1152, 550, 92), { ...TEXT, fontWeight: "600", fill: ink, fontSize: 42, lineHeight: 1, maxLines: 2 }, "headline"),
      text("subline", "Pokojná ulica, vlastný bazén", frame(370, 1158, 550, 36), { ...TEXT, fill: grey, fontSize: 32, maxLines: 1 }, "subline"),
      text("price", SAMPLE.price, frame(370, 1204, 550, 46), { ...TEXT, fontWeight: "700", fill: ink, fontSize: 40, maxLines: 1 }, "price"),
    ] } },
    // The found listing, opened.
    { title: "Facts", canvas: { ...bg, objects: [
      photo("cover_photo", 0, 0, W, 720, ph),
      pill("listing", 0, 650, W, 800, WHITE, 44),
      text("headline", "Vila nad\u00a0morom", standing(80, 836, 920, 124), { ...TEXT, fontWeight: "600", fill: ink, fontSize: 56, lineHeight: 1.02, maxLines: 2 }, "headline"),
      ...FACTS.flatMap(([value, label], i) => [
        withFact(i + 1, rect("", 80, 862 + i * 90, 920, 2, "#d9dfdc")),
        text(`fact_${i + 1}_label`, label, frame(80, 886 + i * 90, 560, 48), { ...TEXT, fill: grey, fontSize: 42, maxLines: 1 }, `fact_${i + 1}_label`),
        text(`fact_${i + 1}_value`, value, frame(660, 884 + i * 90, 340, 52), { ...TEXT, fontWeight: "700", fill: ink, fontSize: 46, textAlign: "right", maxLines: 1 }, `fact_${i + 1}_value`),
      ]),
      pill("price-pill", 80, 1156, 920, 114, ink),
      text("price", SAMPLE.price, frame(120, 1183, 840, 62), { ...TEXT, ...centred, fontWeight: "600", fill: WHITE, fontSize: 52, maxLines: 1 }, "price"),
    ] } },
    // Its photos as two more results.
    { title: "Details", canvas: { ...bg, objects: [
      openSky(),
      pill("query", 120, 80, 840, 108, WHITE),
      lens("query-icon", 160, 112, 46, ink),
      text("search_query", "Vila na predaj, Pernera", frame(232, 111, 690, 50), { ...TEXT, fill: ink, fontSize: 42, maxLines: 1 }, "search_query"),
      ...(["left_photo", "right_photo"] as const).flatMap((name, i) => [
        pill(`card-${i + 1}`, 120, 212 + i * 537, 840, 521, WHITE, 44),
        photo(name, 144, 236 + i * 537, 792, 400, ph),
        text(`search_hint_${i + 1}`, i ? "Pernera, 4 izby" : "Pernera, 180\u00a0m²", frame(164, 660 + i * 537, 752, 46), { ...TEXT, fill: ink, fontSize: 40, maxLines: 1 }, `search_hint_${i + 1}`),
      ]),
    ] } },
    { title: "Gallery", canvas: { ...bg, objects: [
      photo("left_photo", 0, 0, W, 671, ph),
      photo("right_photo", 0, 679, W, 671, ph),
    ] } },
    { title: "CTA", canvas: { ...bg, objects: [
      photo("cta_photo", 0, 0, W, H, ph),
      pill("result", 120, 860, 840, 410, WHITE, 44),
      text("cta-title", "Dohodnite si obhliadku", standing(170, 1036, 740, 130), { ...TEXT, fontWeight: "600", fill: ink, fontSize: 60, lineHeight: 1.02, maxLines: 2 }, "cta_title"),
      text("cta-button", "Napíšte nám", frame(170, 1050, 740, 46), { ...TEXT, fill: grey, fontSize: 38, maxLines: 1 }, "cta_button"),
      pill("contact-pill", 170, 1120, 740, 104, ink),
      text("contact", SAMPLE.phone, frame(210, 1147, 660, 54), { ...TEXT, ...centred, fontWeight: "600", fill: WHITE, fontSize: 44, maxLines: 1 }, "contact"),
    ] } },
  ];
}

export const sceneThemes = () => [
  { id: SKYLINE_ID, name: "Концепт · Небо", pages: skyline() },
  { id: CREAM_ID, name: "Концепт · Крем и золото", pages: cream() },
  { id: NUMBERS_ID, name: "Концепт · Цифры", pages: numbers() },
  { id: BEHIND_ID, name: "Концепт · За крышей", pages: behind() },
  { id: SEARCH_ID, name: "Концепт · Поиск", pages: search() },
];
