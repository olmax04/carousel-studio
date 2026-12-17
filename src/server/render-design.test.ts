import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import sharp from "sharp";
import { createServerApp } from "./app";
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
  const renderer = {
    async render(html: string) {
      calls.push(html);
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
  return { call, json, uploadJpeg, calls };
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
