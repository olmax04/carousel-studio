import test from "node:test";
import assert from "node:assert/strict";
import { generateButton, type GenerateButtonInputs } from "./lib/generate-button";

const ready: GenerateButtonInputs = { saved: true, running: false, starting: false, saving: false, uploading: false };
const CYRILLIC = /[А-Яа-яЁё]/;

test("generating is possible only for a saved offer with nothing in flight, and the button says why when it is not", () => {
  assert.deepEqual(generateButton(ready), { disabled: false, busy: false, hint: null });

  const unsaved = generateButton({ ...ready, saved: false });
  assert.equal(unsaved.disabled, true);
  assert.equal(unsaved.busy, false);

  const uploading = generateButton({ ...ready, uploading: true });
  assert.equal(uploading.disabled, true);
  assert.match(uploading.hint ?? "", CYRILLIC);
  assert.match(uploading.hint ?? "", /фото/);

  const saving = generateButton({ ...ready, saving: true });
  assert.equal(saving.disabled, true);
  assert.match(saving.hint ?? "", CYRILLIC);

  for (const flight of [{ starting: true }, { running: true }]) {
    const state = generateButton({ ...ready, ...flight });
    assert.equal(state.disabled, true, JSON.stringify(flight));
    assert.equal(state.busy, true, JSON.stringify(flight));
  }
});
