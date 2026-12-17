// Image and font uploads live in the app's Storage (local disk or R2), handed
// in by the caller.

import { isStorageKey, type Storage } from "./storage/index.js";

function sanitize(filename: string): string {
  return filename.replace(/[^a-zA-Z0-9._-]/g, "");
}

// A request path can sanitize down to a name that is not a file key.
export function uploadKey(filename: string): string | null {
  const safe = sanitize(filename);
  return isStorageKey(safe) ? safe : null;
}

export async function putUpload(storage: Storage, filename: string, data: ArrayBuffer | Uint8Array, contentType: string, name: string): Promise<string> {
  const safe = sanitize(filename);
  await storage.put(safe, data, { contentType, metadata: { name } });
  return `/api/uploads/${safe}`;
}

export async function listImages(storage: Storage, cursor?: string) {
  const page = await storage.list({ cursor, limit: 60 });
  const images = page.objects
    .filter(({ key }) => !key.startsWith("element-") && /^[a-zA-Z0-9._-]+\.(png|jpe?g|gif|webp|svg)$/i.test(key))
    .map(({ key, metadata }) => ({
      name: metadata.name || key,
      url: `/api/uploads/${key}`,
    }));
  return { images, cursor: page.truncated ? page.cursor : null };
}

export interface StoredElement {
  name: string;
  kind: "svg" | "illustration";
  url: string;
}

export async function putElement(
  storage: Storage,
  data: ArrayBuffer | Uint8Array,
  contentType: string,
  ext: string,
  name: string,
  kind: "svg" | "illustration",
): Promise<StoredElement> {
  const reverseTime = String(Number.MAX_SAFE_INTEGER - Date.now()).padStart(16, "0");
  const key = sanitize(`element-0-${reverseTime}-${crypto.randomUUID()}.${ext}`);
  const cleanName = name.replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 100) || (kind === "svg" ? "SVG element" : "Illustration");
  await storage.put(key, data, { contentType, metadata: { name: cleanName, kind } });
  return { name: cleanName, kind, url: `/api/uploads/${key}` };
}

export async function listElements(storage: Storage, cursor?: string) {
  const page = await storage.list({ prefix: "element-", cursor, limit: 60 });
  const elements: StoredElement[] = page.objects
    .filter(({ key }) => /^element-[a-zA-Z0-9._-]+\.(png|jpe?g|gif|webp|svg)$/i.test(key))
    .map(({ key, metadata }) => ({
      name: metadata.name || key,
      kind: metadata.kind === "svg" || key.toLowerCase().endsWith(".svg") ? "svg" : "illustration",
      url: `/api/uploads/${key}`,
    }));
  return { elements, cursor: page.truncated ? page.cursor : null };
}

export async function getUpload(storage: Storage, filename: string): Promise<{ data: Uint8Array; contentType: string } | null> {
  const key = uploadKey(filename);
  const obj = key && await storage.get(key);
  if (!obj) return null;
  return { data: obj.bytes, contentType: obj.contentType };
}

export async function deleteUpload(storage: Storage, filename: string): Promise<void> {
  const key = uploadKey(filename);
  if (key) await storage.delete(key);
}

const FONT_TYPES: Record<string, { signature: number; mime: string }> = {
  ttf: { signature: 0x00010000, mime: "font/ttf" },
  otf: { signature: 0x4f54544f, mime: "font/otf" },
  woff: { signature: 0x774f4646, mime: "font/woff" },
  woff2: { signature: 0x774f4632, mime: "font/woff2" },
};

export async function storeFont(storage: Storage, file: File) {
  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  const format = FONT_TYPES[ext];
  if (!format) throw new TypeError("Choose a TTF, OTF, WOFF or WOFF2 font file.");
  if (!file.size || file.size > 10 * 1024 * 1024) throw new TypeError("Fonts must be between 1 byte and 10 MB.");
  const data = await file.arrayBuffer();
  if (data.byteLength < 12 || new DataView(data).getUint32(0) !== format.signature) {
    throw new TypeError("That file is not a valid font of the selected type.");
  }
  const family = `Custom-${crypto.randomUUID()}`;
  const name = file.name.replace(/\.[^.]+$/, "").replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 100) || "Custom font";
  const key = `font-${family}.${ext}`;
  await storage.put(key, data, { contentType: format.mime, metadata: { family, name } });
  return { family, name, url: `/api/uploads/${key}` };
}

export async function listFonts(storage: Storage) {
  const fonts: { family: string; name: string; url: string }[] = [];
  let cursor: string | undefined;
  do {
    const page = await storage.list({ prefix: "font-", cursor });
    for (const object of page.objects) {
      const { family, name } = object.metadata;
      if (family && name) fonts.push({ family, name, url: `/api/uploads/${object.key}` });
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return fonts.sort((a, b) => a.name.localeCompare(b.name));
}
