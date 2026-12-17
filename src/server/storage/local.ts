import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DEFAULT_LIST_LIMIT, type Metadata, type Storage } from "./index.js";

// Files sit in the uploads folder under their own key. Content type and
// metadata go to a JSON sidecar in "@meta", a name no sanitized upload key
// can take.
const META = "@meta";

interface Sidecar { contentType: string; metadata: Metadata }

function checkKey(key: string) {
  if (!key || key === "." || key === ".." || key === META || /[/\\]/.test(key)) {
    throw new TypeError(`Invalid storage key ${JSON.stringify(key)}`);
  }
}

const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

export async function createLocalStorage(dir: string): Promise<Storage> {
  const metaDir = join(dir, META);
  await mkdir(metaDir, { recursive: true });
  const metaPath = (key: string) => join(metaDir, `${key}.json`);

  async function readSidecar(key: string): Promise<Sidecar> {
    try {
      return JSON.parse(await readFile(metaPath(key), "utf8"));
    } catch (error) {
      if (missing(error)) return { contentType: "application/octet-stream", metadata: {} };
      throw error;
    }
  }

  return {
    async put(key, bytes, { contentType, metadata = {} }) {
      checkKey(key);
      await writeFile(metaPath(key), JSON.stringify({ contentType, metadata } satisfies Sidecar));
      await writeFile(join(dir, key), new Uint8Array(bytes));
    },

    async get(key) {
      checkKey(key);
      let bytes: Buffer;
      try {
        bytes = await readFile(join(dir, key));
      } catch (error) {
        if (missing(error)) return null;
        throw error;
      }
      const { contentType, metadata } = await readSidecar(key);
      return { bytes, contentType, metadata, size: bytes.byteLength };
    },

    async list({ prefix = "", cursor, limit = DEFAULT_LIST_LIMIT }) {
      const keys = (await readdir(dir, { withFileTypes: true }))
        .filter((entry) => entry.isFile() && entry.name.startsWith(prefix) && (cursor === undefined || entry.name > cursor))
        .map((entry) => entry.name)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      const page = keys.slice(0, limit);
      const truncated = keys.length > page.length;
      const objects = await Promise.all(page.map(async (key) => ({ key, metadata: (await readSidecar(key)).metadata })));
      return { objects, truncated, ...(truncated ? { cursor: page[page.length - 1] } : {}) };
    },

    async delete(key) {
      checkKey(key);
      await rm(join(dir, key), { force: true });
      await rm(metaPath(key), { force: true });
    },
  };
}
