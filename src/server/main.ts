import { existsSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createServerApp } from "./app.js";
import { createClaudeGenerator } from "./carousel/claude.js";
import { createClaudeStepGenerator } from "./carousel/claude-steps.js";
import { createOpenRouterEditor } from "./carousel/image-editor.js";
import { loadSkillLibrary } from "./carousel/skills.js";
import { failInterruptedGenerations } from "./carousel/generations.js";
import { seedThemes } from "./carousel/themes.js";
import { loadConfig } from "./config.js";
import { openDatabase } from "./db.js";
import { createPlaywrightRenderer, redactEndpoint } from "./render/playwright.js";
import { seedTemplates } from "./seed-templates.js";
import { createLocalStorage } from "./storage/local.js";
import { createR2Client, createR2Storage } from "./storage/r2.js";
import { createVidoroClient } from "./vidoro/client.js";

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
const anthropic = config.anthropicApiKey ? new Anthropic({ apiKey: config.anthropicApiKey, timeout: 600_000, maxRetries: 1 }) : undefined;
const generator = anthropic ? createClaudeGenerator({ client: anthropic, model: config.carouselModel }) : undefined;
const stepGenerator = anthropic
  ? createClaudeStepGenerator({
    client: anthropic, model: config.carouselModel, effort: config.carouselEffort,
    library: await loadSkillLibrary(), skills: config.carouselSkills,
  })
  : undefined;
// Without a key the scenes of concept themes that need the image model answer 503.
const imageEditor = config.openrouterApiKey ? createOpenRouterEditor(config.openrouterApiKey) : undefined;
// Without VIDORO_API_URL the VIDORO import answers 503.
const vidoro = config.vidoro ? createVidoroClient(config.vidoro) : undefined;
const app = createServerApp({
  db, storage, renderer, generator, stepGenerator, imageEditor, vidoro,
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
  const skills = config.carouselSkills ? "uploaded skills" : "skills in the prompt";
  const carousels = generator ? `${config.carouselModel}, effort ${config.carouselEffort}, ${skills}` : "off, no ANTHROPIC_API_KEY";
  console.log(`carousel-studio API on http://${address}:${port} (storage: ${config.storage.driver}, render: ${render}, carousels: ${carousels})`);
  console.log(`VIDORO: ${config.vidoro ? config.vidoro.apiUrl : "off, no VIDORO_API_URL"}`);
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
