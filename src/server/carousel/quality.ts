// Quality gates run on every built carousel. They only warn, never block.
// Red-phase stub: signatures only.

import type { TextField } from "./generator.js";

export type Warning =
  | { code: "number_not_in_offer"; field: TextField; value: string }
  | { code: "text_too_long"; field: TextField; length: number; limit: number }
  | { code: "outside_safe_zone"; page: number; layerId: string }
  | { code: "photos_dropped"; count: number };

/** The offer numbers a text may quote. */
export interface NumberFacts {
  price: number | null;
  area_m2: number | null;
  rooms: number | null;
  floor: string | null;
}

export type Texts = Partial<Record<TextField, string>>;

/** A `number_not_in_offer` warning for every number in the texts that the offer does not have. */
export function numberWarnings(offer: NumberFacts, texts: Texts): Warning[] {
  void offer;
  void texts;
  throw new Error("Not implemented: numberWarnings");
}

/** A `text_too_long` warning for every text longer than its field's limit. */
export function lengthWarnings(texts: Texts, limits: Partial<Record<TextField, number>>): Warning[] {
  void texts;
  void limits;
  throw new Error("Not implemented: lengthWarnings");
}
