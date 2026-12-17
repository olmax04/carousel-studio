// Claude (Anthropic API) implementation of CarouselGenerator.
// Red-phase stub: signature only.

import type { CarouselGenerator } from "./generator.js";

export interface ClaudeGeneratorOptions {
  /** An Anthropic SDK client (`new Anthropic({ apiKey })`); tests pass a fake. */
  client: unknown;
  /** Model id from config (CAROUSEL_MODEL, default claude-sonnet-5-5). */
  model: string;
}

export function createClaudeGenerator(options: ClaudeGeneratorOptions): CarouselGenerator {
  void options;
  return {
    async generate() {
      throw new Error("Not implemented: createClaudeGenerator");
    },
  };
}
