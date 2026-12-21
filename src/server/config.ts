// Server settings from the environment (.env in dev). See .env.example.

import { localCrmOrigin } from "../shared/crm-embed.js";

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
  crmEmbedOrigin?: string;
  /** Unset: the VIDORO import is off (GET /api/vidoro/objects answers 503). */
  vidoro?: { apiUrl: string; organizationId?: string };
  /** Publishing to Instagram; `missing` lists what to set before it works (routes answer 503). */
  instagram: InstagramConfig;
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

// ── Instagram publishing (Meta Graph API) ──────────────────────────────

export interface R2Bucket { accountId: string; accessKeyId: string; secretAccessKey: string; bucket: string }

export interface InstagramConfig {
  userId?: string;
  /** Never logged or sent anywhere but the Graph API's Authorization header. */
  accessToken?: string;
  graphApiVersion: string;
  graphHost: string;
  /** Public https:// origin (and optional path) where `mediaBucket` objects are served. */
  publicMediaBaseUrl?: string;
  /** Where the slides Meta downloads are put: R2_PUBLISH_BUCKET, else the uploads bucket when STORAGE_DRIVER=r2. */
  mediaBucket?: R2Bucket;
  /** Settings still to set, in words for the 503 answer; empty when publishing is configured. */
  missing: string[];
}

const GRAPH_HOSTS = ["graph.facebook.com", "graph.instagram.com"];

function instagramConfig(env: Env, storage: StorageConfig): InstagramConfig {
  const missing: string[] = [];
  const graphApiVersion = env.GRAPH_API_VERSION || "v27.0";
  if (!/^v\d+\.\d+$/.test(graphApiVersion)) throw new Error(`GRAPH_API_VERSION must look like v27.0, got ${JSON.stringify(graphApiVersion)}.`);
  const graphHost = env.GRAPH_API_HOST || "graph.facebook.com";
  if (!GRAPH_HOSTS.includes(graphHost)) throw new Error(`GRAPH_API_HOST must be one of ${GRAPH_HOSTS.join(", ")}, got ${JSON.stringify(graphHost)}.`);
  const publicMediaBaseUrl = env.PUBLIC_MEDIA_BASE_URL?.replace(/\/+$/, "") || undefined;
  if (publicMediaBaseUrl && URL.parse(publicMediaBaseUrl)?.protocol !== "https:") {
    throw new Error(`PUBLIC_MEDIA_BASE_URL must be an https:// address (Meta downloads the slides from it), got ${JSON.stringify(publicMediaBaseUrl)}.`);
  }

  let mediaBucket: R2Bucket | undefined;
  if (env.R2_PUBLISH_BUCKET) {
    const keys = R2_KEYS.filter((name) => name !== "R2_BUCKET");
    const absent = keys.filter((name) => !env[name]);
    if (absent.length) missing.push(`${absent.join(", ")} (R2_PUBLISH_BUCKET needs the R2 credentials)`);
    else mediaBucket = { accountId: env.R2_ACCOUNT_ID!, accessKeyId: env.R2_ACCESS_KEY_ID!, secretAccessKey: env.R2_SECRET_ACCESS_KEY!, bucket: env.R2_PUBLISH_BUCKET };
  } else if (storage.driver === "r2") {
    const { accountId, accessKeyId, secretAccessKey, bucket } = storage;
    mediaBucket = { accountId, accessKeyId, secretAccessKey, bucket };
  } else {
    missing.push("STORAGE_DRIVER=r2 or R2_PUBLISH_BUCKET (slides must be on public R2 for Meta to download)");
  }
  if (!env.IG_USER_ID) missing.push("IG_USER_ID");
  else if (!/^\d+$/.test(env.IG_USER_ID)) throw new Error("IG_USER_ID must be the numeric Instagram account id.");
  if (!env.IG_ACCESS_TOKEN) missing.push("IG_ACCESS_TOKEN");
  if (!publicMediaBaseUrl) missing.push("PUBLIC_MEDIA_BASE_URL");
  return {
    userId: env.IG_USER_ID || undefined,
    accessToken: env.IG_ACCESS_TOKEN || undefined,
    graphApiVersion,
    graphHost,
    publicMediaBaseUrl,
    mediaBucket,
    missing,
  };
}

export async function loadConfig(env: Env): Promise<Config> {
  const port = Number(env.PORT || 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`PORT must be a TCP port, got ${JSON.stringify(env.PORT)}.`);
  const storage = storageConfig(env);
  return {
    // No sign-in yet: listen on loopback only unless HOST says otherwise.
    host: env.HOST || "127.0.0.1",
    port,
    databasePath: env.DATABASE_PATH || "./data.db",
    storage,
    // Unset: Chromium is launched locally. Set: a `playwright run-server` to connect to.
    renderer: { wsEndpoint: wsEndpoint(env) },
    openrouterApiKey: env.OPENROUTER_API_KEY || undefined,
    anthropicApiKey: env.ANTHROPIC_API_KEY || undefined,
    carouselModel: env.CAROUSEL_MODEL || "claude-sonnet-5-5",
    vidoro: vidoroConfig(env),
    crmEmbedOrigin: localCrmOrigin(env.VIDORO_CRM_EMBED_ORIGIN),
    instagram: instagramConfig(env, storage),
  };
}
