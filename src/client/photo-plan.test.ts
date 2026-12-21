import test from "node:test";
import assert from "node:assert/strict";
import { defaultPhotoPlan, excludePhoto, includePhoto, makeCover, pinCover, roleLabel, roleOf, swapPhotos, type PhotoPlan } from "./lib/photo-plan";

/** What the server checks (checkPhotoPlan): no photo twice, nothing excluded used, a pinned cover kept, dropped = the rest. */
function assertValid(plan: PhotoPlan, count: number) {
  const usedPhotos = [plan.cover, ...plan.pairs.flat(), ...(plan.cta_photo === null ? [] : [plan.cta_photo])];
  assert.equal(new Set(usedPhotos).size, usedPhotos.length, `a photo is used twice: ${JSON.stringify(plan)}`);
  for (const index of usedPhotos) {
    assert.ok(index >= 0 && index < count, `photo ${index} is out of range`);
    assert.ok(!plan.prefs.excluded.includes(index), `excluded photo ${index} is used`);
  }
  if (plan.prefs.cover !== null) assert.equal(plan.cover, plan.prefs.cover);
  const rest = Array.from({ length: count }, (_, i) => i).filter((i) => !usedPhotos.includes(i) && !plan.prefs.excluded.includes(i));
  assert.deepEqual(plan.dropped, rest);
}

const labels = (plan: PhotoPlan, count: number) => Array.from({ length: count }, (_, i) => roleLabel(roleOf(plan, i)));

test("a plan by hand follows the photo order: cover, pairs, then the closing photo", () => {
  const plan = defaultPhotoPlan(7)!;
  assertValid(plan, 7);
  assert.deepEqual(labels(plan, 7), ["обложка", "пара 1", "пара 1", "пара 2", "пара 2", "финал", "не используется"]);
  assert.deepEqual(labels(defaultPhotoPlan(1)!, 1), ["обложка"]);
  assert.deepEqual(labels(defaultPhotoPlan(3)!, 3), ["обложка", "пара 1", "пара 1"], "three photos: no closing photo");
  assert.equal(defaultPhotoPlan(0), null);

  const pinned = defaultPhotoPlan(6, { cover: 3, excluded: [0] })!;
  assertValid(pinned, 6);
  assert.equal(pinned.cover, 3);
  assert.equal(roleOf(pinned, 0).kind, "excluded");
  assert.equal(defaultPhotoPlan(2, { cover: null, excluded: [0, 1] }), null, "everything excluded");
});

test("making a photo the cover swaps it with the old cover and pins it", () => {
  const plan = makeCover(defaultPhotoPlan(6)!, 2, 6);
  assertValid(plan, 6);
  assert.equal(plan.cover, 2);
  assert.equal(plan.prefs.cover, 2);
  assert.deepEqual(roleOf(plan, 0), { kind: "pair", pair: 0, side: 1 });

  const fromExcluded = makeCover(excludePhoto(defaultPhotoPlan(6)!, 5, 6), 5, 6);
  assertValid(fromExcluded, 6);
  assert.equal(fromExcluded.cover, 5);
  assert.equal(roleOf(fromExcluded, 0).kind, "unused");

  assert.equal(pinCover(plan, false).prefs.cover, null);
  assert.equal(pinCover(pinCover(plan, false), true).prefs.cover, 2);
});

test("swapping two photos swaps their places; excluded photos stay out", () => {
  const plan = defaultPhotoPlan(7)!;
  const sides = swapPhotos(plan, 1, 2, 7);
  assert.deepEqual(sides.pairs[0], [2, 1], "the two sides of a pair");
  const withUnused = swapPhotos(plan, 3, 6, 7);
  assertValid(withUnused, 7);
  assert.deepEqual(withUnused.pairs[1], [6, 4]);
  assert.deepEqual(withUnused.dropped, [3]);
  const excluded = excludePhoto(plan, 6, 7);
  assert.deepEqual(swapPhotos(excluded, 6, 1, 7), excluded);
});

test("excluding a photo gives its place to an unused one, or drops its pair; the cover cannot be excluded", () => {
  const plan = defaultPhotoPlan(7)!;
  const replaced = excludePhoto(plan, 3, 7);
  assertValid(replaced, 7);
  assert.deepEqual(replaced.pairs[1], [6, 4]);
  assert.equal(roleOf(replaced, 3).kind, "excluded");

  const noSpare = excludePhoto(replaced, 1, 7);
  assertValid(noSpare, 7);
  assert.equal(noSpare.pairs.length, 1, "no unused photo left: the pair goes");
  assert.equal(roleOf(noSpare, 2).kind, "unused", "its partner is left over");

  const closing = excludePhoto(defaultPhotoPlan(4)!, 3, 4);
  assertValid(closing, 4);
  assert.equal(closing.cta_photo, null);

  assert.equal(excludePhoto(plan, 0, 7), plan);
  const back = includePhoto(replaced, 3, 7);
  assertValid(back, 7);
  assert.equal(roleOf(back, 3).kind, "unused");
});
