import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { measureTone, shadeFor } from "./tone.js";

/** A sky of one colour over a striped "building" that starts at `roof` px of a 1080 × 1350 photo. */
const photo = async (sky: string, roof: number) => {
  const stripes = Array.from({ length: 27 }, (_, i) => `<rect x="${i * 40}" y="${roof}" width="20" height="1350" fill="#222"/>`).join("");
  return new Uint8Array(await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350"><rect width="1080" height="1350" fill="${sky}"/>${stripes}</svg>`)).png().toBuffer());
};

test("a pale sky gets more shade than a deep one, a night sky none", () => {
  assert.equal(shadeFor([10, 20, 50]), 0);
  assert.ok(shadeFor([70, 120, 190]) > 0);
  assert.ok(shadeFor([200, 215, 230]) > shadeFor([70, 120, 190]));
});

test("the calm top ends where the building starts", async () => {
  const { calm, shade } = await measureTone(await photo("#4678be", 500));
  assert.ok(Math.abs(calm - 500) <= 20, `calm ${calm}`);
  assert.ok(Math.abs(shade - shadeFor([0x46, 0x78, 0xbe])) <= 0.02);
  assert.ok((await measureTone(await photo("#4678be", 0))).calm < 20);
});
