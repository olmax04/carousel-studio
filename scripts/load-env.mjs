// `pnpm dev` loads .env here instead of with --env-file-if-exists: under
// --watch-path that flag makes Node watch the whole repository for .env, so
// every SQLite or upload write in the root restarts the API.
import { existsSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");
