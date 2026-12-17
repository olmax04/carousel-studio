import test from "node:test";
import assert from "node:assert/strict";
import { parseRoute } from "./lib/routes";

const screen = (path: string) => {
  const route = parseRoute(path);
  return { name: route.name, id: "id" in route ? route.id : undefined };
};

test("each pathname opens its screen, and unknown pathnames fall back to home", () => {
  assert.deepEqual(screen("/"), { name: "home", id: undefined });
  assert.deepEqual(screen("/design/abc"), { name: "design", id: "abc" });
  assert.deepEqual(screen("/offers"), { name: "offers", id: undefined });
  assert.deepEqual(screen("/offers/new"), { name: "offer-new", id: undefined });
  assert.deepEqual(screen("/offers/xyz"), { name: "offer", id: "xyz" });

  for (const unknown of ["/nope", "", "/design", "/design/", "/design/abc/pages", "/offers/xyz/carousels", "/offer/xyz"]) {
    assert.deepEqual(screen(unknown), { name: "home", id: undefined }, `${JSON.stringify(unknown)} should open home`);
  }
});
