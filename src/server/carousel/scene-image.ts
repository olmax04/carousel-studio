// The pictures a concept theme is made of, built from the offer's photos.
//
// An image model does two things only: it continues the sky above the photo and
// paints a black-and-white matte of what is not sky. Everything else is done
// here, and the photo's own pixels are laid back over the model's answer, so
// the property on the slide is always the one in the photo.

import sharp from "sharp";
import { GenerationError } from "./generator.js";
import { shadeFor } from "./tone.js";
import type { EditRequest, ImageEditor } from "./image-editor.js";

export interface Size { width: number; height: number }
export const SCENE: Size = { width: 1080, height: 1350 };
export const CUTOUT: Size = { width: 1080, height: 810 };
export const DIGITS: Size = { width: 920, height: 720 };
/** The scene's pictures by the theme field each one fills, and their sizes. */
export const SCENE_SIZES = { scene_cutout: CUTOUT, scene_poster: SCENE, scene_object: SCENE, scene_digits: DIGITS } satisfies Record<string, Size>;
export type ScenePart = keyof typeof SCENE_SIZES;

/** A finished scene, as stored with the offer. */
export interface Scene {
  /** Upload URLs. */
  parts: Partial<Record<ScenePart, string>>;
  /** What a poster made of scene_poster and scene_object needs to know of them. */
  poster?: PosterLook;
}
export interface PosterLook {
  /** Where a big word behind the house stands, px from the slide's top. */
  line: number;
  /** Flat colour that goes with the light in the photo. */
  ground: string;
  /** The photo had too little sky, so the model continued it. */
  painted: boolean;
}

/** A photo of a wider format is cropped at the sides rather than shown lower than this. */
const MIN_PHOTO_HEIGHT = 700;
/** Rows over which the photo's top edge melts into the sky painted above it. */
const FEATHER = 40;

/** A check of the photo or of the model's answer that did not pass; the message tells what to change. */
const refuse = (message: string) => new GenerationError(message, 400);
const retry = (message: string) => new GenerationError(message, 502);

// ── Frame ─────────────────────────────────────────────────────────────

/** The photo upright, as wide as the scene and standing on its bottom edge; `top` is where it starts. */
export async function placePhoto(photo: Uint8Array, frame: Size = SCENE) {
  const upright = await sharp(photo).rotate().toBuffer({ resolveWithObject: true });
  const natural = Math.round((frame.width * upright.info.height) / upright.info.width);
  const height = Math.min(frame.height, Math.max(natural, MIN_PHOTO_HEIGHT));
  // A tall photo loses its foreground, never its roof.
  const placed = await sharp(upright.data).resize({ width: frame.width, height, fit: "cover", position: natural > height ? "north" : "centre" })
    .flatten({ background: "#ffffff" }).removeAlpha().png().toBuffer();
  return { placed, top: frame.height - height };
}

/** The scene to complete: the photo, and above it its first rows stretched and blurred as a hint of the colour. */
async function unfinishedScene(placed: Buffer, top: number) {
  const strip = await sharp(placed).extract({ left: 0, top: 0, width: SCENE.width, height: 12 }).toBuffer();
  const hint = await sharp(strip).resize({ width: SCENE.width, height: top, fit: "fill" }).blur(40).toBuffer();
  return sharp({ create: { ...SCENE, channels: 3, background: "#ffffff" } })
    .composite([{ input: hint, left: 0, top: 0 }, { input: placed, left: 0, top }]).png().toBuffer();
}

/** The model's answer at the size asked for; an answer of another shape cannot be laid over the photo. */
async function atSize(bytes: Uint8Array, size: Size) {
  let meta;
  try {
    meta = await sharp(bytes).metadata();
  } catch {
    throw retry("Модель изображений вернула повреждённую картинку. Попробуйте ещё раз.");
  }
  if (Math.abs((meta.width / meta.height) / (size.width / size.height) - 1) > 0.04) {
    throw retry("Модель изображений изменила формат кадра. Попробуйте ещё раз.");
  }
  return sharp(bytes).resize({ ...size, fit: "fill" }).flatten({ background: "#ffffff" }).removeAlpha();
}

/** The photo's own pixels back over the answer; only the first rows blend. */
export async function restorePhoto(answer: Uint8Array, placed: Buffer, top: number) {
  const height = SCENE.height - top;
  const alpha = Buffer.alloc(SCENE.width * height, 255);
  for (let y = 0; y < FEATHER; y++) alpha.fill(Math.round((255 * y) / FEATHER), y * SCENE.width, (y + 1) * SCENE.width);
  const photo = await sharp(placed).joinChannel(alpha, { raw: { width: SCENE.width, height, channels: 1 } }).png().toBuffer();
  return (await atSize(answer, SCENE)).composite([{ input: photo, left: 0, top }]).png().toBuffer();
}

// ── Matte ─────────────────────────────────────────────────────────────

/**
 * Opacity of everything that is not sky, one byte per pixel. Only sky that
 * reaches the top edge is removed: a sky reflected in a window stays glass.
 */
export async function matteOf(answer: Uint8Array, size: Size): Promise<Buffer> {
  const grey = await (await atSize(answer, size)).greyscale().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = size;
  const step = grey.info.channels;
  const value = (i: number) => grey.data[i * step];
  let unclear = 0;
  for (let i = 0; i < width * height; i++) if (value(i) > 70 && value(i) < 185) unclear++;
  if (unclear / (width * height) > 0.12) throw retry("Модель не смогла отделить дом от неба. Попробуйте ещё раз или выберите фото с чистым небом.");

  const sky = new Uint8Array(width * height);
  const queue: number[] = [];
  const visit = (i: number) => {
    if (sky[i] || value(i) >= 185) return;
    sky[i] = 1;
    // Edge pixels are part of the matte, but the sky does not spread through them.
    if (value(i) < 128) queue.push(i);
  };
  for (let x = 0; x < width; x++) visit(x);
  while (queue.length) {
    const i = queue.pop()!;
    const x = i % width;
    if (x > 0) visit(i - 1);
    if (x < width - 1) visit(i + 1);
    if (i >= width) visit(i - width);
    if (i < width * (height - 1)) visit(i + width);
  }
  const matte = Buffer.alloc(width * height);
  // Steeper than the answer's own edge, which leaves out the rim of sky colour around the roof.
  for (let i = 0; i < matte.length; i++) matte[i] = sky[i] ? Math.max(0, Math.min(255, Math.round((value(i) - 110) * 2.6))) : 255;
  return matte;
}

/**
 * The first row where the building stands out of the sky: a tenth of the width
 * without a gap, in the middle half, with a solid wall or roof under it. Trees at
 * the sides and branches hanging into the frame are not that.
 */
export function skylineOf(matte: Uint8Array, { width, height }: Size) {
  const [from, to] = [Math.round(width * 0.25), Math.round(width * 0.75)];
  const span = Math.round(width / 10);
  const depth = Math.round(height * 0.06);
  const standsOn = (left: number, top: number) => {
    let gaps = 0;
    for (let y = top; y < Math.min(height, top + depth); y++) for (let x = left; x < left + span; x++) if (matte[y * width + x] <= 128) gaps++;
    return gaps <= span * depth * 0.03;
  };
  for (let y = 0; y < height; y++) {
    let run = 0;
    for (let x = from; x < to; x++) {
      run = matte[y * width + x] > 128 ? run + 1 : 0;
      if (run >= span && (run - span) % 8 === 0 && standsOn(x - span + 1, y)) return y;
    }
  }
  return height;
}

/** What the matte must show for the house to be cut out of its sky; `clear` is the sky needed over the roof. */
export function checkMatte(matte: Uint8Array, size: Size, clear: number) {
  const skyline = skylineOf(matte, size);
  if (skyline > size.height * 0.85) throw refuse("На обложке не найден дом. Выберите обложкой фото фасада на фоне неба.");
  if (skyline <= 4) throw refuse("Нужен фасад с небом над крышей: на этой обложке неба нет или крыша обрезана краем фото. Выберите другую обложку на шаге «Фото».");
  if (skyline < clear) throw refuse("Над домом мало неба, или его закрывают ветки. Выберите обложку, где дом снят дальше или ниже в кадре, а над крышей чисто.");
}

/** The picture with the matte as its transparency. */
const cut = async (picture: Buffer, matte: Buffer, size: Size) =>
  // Two pipelines: within one, sharp drops the alpha after joining the matte.
  sharp(await sharp(picture).removeAlpha().png().toBuffer()).joinChannel(matte, { raw: { ...size, channels: 1 } }).webp({ quality: 90, alphaQuality: 95 }).toBuffer();

// ── Prompts ───────────────────────────────────────────────────────────

const skyPrompt = (percent: number) =>
  `This is an unfinished real-estate photo. The top ${percent}% of the frame is a blurred placeholder; below it is the finished photo. ` +
  "Replace the placeholder with a seamless, photorealistic continuation of the photo's own sky: same light, same weather, same colour, " +
  "slightly deeper towards the top, calm and mostly free of clouds, because text will stand on it. Branches cut off by the photo's upper edge may end naturally. " +
  "Do not add buildings, roofs, birds, aircraft, sun, text or logos. Do not change, move, scale or restyle anything in the finished photo. " +
  "Return the whole frame at the same framing and aspect ratio.";

const MATTE_PROMPT =
  "Make a precise segmentation matte of this photo. Paint the sky pure black (#000000), clouds and the sky seen through branches included. " +
  "Paint everything that is not sky pure white (#ffffff): buildings, roofs, chimneys, railings, trees, plants, mountains, sea, ground, people, vehicles. " +
  "Only these two colours, crisp edges, no grey areas, no outlines, no text. Every edge must stay at exactly the same pixel position as in the photo; " +
  "return the same framing and aspect ratio.";

const OBJECT_PROMPT =
  "Make a precise segmentation matte of the main building in this photo. Paint the main building pure white (#ffffff), with its roof, chimneys, balconies, terraces, " +
  "railings, windows and everything seen through its glass. Paint everything else pure black (#000000): sky, clouds, trees and branches, also where they hang in front of the building, " +
  "ground, water, people, vehicles and other buildings. Only these two colours, crisp edges, no grey areas, no outlines, no text. " +
  "Every edge must stay at exactly the same pixel position as in the photo; return the same framing and aspect ratio.";

const asPng = (bytes: Buffer): EditRequest["image"] => ({ mime: "image/png", bytes: new Uint8Array(bytes) });

// ── Building ──────────────────────────────────────────────────────────

/** The cover photo without its sky. */
export async function buildCutout(editor: ImageEditor, cover: Uint8Array): Promise<Buffer> {
  const { placed } = await placePhoto(cover, CUTOUT);
  // A wide photo is lower than the frame's 4:3: crop its sides instead of leaving a gap.
  const framed = await sharp(placed).resize({ ...CUTOUT, fit: "cover" }).png().toBuffer();
  const matte = await matteOf((await editor.edit({ image: asPng(framed), prompt: MATTE_PROMPT, aspectRatio: "4:3" })).bytes, CUTOUT);
  checkMatte(matte, CUTOUT, Math.round(CUTOUT.height * 0.06));
  return cut(framed, matte, CUTOUT);
}

// ── Poster ────────────────────────────────────────────────────────────

/** Grounds white text is read on: for a warm sky, a dark one and any other. */
export const GROUNDS = { warm: "#a14a2c", night: "#16283c", day: "#1f5a7d" };

/** The ground that goes with the upper part of the photo, the building left out. */
export async function groundOf(picture: Buffer, matte: Uint8Array) {
  const rgb = await sharp(picture).removeAlpha().toColourspace("srgb").raw().toBuffer();
  let [light, warm, count] = [0, 0, 0];
  for (let i = 0; i < matte.length * 0.45; i++) if (matte[i] < 20) {
    const [r, g, b] = [rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]];
    light += 0.3 * r + 0.59 * g + 0.11 * b;
    if (r > b + 12 && r > g + 10) warm++;
    count++;
  }
  if (light < 70 * count) return GROUNDS.night;
  // A sunset is half violet: a third of it in orange is enough.
  return warm > count / 3 ? GROUNDS.warm : GROUNDS.day;
}

/** Height of the big word's letters, in px, and how much of them may be covered: of the word and of any one letter. */
const WORD = { height: 190, letters: 7, share: 0.13, letter: 0.36 };

/** The lowest line a word can stand on behind the house and still be read; a tower or a chimney pushes it up. */
export function wordLine(matte: Uint8Array, size: Size) {
  const [from, to] = [Math.round(size.width * 0.07), Math.round(size.width * 0.93)];
  const step = (to - from) / WORD.letters;
  // Solid pixels above row y in each letter's column.
  const above = Array.from({ length: WORD.letters }, (_, n) => {
    const sums = [0];
    for (let y = 0; y < size.height; y++) {
      let solid = 0;
      for (let x = Math.round(from + n * step); x < Math.round(from + (n + 1) * step); x++) if (matte[y * size.width + x] > 128) solid++;
      sums.push(sums[y] + solid);
    }
    return sums;
  });
  for (let line = Math.min(size.height, skylineOf(matte, size) + Math.round(WORD.height * 0.25)); line > 0; line--) {
    const covered = above.map((sums) => (sums[line] - sums[Math.max(0, line - WORD.height)]) / (step * WORD.height));
    if (Math.max(...covered) <= WORD.letter && covered.reduce((a, b) => a + b) / covered.length <= WORD.share) return line;
  }
  return 0;
}

export interface Poster { photo: Buffer; object: Buffer; look: PosterLook }

/** The photo as the model sees it: 4:3, or 4:5 for a tall one, which loses its foreground and never its roof. */
const WIDE: Size = { width: 1800, height: 1350 };
/** A cover with this much sky over the roof fills the slide by itself, px of the slide. */
const ENOUGH_SKY = 290;
/** Room over the roof where the model has to continue the sky: the word and the margin above it. */
const WORD_ROOM = 370;
/** Less sky than this is not worth a request: the painted strip would be all seam. */
const MIN_PAINTED = 120;

/** Opacity of the main building, one byte per pixel; specks elsewhere are dropped. */
async function objectMatte(answer: Uint8Array, size: Size) {
  const grey = await (await atSize(answer, size)).greyscale().extractChannel(0).raw().toBuffer();
  const matte = Buffer.alloc(grey.length);
  let unclear = 0;
  for (let i = 0; i < grey.length; i++) {
    if (grey[i] > 70 && grey[i] < 185) unclear++;
    matte[i] = Math.max(0, Math.min(255, Math.round((grey[i] - 110) * 2.6)));
  }
  if (unclear / grey.length > 0.12) throw retry("Модель не смогла отделить дом от фона. Попробуйте ещё раз или выберите другую обложку.");
  const seen = new Uint8Array(matte.length);
  const parts: number[][] = [];
  for (let start = 0; start < matte.length; start++) {
    if (seen[start] || matte[start] === 0) continue;
    const part = [start];
    seen[start] = 1;
    for (let n = 0; n < part.length; n++) {
      const i = part[n];
      const x = i % size.width;
      for (const next of [x > 0 ? i - 1 : -1, x < size.width - 1 ? i + 1 : -1, i - size.width, i + size.width]) {
        if (next >= 0 && next < matte.length && !seen[next] && matte[next] > 0) { seen[next] = 1; part.push(next); }
      }
    }
    parts.push(part);
  }
  const largest = Math.max(0, ...parts.map((part) => part.length));
  if (largest < matte.length * 0.04) throw refuse("На обложке не найден дом. Выберите обложкой фото, где дом виден целиком.");
  for (const part of parts) if (part.length < largest * 0.08) for (const i of part) matte[i] = 0;
  return matte;
}

/** The building's box in the matte. */
function boxOf(matte: Uint8Array, { width, height }: Size) {
  let [left, right, top] = [width, 0, height];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (matte[y * width + x] > 128) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
  }
  return { left, right, top };
}

/** Height of the photo on the slide: all of it where the roof leaves room for the word, else low enough to make that room. */
function posterHeight(box: ReturnType<typeof boxOf>, size: Size) {
  const roof = box.top / size.height;
  if (roof * SCENE.height >= ENOUGH_SKY) return SCENE.height;
  const least = Math.round((SCENE.width * size.height) / size.width);
  // room = SCENE.height - height + roof * height
  const height = Math.floor((SCENE.height - WORD_ROOM) / (1 - roof));
  return Math.max(least, Math.min(SCENE.height - MIN_PAINTED, height));
}

/**
 * The cover photo with its own sky, and its building on a layer of its own, so
 * a word can stand between the two. A photo with too little sky for the word
 * stands lower, and the model continues its sky above it.
 */
export async function buildPoster(editor: ImageEditor, cover: Uint8Array): Promise<Poster> {
  const upright = await sharp(cover).rotate().flatten({ background: "#ffffff" }).toColourspace("srgb").removeAlpha().png().toBuffer({ resolveWithObject: true });
  const tall = upright.info.width / upright.info.height < 1.15;
  const size = tall ? SCENE : WIDE;
  const framed = await sharp(upright.data).resize({ ...size, fit: "cover", position: tall ? "north" : "centre" }).png().toBuffer();
  const matte = await objectMatte((await editor.edit({ image: asPng(framed), prompt: OBJECT_PROMPT, aspectRatio: tall ? "4:5" : "4:3" })).bytes, size);
  const box = boxOf(matte, size);
  if (box.top < size.height * 0.01) throw refuse("Крыша дома обрезана краем фото. Выберите обложку, где дом виден целиком.");

  const height = posterHeight(box, size);
  const width = Math.round((size.width * height) / size.height);
  const left = Math.max(0, Math.min(width - SCENE.width, Math.round((((box.left + box.right) / 2) * width) / size.width - SCENE.width / 2)));
  const top = SCENE.height - height;
  const place = async (picture: Buffer) => sharp(await sharp(picture).resize({ width, height, fit: "fill" }).png().toBuffer())
    .extract({ left, top: 0, width: SCENE.width, height }).png().toBuffer();
  const placed = await place(framed);
  const placedMatte = await sharp(await place(await sharp(matte, { raw: { ...size, channels: 1 } }).png().toBuffer())).extractChannel(0).raw().toBuffer();
  const full = Buffer.alloc(SCENE.width * SCENE.height);
  placedMatte.copy(full, top * SCENE.width);

  const ground = await groundOf(placed, placedMatte);
  const line = wordLine(full, SCENE);
  let whole = placed;
  if (top > 0) {
    const answer = await editor.edit({ image: asPng(await unfinishedScene(placed, top)), prompt: skyPrompt(Math.round((100 * top) / SCENE.height)), aspectRatio: "4:5" });
    whole = await restorePhoto(answer.bytes, placed, top);
  }
  const shade = await skyShade(whole, full, line);
  const photo = shade ? await sharp(whole).composite([{ input: shade, left: 0, top: 0 }]).png().toBuffer() : whole;
  return {
    photo: await sharp(photo).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer(),
    // From the untouched photo: the roof may reach into the rows that melt into the painted sky.
    object: await cut(await sharp({ create: { ...SCENE, channels: 3, background: ground } }).composite([{ input: placed, left: 0, top }]).png().toBuffer(), full, SCENE),
    look: { line, ground, painted: top > 0 },
  };
}

/** A shade over the sky down to the word's line and fading out below it, as strong as white letters need there; the building is laid over it untouched. */
async function skyShade(scene: Buffer, matte: Uint8Array, line: number) {
  const rgb = await sharp(scene).removeAlpha().raw().toBuffer();
  const sum = [0, 0, 0];
  let count = 0;
  for (let i = 0; i < line * SCENE.width; i++) if (matte[i] < 20) {
    for (let c = 0; c < 3; c++) sum[c] += rgb[i * 3 + c];
    count++;
  }
  // The word is huge and stands on an even sky: it is read at less than small text needs.
  const strength = count ? shadeFor(sum.map((value) => value / count), 2.3) : 0;
  if (!strength) return null;
  const height = Math.min(SCENE.height, line + 260);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SCENE.width}" height="${height}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="rgb(18,30,48)" stop-opacity="${strength}"/><stop offset="${line / height}" stop-color="rgb(18,30,48)" stop-opacity="${strength}"/>` +
    `<stop offset="1" stop-color="rgb(18,30,48)" stop-opacity="0"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`);
}

// ── Digits ────────────────────────────────────────────────────────────

/** Digits as strokes in a 100 × 140 cell; each stands on the column under it. */
const DIGIT_STROKES: Record<string, string> = {
  0: "M50 13C74 13 87 27 87 48V92C87 113 74 127 50 127C26 127 13 113 13 92V48C13 27 26 13 50 13Z",
  1: "M16 38L55 17V140",
  2: "M13 50C13 27 28 13 50 13C72 13 87 26 87 45C87 64 74 72 52 80C28 89 13 100 13 127H100",
  3: "M14 36C20 21 33 13 50 13C70 13 83 24 83 40C83 57 70 67 46 67C73 67 87 79 87 97C87 116 72 127 50 127C31 127 18 119 12 104",
  4: "M70 140V17L16 114H100",
  5: "M86 13H25L20 66C28 57 38 53 51 53C73 53 87 67 87 89C87 112 72 127 50 127C32 127 19 119 12 105",
  6: "M85 34C78 20 67 13 52 13C27 13 13 32 13 70C13 108 27 127 50 127C73 127 87 113 87 92C87 71 73 58 52 58C31 58 13 72 13 92",
  7: "M0 13H85L42 140",
  8: "M50 13C69 13 81 23 81 39C81 55 69 66 50 66C31 66 19 55 19 39C19 23 31 13 50 13ZM50 66C73 66 87 78 87 96C87 115 73 127 50 127C27 127 13 115 13 96C13 78 27 66 50 66Z",
  9: "M87 48C87 68 69 82 48 82C27 82 13 69 13 48C13 27 27 13 50 13C73 13 87 32 87 70C87 108 73 127 48 127C33 127 22 120 15 106",
};
const GAP = 28;
const MAX_COLUMN = 300;

/** The windows of a number, side by side in the middle of the frame: each digit runs down into its column. */
export function digitWindows(number: string, fill: string) {
  const width = Math.min(MAX_COLUMN, Math.floor((DIGITS.width - GAP * (number.length - 1)) / number.length));
  // The digit keeps its proportions up to a third of the column.
  const cell = Math.min(Math.round(width * 1.15), Math.round(DIGITS.height * 0.42));
  const start = Math.round((DIGITS.width - width * number.length - GAP * (number.length - 1)) / 2);
  return [...number].map((digit, i) => ({
    left: start + i * (width + GAP),
    width,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${DIGITS.height}">` +
      `<svg width="${width}" height="${cell}" viewBox="0 0 100 140" preserveAspectRatio="none"><path d="${DIGIT_STROKES[digit]}" fill="none" stroke="${fill}" stroke-width="26" stroke-linejoin="miter" stroke-miterlimit="6"/></svg>` +
      `<rect y="${Math.round((cell * 127) / 140)}" width="${width}" height="${DIGITS.height}" fill="${fill}"/></svg>`,
  }));
}

/** Lightness (0–255) from which a photo stands out from the theme's dark ground, and the share of a digit that must reach it. */
const READABLE = { lightness: 85, share: 0.7 };

/** Whether a digit cut from the top of the photo would be read on a dark ground: night skies and dark trees would swallow it. */
async function readsAsDigit(photo: Uint8Array, width: number) {
  const height = Math.round(DIGITS.height / 10);
  const column = await sharp(photo).rotate().resize({ width: Math.round(width / 10), height, fit: "cover" }).greyscale().raw().toBuffer();
  const top = column.subarray(0, Math.round(column.length * 0.42));
  return top.filter((value) => value >= READABLE.lightness).length >= top.length * READABLE.share;
}

/** The number set as tall windows, each looking into one of the photos: the first ones a digit reads well in, then the others. */
export async function buildDigits(number: string, candidates: Uint8Array[]): Promise<Buffer> {
  const windows = digitWindows(number, "#fff");
  const reads = await Promise.all(candidates.map((photo) => readsAsDigit(photo, windows[0].width)));
  const photos = [...candidates.filter((_, i) => reads[i]), ...candidates.filter((_, i) => !reads[i])];
  const columns = await Promise.all(windows.map(async ({ left, width, svg }, i) => ({
    input: await sharp(photos[i]).rotate().resize({ width, height: DIGITS.height, fit: "cover" })
      .composite([{ input: Buffer.from(svg), blend: "dest-in" }]).png().toBuffer(),
    left, top: 0,
  })));
  return sharp({ create: { ...DIGITS, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(columns).webp({ quality: 90 }).toBuffer();
}
