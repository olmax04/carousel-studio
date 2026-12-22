import { readFile } from "node:fs/promises";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

export interface Database {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | undefined>;
  run(sql: string, params?: unknown[]): Promise<{ changes: number; lastInsertRowid: number }>;
  /**
   * Runs `fn` in one SQLite transaction. `fn` is synchronous, so no other
   * request's statements can run in the middle of it; a throw rolls it back.
   */
  atomic<T>(fn: (tx: SyncDatabase) => T): Promise<T>;
  close(): Promise<void>;
}

/** The same queries without promises, for use inside `atomic`. */
export interface SyncDatabase {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): T[];
  get<T = Record<string, unknown>>(sql: string, params?: unknown[]): T | undefined;
  run(sql: string, params?: unknown[]): { changes: number; lastInsertRowid: number };
}

/**
 * Columns added after a table first shipped. schema.sql only creates what is
 * missing (IF NOT EXISTS), so an older database gets them here.
 */
const ADDED_COLUMNS: [table: string, column: string, definition: string, backfill?: string][] = [
  ["offers", "format", "TEXT NOT NULL DEFAULT '4:5'"],
  ["offers", "seamless", "INTEGER NOT NULL DEFAULT 0"],
  ["offers", "notes", "TEXT NOT NULL DEFAULT ''"],
  ["offers", "rooms_unit", "TEXT NOT NULL DEFAULT 'rooms'",
    "UPDATE offers SET rooms_unit = 'bedrooms' WHERE id IN (SELECT offer_id FROM vidoro_imports)"],
  ["generations", "step", "TEXT"],
  ["generations", "language", "TEXT"],
];

// SQLite binds no booleans and no undefined; store them as D1 did (0/1, NULL).
function bind(params: unknown[]): SQLInputValue[] {
  return params.map((value) => (typeof value === "boolean" ? Number(value) : (value ?? null)) as SQLInputValue);
}

// schema.sql sits at the repository root; the server is started from there.
export async function openDatabase(path: string): Promise<Database> {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON");
  if (path !== ":memory:") db.exec("PRAGMA journal_mode = WAL");
  db.exec(await readFile("schema.sql", "utf8"));
  for (const [table, column, definition, backfill] of ADDED_COLUMNS) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (columns.some((existing) => existing.name === column)) continue;
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    if (backfill) db.exec(backfill);
  }
  const sync: SyncDatabase = {
    query<T>(sql: string, params: unknown[] = []) {
      return db.prepare(sql).all(...bind(params)) as T[];
    },
    get<T>(sql: string, params: unknown[] = []) {
      return db.prepare(sql).get(...bind(params)) as T | undefined;
    },
    run(sql: string, params: unknown[] = []) {
      const result = db.prepare(sql).run(...bind(params));
      return { changes: Number(result.changes), lastInsertRowid: Number(result.lastInsertRowid) };
    },
  };
  return {
    async query<T>(sql: string, params: unknown[] = []) {
      return sync.query<T>(sql, params);
    },
    async get<T>(sql: string, params: unknown[] = []) {
      return sync.get<T>(sql, params);
    },
    async run(sql: string, params: unknown[] = []) {
      return sync.run(sql, params);
    },
    async atomic<T>(fn: (tx: SyncDatabase) => T) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = fn(sync);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    async close() {
      db.close();
    },
  };
}
