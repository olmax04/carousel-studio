import test from "node:test";
import assert from "node:assert/strict";
import { emptyOfferForm, fromOffer, isOfferFormDirty, toOfferPayload, type Offer, type OfferFormState } from "./lib/offer-form";

const blank = (): OfferFormState => ({ ...emptyOfferForm(), theme_design_id: "theme-estate" });

test("a new offer is unsaved as soon as any field or photo is filled in, and not before", () => {
  assert.equal(isOfferFormDirty(blank(), blank()), false);
  assert.equal(isOfferFormDirty({ ...blank(), title: "   " }, blank()), false, "only spaces is still empty");

  const changes: Array<[string, Partial<OfferFormState>]> = [
    ["title", { title: "Студия" }],
    ["price", { price: "100" }],
    ["features", { features: "Балкон" }],
    ["photo", { photos: ["/api/uploads/a.jpg"] }],
    ["language", { languages: ["sk"] }],
    ["kind", { kind: "rent" }],
    ["brand kit", { brand_kit_id: "kit-1" }],
  ];
  for (const [label, change] of changes) assert.equal(isOfferFormDirty({ ...blank(), ...change }, blank()), true, label);
});

test("a saved offer is unsaved only when its form differs from what was saved, not when the numbers are just written differently", () => {
  const form: OfferFormState = { ...blank(), title: "Дом", price: "1 250 000", area_m2: "85,5", photos: ["/api/uploads/a.jpg"], languages: ["sk"] };
  const saved: Offer = { ...toOfferPayload(form), id: "o1", created_at: "", updated_at: "" };
  const baseline = fromOffer(saved);

  assert.equal(isOfferFormDirty(baseline, baseline), false);
  assert.equal(isOfferFormDirty({ ...baseline, price: "1250000", area_m2: "85.5" }, baseline), false);
  assert.equal(isOfferFormDirty({ ...baseline, photos: [] }, baseline), true);
  assert.equal(isOfferFormDirty({ ...baseline, description: "Новое описание" }, baseline), true);
});
