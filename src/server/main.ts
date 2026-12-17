import { existsSync } from "node:fs";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createServerApp } from "./app.js";
import { loadConfig } from "./config.js";
import { openDatabase } from "./db.js";
import { createPlaywrightRenderer, redactEndpoint } from "./render/playwright.js";
import { seedTemplates } from "./seed-templates.js";
import { createLocalStorage } from "./storage/local.js";
import { createR2Client, createR2Storage } from "./storage/r2.js";

const config = await loadConfig(process.env);
const db = await openDatabase(config.databasePath);
await seedTemplates(db);
const storage = config.storage.driver === "r2"
  ? createR2Storage({ bucket: config.storage.bucket, client: createR2Client(config.storage) })
  : await createLocalStorage(config.storage.dir);
const renderer = createPlaywrightRenderer({ wsEndpoint: config.renderer.wsEndpoint });
const app = createServerApp({ db, storage, renderer, config: { openrouterApiKey: config.openrouterApiKey } });

// After `pnpm build` the same server hosts the editor; in dev, Vite does.
if (existsSync("dist/index.html")) {
  app.use("*", serveStatic({ root: "./dist" }));
  const spa = serveStatic({ path: "./dist/index.html" });
  app.get("*", (c, next) => (c.req.path.startsWith("/api") ? next() : spa(c, next)));
}

const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, ({ address, port }) => {
  const render = config.renderer.wsEndpoint ? `remote ${redactEndpoint(config.renderer.wsEndpoint)}` : "local chromium";
  console.log(`carousel-studio API on http://${address}:${port} (storage: ${config.storage.driver}, render: ${render})`);
});

let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  server.close();
  await renderer.close();
  await db.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
