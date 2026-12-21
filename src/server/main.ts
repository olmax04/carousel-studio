import { existsSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createServerApp } from "./app.js";
import { createClaudeGenerator } from "./carousel/claude.js";
import { failInterruptedGenerations } from "./carousel/generations.js";
import { seedThemes } from "./carousel/themes.js";
import { loadConfig } from "./config.js";
import { openDatabase } from "./db.js";
import { createPlaywrightRenderer, redactEndpoint } from "./render/playwright.js";
import { seedTemplates } from "./seed-templates.js";
import { createLocalStorage } from "./storage/local.js";
import { createR2Client, createR2Storage } from "./storage/r2.js";
import { createVidoroClient } from "./vidoro/client.js";
import { createGraphClient } from "./instagram/graph.js";
import { createMediaHost } from "./instagram/media.js";
import { startPublishScheduler } from "./instagram/publisher.js";

const config = await loadConfig(process.env);
const db = await openDatabase(config.databasePath);
await seedTemplates(db);
await seedThemes(db);
await failInterruptedGenerations(db);
const storage = config.storage.driver === "r2"
  ? createR2Storage({ bucket: config.storage.bucket, client: createR2Client(config.storage) })
  : await createLocalStorage(config.storage.dir);
const renderer = createPlaywrightRenderer({ wsEndpoint: config.renderer.wsEndpoint });
// Without a key the carousel pipeline still stores offers; generating answers 503.
const generator = config.anthropicApiKey
  ? createClaudeGenerator({ client: new Anthropic({ apiKey: config.anthropicApiKey, timeout: 600_000, maxRetries: 1 }), model: config.carouselModel })
  : undefined;
// Without VIDORO_API_URL the VIDORO import answers 503.
const vidoro = config.vidoro ? createVidoroClient(config.vidoro) : undefined;
// Instagram publishing: Graph API + public R2 for the slides; anything missing makes its routes answer 503.
const ig = config.instagram;
const instagram = ig.missing.length === 0
  ? {
    graph: createGraphClient({ userId: ig.userId!, accessToken: ig.accessToken!, version: ig.graphApiVersion, host: ig.graphHost }),
    media: createMediaHost({
      storage: createR2Storage({ bucket: ig.mediaBucket!.bucket, client: createR2Client(ig.mediaBucket!) }),
      publicBaseUrl: ig.publicMediaBaseUrl!,
    }),
    secrets: [ig.accessToken!],
  }
  : { missing: ig.missing };
const app = createServerApp({
  db, storage, renderer, generator, vidoro, instagram,
  config: { openrouterApiKey: config.openrouterApiKey, carouselModel: config.carouselModel, crmEmbedOrigin: config.crmEmbedOrigin },
});

// After `pnpm build` the same server hosts the editor; in dev, Vite does.
if (existsSync("dist/index.html")) {
  app.use("*", serveStatic({ root: "./dist" }));
  const spa = serveStatic({ path: "./dist/index.html" });
  app.get("*", (c, next) => (c.req.path.startsWith("/api") ? next() : spa(c, next)));
}

const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, ({ address, port }) => {
  const render = config.renderer.wsEndpoint ? `remote ${redactEndpoint(config.renderer.wsEndpoint)}` : "local chromium";
  const carousels = generator ? config.carouselModel : "off, no ANTHROPIC_API_KEY";
  console.log(`carousel-studio API on http://${address}:${port} (storage: ${config.storage.driver}, render: ${render}, carousels: ${carousels})`);
  console.log(`VIDORO: ${config.vidoro ? config.vidoro.apiUrl : "off, no VIDORO_API_URL"}`);
  // The account id and Graph version only: never the token.
  console.log(`Instagram: ${app.publisher ? `account ${ig.userId}, Graph ${ig.graphApiVersion}, media ${ig.publicMediaBaseUrl}` : `off, set ${ig.missing.join("; ")}`}`);
});

// Scheduled publications run in this process: every 60 s, and interrupted ones are checked first.
const stopScheduler = app.publisher ? startPublishScheduler(app.publisher) : undefined;

let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  server.close();
  stopScheduler?.();
  await app.publisher?.idle();
  await renderer.close();
  await db.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
