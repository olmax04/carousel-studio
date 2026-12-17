import test from "node:test";
import assert from "node:assert/strict";
import { exportLinks, type ExportableCarousel } from "./lib/carousel-export";

const carousel = (id: string, status: ExportableCarousel["status"]): ExportableCarousel => ({ id, offer_id: "offer-1", status });

test("only approved carousels get a ZIP link, and the offer-wide link appears once at least one carousel is approved", () => {
  assert.deepEqual(exportLinks([carousel("c-sk", "approved"), carousel("c-ru", "draft")]), {
    offer: "/api/offers/offer-1/export",
    carousels: { "c-sk": "/api/carousels/c-sk/export", "c-ru": null },
  });

  assert.deepEqual(exportLinks([carousel("c-sk", "draft"), carousel("c-ru", "draft")]), {
    offer: null,
    carousels: { "c-sk": null, "c-ru": null },
  });

  assert.deepEqual(exportLinks([]), { offer: null, carousels: {} });
});
