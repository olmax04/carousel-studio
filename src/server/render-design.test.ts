import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import sharp from "sharp";
import { createServerApp } from "./app";
import { panoramaSlot } from "./carousel/generations";
import { openDatabase } from "./db";
import { createLocalStorage } from "./storage/local";

// Rendering pages that hold full-size phone photos. The render HTML carries every
// image inline and must stay under 8 MB, so photos are downscaled on the way in.

const MAX_INPUT_BYTES = 8 * 1024 * 1024;
const MAX_INLINE_EDGE = 2160;
const RENDERED = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]);

type Rgb = [number, number, number];
type FabricObject = Record<string, unknown> & { type: string; layerId?: string };

async function startApp(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "carousel-render-"));
  const db = await openDatabase(":memory:");
  const storage = await createLocalStorage(join(root, "uploads"));
  const calls: string[] = [];
  const sizes: { width: number; height: number }[] = [];
  const renderer = {
    async render(html: string, options: { width: number; height: number }) {
      calls.push(html);
      sizes.push({ width: options.width, height: options.height });
      return RENDERED;
    },
    async close() {},
  };
  t.after(async () => {
    await db.close();
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  });
  const app = await createServerApp({ db, storage, renderer, config: {} });

  async function call(method: string, path: string, body?: unknown) {
    const init: RequestInit = { method };
    if (body instanceof FormData) init.body = body;
    else if (body !== undefined) {
      init.headers = { "Content-Type": "application/json" };
      init.body = JSON.stringify(body);
    }
    return app.request(path, init);
  }
  async function json<T>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
    const res = await call(method, path, body);
    const text = await res.text();
    assert.equal(res.status, status, `${method} ${path} answered ${res.status}: ${text}`);
    return JSON.parse(text) as T;
  }
  async function uploadJpeg(name: string, bytes: Uint8Array<ArrayBuffer>) {
    const form = new FormData();
    form.append("file", new File([bytes], name, { type: "image/jpeg" }));
    return (await json<{ url: string }>("POST", "/api/uploads", form)).url;
  }
  return { call, json, uploadJpeg, calls, sizes };
}

const RED: Rgb = [200, 50, 50];
const GREEN: Rgb = [50, 180, 70];
const BLUE: Rgb = [60, 60, 200];
const MAGENTA: Rgb = [190, 60, 190];

/**
 * A 4000×3000 JPEG of three vertical colour bands under heavy grain: several MB, like a
 * phone photo. The grain is deterministic so the file is the same on every run.
 */
async function phonePhoto(bands: [Rgb, Rgb, Rgb]): Promise<Uint8Array<ArrayBuffer>> {
  const width = 4000;
  const height = 3000;
  const raw = Buffer.alloc(width * height * 3);
  let seed = 0x2545f491;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const band = bands[Math.min(2, Math.floor((x * 3) / width))];
      const offset = (y * width + x) * 3;
      for (let channel = 0; channel < 3; channel++) {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        raw[offset + channel] = band[channel] + ((seed >>> 0) % 91) - 45;
      }
    }
  }
  return new Uint8Array(await sharp(raw, { raw: { width, height, channels: 3 } }).jpeg({ quality: 92 }).toBuffer());
}

/**
 * The 4000×3000 photo cover-fitted into a 540×1350 slot: the middle 1200 px column
 * (x 1400–2600, inside the middle band) shown at 0.45.
 */
const gallerySlot = (layerId: string, src: string, left: number) =>
  ({ type: "Image", layerId, src, left, top: 0, width: 1200, height: 3000, cropX: 1400, cropY: 0, scaleX: 0.45, scaleY: 0.45 });

/** The design input the render page carries as JSON. */
function designInput(html: string): { canvas: { objects: FabricObject[] } } {
  const match = /<script type="application\/json" id="design-input">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(match, "the render HTML carries the design input");
  return JSON.parse(match[1]);
}

const num = (value: unknown, fallback: number) => (typeof value === "number" ? value : fallback);

/** Mean RGB of a region (sharp's stats() ignores extract, so the pixels are averaged here). */
async function meanColour(image: Uint8Array, region: { left: number; top: number; width: number; height: number }): Promise<Rgb> {
  const { data, info } = await sharp(image).removeAlpha().extract(region).raw().toBuffer({ resolveWithObject: true });
  const sums = [0, 0, 0];
  for (let offset = 0; offset < data.length; offset += info.channels) {
    for (let channel = 0; channel < 3; channel++) sums[channel] += data[offset + channel];
  }
  const pixels = data.length / info.channels;
  return [sums[0] / pixels, sums[1] / pixels, sums[2] / pixels];
}

test("a page with two full-size phone photos renders instead of answering 422, each photo downscaled to at most 2160 px and still showing the same crop", { timeout: 60_000 }, async (t) => {
  const { call, json, uploadJpeg, calls } = await startApp(t);
  const left = await phonePhoto([RED, GREEN, BLUE]);
  const right = await phonePhoto([GREEN, MAGENTA, GREEN]);
  assert.ok(Math.ceil((left.length + right.length) / 3) * 4 > MAX_INPUT_BYTES,
    `the photos as they are would overflow the render input (${left.length + right.length} bytes)`);
  const canvas = { objects: [gallerySlot("left-photo", await uploadJpeg("left.jpg", left), 0), gallerySlot("right-photo", await uploadJpeg("right.jpg", right), 540)] };
  const design = await json<{ id: string }>("POST", "/api/designs", { name: "Gallery", width: 1080, height: 1350, canvas_json: JSON.stringify(canvas) });

  const res = await call("GET", `/api/designs/${design.id}/render`);
  const body = res.headers.get("content-type")?.startsWith("application/json") ? await res.text() : "";
  assert.equal(res.status, 200, body);

  assert.equal(calls.length, 1);
  const html = calls[0];
  assert.ok(Buffer.byteLength(html) < MAX_INPUT_BYTES, `render HTML is ${Buffer.byteLength(html)} bytes`);
  const images = designInput(html).canvas.objects.filter((object) => object.type.toLowerCase() === "image");
  const expected: [string, number, Rgb][] = [["left-photo", 0, GREEN], ["right-photo", 540, MAGENTA]];
  assert.deepEqual(images.map((image) => image.layerId).sort(), expected.map(([layerId]) => layerId));

  for (const [layerId, slotLeft, colour] of expected) {
    const image = images.find((object) => object.layerId === layerId)!;
    const src = String(image.src);
    assert.match(src, /^data:image\/(jpeg|png|webp);base64,/, `${layerId} is inlined`);
    const bytes = Buffer.from(src.slice(src.indexOf(",") + 1), "base64");
    const meta = await sharp(bytes).metadata();
    const [photoWidth, photoHeight] = [meta.width!, meta.height!];
    assert.ok(Math.max(photoWidth, photoHeight) <= MAX_INLINE_EDGE, `${layerId} is inlined at ${photoWidth}×${photoHeight}`);

    // Same place and displayed box on the page.
    assert.equal(image.left, slotLeft, `${layerId} left`);
    assert.equal(num(image.top, 0), 0, `${layerId} top`);
    const cropX = num(image.cropX, 0);
    const cropY = num(image.cropY, 0);
    const width = num(image.width, photoWidth);
    const height = num(image.height, photoHeight);
    assert.ok(Math.abs(width * num(image.scaleX, 1) - 540) <= 2, `${layerId} displayed width ${width * num(image.scaleX, 1)}`);
    assert.ok(Math.abs(height * num(image.scaleY, 1) - 1350) <= 2, `${layerId} displayed height ${height * num(image.scaleY, 1)}`);

    // The crop stays inside the inlined photo and still shows the photo's middle band.
    assert.ok(cropX >= 0 && cropY >= 0 && cropX + width <= photoWidth + 1 && cropY + height <= photoHeight + 1,
      `${layerId} crop ${cropX},${cropY} ${width}×${height} lies inside the ${photoWidth}×${photoHeight} photo`);
    const region = { left: Math.round(cropX), top: Math.round(cropY), width: 0, height: 0 };
    region.width = Math.min(Math.round(width), photoWidth - region.left);
    region.height = Math.min(Math.round(height), photoHeight - region.top);
    const shown = await meanColour(bytes, region);
    assert.ok(shown.every((value, i) => Math.abs(value - colour[i]) <= 12),
      `${layerId} shows rgb(${shown.map(Math.round).join(", ")}), expected about rgb(${colour.join(", ")})`);
  }
});

test("a 3:4 design renders at 1080×1440, and at 2160×2880 with scale 2", async (t) => {
  const { call, json, sizes } = await startApp(t);
  const design = await json<{ id: string }>("POST", "/api/designs",
    { name: "Tall", width: 1080, height: 1440, canvas_json: JSON.stringify({ background: "#123456", objects: [] }) });
  for (const scale of ["1", "2"]) {
    const res = await call("GET", `/api/designs/${design.id}/render?scale=${scale}`);
    assert.equal(res.status, 200, await res.text());
  }
  assert.deepEqual(sizes, [{ width: 1080, height: 1440 }, { width: 2160, height: 2880 }]);
});

/** A 6000×1500 JPEG whose red rises and blue falls evenly from left to right: a wide panorama with no two columns alike. */
async function gradientPanorama(): Promise<Uint8Array<ArrayBuffer>> {
  const width = 6000;
  const height = 1500;
  const raw = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const red = Math.round((x * 255) / (width - 1));
      raw.set([red, 110, 255 - red], (y * width + x) * 3);
    }
  }
  return new Uint8Array(await sharp(raw, { raw: { width, height, channels: 3 } }).jpeg({ quality: 95 }).toBuffer());
}

test("a panorama over three 3:4 pages renders with seams that meet exactly, also after the photo is downscaled for the render", { timeout: 60_000 }, async (t) => {
  const { call, json, uploadJpeg, calls } = await startApp(t);
  const url = await uploadJpeg("panorama.jpg", await gradientPanorama());
  const slot = { type: "Image", layerId: "panorama-photo", fieldName: "panorama_photo", src: url, left: 0, top: 0, width: 1080, height: 1440, scaleX: 1, scaleY: 1 };
  const pages = [0, 1, 2].map((index) => ({ objects: [panoramaSlot(slot, { width: 6000, height: 1500 }, 1080, 3, index)] }));
  const design = await json<{ id: string }>("POST", "/api/designs", { name: "Panorama", width: 1080, height: 1440, canvas_json: JSON.stringify(pages[0]) });
  for (const page of pages.slice(1)) await json("POST", `/api/designs/${design.id}/pages`, { title: "Panorama", canvas_json: JSON.stringify(page) });
  const { pages: saved } = await json<{ pages: { id: string }[] }>("GET", `/api/designs/${design.id}`);
  assert.equal(saved.length, 3);

  const drawn: { image: FabricObject; bytes: Buffer }[] = [];
  for (const page of saved) {
    const res = await call("GET", `/api/designs/${design.id}/render?page_id=${page.id}`);
    assert.equal(res.status, 200, await res.text());
    const [image] = designInput(calls.at(-1)!).canvas.objects;
    const src = String(image.src);
    assert.match(src, /^data:image\/jpeg;base64,/);
    drawn.push({ image, bytes: Buffer.from(src.slice(src.indexOf(",") + 1), "base64") });
  }
  const meta = await sharp(drawn[0].bytes).metadata();
  assert.ok(Math.max(meta.width!, meta.height!) <= MAX_INLINE_EDGE, `the panorama is inlined downscaled, at ${meta.width}×${meta.height}`);

  // Where each page's 0…1080 window falls in the inlined photo: x = cropX + (pageX - left) / scaleX.
  const windows = drawn.map(({ image }) => {
    const scale = num(image.scaleX, 1);
    assert.equal(scale, num(drawn[0].image.scaleX, 1), "one scale on every page");
    assert.equal(num(image.scaleY, 1), num(drawn[0].image.scaleY, 1));
    assert.equal(num(image.cropY, 0), num(drawn[0].image.cropY, 0));
    return { from: num(image.cropX, 0) + (0 - num(image.left, 0)) / scale, to: num(image.cropX, 0) + (1080 - num(image.left, 0)) / scale };
  });
  for (let i = 1; i < windows.length; i++) {
    assert.ok(Math.abs(windows[i].from - windows[i - 1].to) < 1e-6, `page ${i + 1} starts where page ${i} ends (${windows[i - 1].to} → ${windows[i].from})`);
  }

  // Drawn the way the canvas draws them, the last column of a page and the first of the next are neighbours in the photo.
  const scaleY = num(drawn[0].image.scaleY, 1);
  const top = num(drawn[0].image.cropY, 0);
  const height = Math.round(1440 / scaleY);
  const columnColour = async (x: number) => meanColour(drawn[0].bytes, { left: Math.floor(x), top: Math.round(top), width: 1, height: Math.min(height, meta.height! - Math.round(top)) });
  const step = 255 / (meta.width! - 1);
  for (let i = 1; i < windows.length; i++) {
    const before = await columnColour(windows[i].from - 1);
    const after = await columnColour(windows[i].from);
    assert.ok(Math.abs(after[0] - before[0]) <= 3 * step + 2 && Math.abs(after[2] - before[2]) <= 3 * step + 2,
      `no jump at seam ${i}: rgb(${before.map(Math.round).join(", ")}) → rgb(${after.map(Math.round).join(", ")})`);
  }
});
