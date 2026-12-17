// Generation runs.
// Red-phase stub: signature only.

import type { Database } from "../db.js";

/** At startup: generations still queued or running were cut off by a restart, so mark them failed. */
export async function failInterruptedGenerations(db: Database): Promise<void> {
  void db;
  throw new Error("Not implemented: failInterruptedGenerations");
}
