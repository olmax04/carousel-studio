import test from "node:test";
import assert from "node:assert/strict";
import { movePhoto, removePhoto } from "./lib/photos";

test("photos can be moved and removed without touching the original list, and out-of-range positions change nothing", () => {
  const list = Object.freeze(["a", "b", "c", "d"]);

  assert.deepEqual(movePhoto(list, 0, 2), ["b", "c", "a", "d"]);
  assert.deepEqual(movePhoto(list, 3, 0), ["d", "a", "b", "c"]);
  assert.deepEqual(movePhoto(list, 1, 2), ["a", "c", "b", "d"]);
  assert.deepEqual(movePhoto(list, 2, 2), ["a", "b", "c", "d"]);
  assert.deepEqual(removePhoto(list, 1), ["a", "c", "d"]);
  assert.deepEqual(removePhoto(list, 3), ["a", "b", "c"]);

  for (const [from, to] of [[-1, 0], [4, 0], [0, 4], [0, -1]]) {
    assert.deepEqual(movePhoto(list, from, to), ["a", "b", "c", "d"], `move ${from} -> ${to}`);
  }
  for (const index of [-1, 4]) assert.deepEqual(removePhoto(list, index), ["a", "b", "c", "d"], `remove ${index}`);

  assert.deepEqual(movePhoto([], 0, 0), []);
  assert.deepEqual(removePhoto([], 0), []);

  assert.deepEqual(list, ["a", "b", "c", "d"]);
  assert.notEqual(movePhoto(list, 0, 1), list, "a move returns a new list");
  assert.notEqual(removePhoto(list, 0), list, "a removal returns a new list");
});
