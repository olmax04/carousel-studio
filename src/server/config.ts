// Server settings from the environment (.env in dev). See .env.example.

import { localCrmOrigin } from "../shared/crm-embed.js";
import type { Effort } from "./carousel/claude-steps.js";
import { parseSkillRefs, type SkillRefs } from "./carousel/skills.js";

type Env = Record<string, string | undefined>;

export type StorageConfig =
  | { driver: "local"; dir: string }
  | { driver: "r2"; accountId: string; accessKeyId: string; secretAccessKey: string; bucket: string };

export interface Config {
  host: string;
  port: number;
  databasePath: string;
  storage: StorageConfig;
  renderer: { wsEndpoint?: string };
  openrouterApiKey?: string;
  /** Unset: the carousel pipeline cannot generate (POST /api/offers/{id}/generate answers 503). */
  anthropicApiKey?: string;
  carouselModel: string;
  /** Effort of the step generators (CAROUSEL_EFFORT, default high). */
  carouselEffort: Effort;
  /** Uploaded Agent Skills (CAROUSEL_SKILLS); unset: the skills' texts go in the prompt. */
  carouselSkills?: SkillRefs;
  crmEmbedOrigin?: string;
  /** Unset: the VIDORO import is off (GET /api/vidoro/objects answers 503). */
  vidoro?: { apiUrl: string; organizationId?: string };
}

const R2_KEYS = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"] as const;

function storageConfig(env: Env): StorageConfig {
  const driver = env.STORAGE_DRIVER || "local";
  if (driver === "local") return { driver, dir: env.UPLOADS_DIR || "./uploads" };
  if (driver !== "r2") throw new Error(`STORAGE_DRIVER must be "local" or "r2", got ${JSON.stringify(driver)}.`);
  const missing = R2_KEYS.filter((name) => !env[name]);
  if (missing.length) throw new Error(`STORAGE_DRIVER=r2 needs ${missing.join(", ")}.`);
  return {
    driver,
    accountId: env.R2_ACCOUNT_ID!,
    accessKeyId: env.R2_ACCESS_KEY_ID!,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY!,
    bucket: env.R2_BUCKET!,
  };
}

function wsEndpoint(env: Env) {
  const value = env.PLAYWRIGHT_WS_ENDPOINT;
  if (!value) return undefined;
  if (!["ws:", "wss:"].includes(URL.parse(value)?.protocol ?? "")) throw new Error(`PLAYWRIGHT_WS_ENDPOINT must be a ws:// or wss:// address, got ${JSON.stringify(value)}.`);
  return value;
}

function vidoroConfig(env: Env) {
  const value = env.VIDORO_API_URL;
  if (!value) return undefined;
  if (!["http:", "https:"].includes(URL.parse(value)?.protocol ?? "")) throw new Error(`VIDORO_API_URL must be an http:// or https:// address, got ${JSON.stringify(value)}.`);
  return { apiUrl: value.replace(/\/+$/, ""), organizationId: env.VIDORO_ORGANIZATION_ID || undefined };
}

const EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];

function carouselEffort(env: Env): Effort {
  const value = env.CAROUSEL_EFFORT || "high";
  if (!(EFFORTS as string[]).includes(value)) throw new Error(`CAROUSEL_EFFORT must be one of ${EFFORTS.join(", ")}, got ${JSON.stringify(value)}.`);
  return value as Effort;
}

export async function loadConfig(env: Env): Promise<Config> {
  const port = Number(env.PORT || 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`PORT must be a TCP port, got ${JSON.stringify(env.PORT)}.`);
  return {
    // No sign-in yet: listen on loopback only unless HOST says otherwise.
    host: env.HOST || "127.0.0.1",
    port,
    databasePath: env.DATABASE_PATH || "./data.db",
    storage: storageConfig(env),
    // Unset: Chromium is launched locally. Set: a `playwright run-server` to connect to.
    renderer: { wsEndpoint: wsEndpoint(env) },
    openrouterApiKey: env.OPENROUTER_API_KEY || undefined,
    anthropicApiKey: env.ANTHROPIC_API_KEY || undefined,
    carouselModel: env.CAROUSEL_MODEL || "claude-opus-5-5",
    carouselEffort: carouselEffort(env),
    carouselSkills: parseSkillRefs(env.CAROUSEL_SKILLS),
    vidoro: vidoroConfig(env),
    crmEmbedOrigin: localCrmOrigin(env.VIDORO_CRM_EMBED_ORIGIN),
  };
}
