import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig } from "./config";

const R2 = {
  R2_ACCOUNT_ID: "account",
  R2_ACCESS_KEY_ID: "access-key",
  R2_SECRET_ACCESS_KEY: "secret-key",
  R2_BUCKET: "uploads",
};

test("without HOST or PORT the server listens on 127.0.0.1:8787 only", async () => {
  const config = await loadConfig({});
  assert.equal(config.host, "127.0.0.1");
  assert.equal(config.port, 8787);
});

test("the r2 storage driver refuses to start without its credentials and names what is missing", async () => {
  await assert.rejects(async () => loadConfig({ STORAGE_DRIVER: "r2" }), (error: Error) => {
    for (const name of Object.keys(R2)) assert.match(error.message, new RegExp(name));
    return true;
  });

  // A key left empty, as in a copied .env.example, counts as missing.
  await assert.rejects(async () => loadConfig({ STORAGE_DRIVER: "r2", ...R2, R2_SECRET_ACCESS_KEY: "" }), (error: Error) => {
    assert.match(error.message, /R2_SECRET_ACCESS_KEY/);
    assert.doesNotMatch(error.message, /R2_BUCKET|R2_ACCOUNT_ID|R2_ACCESS_KEY_ID/);
    return true;
  });

  await assert.rejects(async () => loadConfig({ STORAGE_DRIVER: "dropbox" }), /STORAGE_DRIVER/);
  await assert.doesNotReject(async () => loadConfig({ STORAGE_DRIVER: "r2", ...R2 }));
});
