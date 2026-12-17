import assert from "node:assert/strict";
import { test } from "node:test";
import { listElements, listImages, putElement, putUpload } from "./uploads";

test("the image library retains names and lists older uploads alongside new ones, across pages", async () => {
  const legacy = { key: "1700000000000_legacy.png", metadata: {} };
  const objects: { key: string; contentType: string; metadata: Record<string, string> }[] = [];
  const storage = {
    async put(key: string, _bytes: Uint8Array | ArrayBuffer, options: { contentType: string; metadata?: Record<string, string> }) {
      objects.push({ key, contentType: options.contentType, metadata: options.metadata ?? {} });
    },
    async get() {
      return null;
    },
    async delete() {},
    async list({ prefix, cursor }: { prefix?: string; cursor?: string; limit?: number }) {
      const listed = (items: typeof objects) => items.map(({ key, metadata }) => ({ key, metadata }));
      if (prefix) return { objects: listed(objects.filter((o) => o.key.startsWith(prefix))), truncated: false };
      if (!cursor) return { objects: listed(objects), truncated: true, cursor: "next" };
      assert.equal(cursor, "next");
      return { objects: [legacy, { key: "font-Custom-example.woff2", metadata: { family: "Custom-example", name: "Example" } }], truncated: false };
    },
  };
  const url = await putUpload(storage, "0-example.png", new Uint8Array([1]), "image/png", "Team logo.png");
  const svgEl = await putElement(storage, new TextEncoder().encode("<svg/>"), "image/svg+xml", "svg", "Rocket badge", "svg");
  const illEl = await putElement(storage, new Uint8Array([2]), "image/png", "png", "Coffee cup", "illustration");
  assert.deepEqual(objects.map(({ contentType }) => contentType), ["image/png", "image/svg+xml", "image/png"]);

  // Generated elements appear in listElements, not in the photo Uploads gallery
  const listed = await listElements(storage);
  assert.deepEqual(listed, { elements: [svgEl, illEl], cursor: null });

  const first = await listImages(storage);
  assert.deepEqual(first, { images: [{ name: "Team logo.png", url }], cursor: "next" });
  assert.deepEqual(await listImages(storage, first.cursor!), {
    images: [{ name: legacy.key, url: `/api/uploads/${legacy.key}` }],
    cursor: null,
  });
});
