import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import sharp from "sharp";
import { createPageRenderer, downscalePhoto } from "./render-design";
import { createLocalStorage } from "./storage/local";

// The page renderer shared by the render route and the carousel export: how it inlines
// large photos and what it keeps in memory.

const DESIGN = { width: 1080, height: 1350, canvas_json: "{}" };
const PHOTO_URL = "/api/uploads/photo.jpg";

async function setup(t: TestContext, options: { pngBytes?: number; pngCacheBytes?: number; downscale?: typeof downscalePhoto } = {}) {
  const root = await mkdtemp(join(tmpdir(), "page-renderer-"));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  const storage = await createLocalStorage(join(root, "uploads"));
  const photo = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: { r: 90, g: 120, b: 150 } } }).jpeg().toBuffer();
  await storage.put("photo.jpg", photo, { contentType: "image/jpeg" });
  const htmls: string[] = [];
  const renderer = {
    async render(html: string) {
      htmls.push(html);
      return new Uint8Array(options.pngBytes ?? 8);
    },
    async close() {},
  };
  const renderPage = createPageRenderer({ storage, renderer, downscale: options.downscale, pngCacheBytes: options.pngCacheBytes });
  return { renderPage, htmls };
}

/** A page with the photo cover-fitted into the left half, at the given left so pages differ. */
const photoPage = (left = 0) => ({
  canvas_json: JSON.stringify({ objects: [{ type: "Image", src: PHOTO_URL, left, top: 0, width: 1200, height: 3000, cropX: 1400, cropY: 0, scaleX: 0.45, scaleY: 0.45 }] }),
});
const plainPage = (fill: string) => ({ canvas_json: JSON.stringify({ objects: [{ type: "Rect", left: 0, top: 0, width: 100, height: 100, fill }] }) });

/** The long edge of the photo inlined into the render HTML. */
async function inlinedEdge(html: string) {
  const input = JSON.parse(/<script type="application\/json" id="design-input">([\s\S]*?)<\/script>/.exec(html)![1]);
  const src: string = input.canvas.objects[0].src;
  const meta = await sharp(Buffer.from(src.slice(src.indexOf(",") + 1), "base64")).metadata();
  return Math.max(meta.width, meta.height);
}

test("a 1080×1350 page rendered at scale 2 inlines a 4000×3000 photo at the 2700 px output edge, at scale 1 at no more than 2160 px", async (t) => {
  const { renderPage, htmls } = await setup(t);

  await renderPage({ design: DESIGN, page: photoPage(), scale: 2 });
  await renderPage({ design: DESIGN, page: photoPage(), scale: 1 });

  assert.equal(htmls.length, 2);
  assert.ok(await inlinedEdge(htmls[0]) >= 2700, `scale 2 inlines ${await inlinedEdge(htmls[0])} px`);
  assert.ok(await inlinedEdge(htmls[1]) <= 2160, `scale 1 inlines ${await inlinedEdge(htmls[1])} px`);
});

test("two renders at the same time of pages sharing one large photo downscale it once", async (t) => {
  let downscales = 0;
  const { renderPage, htmls } = await setup(t, {
    downscale: (bytes, maxEdge) => {
      downscales++;
      return downscalePhoto(bytes, maxEdge);
    },
  });

  await Promise.all([renderPage({ design: DESIGN, page: photoPage(0), scale: 1 }), renderPage({ design: DESIGN, page: photoPage(540), scale: 1 })]);

  assert.equal(htmls.length, 2, "both pages rendered");
  assert.equal(downscales, 1);
});

test("a downscale that fails is not kept: the next render of the photo downscales it again", async (t) => {
  let downscales = 0;
  const { renderPage } = await setup(t, {
    downscale: (bytes, maxEdge) => {
      downscales++;
      return downscales === 1 ? Promise.reject(new Error("sharp crashed")) : downscalePhoto(bytes, maxEdge);
    },
  });

  await assert.rejects(renderPage({ design: DESIGN, page: photoPage(), scale: 1 }), /sharp crashed/);
  await renderPage({ design: DESIGN, page: photoPage(), scale: 1 });

  assert.equal(downscales, 2);
});

test("rendered PNGs over the cache's byte limit push out the least recently used ones", async (t) => {
  const { renderPage, htmls } = await setup(t, { pngBytes: 100, pngCacheBytes: 250 });
  const render = (fill: string) => renderPage({ design: DESIGN, page: plainPage(fill), scale: 1 });

  await render("red");
  await render("green");
  await render("red"); // cached, and now the most recently used
  assert.equal(htmls.length, 2);

  await render("blue"); // 300 bytes would not fit: green goes
  await render("red");
  assert.equal(htmls.length, 3, "red is still cached");
  await render("green");
  assert.equal(htmls.length, 4, "green was rendered again");
});
