import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { createServerApp } from "./app";
import { openDatabase } from "./db";
import { RendererUnavailableError } from "./render";
import { createLocalStorage } from "./storage/local";

// Routes run against the real wiring: in-memory SQLite, a local uploads folder
// in a temp dir and a fake renderer standing in for headless Chromium.

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const RENDERED = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]);
const UPLOAD_HEADERS = {
  "cache-control": "public, max-age=31536000",
  "content-security-policy": "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'",
  "x-content-type-options": "nosniff",
};

interface RenderCall { html: string; width: number; height: number; selector: string }
interface Page { id: string; design_id: string; title: string; canvas_json: string; sort_order: number; created_at: string }
interface Design { id: string; name: string; width: number; height: number; pages: Page[] }

function fakeRenderer() {
  const calls: RenderCall[] = [];
  const control = { output: async (): Promise<Uint8Array> => RENDERED };
  const renderer = {
    async render(html: string, options: { width: number; height: number; selector: string }) {
      calls.push({ html, width: options.width, height: options.height, selector: options.selector });
      return control.output();
    },
    async close() {},
  };
  return { renderer, calls, control };
}

async function startApp(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "carousel-app-"));
  const db = await openDatabase(":memory:");
  const storage = await createLocalStorage(join(root, "uploads"));
  const { renderer, calls, control } = fakeRenderer();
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
  async function upload(path: string, name: string, bytes: Uint8Array<ArrayBuffer>, type: string) {
    const form = new FormData();
    form.append("file", new File([bytes], name, { type }));
    return json<Record<string, string>>("POST", path, form);
  }
  async function createDesign(body: Record<string, unknown>) {
    const created = await json<{ id: string }>("POST", "/api/designs", body);
    return json<Design>("GET", `/api/designs/${created.id}`);
  }
  return { app, db, root, calls, control, call, json, upload, createDesign };
}

const canvas = (left: number) => JSON.stringify({ objects: [{ type: "Rect", layerId: "box", left }] });
const leftOf = (json: string) => JSON.parse(json).objects.find((layer: { layerId: string }) => layer.layerId === "box").left;
const presenceHeaders = (res: Response) => [...res.headers.keys()].filter((name) => /-(document|selection)$/i.test(name));

test("deleting a design deletes its pages and leaves other designs alone", async (t) => {
  const { db, json, createDesign } = await startApp(t);
  const doomed = await createDesign({ name: "Doomed" });
  await json("POST", `/api/designs/${doomed.id}/pages`, {});
  const kept = await createDesign({ name: "Kept" });
  assert.equal((await db.query("SELECT id FROM pages WHERE design_id = ?", [doomed.id])).length, 2);

  assert.deepEqual(await json("DELETE", `/api/designs/${doomed.id}`), { ok: true });
  assert.deepEqual(await db.query("SELECT id FROM pages WHERE design_id = ?", [doomed.id]), []);
  await json("GET", `/api/designs/${doomed.id}`, undefined, 404);
  assert.equal((await db.query("SELECT id FROM pages WHERE design_id = ?", [kept.id])).length, 1);
});

test("uploaded images are listed newest first and served with their type and safety headers", async (t) => {
  const { root, call, json, upload } = await startApp(t);
  t.mock.timers.enable({ apis: ["Date"], now: 1_750_000_000_000 });
  const older = await upload("/api/uploads", "older.png", PNG, "image/png");
  t.mock.timers.tick(1000);
  const newer = await upload("/api/uploads", "Логотип команды.png", PNG, "image/png");
  assert.match(older.url, /^\/api\/uploads\/[a-zA-Z0-9._-]+\.png$/);

  assert.deepEqual(await json("GET", "/api/uploads"), {
    images: [{ name: "Логотип команды.png", url: newer.url }, { name: "older.png", url: older.url }],
    cursor: null,
  });

  const res = await call("GET", newer.url);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/png");
  for (const [name, value] of Object.entries(UPLOAD_HEADERS)) assert.equal(res.headers.get(name), value, name);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), PNG);

  await json("GET", "/api/uploads/0-0000000000000000-missing.png", undefined, 404);
  // A file next to the uploads folder must never be reachable through the route.
  await writeFile(join(root, "secret.txt"), "database password");
  const escape = await call("GET", "/api/uploads/..%2Fsecret.txt");
  assert.notEqual(escape.status, 200);
  assert.doesNotMatch(await escape.text(), /database password/);
});

test("saving a page from a stale base keeps the 428 and 409 conflict protocol", async (t) => {
  const { json, createDesign } = await startApp(t);
  const design = await createDesign({ name: "Deck", canvas_json: canvas(0) });
  const page = design.pages[0];

  assert.deepEqual(await json("PUT", `/api/pages/${page.id}`, { canvas_json: canvas(5) }, 428), {
    error: "Read the page and include base_canvas_json when saving artwork.",
  });

  const saved = await json<Page>("PUT", `/api/pages/${page.id}`, { base_canvas_json: canvas(0), canvas_json: canvas(20) });
  assert.equal(saved.id, page.id);
  assert.equal(leftOf(saved.canvas_json), 20);

  const conflict = await json<{ error: string; current: Page; conflicts: string[] }>(
    "PUT", `/api/pages/${page.id}`, { base_canvas_json: canvas(0), canvas_json: canvas(30) }, 409);
  assert.equal(conflict.error, "The page changed. Reconcile your edit with the current page.");
  assert.deepEqual(conflict.conflicts, ["box"]);
  assert.equal(conflict.current.id, page.id);
  assert.equal(leftOf(conflict.current.canvas_json), 20);

  const after = await json<Design>("GET", `/api/designs/${design.id}`);
  assert.equal(leftOf(after.pages[0].canvas_json), 20);
  assert.deepEqual(await json("PUT", "/api/pages/no-such-page", { title: "Lost" }, 404), { error: "Not found" });
});

test("the API sends no host presence headers and the collaboration endpoints are gone", async (t) => {
  const { call, createDesign } = await startApp(t);
  const design = await createDesign({ name: "Solo", canvas_json: canvas(0) });
  const page = design.pages[0];

  const responses = [
    await call("GET", "/api/designs"),
    await call("GET", `/api/designs/${design.id}`),
    await call("PUT", `/api/pages/${page.id}`, { title: "Renamed" }),
    await call("PUT", `/api/pages/${page.id}`, { base_canvas_json: canvas(0), canvas_json: canvas(10) }),
  ];
  for (const res of responses) {
    assert.equal(res.status, 200);
    assert.deepEqual(presenceHeaders(res), []);
  }

  assert.equal((await call("GET", `/api/collaboration/${design.id}`)).status, 404);
  assert.equal((await call("GET", "/api/collaboration/x")).status, 404);
  assert.equal((await call("POST", `/api/pages/${page.id}/selection`, { layer_id: null })).status, 404);
  assert.equal((await call("POST", "/api/pages/x/selection", { layer_id: "box" })).status, 404);
});

test("a saved design renders to PNG without sign-in, and an unchanged page renders only once", async (t) => {
  const { call, json, upload, createDesign, calls } = await startApp(t);
  const logo = await upload("/api/uploads", "logo.png", PNG, "image/png");
  const artwork = JSON.stringify({ objects: [{ type: "Image", layerId: "logo", src: logo.url, left: 0, top: 0 }] });
  const design = await createDesign({ name: "Launch Deck!", canvas_json: artwork, width: 1080, height: 1350 });

  const first = await call("GET", `/api/designs/${design.id}/render`);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("content-type"), "image/png");
  assert.equal(first.headers.get("content-disposition"), 'inline; filename="launch-deck.png"');
  assert.equal(first.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(new Uint8Array(await first.arrayBuffer()), RENDERED);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].width, 1080);
  assert.equal(calls[0].height, 1350);
  assert.equal(calls[0].selector, "#rendered-page");
  // The uploaded image reaches the renderer inlined, read through storage.
  assert.ok(calls[0].html.includes(`data:image/png;base64,${PNG.toString("base64")}`));

  const second = await call("GET", `/api/designs/${design.id}/render`);
  assert.equal(second.status, 200);
  assert.deepEqual(new Uint8Array(await second.arrayBuffer()), RENDERED);
  assert.equal(calls.length, 1);

  const smaller = await call("GET", `/api/designs/${design.id}/render?max_size=540`);
  assert.equal(smaller.status, 200);
  assert.equal(calls.length, 2);
  assert.deepEqual([calls[1].width, calls[1].height], [432, 540]);

  const edited = JSON.stringify({ objects: [{ type: "Image", layerId: "logo", src: logo.url, left: 40, top: 0 }] });
  await json("PUT", `/api/pages/${design.pages[0].id}`, { base_canvas_json: artwork, canvas_json: edited });
  assert.equal((await call("GET", `/api/designs/${design.id}/render`)).status, 200);
  assert.equal(calls.length, 3);
});

test("rendering answers 503 when the browser is unavailable and 502 when the render itself fails", async (t) => {
  const { json, createDesign, calls, control } = await startApp(t);
  const design = await createDesign({ name: "Offline", canvas_json: canvas(0) });

  control.output = async () => { throw new RendererUnavailableError("Chromium is not installed"); };
  const unavailable = await json<{ error: string }>("GET", `/api/designs/${design.id}/render`, undefined, 503);
  assert.equal(typeof unavailable.error, "string");
  assert.ok(unavailable.error.length > 0);
  // Failures are not cached: the next request tries the browser again.
  await json("GET", `/api/designs/${design.id}/render`, undefined, 503);
  assert.equal(calls.length, 2);

  control.output = async () => { throw new Error("Target page crashed"); };
  assert.deepEqual(await json("GET", `/api/designs/${design.id}/render`, undefined, 502), {
    error: "Could not render this design. Check that its images and fonts load in the editor.",
  });
});

test("rendering a page with a linked external image answers 422 without starting the browser", async (t) => {
  const { json, createDesign, calls } = await startApp(t);
  const artwork = JSON.stringify({ objects: [{ type: "Image", layerId: "photo", src: "https://images.example.com/cat.png" }] });
  const design = await createDesign({ name: "Linked", canvas_json: artwork });

  assert.deepEqual(await json("GET", `/api/designs/${design.id}/render`, undefined, 422), {
    error: "Import linked images into this workspace before rendering.",
  });
  assert.equal(calls.length, 0);
});

test("an uploaded TTF font is listed under a Custom-<uuid> family and served from storage", async (t) => {
  const { call, json, upload } = await startApp(t);
  const ttf = Buffer.alloc(64);
  ttf.writeUInt32BE(0x00010000, 0);

  const font = await upload("/api/fonts", "Brand Sans.ttf", ttf, "font/ttf");
  assert.match(font.family, /^Custom-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.deepEqual(font, { family: font.family, name: "Brand Sans", url: `/api/uploads/font-${font.family}.ttf` });
  assert.deepEqual(await json("GET", "/api/fonts"), [font]);

  const served = await call("GET", font.url);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get("content-type"), "font/ttf");
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), ttf);

  const form = new FormData();
  form.append("file", new File([Buffer.from("definitely not a font")], "Broken.ttf"));
  assert.deepEqual(await json("POST", "/api/fonts", form, 400), { error: "That file is not a valid font of the selected type." });
  assert.deepEqual(await json("GET", "/api/fonts"), [font]);
  assert.deepEqual(await json("GET", "/api/uploads"), { images: [], cursor: null });
});

test("when the renderer is unavailable the 503 says why, in the renderer's own words", async (t) => {
  const { json, createDesign, control } = await startApp(t);
  const design = await createDesign({ name: "Offline reason", canvas_json: canvas(0) });

  control.output = async () => { throw new RendererUnavailableError("Remote renderer at ws://renderer:3000/ could not be reached"); };
  const unavailable = await json<{ error: string }>("GET", `/api/designs/${design.id}/render`, undefined, 503);

  assert.match(unavailable.error, /Remote renderer at ws:\/\/renderer:3000\/ could not be reached/);
});
