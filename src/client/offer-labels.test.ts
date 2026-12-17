import test from "node:test";
import assert from "node:assert/strict";
import { formatPrice, languageName, parseHashtags } from "./lib/offer-labels";

const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");

test("prices read in Russian number style with their currency, and a missing price reads as nothing", () => {
  assert.equal(plain(formatPrice(250000, "EUR")), "250 000 €");
  assert.equal(plain(formatPrice(85.5, "EUR")), "85,5 €");
  assert.match(plain(formatPrice(1200, "CZK")), /^1 200 CZK$|^1 200 Kč$/);
  assert.equal(formatPrice(null, "EUR"), "");
});

test("language codes read as Russian names, an unknown code stays as it is", () => {
  assert.equal(languageName("sk"), "Словацкий");
  assert.equal(languageName("en"), "Английский");
  assert.equal(languageName("de"), "de");
});

test("hashtags typed with spaces, commas or new lines become a list with one # each", () => {
  assert.deepEqual(parseHashtags("#bratislava byt, ##novostavba\n#predaj  "), ["#bratislava", "#byt", "#novostavba", "#predaj"]);
  assert.deepEqual(parseHashtags("  "), []);
});
