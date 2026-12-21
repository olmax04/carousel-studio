import assert from "node:assert/strict";
import test from "node:test";
import { previewVidoroId, routeSearch, editorOfferId } from "./lib/routes";

test("the CRM shell can open exactly one public offer code on the import screen", () => {
  assert.equal(previewVidoroId("?vidoro=HAL-014"), "HAL-014");
  for (const search of ["?vidoro=", "?vidoro=..", "?vidoro=https%3A%2F%2Fexample.test", "?vidoro=A&vidoro=B"]) {
    assert.equal(previewVidoroId(search), null);
  }
  assert.equal(routeSearch("/offers/new?vidoro=HAL-014"), "?vidoro=HAL-014");
});

test("the editor accepts only a Studio offer ID as its return destination", () => {
  assert.equal(editorOfferId("?offer=12345678-9abc-4def-8abc-0123456789ab"), "12345678-9abc-4def-8abc-0123456789ab");
  assert.equal(editorOfferId("?offer=%2F%2Fexample.test"), null);
  assert.equal(editorOfferId("?offer=12345678-9abc-4def-8abc-0123456789ab&offer=x"), null);
});
