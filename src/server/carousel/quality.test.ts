import assert from "node:assert/strict";
import test from "node:test";
import { lengthWarnings, numberWarnings, type NumberFacts } from "./quality";

const OFFER: NumberFacts = { price: 250000, area_m2: 85, rooms: 3, floor: "4" };

test("numbers quoted from the offer pass in any spelling, and a number the offer does not have is flagged with its field and value", () => {
  assert.deepEqual(numberWarnings(OFFER, {
    headline: "3-izbový byt s balkónom",
    subline: "Predaj · Bratislava · 85 m² · 3 izby",
    price: "€250 000",
    cta_title: "Obhliadka ešte tento týždeň",
    cta_button: "Napíšte nám",
    caption: "Svetlý byt na 4. poschodí, 85 m², cena 250\u00a0000 € (250.000 EUR, 250,000 EUR).",
  }), []);

  const flagged = numberWarnings(OFFER, { headline: "Only 300 000 € for 5 rooms" });
  assert.deepEqual(flagged.map((warning) => [warning.code, "field" in warning ? warning.field : undefined]), [
    ["number_not_in_offer", "headline"],
    ["number_not_in_offer", "headline"],
  ]);
  const values = flagged.map((warning) => (warning.code === "number_not_in_offer" ? warning.value : ""));
  assert.match(values[0], /^300[\s\u00a0.,]?000$/, "the invented price is named");
  assert.equal(values[1], "5", "the invented room count is named");

  assert.deepEqual(numberWarnings(OFFER, { caption: "Len 7 minút od centra" }), [
    { code: "number_not_in_offer", field: "caption", value: "7" },
  ]);
});

test("a number from the offer's own wording passes, but an old price from the description does not pass as the price", () => {
  const offer: NumberFacts = {
    ...OFFER, title: "Villa 7", features: ["2 parking spaces"],
    description: "Just 800 meters from the beach, on a 4,500 sq.m. plot. Previously 270,000 €.",
  };
  assert.deepEqual(numberWarnings(offer, { headline: "Vila 7", subline: "800 m od pláže, pozemok 4 500 m², 2 parkovacie miesta", price: "250 000 €" }), []);
  assert.deepEqual(numberWarnings(offer, { subline: "900 m od pláže", price: "270 000 €" }), [
    { code: "number_not_in_offer", field: "subline", value: "900" },
    { code: "number_not_in_offer", field: "price", value: "270 000" },
  ]);
});

test("a text longer than its field's limit is flagged as too long, and a text exactly at the limit is not", () => {
  const limits = { headline: 40, caption: 300 };
  assert.deepEqual(lengthWarnings({ headline: "x".repeat(41), caption: "Krátky popis." }, limits), [
    { code: "text_too_long", field: "headline", length: 41, limit: 40 },
  ]);
  assert.deepEqual(lengthWarnings({ headline: "x".repeat(40), caption: "y".repeat(300) }, limits), []);
});
