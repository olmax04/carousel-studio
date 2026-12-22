import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { createServerApp } from "../app";
import { openDatabase } from "../db";
import { RendererUnavailableError } from "../render/index";
import { createLocalStorage } from "../storage/local";

// GET /api/carousels/{id}/slides/{n}.png: one slide of a carousel, in page order.

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const page = (text: string) => JSON.stringify({ objects: [{ type: "Textbox", text, left: 80, top: 80, width: 500, fontSize: 40, fontFamily: "Inter" }] });

async function startApp(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "carousel-slides-"));
  const db = await openDatabase(":memory:");
  const storage = await createLocalStorage(join(root, "uploads"));
  const calls: { html: string; width: number; height: number }[] = [];
  const control = { output: async (): Promise<Uint8Array> => PNG };
  const renderer = {
    async render(html: string, options: { width: number; height: number }) {
      calls.push({ html, width: options.width, height: options.height });
      return control.output();
    },
    async close() {},
  };
  t.after(async () => {
    await db.close();
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  });
  const app = await createServerApp({ db, storage, renderer, config: {} });

  // A carousel whose pages are stored out of order: the slide number follows sort_order.
  const design = (await db.get<{ id: string }>("INSERT INTO designs (name, width, height, canvas_json) VALUES ('Carousel', 1080, 1350, ?) RETURNING id", [page("first")]))!.id;
  for (const [order, text] of [[2, "third"], [0, "first"], [1, "second"]] as const) {
    await db.run("INSERT INTO pages (design_id, title, canvas_json, sort_order) VALUES (?, ?, ?, ?)", [design, text, page(text), order]);
  }
  const offer = (await db.get<{ id: string }>("INSERT INTO offers (title, theme_design_id) VALUES ('Flat', ?) RETURNING id", [design]))!.id;
  const generation = (await db.get<{ id: string }>("INSERT INTO generations (offer_id, status) VALUES (?, 'done') RETURNING id", [offer]))!.id;
  const carousel = (await db.get<{ id: string }>(
    "INSERT INTO carousels (offer_id, generation_id, language, design_id) VALUES (?, ?, 'sk', ?) RETURNING id", [offer, generation, design]))!.id;
  return { app, calls, control, carousel };
}

test("a slide is drawn from the carousel's page at that place in the order, fitted to max_size", async (t) => {
  const { app, calls, carousel } = await startApp(t);
  const res = await app.request(`/api/carousels/${carousel}/slides/2.png?max_size=360`);
  assert.equal(res.status, 200, await res.clone().text());
  assert.equal(res.headers.get("content-type"), "image/png");
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), PNG);
  assert.equal(calls.length, 1);
  assert.match(calls[0].html, /second/);
  assert.doesNotMatch(calls[0].html, /third/);
  assert.equal(Math.max(calls[0].width, calls[0].height), 360);
});

test("a slide that does not exist answers 404, a malformed number 400, and a renderer that is down 503", async (t) => {
  const { app, control, carousel } = await startApp(t);
  assert.equal((await app.request(`/api/carousels/${carousel}/slides/4.png`)).status, 404);
  assert.equal((await app.request("/api/carousels/nope/slides/1.png")).status, 404);
  for (const bad of ["0.png", "1", "1.jpg", "-1.png", "a.png"]) {
    assert.equal((await app.request(`/api/carousels/${carousel}/slides/${bad}`)).status, 400, bad);
  }
  control.output = async () => { throw new RendererUnavailableError("Chromium is not installed"); };
  const down = await app.request(`/api/carousels/${carousel}/slides/1.png`);
  assert.equal(down.status, 503);
  assert.match(((await down.json()) as { error: string }).error, /Chromium is not installed/);
});
