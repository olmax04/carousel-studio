import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { GetObjectCommand, HeadObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { createServerApp } from "./app";
import { openDatabase } from "./db";
import { createLocalStorage } from "./storage/local";
import { createR2Client, createR2Storage } from "./storage/r2";

// The API has no sign-in yet, so it must only answer the local machine: no
// foreign Host (DNS rebinding), no cross-site writes, no unbounded uploads.

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

async function startApp(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "carousel-hardening-"));
  const db = await openDatabase(":memory:");
  const storage = await createLocalStorage(join(root, "uploads"));
  let renders = 0;
  const renderer = { async render() { renders++; return new Uint8Array(PNG); }, async close() {} };
  t.after(async () => {
    await db.close();
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  });
  const app = createServerApp({ db, storage, renderer, config: {} });
  // Every request names its host explicitly: the guard reads it from the URL.
  const call = (url: string, init: RequestInit = {}) =>
    app.request(url.startsWith("/") ? `http://localhost${url}` : url, init);
  const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
    call(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  const designs = async () => (await db.query("SELECT id FROM designs")).length;
  return { root, db, call, post, designs, renders: () => renders };
}

test("a request for a foreign host is refused, loopback hosts are served", async (t) => {
  const { call } = await startApp(t);
  const foreign = await call("http://evil.example/api/designs");
  assert.equal(foreign.status, 403);
  assert.equal(typeof (await foreign.json()).error, "string");
  assert.equal((await call("http://rebound.example:8787/api/designs")).status, 403);

  for (const host of ["localhost", "localhost:5173", "127.0.0.1:8787", "[::1]:8787"]) {
    assert.equal((await call(`http://${host}/api/designs`)).status, 200, host);
  }
});

test("a write from a foreign origin is refused and changes nothing", async (t) => {
  const { post, call, designs } = await startApp(t);
  const refused = await post("/api/designs", { name: "Planted" }, { Origin: "https://evil.example" });
  assert.equal(refused.status, 403);
  assert.equal(typeof (await refused.json()).error, "string");
  assert.equal((await post("/api/designs", { name: "Opaque" }, { Origin: "null" })).status, 403);

  // A cross-site <form> posts multipart, not JSON.
  const form = new FormData();
  form.append("file", new File([PNG], "planted.png", { type: "image/png" }));
  assert.equal((await call("/api/uploads", { method: "POST", headers: { Origin: "https://evil.example" }, body: form })).status, 403);
  assert.equal(await designs(), 0);
  assert.deepEqual(await (await call("/api/uploads")).json(), { images: [], cursor: null });

  // Reads stay readable for any origin header; the host check still applies.
  assert.equal((await call("/api/designs", { headers: { Origin: "https://evil.example" } })).status, 200);
});

test("writes from the editor's own origin or without an Origin header are accepted", async (t) => {
  const { post, designs } = await startApp(t);
  assert.equal((await post("/api/designs", { name: "Via Vite" }, { Origin: "http://localhost:5173" })).status, 200);
  assert.equal((await post("/api/designs", { name: "Via API" }, { Origin: "http://127.0.0.1:8787" })).status, 200);
  assert.equal((await post("/api/designs", { name: "Via curl" })).status, 200);
  assert.equal(await designs(), 3);
});

test("an upload over 25 MB is refused with 413 and nothing is stored", async (t) => {
  const { root, call } = await startApp(t);
  const form = new FormData();
  form.append("file", new File([new Uint8Array(25 * 1024 * 1024 + 1)], "huge.png", { type: "image/png" }));
  const res = await call("/api/uploads", { method: "POST", body: form });
  assert.equal(res.status, 413);
  assert.equal(typeof (await res.json()).error, "string");
  assert.deepEqual((await readdir(join(root, "uploads"))).filter((name) => name !== "@meta"), []);
});

test("a page whose image points at /api/uploads/. or .. renders as a missing upload", async (t) => {
  const { post, call, renders } = await startApp(t);
  for (const src of ["/api/uploads/.", "/api/uploads/.."]) {
    const canvas = JSON.stringify({ objects: [{ type: "Image", layerId: "img", src }] });
    const design = await (await post("/api/designs", { name: "Dots", canvas_json: canvas })).json();
    const res = await call(`/api/designs/${design.id}/render`);
    assert.equal(res.status, 422, src);
    assert.deepEqual(await res.json(), { error: "An image or font used in this page could not be found." });
  }
  assert.equal(renders(), 0);
});

test("Windows device names are not storage keys and the upload route answers 404 for them", async (t) => {
  const { root, call } = await startApp(t);
  const storage = await createLocalStorage(join(root, "devices"));
  for (const key of ["CON", "con", "nul.png", "Aux.txt", "COM1", "lpt9.svg", "PRN.tar.gz"]) {
    await assert.rejects(async () => storage.put(key, new Uint8Array([1]), { contentType: "image/png" }), key);
    await assert.rejects(async () => storage.get(key), key);
    const res = await call(`/api/uploads/${key}`);
    assert.equal(res.status, 404, key);
  }
  // Names that merely start like a device are ordinary keys.
  await storage.put("console.png", new Uint8Array([1]), { contentType: "image/png" });
  assert.ok(await storage.get("console.png"));
  assert.equal(await storage.get("COM10"), null);
});

test("the OpenAPI document is served as JSON with the app's paths", async (t) => {
  const { call } = await startApp(t);
  const res = await call("/api/openapi.json");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /application\/json/);
  const doc = await res.json();
  assert.equal(doc.openapi, "3.1.0");
  assert.ok(doc.paths["/api/designs"], "lists /api/designs");
  assert.ok(doc.paths["/api/designs/{id}/render"], "lists the render route");
});

test("r2 metadata that is not percent-encoded is returned as stored", async () => {
  const raw = { name: "Скидка 50%", kind: "100% cotton" };
  const client = {
    async send(command: object) {
      if (command instanceof GetObjectCommand) {
        return { Body: { transformToByteArray: async () => new Uint8Array([1]) }, ContentType: "image/png", ContentLength: 1, Metadata: raw };
      }
      if (command instanceof HeadObjectCommand) return { Metadata: raw };
      if (command instanceof ListObjectsV2Command) return { Contents: [{ Key: "0-legacy.png" }], IsTruncated: false };
      throw new Error(`Unexpected command ${command.constructor.name}`);
    },
  };
  const storage = createR2Storage({ bucket: "b", client: client as never });
  assert.deepEqual({ ...(await storage.get("0-legacy.png"))?.metadata }, raw);
  assert.deepEqual((await storage.list({ limit: 10 })).objects.map(({ metadata }) => ({ ...metadata })), [raw]);
});

test("the R2 client only adds checksums when R2 requires them", async () => {
  const client = createR2Client({ accountId: "account", accessKeyId: "key", secretAccessKey: "secret" });
  try {
    assert.equal(await client.config.requestChecksumCalculation(), "WHEN_REQUIRED");
    assert.equal(await client.config.responseChecksumValidation(), "WHEN_REQUIRED");
  } finally {
    client.destroy();
  }
});
