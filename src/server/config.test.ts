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

async function rendererConfig(env: Record<string, string>) {
  const config = await loadConfig(env);
  assert.ok(config.renderer, "config has a renderer section");
  return config.renderer;
}

test("without PLAYWRIGHT_WS_ENDPOINT, or with it left empty, the renderer has no remote endpoint", async () => {
  assert.equal((await rendererConfig({})).wsEndpoint, undefined);
  assert.equal((await rendererConfig({ PLAYWRIGHT_WS_ENDPOINT: "" })).wsEndpoint, undefined);
});

test("PLAYWRIGHT_WS_ENDPOINT takes a ws: or wss: address as is and refuses anything else by name", async () => {
  assert.equal((await rendererConfig({ PLAYWRIGHT_WS_ENDPOINT: "ws://renderer:3000/" })).wsEndpoint, "ws://renderer:3000/");
  assert.equal((await rendererConfig({ PLAYWRIGHT_WS_ENDPOINT: "wss://render.example.com/" })).wsEndpoint, "wss://render.example.com/");

  for (const value of ["http://renderer:3000", "renderer:3000", "not a url"]) {
    await assert.rejects(async () => loadConfig({ PLAYWRIGHT_WS_ENDPOINT: value }), /PLAYWRIGHT_WS_ENDPOINT/, `refuses ${JSON.stringify(value)}`);
  }
});

// The carousel pipeline's settings: the Anthropic key and the model id.
async function carouselConfig(env: Record<string, string>) {
  return (await loadConfig(env)) as Awaited<ReturnType<typeof loadConfig>> & { anthropicApiKey?: string; carouselModel?: string };
}

test("ANTHROPIC_API_KEY and CAROUSEL_MODEL are read from the environment, empty counts as missing, and the model defaults to claude-opus-5-5", async () => {
  const set = await carouselConfig({ ANTHROPIC_API_KEY: "sk-ant-test", CAROUSEL_MODEL: "claude-sonnet-5-5" });
  assert.equal(set.anthropicApiKey, "sk-ant-test");
  assert.equal(set.carouselModel, "claude-sonnet-5-5");

  for (const env of [{}, { ANTHROPIC_API_KEY: "", CAROUSEL_MODEL: "" }] as Record<string, string>[]) {
    const unset = await carouselConfig(env);
    assert.equal(unset.anthropicApiKey, undefined, `no key from ${JSON.stringify(env)}`);
    assert.equal(unset.carouselModel, "claude-opus-5-5", `default model from ${JSON.stringify(env)}`);
  }
});

test("CAROUSEL_EFFORT defaults to high and must be a known level; CAROUSEL_SKILLS is read as name=skill_id@version entries", async () => {
  assert.equal((await loadConfig({})).carouselEffort, "high");
  assert.equal((await loadConfig({ CAROUSEL_EFFORT: "xhigh" })).carouselEffort, "xhigh");
  await assert.rejects(async () => loadConfig({ CAROUSEL_EFFORT: "extreme" }), /CAROUSEL_EFFORT/);

  assert.equal((await loadConfig({})).carouselSkills, undefined);
  const skills = (await loadConfig({ CAROUSEL_SKILLS: "listing-slide-copy=skill_01abc@skver_01def, brand-voice=skill_02@skver_02" })).carouselSkills;
  assert.deepEqual(skills, {
    "listing-slide-copy": { skill_id: "skill_01abc", version: "skver_01def" },
    "brand-voice": { skill_id: "skill_02", version: "skver_02" },
  });
  await assert.rejects(async () => loadConfig({ CAROUSEL_SKILLS: "listing-slide-copy=skill_01abc" }), /CAROUSEL_SKILLS/);
  await assert.rejects(async () => loadConfig({ CAROUSEL_SKILLS: "unknown-skill=skill_1@skver_1" }), /no skill "unknown-skill"/);
});

// The VIDORO import's settings: the API base URL and an optional organization.
async function vidoroConfig(env: Record<string, string>) {
  return ((await loadConfig(env)) as Awaited<ReturnType<typeof loadConfig>> & { vidoro?: { apiUrl: string; organizationId?: string } }).vidoro;
}

test("VIDORO_API_URL turns the VIDORO import on with its trailing slash trimmed and the organization from VIDORO_ORGANIZATION_ID; unset or empty leaves it off", async () => {
  const set = await vidoroConfig({ VIDORO_API_URL: "https://api.vidoro.net/api/v1/", VIDORO_ORGANIZATION_ID: "6f1c2a7e-3b0d-4c55-9a8e-1d2f3a4b5c6d" });
  assert.ok(set, "VIDORO is configured");
  assert.equal(set.apiUrl, "https://api.vidoro.net/api/v1");
  assert.equal(set.organizationId, "6f1c2a7e-3b0d-4c55-9a8e-1d2f3a4b5c6d");

  const allOrganizations = await vidoroConfig({ VIDORO_API_URL: "http://localhost:4000/api/v1", VIDORO_ORGANIZATION_ID: "" });
  assert.ok(allOrganizations, "an http URL is accepted too");
  assert.equal(allOrganizations.apiUrl, "http://localhost:4000/api/v1");
  assert.equal(allOrganizations.organizationId, undefined, "an empty organization id counts as none");

  for (const env of [{}, { VIDORO_API_URL: "" }, { VIDORO_API_URL: "", VIDORO_ORGANIZATION_ID: "6f1c2a7e-3b0d-4c55-9a8e-1d2f3a4b5c6d" }] as Record<string, string>[]) {
    assert.equal(await vidoroConfig(env), undefined, `VIDORO is off for ${JSON.stringify(env)}`);
  }
});

test("a VIDORO_API_URL that is not an http(s) address is refused by name", async () => {
  for (const value of ["ftp://x", "api.vidoro.net/api/v1", "not a url"]) {
    await assert.rejects(async () => loadConfig({ VIDORO_API_URL: value }), /VIDORO_API_URL/, `refuses ${JSON.stringify(value)}`);
  }
});

test("the Studio iframe allows one explicitly configured development CRM origin only", async () => {
  assert.equal((await loadConfig({})).crmEmbedOrigin, undefined);
  assert.equal((await loadConfig({ VIDORO_CRM_EMBED_ORIGIN: "http://localhost:3000/" })).crmEmbedOrigin, "http://localhost:3000");
  for (const input of ["https://crm.vidoro.net", "http://localhost", "http://localhost:3000/offers", "http://user@localhost:3000", "*"]) {
    await assert.rejects(() => loadConfig({ VIDORO_CRM_EMBED_ORIGIN: input }), /VIDORO_CRM_EMBED_ORIGIN/);
  }
});
