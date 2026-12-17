// Poll a carousel generation (GET /api/generations/{id}) until it finishes.

export type GenerationStatus = "queued" | "running" | "done" | "failed";

export interface Generation {
  id: string;
  offer_id: string;
  status: GenerationStatus;
  error: string | null;
  model: string | null;
  created_at: string;
  finished_at: string | null;
  carousel_ids: string[];
}

export interface PollOptions {
  /** Pause between fetches. */
  intervalMs: number;
  /** Aborting stops polling: no more fetches, the promise rejects with an AbortError. */
  signal?: AbortSignal;
}

/** Consecutive failed fetches after which polling gives up with the last error. */
export const MAX_CONSECUTIVE_POLL_ERRORS = 3;

/** Resolves with the first status that is done or failed. */
export function pollGeneration<T extends { status: GenerationStatus }>(
  fetchStatus: () => Promise<T>,
  options: PollOptions,
): Promise<T> {
  throw new Error("Not implemented");
}
