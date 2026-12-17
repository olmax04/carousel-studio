import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { DEFAULT_LIST_LIMIT, type Metadata, type Storage } from "./index.js";

// Cloudflare R2 through its S3 API. User metadata travels as x-amz-meta-*
// headers, which are ASCII only, so values are percent-encoded.

export function createR2Client({ accountId, accessKeyId, secretAccessKey }: { accountId: string; accessKeyId: string; secretAccessKey: string }) {
  return new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
    // R2 rejects or ignores the SDK's default CRC checksums on some operations.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}

const encode = (metadata: Metadata) =>
  Object.fromEntries(Object.entries(metadata).map(([name, value]) => [name, encodeURIComponent(value)]));
function decodeValue(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value; // Not written by this app: keep it as stored.
  }
}
const decode = (metadata: Metadata = {}) =>
  Object.fromEntries(Object.entries(metadata).map(([name, value]) => [name, decodeValue(value)]));

const notFound = (error: unknown) => (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404;

export function createR2Storage({ bucket, client }: { bucket: string; client: S3Client }): Storage {
  return {
    async put(key, bytes, { contentType, metadata = {} }) {
      await client.send(new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: new Uint8Array(bytes),
        ContentType: contentType,
        Metadata: encode(metadata),
      }));
    },

    async get(key) {
      try {
        const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        const bytes = await object.Body!.transformToByteArray();
        return {
          bytes,
          contentType: object.ContentType || "application/octet-stream",
          metadata: decode(object.Metadata),
          size: object.ContentLength ?? bytes.byteLength,
        };
      } catch (error) {
        if (notFound(error)) return null;
        throw error;
      }
    },

    async list({ prefix, cursor, limit = DEFAULT_LIST_LIMIT }) {
      const page = await client.send(new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken: cursor,
        MaxKeys: limit,
      }));
      // Listings carry no user metadata: read it per object.
      const objects = await Promise.all((page.Contents ?? []).map(async ({ Key }) => {
        const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: Key! }));
        return { key: Key!, metadata: decode(head.Metadata) };
      }));
      const truncated = Boolean(page.IsTruncated);
      return { objects, truncated, ...(truncated ? { cursor: page.NextContinuationToken } : {}) };
    },

    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
  };
}
