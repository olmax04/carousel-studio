import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { access, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import test, { type TestContext } from "node:test";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  NoSuchKey,
  NotFound,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import type { Storage } from "./index";
import { createLocalStorage } from "./local";
import { createR2Storage } from "./r2";

// One contract, two drivers: the app must behave the same on local disk (dev)
// and on Cloudflare R2 (prod). R2 is reached through the S3 API; the fake below
// answers like S3 does, including its quirks (listing returns no user metadata,
// metadata travels in HTTP headers and must be ASCII, misses are typed errors).

const BUCKET = "carousel-uploads";

interface FakeObject { body: Uint8Array; contentType?: string; metadata: Record<string, string> }

async function bytesOf(body: unknown): Promise<Uint8Array> {
  if (typeof body === "string") return new TextEncoder().encode(body);
  if (body instanceof Uint8Array) return new Uint8Array(body);
  if (body instanceof ArrayBuffer) return new Uint8Array(body.slice(0));
  if (body instanceof Blob) return new Uint8Array(await body.arrayBuffer());
  if (body instanceof Readable) {
    const chunks: Buffer[] = [];
    for await (const chunk of body) chunks.push(Buffer.from(chunk));
    return new Uint8Array(Buffer.concat(chunks));
  }
  throw new TypeError(`Unsupported PutObject body: ${Object.prototype.toString.call(body)}`);
}

function responseBody(bytes: Uint8Array) {
  return Object.assign(Readable.from([Buffer.from(bytes)]), {
    transformToByteArray: async () => new Uint8Array(bytes),
    transformToString: async (encoding?: BufferEncoding) => Buffer.from(bytes).toString(encoding),
    transformToWebStream: () => new Blob([Buffer.from(bytes)]).stream(),
  });
}

const token = (key: string) => `opaque-${Buffer.from(key).toString("base64url")}`;
const untoken = (value: string) => Buffer.from(value.replace(/^opaque-/, ""), "base64url").toString();

function fakeS3() {
  const objects = new Map<string, FakeObject>();
  const miss = { message: "The specified key does not exist.", $metadata: { httpStatusCode: 404 } };
  return {
    objects,
    async send(command: { input: object }) {
      const input = command.input as Record<string, unknown>;
      assert.equal(input.Bucket, BUCKET);
      const key = input.Key as string;
      if (command instanceof PutObjectCommand) {
        const metadata: Record<string, string> = {};
        for (const [name, value] of Object.entries((input.Metadata ?? {}) as Record<string, string>)) {
          // User metadata is sent as x-amz-meta-* headers: ASCII only.
          if (!/^[\x20-\x7e]*$/.test(name) || !/^[\x20-\x7e]*$/.test(value)) {
            throw new TypeError(`Invalid character in header content ["x-amz-meta-${name}"]`);
          }
          metadata[name.toLowerCase()] = value;
        }
        objects.set(key, { body: await bytesOf(input.Body), contentType: input.ContentType as string | undefined, metadata });
        return { $metadata: { httpStatusCode: 200 }, ETag: `"${randomUUID()}"` };
      }
      if (command instanceof GetObjectCommand) {
        const object = objects.get(key);
        if (!object) throw new NoSuchKey(miss);
        return {
          $metadata: { httpStatusCode: 200 },
          Body: responseBody(object.body),
          ContentType: object.contentType,
          ContentLength: object.body.byteLength,
          Metadata: { ...object.metadata },
        };
      }
      if (command instanceof HeadObjectCommand) {
        const object = objects.get(key);
        if (!object) throw new NotFound(miss);
        return {
          $metadata: { httpStatusCode: 200 },
          ContentType: object.contentType,
          ContentLength: object.body.byteLength,
          Metadata: { ...object.metadata },
        };
      }
      if (command instanceof DeleteObjectCommand) {
        objects.delete(key);
        return { $metadata: { httpStatusCode: 204 } };
      }
      if (command instanceof ListObjectsV2Command) {
        const prefix = (input.Prefix as string | undefined) ?? "";
        const after = input.ContinuationToken ? untoken(input.ContinuationToken as string) : (input.StartAfter as string | undefined);
        const keys = [...objects.keys()].sort().filter((k) => k.startsWith(prefix) && (after === undefined || k > after));
        const page = keys.slice(0, (input.MaxKeys as number | undefined) ?? 1000);
        const truncated = keys.length > page.length;
        return {
          $metadata: { httpStatusCode: 200 },
          // Like S3: no Contents at all on an empty page, and no user metadata in listings.
          Contents: page.length ? page.map((k) => ({ Key: k, Size: objects.get(k)!.body.byteLength })) : undefined,
          KeyCount: page.length,
          IsTruncated: truncated,
          NextContinuationToken: truncated ? token(page[page.length - 1]) : undefined,
        };
      }
      throw new Error(`Unexpected S3 command ${command.constructor.name}`);
    },
  };
}

async function tempRoot(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "carousel-storage-"));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  return root;
}

const drivers: { name: string; open(t: TestContext): Promise<Storage> }[] = [
  // The uploads directory does not exist yet, as on a fresh checkout.
  { name: "local", open: async (t) => createLocalStorage(join(await tempRoot(t), "uploads")) },
  { name: "r2", open: async () => createR2Storage({ bucket: BUCKET, client: fakeS3() as never }) },
];

const plain = (objects: { key: string; metadata?: Record<string, string> }[]) =>
  objects.map(({ key, metadata }) => ({ key, metadata: { ...metadata } }));

for (const driver of drivers) {
  test(`${driver.name} storage returns the stored bytes, content type, metadata and size`, async (t) => {
    const storage = await driver.open(t);
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0x0d, 0x0a]);
    // Russian file names are the norm for this workspace.
    const metadata = { name: "Логотип «Весна» 2026.png", kind: "illustration" };
    await storage.put("0-0000000000000001-logo.png", bytes, { contentType: "image/png", metadata });

    const stored = await storage.get("0-0000000000000001-logo.png");
    assert.ok(stored);
    assert.deepEqual(Array.from(new Uint8Array(stored.bytes)), Array.from(bytes));
    assert.equal(stored.contentType, "image/png");
    assert.deepEqual({ ...stored.metadata }, metadata);
    assert.equal(stored.size, bytes.byteLength);
    const [listed] = (await storage.list({ prefix: "0-", limit: 10 })).objects;
    assert.deepEqual({ ...listed.metadata }, metadata);
  });

  test(`${driver.name} storage lists by prefix and pages through keys in ascending order`, async (t) => {
    const storage = await driver.open(t);
    // Written out of order on purpose.
    for (const key of ["font-Custom-y", "0-b", "element-x", "0-a"]) {
      await storage.put(key, new TextEncoder().encode(key), { contentType: "application/octet-stream", metadata: { name: key } });
    }

    const elements = await storage.list({ prefix: "element-", limit: 100 });
    assert.deepEqual(plain(elements.objects), [{ key: "element-x", metadata: { name: "element-x" } }]);
    assert.equal(elements.truncated, false);
    assert.deepEqual((await storage.list({ prefix: "nothing-", limit: 100 })).objects, []);

    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    for (;;) {
      assert.ok(++pages <= 10, "listing never reaches its last page");
      const page = await storage.list({ cursor, limit: 1 });
      assert.ok(page.objects.length <= 1, "a page holds more objects than the limit");
      seen.push(...page.objects.map(({ key }) => key));
      if (!page.truncated) break;
      assert.equal(typeof page.cursor, "string");
      cursor = page.cursor;
    }
    assert.deepEqual(seen, ["0-a", "0-b", "element-x", "font-Custom-y"]);
  });

  test(`${driver.name} storage answers null for a missing key and for a deleted one`, async (t) => {
    const storage = await driver.open(t);
    assert.equal(await storage.get("0-never-stored.png"), null);

    await storage.put("0-doomed.png", new Uint8Array([1, 2, 3]), { contentType: "image/png", metadata: { name: "doomed.png" } });
    await storage.put("0-kept.png", new Uint8Array([4]), { contentType: "image/png", metadata: { name: "kept.png" } });
    await storage.delete("0-doomed.png");
    assert.equal(await storage.get("0-doomed.png"), null);
    assert.ok(await storage.get("0-kept.png"));
    assert.deepEqual((await storage.list({ limit: 100 })).objects.map(({ key }) => key), ["0-kept.png"]);
    // Deleting twice, or deleting what never existed, is not an error.
    await storage.delete("0-doomed.png");
    await storage.delete("0-never-stored.png");
  });
}

test("local storage refuses keys that would reach outside the uploads directory", async (t) => {
  const root = await tempRoot(t);
  const secret = join(root, "secret.txt");
  await writeFile(secret, "database password");
  const storage = await createLocalStorage(join(root, "uploads"));
  const escapee = `escape-${randomUUID()}.png`;

  for (const key of [`../${escapee}`, `..\\${escapee}`, `../../${escapee}`, `nested/${escapee}`, `nested\\${escapee}`, ".."]) {
    await assert.rejects(
      async () => storage.put(key, new Uint8Array([1]), { contentType: "image/png", metadata: { name: "x" } }),
      `put accepted ${JSON.stringify(key)}`,
    );
  }
  for (const key of ["../secret.txt", "..\\secret.txt", "..", "nested/../../secret.txt"]) {
    await assert.rejects(async () => storage.get(key), `get accepted ${JSON.stringify(key)}`);
    await assert.rejects(async () => storage.delete(key), `delete accepted ${JSON.stringify(key)}`);
  }

  assert.deepEqual((await readdir(root)).filter((name) => name !== "uploads").sort(), ["secret.txt"]);
  await assert.rejects(access(join(root, "..", escapee)), { code: "ENOENT" });
  assert.equal(await readFile(secret, "utf8"), "database password");
  assert.deepEqual((await storage.list({ limit: 100 })).objects, []);
});
