// The pictures a concept theme is made of, built from the offer's photos.
//
// An image model does two things only: it continues the sky above the photo and
// paints a black-and-white matte of what is not sky. Everything else is done
// here, and the photo's own pixels are laid back over the model's answer, so
// the property on the slide is always the one in the photo.

import sharp from "sharp";
import { GenerationError } from "./generator.js";
import type { EditRequest, ImageEditor } from "./image-editor.js";

export interface Size { width: number; height: number }
export const SCENE: Size = { width: 1080, height: 1350 };
export const CUTOUT: Size = { width: 1080, height: 810 };
export const DIGITS: Size = { width: 920, height: 720 };
/** The scene's pictures by the theme field each one fills, and their sizes. */
export const SCENE_SIZES = { scene_photo: SCENE, scene_subject: SCENE, scene_cutout: CUTOUT, scene_digits: DIGITS } satisfies Record<string, Size>;
export type ScenePart = keyof typeof SCENE_SIZES;

/** A finished scene, as stored with the offer. */
export interface Scene {
  /** Upload URLs. */
  parts: Partial<Record<ScenePart, string>>;
  /** Where the building starts in scene_photo, px from the top. */
  skyline: number | null;
}

/** A photo of a wider format is cropped at the sides rather than shown lower than this. */
const MIN_PHOTO_HEIGHT = 700;
/** Rows over which the photo's top edge melts into the sky painted above it. */
const FEATHER = 40;
/** Texts stand above this line of the scene, so the building must start below it. */
export const CLEAR_SKY = 500;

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

/** Share of the middle columns of a row that is not sky; trees at the sides do not count. */
function middleShare(matte: Uint8Array, width: number, y: number) {
  const [from, to] = [Math.round(width * 0.2), Math.round(width * 0.8)];
  let solid = 0;
  for (let x = from; x < to; x++) if (matte[y * width + x] > 128) solid++;
  return solid / (to - from);
}

/**
 * The first row where the building stands out of the sky: a tenth of the width
 * without a gap, in the middle half. Trees at the sides and loose leaves are not that.
 */
export function skylineOf(matte: Uint8Array, { width, height }: Size) {
  const [from, to] = [Math.round(width * 0.25), Math.round(width * 0.75)];
  for (let y = 0; y < height; y++) {
    let run = 0;
    for (let x = from; x < to; x++) {
      run = matte[y * width + x] > 128 ? run + 1 : 0;
      if (run >= width / 10) return y;
    }
  }
  return height;
}

/** What the matte must show for the concept to work. `top` is where the photo starts in the frame. */
export function checkMatte(matte: Uint8Array, size: Size, top: number, clear: number) {
  const skyline = skylineOf(matte, size);
  if (skyline > size.height * 0.85) throw refuse("На обложке не найден дом. Выберите обложкой фото фасада на фоне неба.");
  if (top === 0 ? skyline <= 4 : middleShare(matte, size.width, Math.min(top + FEATHER, size.height - 1)) >= 0.1) {
    throw refuse("Нужен фасад с небом над крышей: на этой обложке неба нет или крыша обрезана краем фото. Выберите другую обложку на шаге «Фото».");
  }
  if (skyline < top) throw retry("Модель дорисовала в небе лишнее. Попробуйте ещё раз.");
  if (skyline < clear) throw refuse("Над домом мало неба, текст ляжет на крышу. Выберите обложку, где дом снят дальше или ниже в кадре.");
  return skyline;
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

const asPng = (bytes: Buffer): EditRequest["image"] => ({ mime: "image/png", bytes: new Uint8Array(bytes) });

// ── Building ──────────────────────────────────────────────────────────

export interface SkyScene { photo: Buffer; subject: Buffer; skyline: number }

/** The cover photo as a tall scene with open sky, and the building of that scene on its own layer. */
export async function buildSkyScene(editor: ImageEditor, cover: Uint8Array): Promise<SkyScene> {
  const { placed, top } = await placePhoto(cover);
  let scene: Buffer = placed;
  if (top > 0) {
    const unfinished = await unfinishedScene(placed, top);
    const answer = await editor.edit({ image: asPng(unfinished), prompt: skyPrompt(Math.round((100 * top) / SCENE.height)), aspectRatio: "4:5" });
    scene = await restorePhoto(answer.bytes, placed, top);
  }
  const matte = await matteOf((await editor.edit({ image: asPng(scene), prompt: MATTE_PROMPT, aspectRatio: "4:5" })).bytes, SCENE);
  const skyline = checkMatte(matte, SCENE, top, CLEAR_SKY);
  return { photo: await sharp(scene).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer(), subject: await cut(scene, matte, SCENE), skyline };
}

/** The cover photo without its sky. */
export async function buildCutout(editor: ImageEditor, cover: Uint8Array): Promise<Buffer> {
  const { placed } = await placePhoto(cover, CUTOUT);
  // A wide photo is lower than the frame's 4:3: crop its sides instead of leaving a gap.
  const framed = await sharp(placed).resize({ ...CUTOUT, fit: "cover" }).png().toBuffer();
  const matte = await matteOf((await editor.edit({ image: asPng(framed), prompt: MATTE_PROMPT, aspectRatio: "4:3" })).bytes, CUTOUT);
  checkMatte(matte, CUTOUT, 0, Math.round(CUTOUT.height * 0.06));
  return cut(framed, matte, CUTOUT);
}

// ── Digits ────────────────────────────────────────────────────────────

/** Digits as strokes in a 100 × 140 cell; each stands on the column under it. */
const DIGIT_STROKES: Record<string, string> = {
  0: "M50 13C74 13 87 27 87 48V92C87 113 74 127 50 127C26 127 13 113 13 92V48C13 27 26 13 50 13Z",
  1: "M16 38L55 17V140",
  2: "M13 50C13 27 28 13 50 13C72 13 87 26 87 45C87 64 74 72 52 80C28 89 13 100 13 127H100",
  3: "M14 36C20 21 33 13 50 13C70 13 83 24 83 40C83 57 70 67 46 67C73 67 87 79 87 97C87 116 72 127 50 127C31 127 18 119 12 104",
  4: "M70 140V17L16 98H100",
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

/** The number set as tall windows, each looking into one of the photos. */
export async function buildDigits(number: string, photos: Uint8Array[]): Promise<Buffer> {
  const columns = await Promise.all(digitWindows(number, "#fff").map(async ({ left, width, svg }, i) => ({
    input: await sharp(photos[i]).rotate().resize({ width, height: DIGITS.height, fit: "cover" })
      .composite([{ input: Buffer.from(svg), blend: "dest-in" }]).png().toBuffer(),
    left, top: 0,
  })));
  return sharp({ create: { ...DIGITS, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(columns).webp({ quality: 90 }).toBuffer();
}
