// Built-in carousel themes (template designs with cover / gallery / cta pages).
// Red-phase stub: signature only.

import type { Database } from "../db.js";

/** Inserts the «Estate» theme at startup if it is missing; never overwrites an edited copy. */
export async function seedThemes(db: Database): Promise<void> {
  void db;
  throw new Error("Not implemented: seedThemes");
}
