import test from "node:test";
import assert from "node:assert/strict";
import { parseRoute, stepLanguage, stepPath } from "./lib/routes";

const screen = (path: string) => {
  const route = parseRoute(path);
  return { name: route.name, id: "id" in route ? route.id : undefined, ...("step" in route ? { step: route.step } : {}) };
};

test("each pathname opens its screen, and unknown pathnames fall back to home", () => {
  assert.deepEqual(screen("/"), { name: "home", id: undefined });
  assert.deepEqual(screen("/design/abc"), { name: "design", id: "abc" });
  assert.deepEqual(screen("/offers"), { name: "offers", id: undefined });
  assert.deepEqual(screen("/offers/new"), { name: "offer-new", id: undefined });
  assert.deepEqual(screen("/offers/xyz"), { name: "offer", id: "xyz", step: null });

  for (const unknown of ["/nope", "", "/design", "/design/", "/design/abc/pages", "/offers/xyz/carousels", "/offer/xyz", "/offers/new/photos", "/offers/xyz/photos/1"]) {
    assert.deepEqual(screen(unknown), { name: "home", id: undefined }, `${JSON.stringify(unknown)} should open home`);
  }
});

test("each wizard step has its own address, per-language steps with ?lang", () => {
  for (const step of ["object", "photos", "design", "texts", "slides", "caption", "publish"] as const) {
    assert.deepEqual(screen(`/offers/xyz/${step}`), { name: "offer", id: "xyz", step });
  }
  assert.equal(stepPath("xyz", "photos"), "/offers/xyz/photos");
  assert.equal(stepPath("xyz", "texts", "ru"), "/offers/xyz/texts?lang=ru");
  assert.equal(stepLanguage("?lang=ru"), "ru");
  assert.equal(stepLanguage("?lang=de"), null, "a language the app does not make carousels in");
  assert.equal(stepLanguage("?lang=ru&lang=sk"), null);
  assert.equal(stepLanguage(""), null);
});
