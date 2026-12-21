// Carousel themes: template designs (is_template = 1) whose pages are titled by
// role — cover, gallery, panorama, cta — and whose objects carry the pipeline's
// field names. Themes are data, edited in the editor like any design; the built-in
// «Estate» is seeded once and then belongs to the user.

import { ESTATE_ID, FORMAT_SIZE, SLIDE_FORMATS, VIDORO_LIGHT_THEME_ID, VIDORO_THEME_ID, themeVariantId, type SlideFormat } from "../../shared/carousel-theme-ids.js";
import type { Database } from "../db.js";
import { luxuryThemes } from "./luxury-themes.js";
import { rocsThemes } from "./rocs-themes.js";

export type Role = "cover" | "gallery" | "panorama" | "cta";
export const ROLES: Role[] = ["cover", "gallery", "panorama", "cta"];

export const roleOf = (title: string): Role | null => {
  const role = title.trim().toLowerCase();
  return (ROLES as string[]).includes(role) ? (role as Role) : null;
};

export interface Theme {
  id: string;
  name: string;
  width: number;
  height: number;
  roles: Role[];
}

/** Template designs that have at least a cover page, newest edit first. */
/** Whether an offer may name the design as its theme. */
export async function isTemplateDesign(db: Database, designId: string): Promise<boolean> {
  return !!await db.get("SELECT id FROM designs WHERE id = ? AND is_template = 1", [designId]);
}

export async function listThemes(db: Database): Promise<Theme[]> {
  const designs = await db.query<{ id: string; name: string; width: number; height: number }>(
    "SELECT id, name, width, height FROM designs WHERE is_template = 1 ORDER BY updated_at DESC, rowid DESC",
  );
  const themes: Theme[] = [];
  for (const design of designs) {
    const roles = await themeRoles(db, design.id);
    if (roles.includes("cover")) themes.push({ ...design, roles });
  }
  return themes;
}

/**
 * The theme to build an offer's slides with in its format: the offer's theme
 * when its page size is the format's, else its built-in family's theme in that
 * format. An error message (shown as is) when neither exists.
 */
export async function themeIdForFormat(db: Database, themeId: string, format: SlideFormat): Promise<{ id: string } | { error: string }> {
  const { width, height } = FORMAT_SIZE[format];
  const chosen = await db.get<{ name: string; width: number; height: number }>(
    "SELECT name, width, height FROM designs WHERE id = ? AND is_template = 1", [themeId]);
  if (!chosen) return { error: "The offer's theme is no longer a template with a cover page. Choose another theme on the design step." };
  if (chosen.width === width && chosen.height === height) return { id: themeId };
  const variant = themeVariantId(themeId, format);
  const found = variant && await db.get<{ id: string }>(
    "SELECT id FROM designs WHERE id = ? AND is_template = 1 AND width = ? AND height = ?", [variant, width, height]);
  if (found) return { id: found.id };
  return {
    error: `The theme «${chosen.name}» is ${chosen.width}×${chosen.height} and has no ${format} (${width}×${height}) variant. ` +
      `Choose a ${format} theme on the design step, or change the offer's format.`,
  };
}

export async function themeRoles(db: Database, designId: string): Promise<Role[]> {
  const pages = await db.query<{ title: string }>("SELECT title FROM pages WHERE design_id = ? ORDER BY sort_order", [designId]);
  return ROLES.filter((role) => pages.some((page) => roleOf(page.title) === role));
}

// ── Estate ──────────────────────────────────────────────────────────────
//
// Editorial real-estate look: full-bleed photo, a dark scrim at the top for a
// Playfair headline over an uppercase Inter meta line, a pale-yellow price pill.
// Laid out for 1080×1350 (4:5) and 1080×1440 (3:4): what hangs from the bottom
// edge moves down by the extra height, every text stays inside the 80 px safe
// zone and has maxLines, so long values shrink instead of overflowing.

export { ESTATE_ID };
const W = 1080;
/** Height every built-in theme is first drawn for; `H - BASE_H` is how far bottom-anchored parts move. */
export const BASE_H = 1350;
const INK = "#141414";

/** A flat placeholder the size of its slot, so the theme reads well in the editor before it is filled. */
function placeholder(width: number, height: number, label: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<rect width="100%" height="100%" fill="#cfc8bd"/>` +
    `<text x="50%" y="50%" fill="#8a8276" font-family="sans-serif" font-size="28" letter-spacing="4" text-anchor="middle">${label}</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

const LOGO_PLACEHOLDER = `data:image/svg+xml;base64,${Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="88" viewBox="0 0 220 88"><rect x="1" y="1" width="218" height="86" rx="8" fill="none" stroke="#ffffff" stroke-width="2" stroke-dasharray="6 6"/>` +
  `<text x="110" y="54" fill="#ffffff" font-family="sans-serif" font-size="24" letter-spacing="6" text-anchor="middle">LOGO</text></svg>`,
).toString("base64")}`;

function photo(layerId: string, fieldName: string, left: number, width: number, top: number, height: number) {
  return { type: "Image", layerId, fieldName, src: placeholder(width, height, fieldName.toUpperCase().replace("_", " ")), left, top, width, height, scaleX: 1, scaleY: 1, cropX: 0, cropY: 0 };
}

const logoAt = (top: number) => ({ type: "Image", layerId: "logo", fieldName: "logo", src: LOGO_PLACEHOLDER, left: 80, top, width: 220, height: 88, scaleX: 1, scaleY: 1, cropX: 0, cropY: 0 });

function scrim(layerId: string, top: number, height: number, from: number, to: number) {
  return {
    type: "Rect", layerId, left: 0, top, width: W, height, strokeWidth: 0, selectable: true,
    fill: {
      type: "linear", gradientUnits: "pixels", coords: { x1: 0, y1: 0, x2: 0, y2: height },
      colorStops: [{ offset: 0, color: `rgba(0,0,0,${from})` }, { offset: 1, color: `rgba(0,0,0,${to})` }],
    },
  };
}

function text(layerId: string, fieldName: string, value: string, box: { left: number; top: number; width: number; height: number }, style: Record<string, unknown>) {
  return { type: "Textbox", layerId, fieldName, text: value, ...box, scaleX: 1, scaleY: 1, splitByGrapheme: false, ...style };
}

const INTER = { fontFamily: "Inter", fontStyle: "normal" };
const PLAYFAIR = { fontFamily: "Playfair Display", fontStyle: "normal" };

/**
 * The panorama page: a full-page `panorama_photo` slot that the build spreads
 * over 2–3 consecutive slides, and whatever else the theme puts on it (here a
 * band that runs edge to edge, so it continues across the seams).
 */
export function panoramaPage(height: number, background: string, extras: Record<string, unknown>[]) {
  return { title: "Panorama", canvas: { background, objects: [photo("panorama-photo", "panorama_photo", 0, W, 0, height), ...extras] } };
}

function estatePages(H: number) {
  const d = H - BASE_H;
  const logo = logoAt(1182 + d);
  const cover = {
    background: INK,
    objects: [
      photo("cover-photo", "cover_photo", 0, W, 0, H),
      scrim("top-scrim", 0, 760, 0.66, 0),
      scrim("bottom-scrim", 1050 + d, 300, 0, 0.42),
      text("subline", "subline", "PREDAJ · BRATISLAVA · 85 M² · 3 IZBY", { left: 80, top: 112, width: 920, height: 30 }, {
        ...INTER, fontSize: 26, fontWeight: "600", charSpacing: 120, fill: "rgba(255,255,255,0.86)", maxLines: 1,
      }),
      text("headline", "headline", "Svetlý 3-izbový byt s balkónom", { left: 80, top: 160, width: 880, height: 300 }, {
        ...PLAYFAIR, fontSize: 92, fontWeight: "500", lineHeight: 0.95, fill: "#ffffff", maxLines: 3,
      }),
      { type: "Rect", layerId: "price-pill", left: 80, top: 500, width: 400, height: 84, rx: 42, ry: 42, fill: "#FFF2B2", strokeWidth: 0 },
      text("price", "price", "€250 000", { left: 104, top: 522, width: 352, height: 42 }, {
        ...INTER, fontSize: 36, fontWeight: "700", fill: INK, textAlign: "center", maxLines: 1,
      }),
      logo,
    ],
  };

  const gallery = {
    background: INK,
    objects: [
      photo("left-photo", "left_photo", 0, W / 2, 0, H),
      photo("right-photo", "right_photo", W / 2, W / 2, 0, H),
      scrim("bottom-scrim", 1050 + d, 300, 0, 0.42),
      logo,
    ],
  };

  // The closing column sits mid-page, so it moves by half the extra height.
  const c = d / 2;
  const cta = {
    background: INK,
    objects: [
      photo("cta-photo", "cta_photo", W / 2, W / 2, 0, H),
      { type: "Rect", layerId: "rule", left: 80, top: 262 + c, width: 64, height: 4, fill: "#FFF2B2", strokeWidth: 0 },
      text("cta-title", "cta_title", "Dohodnite si obhliadku", { left: 120, top: 300 + c, width: 360, height: 360 }, {
        ...PLAYFAIR, fontSize: 64, fontWeight: "500", lineHeight: 1, fill: "#ffffff", maxLines: 3,
      }),
      { type: "Rect", layerId: "button-pill", left: 80, top: 820 + c, width: 400, height: 92, rx: 46, ry: 46, fill: "#ffffff", strokeWidth: 0 },
      text("cta-button", "cta_button", "Napíšte nám", { left: 104, top: 846 + c, width: 352, height: 38 }, {
        ...INTER, fontSize: 32, fontWeight: "600", fill: INK, textAlign: "center", maxLines: 1,
      }),
      text("contact", "contact", "+421 900 000 000", { left: 80, top: 960 + c, width: 400, height: 64 }, {
        ...INTER, fontSize: 26, fontWeight: "400", lineHeight: 1.2, fill: "rgba(255,255,255,0.72)", maxLines: 2,
      }),
      logo,
    ],
  };

  return [
    { title: "Cover", canvas: cover },
    { title: "Gallery", canvas: gallery },
    { title: "CTA", canvas: cta },
    panoramaPage(H, INK, [
      scrim("bottom-scrim", 1050 + d, 300, 0, 0.42),
      { type: "Rect", layerId: "seam-band", left: 0, top: H - 176, width: W, height: 4, fill: "#FFF2B2", strokeWidth: 0 },
    ]),
  ];
}

type Palette = { background: string; foreground: string; muted: string; accent: string; onAccent: string };
const NIGHT: Palette = { background: "#0d1b2a", foreground: "#e2e0d8", muted: "#a9b5cf", accent: "#d08a4a", onAccent: "#0d1b2a" };
const LIGHT: Palette = { background: "#f4efe6", foreground: "#0d1b2a", muted: "#394c64", accent: "#8f4e24", onAccent: "#ffffff" };

function vidoroPages(p: Palette, H: number) {
  const d = H - BASE_H;
  const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });
  const rule = (top: number) => ({ type: "Rect", layerId: "copper-rule", ...box(80, top, 74, 5), fill: p.accent, strokeWidth: 0 });
  const stamp = () => ({
    type: "Textbox", layerId: "brand-wordmark", text: "VIDORO", ...box(80, 80, 340, 44),
    ...INTER, fontSize: 32, fontWeight: "700", charSpacing: 210, fill: p.foreground,
  });
  const footerLogo = { ...logoAt(1190 + d), left: 800, width: 200, height: 80 };
  const framed = (layerId: string, fieldName: string, top: number, height: number) => photo(layerId, fieldName, 80, 920, top, height);
  return [
    { title: "Cover", canvas: { background: p.background, objects: [
      stamp(), rule(130),
      framed("cover-photo", "cover_photo", 180, 600 + d),
      text("subline", "subline", "PREDAJ · BRATISLAVA · 85 M²", box(80, 826 + d, 920, 76), {
        ...INTER, fontSize: 28, fontWeight: "600", lineHeight: 1.15, fill: p.muted, maxLines: 2,
      }),
      text("headline", "headline", "Svetlý byt s výhľadom", box(80, 911 + d, 920, 245), {
        ...INTER, fontSize: 76, fontWeight: "700", lineHeight: 0.99, fill: p.foreground, maxLines: 3,
      }),
      text("price", "price", "€250 000", box(80, 1210 + d, 675, 60), {
        ...INTER, fontSize: 52, fontWeight: "700", fill: p.accent, maxLines: 1,
      }),
      footerLogo,
    ] } },
    { title: "Gallery", canvas: { background: p.background, objects: [
      stamp(), rule(130),
      framed("left-photo", "left_photo", 180, 480 + d / 2),
      framed("right-photo", "right_photo", 684 + d / 2, 480 + d / 2),
      footerLogo,
    ] } },
    { title: "CTA", canvas: { background: p.background, objects: [
      stamp(), rule(130),
      framed("cta-photo", "cta_photo", 180, 565 + d),
      text("cta-title", "cta_title", "Dohodnite si obhliadku", box(80, 793 + d, 920, 213), {
        ...INTER, fontSize: 68, fontWeight: "700", lineHeight: 0.99, fill: p.foreground, maxLines: 3,
      }),
      { type: "Rect", layerId: "cta-plate", ...box(80, 1030 + d, 600, 94), rx: 12, ry: 12, fill: p.accent, strokeWidth: 0 },
      text("cta-button", "cta_button", "Napíšte nám", box(104, 1055 + d, 552, 47), {
        ...INTER, fontSize: 38, fontWeight: "700", textAlign: "center", fill: p.onAccent, maxLines: 1,
      }),
      text("contact", "contact", "+421 900 000 000", box(80, 1196 + d, 680, 74), {
        ...INTER, fontSize: 28, lineHeight: 1.15, fill: p.muted, maxLines: 2,
      }),
      footerLogo,
    ] } },
    // The panorama runs as a band from edge to edge under the header, with a copper line along it.
    { title: "Panorama", canvas: { background: p.background, objects: [
      stamp(), rule(130),
      photo("panorama-photo", "panorama_photo", 0, W, 180, 964 + d),
      { type: "Rect", layerId: "seam-line", ...box(0, 1168 + d, W, 3), fill: p.accent, strokeWidth: 0 },
    ] } },
  ];
}

export interface BuiltInTheme {
  id: string;
  name: string;
  pages: { title: string; canvas: unknown }[];
}

/** Every built-in theme in one format: the 4:5 originals keep their ids and names, the 3:4 ones get the family's id and « · 3:4». */
export function builtInThemes(format: SlideFormat): BuiltInTheme[] {
  const H = FORMAT_SIZE[format].height;
  const themes: BuiltInTheme[] = [
    { id: ESTATE_ID, name: "Estate", pages: estatePages(H) },
    { id: VIDORO_THEME_ID, name: "VIDORO · Night", pages: vidoroPages(NIGHT, H) },
    { id: VIDORO_LIGHT_THEME_ID, name: "VIDORO · Light", pages: vidoroPages(LIGHT, H) },
    ...luxuryThemes(H),
    ...rocsThemes(H),
  ];
  if (format === "4:5") return themes;
  return themes.map((theme) => ({ ...theme, id: themeVariantId(theme.id, format)!, name: `${theme.name} · ${format}` }));
}

/** Seed built-ins, in every format, only when missing, so edits survive a restart. */
export async function seedThemes(db: Database): Promise<void> {
  for (const format of SLIDE_FORMATS) {
    const { width, height } = FORMAT_SIZE[format];
    for (const { id, name, pages } of builtInThemes(format)) {
      const { changes } = await db.run(
        "INSERT OR IGNORE INTO designs (id, name, canvas_json, width, height, is_template) VALUES (?, ?, ?, ?, ?, 1)",
        [id, name, JSON.stringify(pages[0].canvas), width, height],
      );
      if (!changes) continue;
      for (const [index, page] of pages.entries()) {
        await db.run("INSERT OR IGNORE INTO pages (id, design_id, title, canvas_json, sort_order) VALUES (?, ?, ?, ?, ?)",
          [`${id}-${page.title.toLowerCase()}`, id, page.title, JSON.stringify(page.canvas), index]);
      }
    }
  }
}
