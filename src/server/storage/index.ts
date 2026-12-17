// Where uploaded images, fonts and generated elements live. Two drivers share
// this contract: local disk (dev, default) and Cloudflare R2 through its S3 API.
// Listing is in ascending key order; the upload keys rely on it for "newest first".

export type Metadata = Record<string, string>;

export interface StoredObject {
  bytes: Uint8Array;
  contentType: string;
  metadata: Metadata;
  size: number;
}

export interface StorageList {
  objects: { key: string; metadata: Metadata }[];
  cursor?: string;
  truncated: boolean;
}

export interface Storage {
  put(key: string, bytes: Uint8Array | ArrayBuffer, options: { contentType: string; metadata?: Metadata }): Promise<void>;
  get(key: string): Promise<StoredObject | null>;
  list(options: { prefix?: string; cursor?: string; limit?: number }): Promise<StorageList>;
  delete(key: string): Promise<void>;
}

export const DEFAULT_LIST_LIMIT = 1000;

// A key names one file: no folders, no "." or "..", and no Windows device
// name (CON, NUL, COM1 …, with or without an extension), which Windows opens
// as a device instead of a file.
export function isStorageKey(key: string) {
  return Boolean(key) && key !== "." && key !== ".." && !/[/\\]/.test(key) &&
    !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(key);
}
