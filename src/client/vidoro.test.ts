import test from "node:test";
import assert from "node:assert/strict";
import { countLine, importErrorText, objectsPath, partialImportText, summaryMeta, type VidoroSummary } from "./lib/vidoro";

const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");

const summary = (fields: Partial<VidoroSummary> = {}): VidoroSummary => ({
  id: "LKV",
  title: "Sea-view villa in Pernera",
  location: "Pernera, Famagusta",
  deal: "sale",
  property_type: "villa",
  price: 485000,
  currency: "EUR",
  beds: 3,
  area_m2: 180,
  photo: "https://cyprus357.com/media/LKV/1.jpg",
  photo_count: 25,
  imported_offer_id: null,
  ...fields,
});

test("the search asks for all objects when empty and for the trimmed, encoded query otherwise", () => {
  assert.equal(objectsPath(""), "/api/vidoro/objects");
  assert.equal(objectsPath("   "), "/api/vidoro/objects");
  assert.equal(objectsPath(" HAL-014 "), "/api/vidoro/objects?query=HAL-014");
  assert.equal(objectsPath("Limassol & sea"), "/api/vidoro/objects?query=Limassol%20%26%20sea");
});

test("an object's meta line reads deal, price, bedrooms and area in Russian and leaves out what VIDORO does not know", () => {
  assert.equal(plain(summaryMeta(summary())), "Продажа, 485 000 €, 3 спальни, 180 м²");
  assert.equal(plain(summaryMeta(summary({ deal: "rent", price: null, beds: null, area_m2: null }))), "Аренда");
  assert.equal(plain(summaryMeta(summary({ price: 320000, currency: "GBP", beds: 0, area_m2: 95.5 }))), "Продажа, 320 000 £, 95,5 м²");
});

test("bedrooms agree with their number", () => {
  const cases: [number, string][] = [[1, "1 спальня"], [2, "2 спальни"], [4, "4 спальни"], [5, "5 спален"], [11, "11 спален"], [21, "21 спальня"], [22, "22 спальни"]];
  for (const [beds, text] of cases) {
    assert.ok(summaryMeta(summary({ price: null, area_m2: null, beds })).endsWith(text), `${beds} → ${text}`);
  }
});

test("the count line says how many objects match and asks to narrow the search when the list is cut", () => {
  assert.equal(countLine(3, 3, ""), "Найдено 3");
  assert.match(countLine(60, 192, ""), /^Найдено 192, показаны первые 60\./);
  assert.match(countLine(0, 0, "pern"), /^Ничего не найдено/);
  assert.equal(countLine(0, 0, " "), "В VIDORO пока нет объектов.");
});

test("an import error names what to do for each status the server answers, and passes other messages through", () => {
  assert.match(importErrorText(409, "LKV is already being imported."), /уже импортируется/);
  assert.match(importErrorText(404, "VIDORO has no object LKV."), /больше нет в VIDORO/);
  assert.equal(importErrorText(410, "The imported offer was deleted during the import. Import it again."),
    "Оффер удалили во время импорта — импортируйте заново.");
  assert.match(importErrorText(502, "VIDORO answered HTTP 500."), /не ответил/);
  assert.match(importErrorText(503, "VIDORO is not configured"), /VIDORO_API_URL/);
  assert.equal(importErrorText(400, "theme_design_id: the theme must be a template design (GET /api/themes)."),
    "Не удалось импортировать: theme_design_id: the theme must be a template design (GET /api/themes).");
});


test("partial CRM import reports failed photos and tells when there are none to generate from", () => {
  assert.match(partialImportText(2, 4), /Не удалось загрузить фото из VIDORO: 2.*доступно фото: 4/);
  assert.match(partialImportText(3, 0), /Без фото карусель не сгенерируется/);
});
