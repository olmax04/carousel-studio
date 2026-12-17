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
