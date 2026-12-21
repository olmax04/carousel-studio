// Public copies of the slides for Meta to download: a bucket served at PUBLIC_MEDIA_BASE_URL.

import type { Storage } from "../storage/index.js";

export interface MediaHost {
  /** Stores the file and returns its public https:// URL. */
  put(key: string, bytes: Uint8Array, contentType: string): Promise<string>;
  delete(key: string): Promise<void>;
}

/**
 * Over a storage driver that takes keys with "/" (R2). `publicBaseUrl` is the
 * bucket's public origin, e.g. https://media.example.com (no trailing slash needed).
 */
export function createMediaHost({ storage, publicBaseUrl }: { storage: Storage; publicBaseUrl: string }): MediaHost {
  const base = publicBaseUrl.replace(/\/+$/, "");
  return {
    async put(key, bytes, contentType) {
      await storage.put(key, bytes, { contentType });
      return `${base}/${key.split("/").map(encodeURIComponent).join("/")}`;
    },
    delete: (key) => storage.delete(key),
  };
}
