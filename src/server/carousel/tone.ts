// What the top of a photo is like, so white text laid over it stays readable
// with no more shade than that sky needs.

import sharp from "sharp";
import { H, W } from "./theme-parts.js";

export interface Tone {
  /** px from the top of a full slide that hold nothing but sky (or a plain wall). */
  calm: number;
  /** Opacity of the shade that makes white text readable there. */
  shade: number;
}

/** One cell of the reduced slide, px. */
const CELL = 10;
/** A cell this much lighter or darker than its neighbour (0–255) is an edge, not a sky's gradient. */
const EDGE = 14;
/** The text's columns and rows, in cells. */
const COLUMNS = [10, 98] as const;
const ROWS = [8, 45] as const;
/** WCAG contrast for text of the sublines' size as it is seen on a phone. */
const CONTRAST = 4.5;
/** The themes' shade colour. */
const NIGHT = [18, 30, 48];

const linear = (value: number) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
const luminance = (rgb: number[]) => 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);

/** The least opacity of NIGHT over the colour that gives white text its contrast. */
export function shadeFor(rgb: number[], contrast = CONTRAST): number {
  for (let percent = 0; percent < 100; percent++) {
    const mixed = rgb.map((value, i) => value + ((NIGHT[i] - value) * percent) / 100);
    if (1.05 / (luminance(mixed) + 0.05) >= contrast) return percent / 100;
  }
  return 1;
}

/** Measures a photo as it fills a slide: upright, cropped to the slide at its centre (cover-fit.ts). */
export async function measureTone(photo: Uint8Array): Promise<Tone> {
  const [columns, rows] = [W / CELL, H / CELL];
  const upright = await sharp(photo).rotate().toBuffer();
  const data = await sharp(upright).resize({ width: columns, height: rows, fit: "cover" }).flatten({ background: "#ffffff" }).toColourspace("srgb").removeAlpha().raw().toBuffer();
  const at = (x: number, y: number) => [0, 1, 2].map((i) => data[(y * columns + x) * 3 + i]);
  const differ = (a: number[], b: number[]) => Math.max(...a.map((value, i) => Math.abs(value - b[i]))) > EDGE;

  let calm = 0;
  while (calm < rows - 1) {
    let edges = 0;
    for (let x = COLUMNS[0]; x < COLUMNS[1]; x++) if (differ(at(x, calm), at(x + 1, calm)) || differ(at(x, calm), at(x, calm + 1))) edges++;
    if (edges > 2) break;
    calm++;
  }
  // The brightest patch decides, so a cloud behind a word does not swallow it.
  let brightest = [0, 0, 0];
  for (let y = ROWS[0]; y < Math.max(ROWS[0] + 4, Math.min(ROWS[1], calm)); y += 4) {
    for (let x = COLUMNS[0]; x + 4 <= COLUMNS[1]; x += 4) {
      const patch = [0, 0, 0];
      for (let i = 0; i < 16; i++) at(x + (i % 4), y + Math.floor(i / 4)).forEach((value, channel) => { patch[channel] += value / 16; });
      if (luminance(patch) > luminance(brightest)) brightest = patch;
    }
  }
  return { calm: calm * CELL, shade: shadeFor(brightest) };
}
