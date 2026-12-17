import assert from "node:assert/strict";
import test from "node:test";
import { coverFit, type CoverCrop } from "./cover-fit";

// Filling an image field only swaps `src`, so a photo of another aspect ratio
// gets stretched into the slot. Cover-fit crops the photo instead.

function close(actual: unknown, expected: number, label: string) {
  assert.equal(typeof actual, "number", `${label} is a number`);
  assert.ok(Math.abs((actual as number) - expected) < 1e-6, `${label}: expected ${expected}, got ${actual}`);
}

/** The slot keeps its displayed box and position; the crop is centred, inside the photo, at the slot's aspect ratio. */
function assertCovers(fitted: CoverCrop & { left?: unknown; top?: unknown }, slot: { left: number; top: number; displayWidth: number; displayHeight: number },
  photo: { width: number; height: number; cropX: number; cropY: number; cropWidth: number; cropHeight: number; scale: number }) {
  close(fitted.width * fitted.scaleX, slot.displayWidth, "displayed width");
  close(fitted.height * fitted.scaleY, slot.displayHeight, "displayed height");
  close(fitted.scaleX, fitted.scaleY, "scaleX equals scaleY (no stretching)");
  close(fitted.scaleX, photo.scale, "scale");
  close(fitted.width, photo.cropWidth, "crop width (source px)");
  close(fitted.height, photo.cropHeight, "crop height (source px)");
  close(fitted.cropX, photo.cropX, "cropX");
  close(fitted.cropY, photo.cropY, "cropY");
  assert.ok(fitted.cropX + fitted.width <= photo.width + 1e-6, "crop stays inside the photo horizontally");
  assert.ok(fitted.cropY + fitted.height <= photo.height + 1e-6, "crop stays inside the photo vertically");
  close(fitted.left, slot.left, "left");
  close(fitted.top, slot.top, "top");
}

test("cover-fit crops a photo of another aspect ratio around its centre and keeps the slot's box without stretching", () => {
  // A landscape 4000×3000 photo into the full-bleed 4:5 cover slot of a 1080×1350 page.
  const coverSlot = { type: "Image", layerId: "cover", fieldName: "cover_photo", src: "/api/uploads/landscape.jpg", left: 0, top: 0, width: 1080, height: 1350, scaleX: 1, scaleY: 1 };
  const cover = coverFit(coverSlot, 4000, 3000);
  assertCovers(cover, { left: 0, top: 0, displayWidth: 1080, displayHeight: 1350 },
    { width: 4000, height: 3000, cropX: 800, cropY: 0, cropWidth: 2400, cropHeight: 3000, scale: 0.45 });
  assert.equal(cover.src, "/api/uploads/landscape.jpg");
  assert.equal(cover.layerId, "cover");
  assert.equal(cover.fieldName, "cover_photo");

  // A portrait 3000×4000 photo into a landscape slot shown at 1080×600 through its
  // scale (400×200 at 2.7×3), carrying a stale crop from an earlier photo.
  const bannerSlot = { type: "Image", layerId: "banner", fieldName: "cta_photo", src: "/api/uploads/portrait.jpg", left: 0, top: 375, width: 400, height: 200, scaleX: 2.7, scaleY: 3, cropX: 50, cropY: 10 };
  assertCovers(coverFit(bannerSlot, 3000, 4000), { left: 0, top: 375, displayWidth: 1080, displayHeight: 600 },
    { width: 3000, height: 4000, cropX: 0, cropY: (4000 - 3000 / 1.8) / 2, cropWidth: 3000, cropHeight: 3000 / 1.8, scale: 0.36 });

  // A photo that already has the slot's aspect ratio is used whole.
  assertCovers(coverFit(coverSlot, 2160, 2700), { left: 0, top: 0, displayWidth: 1080, displayHeight: 1350 },
    { width: 2160, height: 2700, cropX: 0, cropY: 0, cropWidth: 2160, cropHeight: 2700, scale: 0.5 });
});
