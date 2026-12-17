import test from "node:test";
import assert from "node:assert/strict";
import { describeWarning, type AnyWarning, type TextField } from "./lib/warnings";

const CYRILLIC = /[А-Яа-яЁё]/;

/** A Russian sentence for people: Cyrillic, every value in it, no leaked placeholders. */
function assertSentence(warning: AnyWarning, values: string[], wording?: RegExp) {
  const text = describeWarning(warning);
  const label = `${JSON.stringify(warning)} -> ${JSON.stringify(text)}`;
  assert.equal(typeof text, "string", label);
  assert.match(text, CYRILLIC, label);
  assert.doesNotMatch(text, /undefined|null|NaN|\[object/, label);
  for (const value of values) assert.ok(text.includes(value), `${label} should mention ${value}`);
  if (wording) assert.match(text, wording, label);
  return text;
}

test("each quality warning reads as a Russian sentence with its values and translated field names", () => {
  // «Цифра 300 000 в заголовке не найдена в оффере»: field names are declined, so match the stem.
  assertSentence({ code: "number_not_in_offer", field: "headline", value: "300 000" }, ["300 000"], /заголов/i);
  assertSentence({ code: "number_not_in_offer", field: "price", value: "99" }, ["99"], /цен/i);
  assertSentence({ code: "text_too_long", field: "caption", length: 72, limit: 60 }, ["72", "60"], /подпис/i);
  assertSentence({ code: "outside_safe_zone", page: 7, layerId: "headline-1" }, ["7", "headline-1"]);
  assertSentence({ code: "photos_dropped", count: 4 }, ["4"]);
  assertSentence({ code: "alt_texts_mismatch", expected: 6, actual: 5 }, ["6", "5"]);

  // No field is shown by its code name.
  const fields: TextField[] = ["headline", "subline", "price", "cta_title", "cta_button", "caption"];
  for (const field of fields) {
    const text = assertSentence({ code: "text_too_long", field, length: 72, limit: 60 }, ["72", "60"]);
    assert.ok(!text.includes(field), `${field} should be translated: ${JSON.stringify(text)}`);
  }

  // A code this client does not know still gets a readable sentence.
  assertSentence({ code: "something_new", detail: 1 }, []);
});
