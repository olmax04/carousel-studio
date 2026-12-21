import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import sharp from "sharp";
import { createServerApp, type InstagramSetup } from "../app";
import { openDatabase, type Database } from "../db";
import { createLocalStorage } from "../storage/local";
import { GraphError, type ContainerStatus, type GraphClient, type RecentMedia } from "./graph";
import type { MediaHost } from "./media";
import { createPublisher, type Publication } from "./publisher";

// Publishing to Instagram against a fake Graph API: the whole run through the routes,
// waiting for FINISHED, refusals, the quota, recovery after a restart, and that the
// token never ends up in a stored or returned error. No request leaves the process.

const TOKEN = "EAAGsecretTOKENvalue1234567890";

// ── Fakes ───────────────────────────────────────────────────────────────

interface FakeGraphOptions {
  /** Status answers per container id, consumed in order; the last one repeats. FINISHED when none. */
  statuses?: Record<string, ContainerStatus[]>;
  limit?: { usage: number; total: number };
  recent?: RecentMedia[];
  failOn?: Partial<Record<keyof GraphClient, Error>>;
}

function fakeGraph(options: FakeGraphOptions = {}) {
  const calls: { name: keyof GraphClient; args: unknown }[] = [];
  let next = 100;
  const record = (name: keyof GraphClient, args: unknown) => {
    calls.push({ name, args });
    const failure = options.failOn?.[name];
    if (failure) throw failure;
  };
  const graph: GraphClient = {
    async createImageItem(input) { record("createImageItem", input); return `item-${next++}`; },
    async createCarousel(input) { record("createCarousel", input); return "carousel-1"; },
    async containerStatus(id) {
      record("containerStatus", id);
      const queue = options.statuses?.[id];
      const statusCode = queue ? (queue.length > 1 ? queue.shift()! : queue[0]) : "FINISHED";
      return { statusCode, status: statusCode === "ERROR" ? "2207026" : undefined };
    },
    async publish(id) { record("publish", id); return "media-1"; },
    async permalink(id) { record("permalink", id); return `https://www.instagram.com/p/${id}/`; },
    async publishingLimit() { record("publishingLimit", null); return options.limit ?? { usage: 3, total: 50 }; },
    async recentMedia(limit) { record("recentMedia", limit); return options.recent ?? []; },
  };
  const names = () => calls.map((call) => call.name);
  return { graph, calls, names };
}

function fakeMedia() {
  const files = new Map<string, Uint8Array>();
  const deleted: string[] = [];
  const media: MediaHost = {
    async put(key, bytes) { files.set(key, bytes); return `https://media.example.com/${key}`; },
    async delete(key) { files.delete(key); deleted.push(key); },
  };
  return { media, files, deleted };
}

const PNG = await sharp({ create: { width: 108, height: 135, channels: 3, background: "#336699" } }).png().toBuffer();
const renderer = { render: async () => new Uint8Array(PNG), close: async () => {} };

// ── Fixtures ────────────────────────────────────────────────────────────

interface Fixture { offerId: string; carouselId: string }

/** An offer with one carousel of `slides` pages, approved unless `status` says otherwise. */
async function carousel(db: Database, { slides = 3, status = "approved", caption = "Svetlý byt v Ružinove.", hashtags = ["#byt", "#bratislava"] } = {}): Promise<Fixture> {
  const design = (await db.get<{ id: string }>("INSERT INTO designs (name, width, height) VALUES ('Carousel', 1080, 1350) RETURNING id"))!.id;
  for (let index = 0; index < slides; index++) {
    await db.run("INSERT INTO pages (design_id, title, canvas_json, sort_order) VALUES (?, ?, ?, ?)",
      [design, `Slide ${index + 1}`, JSON.stringify({ version: "6.0.0", objects: [] }), index]);
  }
  const offerId = (await db.get<{ id: string }>("INSERT INTO offers (title, theme_design_id, languages) VALUES ('Byt', ?, '[\"sk\"]') RETURNING id", [design]))!.id;
  const generation = (await db.get<{ id: string }>("INSERT INTO generations (offer_id, status) VALUES (?, 'done') RETURNING id", [offerId]))!.id;
  const carouselId = (await db.get<{ id: string }>(
    `INSERT INTO carousels (offer_id, generation_id, language, design_id, caption, hashtags, alt_texts, status)
     VALUES (?, ?, 'sk', ?, ?, ?, ?, ?) RETURNING id`,
    [offerId, generation, design, caption, JSON.stringify(hashtags), JSON.stringify(["Obývačka", "Kuchyňa  s \n oknom"]), status]))!.id;
  return { offerId, carouselId };
}

async function setup(t: TestContext, instagram?: InstagramSetup) {
  const db = await openDatabase(":memory:");
  const dir = await mkdtemp(join(tmpdir(), "instagram-test-"));
  t.after(async () => {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  });
  const storage = await createLocalStorage(dir);
  const app = createServerApp({ db, storage, renderer, config: {}, instagram });
  const request = async (path: string, init?: RequestInit) => {
    const response = await app.request(`http://localhost${path}`, init);
    return { status: response.status, body: await response.json() as Record<string, unknown> & Publication & { error: string } };
  };
  const post = (path: string, body?: unknown) => request(path, body === undefined
    ? { method: "POST" }
    : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { db, app, request, post };
}

const instant = async () => {};

/** A publisher straight over the database, as after a restart (no runs of its own). */
function publisherOver(db: Database, graph: GraphClient, media: MediaHost, extra: Partial<Parameters<typeof createPublisher>[0]> = {}) {
  return createPublisher({
    db, graph, media, secrets: [TOKEN], sleep: instant, log: () => {},
    renderSlides: async () => [new Uint8Array([1]), new Uint8Array([2])],
    ...extra,
  });
}

// ── The whole run ───────────────────────────────────────────────────────

test("publish now: slides go to public media, items wait for FINISHED, then the carousel is published and its permalink stored", async (t) => {
  const fake = fakeGraph({ statuses: { "item-100": ["IN_PROGRESS", "IN_PROGRESS", "FINISHED"], "carousel-1": ["IN_PROGRESS", "FINISHED"] } });
  const media = fakeMedia();
  const { db, app, request, post } = await setup(t, { graph: fake.graph, media: media.media, secrets: [TOKEN], sleep: instant });
  const { carouselId } = await carousel(db);

  const queued = await post(`/api/carousels/${carouselId}/publish`);
  assert.equal(queued.status, 202, JSON.stringify(queued.body));
  assert.ok(["scheduled", "publishing"].includes(queued.body.status));
  await app.publisher!.idle();

  const list = await request(`/api/carousels/${carouselId}/publications`);
  assert.equal(list.status, 200);
  const [publication] = list.body as unknown as Publication[];
  assert.equal(publication.status, "published", publication.error ?? "");
  assert.equal(publication.media_id, "media-1");
  assert.equal(publication.container_id, "carousel-1");
  assert.equal(publication.permalink, "https://www.instagram.com/p/media-1/");
  assert.equal(publication.error, null);
  assert.ok(publication.published_at);

  // The quota is checked before anything is made; every item is FINISHED before the carousel is made.
  assert.deepEqual(fake.names(), [
    "publishingLimit",
    "createImageItem", "createImageItem", "createImageItem",
    "containerStatus", "containerStatus", "containerStatus", "containerStatus", "containerStatus",
    "createCarousel",
    "containerStatus", "containerStatus",
    "publish", "permalink",
  ]);
  const items = fake.calls.filter((call) => call.name === "createImageItem").map((call) => call.args);
  assert.deepEqual(items, [
    { imageUrl: `https://media.example.com/publish/${carouselId}/01.jpg`, altText: "Obývačka" },
    { imageUrl: `https://media.example.com/publish/${carouselId}/02.jpg`, altText: "Kuchyňa s oknom" },
    { imageUrl: `https://media.example.com/publish/${carouselId}/03.jpg`, altText: undefined },
  ]);
  assert.deepEqual(fake.calls.find((call) => call.name === "createCarousel")!.args, {
    children: ["item-100", "item-101", "item-102"],
    caption: "Svetlý byt v Ružinove.\n\n#byt #bratislava",
  });
  assert.deepEqual(fake.calls.find((call) => call.name === "publish")!.args, "carousel-1");

  // The slides were real JPEGs and are removed once Meta has them.
  assert.deepEqual(media.deleted.sort(), [1, 2, 3].map((n) => `publish/${carouselId}/0${n}.jpg`));
  assert.equal(media.files.size, 0);

  // Published once: another publish of the same carousel is refused.
  assert.equal((await post(`/api/carousels/${carouselId}/publish`)).status, 409);
});

test("scheduled: nothing happens before the time; the tick at the time publishes; cancelled ones never run", async (t) => {
  const fake = fakeGraph();
  const media = fakeMedia();
  const { db, request } = await setup(t);
  let clock = new Date("2026-12-21T10:00:00Z");
  const { carouselId } = await carousel(db);

  // Routes use the app's own publisher; for the clock, a publisher over the same database.
  const publisher = publisherOver(db, fake.graph, media.media, { now: () => clock });
  const at = new Date("2026-12-21T12:00:00Z");
  const scheduled = await publisher.schedule(carouselId, at);
  assert.equal(scheduled.status, "scheduled");
  assert.equal(scheduled.scheduled_at, at.toISOString());
  await assert.rejects(publisher.schedule(carouselId, at), /уже запланирована/);

  await publisher.tick();
  assert.equal(fake.calls.length, 0, "not due yet");
  clock = new Date("2026-12-21T12:00:30Z");
  await publisher.tick();
  const [row] = (await request(`/api/carousels/${carouselId}/publications`)).body as unknown as Publication[];
  assert.equal(row.status, "published");

  const other = await carousel(db);
  const later = await publisher.schedule(other.carouselId, new Date("2026-12-22T09:00:00Z"));
  const cancelled = await request(`/api/publications/${later.id}`, { method: "DELETE" });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.status, "cancelled");
  assert.equal((await request(`/api/publications/${later.id}`, { method: "DELETE" })).status, 409);
  assert.equal((await request("/api/publications/nope", { method: "DELETE" })).status, 404);
  clock = new Date("2026-12-23T00:00:00Z");
  const before = fake.calls.length;
  await publisher.tick();
  assert.equal(fake.calls.length, before, "a cancelled publication is not run");
});

// ── Refusals ────────────────────────────────────────────────────────────

test("only an approved carousel with 2–20 slides and a caption within limits can be published; unknown ones answer 404", async (t) => {
  const fake = fakeGraph();
  const { db, post } = await setup(t, { graph: fake.graph, media: fakeMedia().media, secrets: [TOKEN], sleep: instant });

  const draft = await carousel(db, { status: "draft" });
  const refused = await post(`/api/carousels/${draft.carouselId}/publish`);
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /не утверждена/);

  const many = await carousel(db, { slides: 21 });
  const tooMany = await post(`/api/carousels/${many.carouselId}/publish`);
  assert.equal(tooMany.status, 422);
  assert.match(tooMany.body.error, /не больше 20 слайдов/);

  const one = await carousel(db, { slides: 1 });
  assert.equal((await post(`/api/carousels/${one.carouselId}/publish`)).status, 422);

  const long = await carousel(db, { caption: "x".repeat(2200) });
  assert.match((await post(`/api/carousels/${long.carouselId}/publish`)).body.error, /длиннее 2200/);

  const tags = await carousel(db, { hashtags: Array.from({ length: 31 }, (_, i) => `#t${i}`) });
  assert.match((await post(`/api/carousels/${tags.carouselId}/publish`)).body.error, /30 хэштегов/);

  const ok = await carousel(db);
  const past = await post(`/api/carousels/${ok.carouselId}/publish`, { at: "2020-01-01T00:00:00Z" });
  assert.equal(past.status, 400);
  assert.equal((await post(`/api/carousels/${ok.carouselId}/publish`, { at: "tomorrow" })).status, 400);

  assert.equal((await post("/api/carousels/nope/publish")).status, 404);
  assert.equal(fake.calls.length, 0, "nothing was sent to the Graph API");
});

test("without the settings publishing answers 503 naming what to set; the history and cancel still work", async (t) => {
  const { db, request, post } = await setup(t, { missing: ["IG_ACCESS_TOKEN", "PUBLIC_MEDIA_BASE_URL"] });
  const { carouselId } = await carousel(db);
  const answer = await post(`/api/carousels/${carouselId}/publish`);
  assert.equal(answer.status, 503);
  assert.match(answer.body.error, /IG_ACCESS_TOKEN; PUBLIC_MEDIA_BASE_URL/);
  const status = await request("/api/instagram/status");
  assert.deepEqual(status.body, { configured: false, missing: ["IG_ACCESS_TOKEN", "PUBLIC_MEDIA_BASE_URL"] });
  assert.deepEqual((await request(`/api/carousels/${carouselId}/publications`)).body, []);
  assert.equal((await request("/api/carousels/nope/publications")).status, 404);
});

test("the carousel loses its approval after it was scheduled: the run fails without creating anything", async (t) => {
  const fake = fakeGraph();
  const { db } = await setup(t);
  const { carouselId } = await carousel(db);
  const publisher = publisherOver(db, fake.graph, fakeMedia().media);
  const { id } = await publisher.schedule(carouselId, new Date(Date.now() + 60_000));
  await db.run("UPDATE carousels SET status = 'draft' WHERE id = ?", [carouselId]);
  await db.run("UPDATE publications SET scheduled_at = ? WHERE id = ?", [new Date(0).toISOString(), id]);
  await publisher.tick();
  const row = (await db.get<Publication>("SELECT * FROM publications WHERE id = ?", [id]))!;
  assert.equal(row.status, "failed");
  assert.match(row.error!, /не утверждена/);
  assert.equal(fake.calls.length, 0);
});

// ── Graph failures and the quota ────────────────────────────────────────

test("an exhausted quota fails the run before any container is made", async (t) => {
  const fake = fakeGraph({ limit: { usage: 50, total: 50 } });
  const media = fakeMedia();
  const { db } = await setup(t);
  const { carouselId } = await carousel(db);
  const publisher = publisherOver(db, fake.graph, media.media);
  const { id } = await publisher.schedule(carouselId);
  await publisher.idle();
  const row = (await db.get<Publication>("SELECT * FROM publications WHERE id = ?", [id]))!;
  assert.equal(row.status, "failed");
  assert.match(row.error!, /лимит Instagram: 50 из 50/);
  assert.deepEqual(fake.names(), ["publishingLimit"]);
  assert.equal(media.files.size, 0);
});

test("an item that ends in ERROR, or never finishes, fails the run without publishing; files are removed", async (t) => {
  const { db } = await setup(t);

  const errored = fakeGraph({ statuses: { "item-101": ["IN_PROGRESS", "ERROR"] } });
  const media = fakeMedia();
  const first = await carousel(db);
  const publisher = publisherOver(db, errored.graph, media.media);
  const { id } = await publisher.schedule(first.carouselId);
  await publisher.idle();
  let row = (await db.get<Publication>("SELECT * FROM publications WHERE id = ?", [id]))!;
  assert.equal(row.status, "failed");
  assert.match(row.error!, /слайд 2: ERROR \(2207026\)/);
  assert.ok(!errored.names().includes("publish"));
  assert.ok(!errored.names().includes("createCarousel"));
  assert.equal(media.files.size, 0);

  const stuck = fakeGraph({ statuses: { "carousel-1": ["IN_PROGRESS"] } });
  const second = await carousel(db);
  const slow = publisherOver(db, stuck.graph, fakeMedia().media, { maxPolls: 3, pollIntervalMs: 1000 });
  const run = await slow.schedule(second.carouselId);
  await slow.idle();
  row = (await db.get<Publication>("SELECT * FROM publications WHERE id = ?", [run.id]))!;
  assert.equal(row.status, "failed");
  assert.match(row.error!, /не обработал карусель за 3 с/);
  assert.equal(row.container_id, "carousel-1");
  assert.ok(!stuck.names().includes("publish"));
});

test("the token never reaches a stored or returned error, even when an error carries it", async (t) => {
  const leaky = fakeGraph({ failOn: { createCarousel: new GraphError(`Graph API: bad request (token ${TOKEN})`) } });
  const { db, app, request } = await setup(t, { graph: leaky.graph, media: fakeMedia().media, secrets: [TOKEN], sleep: instant });
  const { carouselId } = await carousel(db);
  await app.request(`http://localhost/api/carousels/${carouselId}/publish`, { method: "POST" });
  await app.publisher!.idle();

  // A non-Graph failure (the renderer, say) whose message includes the token.
  const other = await carousel(db);
  const renderLeak = publisherOver(db, fakeGraph().graph, fakeMedia().media, {
    renderSlides: async () => { throw new Error(`render failed: ${TOKEN} ?access_token=${TOKEN}`); },
  });
  await renderLeak.schedule(other.carouselId);
  await renderLeak.idle();

  const rows = await db.query<Publication>("SELECT * FROM publications");
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal(row.status, "failed");
    assert.ok(row.error && !row.error.includes(TOKEN), row.error ?? "");
  }
  const listed = await request(`/api/carousels/${carouselId}/publications`);
  assert.ok(!JSON.stringify(listed.body).includes(TOKEN));
});

// ── Recovery after a restart ────────────────────────────────────────────

test("after a restart publishing rows are checked through the Graph API and never published again", async (t) => {
  const { db } = await setup(t);
  const started = "2026-12-21T10:00:00.000Z";
  const insert = async (carouselId: string, columns: Record<string, string | null>) => {
    const names = Object.keys(columns);
    return (await db.get<{ id: string }>(
      `INSERT INTO publications (carousel_id, status, scheduled_at, started_at${names.map((name) => `, ${name}`).join("")})
       VALUES (?, 'publishing', ?, ?${names.map(() => ", ?").join("")}) RETURNING id`,
      [carouselId, started, started, ...Object.values(columns)]))!.id;
  };
  const rows: Record<string, string> = {};
  rows.noContainer = await insert((await carousel(db)).carouselId, {});
  rows.unpublished = await insert((await carousel(db)).carouselId, { container_id: "c-finished" });
  rows.published = await insert((await carousel(db, { caption: "Found me" })).carouselId, { container_id: "c-published" });
  rows.publishedNotFound = await insert((await carousel(db, { caption: "Lost" })).carouselId, { container_id: "c-published-2" });
  rows.withMedia = await insert((await carousel(db)).carouselId, { container_id: "c-x", media_id: "m-9" });
  rows.unreachable = await insert((await carousel(db)).carouselId, { container_id: "c-down" });

  const fake = fakeGraph({
    statuses: { "c-finished": ["FINISHED"], "c-published": ["PUBLISHED"], "c-published-2": ["PUBLISHED"] },
    recent: [
      { id: "m-old", caption: "Found me", timestamp: "2026-12-20T08:00:00+0000", permalink: "https://www.instagram.com/p/old/" },
      { id: "m-new", caption: "Found me\n\n#byt #bratislava", timestamp: "2026-12-21T10:01:00+0000", permalink: "https://www.instagram.com/p/new/" },
    ],
  });
  const containerStatus = fake.graph.containerStatus;
  fake.graph.containerStatus = async (id) => {
    if (id === "c-down") throw new GraphError("Graph API недоступен");
    return containerStatus(id);
  };
  const publisher = publisherOver(db, fake.graph, fakeMedia().media);
  await publisher.tick();

  const get = async (id: string) => (await db.get<Publication>("SELECT * FROM publications WHERE id = ?", [id]))!;
  assert.equal((await get(rows.noContainer)).status, "failed");
  assert.match((await get(rows.unpublished)).error!, /пост не вышел \(контейнер FINISHED\)/);
  assert.equal((await get(rows.unpublished)).status, "failed");
  const found = await get(rows.published);
  assert.equal(found.status, "published");
  assert.equal(found.media_id, "m-new");
  assert.equal(found.permalink, "https://www.instagram.com/p/new/");
  const lost = await get(rows.publishedNotFound);
  assert.equal(lost.status, "published");
  assert.match(lost.error!, /ссылку на него найти не удалось/);
  const withMedia = await get(rows.withMedia);
  assert.equal(withMedia.status, "published");
  assert.equal(withMedia.permalink, "https://www.instagram.com/p/m-9/");
  assert.equal((await get(rows.unreachable)).status, "publishing", "left for the next tick");

  for (const name of ["publish", "createCarousel", "createImageItem", "publishingLimit"] as const) {
    assert.ok(!fake.names().includes(name), `${name} called during recovery`);
  }
});
