// Carousel themes: template designs (is_template = 1) whose pages are titled by
// role — cover, gallery, cta — and whose objects carry the pipeline's field
// names. Themes are data, edited in the editor like any design; a built-in
// theme belongs to the user once it is edited (see seedThemes).

import { createHash } from "node:crypto";
import type { Database } from "../db.js";
import { rocsThemes } from "./rocs-themes.js";
import { sceneThemes } from "./scene-themes.js";
import { extraTexts, themeFields } from "./generations.js";
import type { ExtraText } from "./generator.js";
import { partsOf, themeRequirements } from "./scenes.js";
import { H, SAMPLE, W, frame, photo, shade, standing, text } from "./theme-parts.js";
import { vidoroThemes } from "./vidoro-themes.js";

export type Role = "cover" | "gallery" | "cta";
export const ROLES: Role[] = ["cover", "gallery", "cta"];

export const roleOf = (title: string): Role | null => {
  const role = title.trim().toLowerCase();
  return (ROLES as string[]).includes(role) ? (role as Role) : null;
};

/**
 * Two more page titles the pipeline fills: "facts" (left out when the offer has none of the facts on it) and
 * "details" (takes the first gallery pair, left out without one). Any other page is copied as it is.
 */
export const isFacts = (title: string) => title.trim().toLowerCase() === "facts";
export const isDetails = (title: string) => title.trim().toLowerCase() === "details";
/** "Cover sky" and "CTA sky" stand in for the cover and the cta page when the top of their photo is clear enough to carry the title. */
export const skyOf = (title: string): "cover" | "cta" | null => {
  const role = /^(cover|cta) sky$/.exec(title.trim().toLowerCase())?.[1];
  return role ? (role as "cover" | "cta") : null;
};
/** Pages of no role that every carousel gets, unlike the stand-ins above. */
export const isExtra = (title: string) => roleOf(title) === null && skyOf(title) === null;

export interface Theme {
  id: string;
  name: string;
  width: number;
  height: number;
  roles: Role[];
  /** What the theme asks of the offer; empty for most. */
  requirements: string[];
  /** Whether it needs a generated scene (GET /api/offers/{id}/scene). */
  scene: boolean;
  /** Texts it shows beyond the ones every theme has. */
  extra_texts: ExtraText[];
}

/** Whether an offer may name the design as its theme. */
export async function isTemplateDesign(db: Database, designId: string): Promise<boolean> {
  return !!await db.get("SELECT id FROM designs WHERE id = ? AND is_template = 1", [designId]);
}

/** Template designs that have at least a cover page, newest edit first. */
export async function listThemes(db: Database): Promise<Theme[]> {
  const designs = await db.query<{ id: string; name: string; width: number; height: number }>(
    "SELECT id, name, width, height FROM designs WHERE is_template = 1 ORDER BY updated_at DESC, rowid DESC",
  );
  const themes: Theme[] = [];
  for (const design of designs) {
    const pages = await db.query<{ title: string; canvas_json: string }>("SELECT title, canvas_json FROM pages WHERE design_id = ? ORDER BY sort_order", [design.id]);
    const roles = ROLES.filter((role) => pages.some((page) => roleOf(page.title) === role));
    if (!roles.includes("cover")) continue;
    const fields = themeFields(pages);
    themes.push({ ...design, roles, requirements: themeRequirements(fields), scene: partsOf(fields).length > 0, extra_texts: extraTexts(fields) });
  }
  return themes;
}

// ── Estate ──────────────────────────────────────────────────────────────
//
// The unbranded theme: a full-bleed photo with everything in its lower part,
// Spectral over Commissioner, the brand kit's logo in the corner.

export const ESTATE_ID = "theme-estate";
const INK = "#161616";
const INK_RGB = "16,16,16";
const WHITE = "#ffffff";
const SERIF = { fontFamily: "Spectral", fontWeight: "500" };
const BODY = { fontFamily: "Commissioner", fontWeight: "500" };

const LOGO_PLACEHOLDER = `data:image/svg+xml;base64,${Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="88" viewBox="0 0 220 88"><rect x="1" y="1" width="218" height="86" fill="none" stroke="#ffffff" stroke-width="2" stroke-dasharray="6 6"/>` +
  `<text x="110" y="54" fill="#ffffff" font-family="sans-serif" font-size="28" text-anchor="middle">Logo</text></svg>`,
).toString("base64")}`;
const logo = (left: number, top: number) =>
  ({ type: "Image", layerId: "logo", fieldName: "logo", src: LOGO_PLACEHOLDER, ...frame(left, top, 220, 88), scaleX: 1, scaleY: 1, cropX: 0, cropY: 0 });

function estatePages() {
  const bg = { background: INK };
  const ph = "#a8a297";
  return [
    { title: "Cover", canvas: { ...bg, objects: [
      photo("cover_photo", 0, 0, W, H, ph),
      shade("logo-shade", 0, 320, INK_RGB, [[0, 0.6], [1, 0]]),
      shade("text-shade", 500, 850, INK_RGB, [[0, 0], [0.33, 0.66], [1, 0.9]]),
      logo(80, 80),
      text("headline", "Svetlý trojizbový byt s\u00a0balkónom", standing(80, 1060, 920, 330), { ...SERIF, fill: WHITE, fontSize: 96, lineHeight: 0.96, maxLines: 3 }, "headline"),
      text("subline", "Predaj, Bratislava, 85\u00a0m²", frame(80, 1078, 920, 88), { ...BODY, fill: WHITE, fontSize: 40, maxLines: 2 }, "subline"),
      text("price", SAMPLE.price, standing(80, 1270, 920, 66), { ...BODY, fontWeight: "600", fill: WHITE, fontSize: 56, maxLines: 1 }, "price"),
    ] } },
    { title: "Gallery", canvas: { ...bg, objects: [
      photo("left_photo", 0, 0, 532, H, ph),
      photo("right_photo", 548, 0, 532, H, ph),
    ] } },
    { title: "CTA", canvas: { ...bg, objects: [
      photo("cta_photo", 580, 0, 500, H, ph),
      logo(80, 80),
      text("cta-title", "Dohodnite si obhliadku", standing(80, 1040, 440, 400), { ...SERIF, fill: WHITE, fontSize: 72, lineHeight: 1, maxLines: 5 }, "cta_title"),
      text("cta-button", "Napíšte nám", frame(80, 1084, 440, 50), { ...BODY, fill: WHITE, fontSize: 42, maxLines: 1 }, "cta_button"),
      text("contact", SAMPLE.phone, frame(80, 1146, 440, 104), { ...BODY, fontWeight: "600", fill: WHITE, fontSize: 44, maxLines: 2 }, "contact"),
    ] } },
  ];
}

// ── Seeding ─────────────────────────────────────────────────────────────

/** SHA-256 of the pages each theme was first shipped with (the canvases joined by newlines). */
const FIRST_VERSIONS: Record<string, string> = {
  [ESTATE_ID]: "ed7d1e1df03bd63c49440b616ec3c8418b440abdb4034f6f623f233e311290af",
  "theme-rocs-offer": "877536e052533266d903c2cca7f1e2eab569f9805846b2e1344db51db4ad4ca0",
  "theme-rocs-signature": "495d0ba40b8f68ed639ae3a8d054e67bff0baf06e0c5dfce8dcf215f40aeb620",
  "theme-vidoro": "22828e1af4153b5dc5b229fbea9eced4309520eaacaa659d1744c2287ed8e3a9",
  "theme-vidoro-light": "963ea5680326ec2d3031011f35e1ab6ebae52e52d2c217b4ab84bff9613fa07e",
  "theme-vidoro-limestone": "78f9e8304ddb7a9d4aa0a048f31d8cbba18ffe7fb99bbf2e00c599ed96c89a6f",
  "theme-vidoro-obsidian": "b6ca6d9a628329468aa5ae58ee1c0a40bcce24942caaaa845b88c2858203d815",
};

export const builtInThemes = () => [{ id: ESTATE_ID, name: "Estate", pages: estatePages() }, ...vidoroThemes(), ...rocsThemes(), ...sceneThemes()];

/** Seed built-ins when missing, and replace one still exactly as first shipped; an edited theme is the user's and stays. */
export async function seedThemes(db: Database, firstVersions = FIRST_VERSIONS): Promise<void> {
  for (const { id, name, pages } of builtInThemes()) {
    await db.atomic((tx) => {
      const { changes } = tx.run(
        "INSERT OR IGNORE INTO designs (id, name, canvas_json, width, height, is_template) VALUES (?, ?, ?, ?, ?, 1)",
        [id, name, JSON.stringify(pages[0].canvas), W, H],
      );
      if (!changes) {
        const stored = tx.query<{ canvas_json: string }>("SELECT canvas_json FROM pages WHERE design_id = ? ORDER BY sort_order", [id]);
        const hash = createHash("sha256").update(stored.map((page) => page.canvas_json).join("\n")).digest("hex");
        if (hash !== firstVersions[id]) return;
        tx.run("DELETE FROM pages WHERE design_id = ?", [id]);
        tx.run("UPDATE designs SET canvas_json = ?, updated_at = datetime('now') WHERE id = ?", [JSON.stringify(pages[0].canvas), id]);
      }
      for (const [index, page] of pages.entries()) {
        tx.run("INSERT OR IGNORE INTO pages (id, design_id, title, canvas_json, sort_order) VALUES (?, ?, ?, ?, ?)",
          [`${id}-${page.title.toLowerCase()}`, id, page.title, JSON.stringify(page.canvas), index]);
      }
    });
  }
}
