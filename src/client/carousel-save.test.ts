import test from "node:test";
import assert from "node:assert/strict";
import { carouselEdits, createSaveQueue, mergeSaved } from "./lib/carousel-save";

const saved = { caption: "Byt pri Dunaji", hashtags: ["#bratislava", "#byt"] };

test("only the caption or hashtags that differ from the saved carousel are sent, read at the moment of sending", () => {
  assert.deepEqual(carouselEdits({ caption: "Byt pri Dunaji", hashtags: "#bratislava #byt" }, saved), {});
  assert.deepEqual(carouselEdits({ caption: "Byt pri Dunaji", hashtags: "bratislava, byt" }, saved), {}, "the same tags written differently");
  assert.deepEqual(carouselEdits({ caption: "Nový text", hashtags: "#bratislava #byt" }, saved), { caption: "Nový text" });
  assert.deepEqual(carouselEdits({ caption: "Byt pri Dunaji", hashtags: "#byt novostavba" }, saved), { hashtags: ["#byt", "#novostavba"] });
});

test("a saved response updates only the fields that were sent and are still as sent, so text typed meanwhile is kept", () => {
  const response = { caption: "Nový text", hashtags: ["#byt", "#novostavba"] };

  assert.deepEqual(
    mergeSaved({ caption: "Nový text", hashtags: "byt novostavba" }, { hashtags: ["#byt", "#novostavba"] }, response),
    { caption: "Nový text", hashtags: "#byt #novostavba" },
    "unchanged hashtags take the saved spelling",
  );
  assert.deepEqual(
    mergeSaved({ caption: "Nový text", hashtags: "#byt #novostavba #pred" }, { hashtags: ["#byt", "#novostavba"] }, response),
    { caption: "Nový text", hashtags: "#byt #novostavba #pred" },
    "hashtags typed after sending are not overwritten",
  );
  assert.deepEqual(
    mergeSaved({ caption: "Nový text a ešte", hashtags: "#x" }, { caption: "Nový text" }, response),
    { caption: "Nový text a ešte", hashtags: "#x" },
    "neither a caption typed after sending nor unsent hashtags are touched",
  );
});

test("saves run one at a time in the order they were queued, and a failed save does not block the next", async () => {
  const enqueue = createSaveQueue();
  const log: string[] = [];
  const step = (name: string, ms: number, fail = false) => () =>
    new Promise<string>((resolve, reject) => {
      log.push(`start ${name}`);
      setTimeout(() => {
        log.push(`end ${name}`);
        if (fail) reject(new Error(name));
        else resolve(name);
      }, ms);
    });

  const first = enqueue(step("blur", 20));
  const second = enqueue(step("approve", 1, true));
  const third = enqueue(step("blur2", 1));

  assert.equal(await first, "blur");
  await assert.rejects(second, /approve/);
  assert.equal(await third, "blur2");
  assert.deepEqual(log, ["start blur", "end blur", "start approve", "end approve", "start blur2", "end blur2"]);
});
