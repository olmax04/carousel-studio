import { readFile } from "node:fs/promises";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

export interface Database {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | undefined>;
  run(sql: string, params?: unknown[]): Promise<{ changes: number; lastInsertRowid: number }>;
  close(): Promise<void>;
}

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
  return {
    async query<T>(sql: string, params: unknown[] = []) {
      return db.prepare(sql).all(...bind(params)) as T[];
    },
    async get<T>(sql: string, params: unknown[] = []) {
      return db.prepare(sql).get(...bind(params)) as T | undefined;
    },
    async run(sql: string, params: unknown[] = []) {
      const result = db.prepare(sql).run(...bind(params));
      return { changes: Number(result.changes), lastInsertRowid: Number(result.lastInsertRowid) };
    },
    async close() {
      db.close();
    },
  };
}
