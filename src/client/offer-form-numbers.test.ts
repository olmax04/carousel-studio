import test from "node:test";
import assert from "node:assert/strict";
import { emptyOfferForm, toOfferPayload, validateOfferForm, type OfferFormState } from "./lib/offer-form";

const CYRILLIC = /[А-Яа-яЁё]/;

const form = (overrides: Partial<OfferFormState> = {}): OfferFormState => ({
  ...emptyOfferForm(),
  title: "Квартира у моря",
  photos: ["/api/uploads/photo-1.jpg"],
  languages: ["sk"],
  theme_design_id: "theme-estate",
  ...overrides,
});

test("a price, area or room count that is not a number is reported under its field and never sent as NaN", () => {
  assert.deepEqual(validateOfferForm(form({ price: "250 000", area_m2: "85,5", rooms: "3" })), {});

  const cases: Array<[string, Partial<OfferFormState>, "price" | "area_m2" | "rooms"]> = [
    ["price with letters", { price: "250k" }, "price"],
    ["price as words", { price: "договорная" }, "price"],
    ["area with letters", { area_m2: "85 м2" }, "area_m2"],
    ["rooms with letters", { rooms: "три" }, "rooms"],
    ["fractional rooms", { rooms: "2,5" }, "rooms"],
  ];
  for (const [label, overrides, field] of cases) {
    const errors = validateOfferForm(form(overrides));
    assert.deepEqual(Object.keys(errors), [field], label);
    assert.match(errors[field] ?? "", CYRILLIC, `${label}: a Russian message`);

    const payload = toOfferPayload(form(overrides));
    for (const key of ["price", "area_m2", "rooms"] as const) {
      assert.ok(!Number.isNaN(payload[key]), `${label}: ${key} is not NaN`);
    }
    assert.ok(!JSON.stringify(payload).includes("NaN"), label);
  }
});
