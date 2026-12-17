import test from "node:test";
import assert from "node:assert/strict";
import { fetchZip } from "./lib/carousel-export";

const ZIP = new Uint8Array([0x50, 0x4b, 0x05, 0x06, 0, 0, 0, 0]);
const zipResponse = (disposition: string) => async () =>
  new Response(ZIP, { headers: { "Content-Type": "application/zip", "Content-Disposition": disposition } });

test("a ZIP answer is downloaded under its exact filename* name, or its ASCII filename when there is none", async () => {
  const exact = await fetchZip(zipResponse(
    `attachment; filename="kvartira-u-dunaya-sk.zip"; filename*=UTF-8''%D0%9A%D0%B2%D0%B0%D1%80%D1%82%D0%B8%D1%80%D0%B0%20%28sk%29.zip`));
  assert.ok(exact.ok);
  assert.equal(exact.filename, "Квартира (sk).zip");
  assert.deepEqual(new Uint8Array(await exact.blob.arrayBuffer()), ZIP);

  const ascii = await fetchZip(zipResponse(`attachment; filename="kvartira-u-dunaya-carousels.zip"`));
  assert.ok(ascii.ok);
  assert.equal(ascii.filename, "kvartira-u-dunaya-carousels.zip");
});

test("an error answer shows the server's own message, and one without a JSON error its status", async () => {
  const draft = await fetchZip(async () => Response.json({ error: "Карусель не утверждена — утвердите её, чтобы скачать." }, { status: 409 }));
  assert.deepEqual(draft, { ok: false, error: "Карусель не утверждена — утвердите её, чтобы скачать." });

  const gateway = await fetchZip(async () => new Response("<html>Bad gateway</html>", { status: 502, headers: { "Content-Type": "text/html" } }));
  assert.equal(gateway.ok, false);
  assert.match(!gateway.ok ? gateway.error : "", /502/);
});

test("when the server cannot be reached the download fails with a message in Russian", async () => {
  const result = await fetchZip(async () => { throw new TypeError("Failed to fetch"); });
  assert.equal(result.ok, false);
  assert.match(!result.ok ? result.error : "", /сервер/);
  assert.doesNotMatch(!result.ok ? result.error : "", /Failed to fetch/);
});
