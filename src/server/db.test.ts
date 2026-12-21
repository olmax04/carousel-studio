import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { openDatabase } from "./db";
import { SEED_TEMPLATES, seedTemplates } from "./seed-templates";

async function memoryDatabase(t: TestContext) {
  const db = await openDatabase(":memory:");
  t.after(() => db.close());
  return db;
}

test("opening a fresh database creates the schema and enforces foreign keys", async (t) => {
  const db = await memoryDatabase(t);
  const tables = await db.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name");
  assert.deepEqual(tables.map(({ name }) => name).filter((name) => !name.startsWith("sqlite_")), ["brand_kits", "carousels", "designs", "generations", "offer_steps", "offers", "pages", "publications", "templates", "vidoro_imports"]);
  const pragma = await db.get<{ foreign_keys: number }>("PRAGMA foreign_keys");
  assert.equal(pragma?.foreign_keys, 1);
  await assert.rejects(async () => db.run("INSERT INTO pages (design_id, title) VALUES (?, ?)", ["no-such-design", "Orphan"]), /FOREIGN KEY/i);
});

test("reopening a database file keeps its rows and uses write-ahead logging", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "carousel-db-"));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  const path = join(root, "data.db");

  const first = await openDatabase(path);
  await first.run("INSERT INTO designs (id, name) VALUES (?, ?)", ["kept", "Kept design"]);
  await first.close();

  // The schema is applied on every boot, so a second open must not fail or wipe data.
  const second = await openDatabase(path);
  try {
    const row = await second.get<{ name: string }>("SELECT name FROM designs WHERE id = ?", ["kept"]);
    assert.equal(row?.name, "Kept design");
    const mode = await second.get<{ journal_mode: string }>("PRAGMA journal_mode");
    assert.equal(mode?.journal_mode, "wal");
  } finally {
    await second.close();
  }
});

test("starting the server seeds the starter templates once and keeps a deleted one deleted", async (t) => {
  const db = await memoryDatabase(t);
  const stored = async () =>
    (await db.query<Record<string, unknown>>("SELECT id, name, category, canvas_json, width, height, sort_order FROM templates ORDER BY id"))
      .map((row) => ({ ...row }));
  const expected = [...SEED_TEMPLATES].sort((a, b) => (a.id < b.id ? -1 : 1)).map((template) => ({ ...template }));

  await seedTemplates(db);
  assert.deepEqual(await stored(), expected);

  await seedTemplates(db);
  assert.deepEqual(await stored(), expected);

  await db.run("DELETE FROM templates WHERE id = ?", ["quote-card"]);
  await seedTemplates(db);
  assert.deepEqual(await stored(), expected.filter(({ id }) => id !== "quote-card"));
});

test("get returns the row an INSERT ... RETURNING created, and undefined when nothing matches", async (t) => {
  const db = await memoryDatabase(t);
  const row = await db.get<{ id: string; name: string; canvas_json: string; width: number; height: number; is_template: number }>(
    "INSERT INTO designs (name, canvas_json, width, height) VALUES (?, ?, ?, ?) RETURNING *",
    ["Launch deck", "{}", 1080, 1350],
  );
  assert.ok(row);
  assert.match(row.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(row.name, "Launch deck");
  assert.equal(row.canvas_json, "{}");
  assert.equal(row.width, 1080);
  assert.equal(row.height, 1350);
  assert.equal(row.is_template, 0);
  assert.deepEqual((await db.query<{ id: string }>("SELECT id FROM designs")).map(({ id }) => id), [row.id]);

  assert.equal(await db.get("SELECT * FROM designs WHERE id = ?", ["missing"]), undefined);
});
