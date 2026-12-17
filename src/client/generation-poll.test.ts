import test from "node:test";
import assert from "node:assert/strict";
import { pollGeneration, type GenerationStatus } from "./lib/generation-poll";

/** A fetchStatus that plays the steps back in order (the last one repeats): a status, or an error to throw. */
function playback(steps: Array<GenerationStatus | Error>) {
  let calls = 0;
  const fetchStatus = async () => {
    const step = steps[Math.min(calls, steps.length - 1)];
    calls += 1;
    if (step instanceof Error) throw step;
    return { status: step };
  };
  return { fetchStatus, calls: () => calls };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const INTERVAL = 5;

test("polling resolves once the generation finishes, stops on abort and gives up after 3 failed fetches in a row", { timeout: 10_000 }, async (t) => {
  await t.test("queued, running, done: resolves with the done status, waiting between fetches", async () => {
    const source = playback(["queued", "running", "done"]);
    const started = performance.now();
    const result = await pollGeneration(source.fetchStatus, { intervalMs: 20 });
    assert.equal(result.status, "done");
    assert.equal(source.calls(), 3);
    assert.ok(performance.now() - started >= 2 * 20 - 2, "fetches are spaced by intervalMs");
  });

  await t.test("a failed generation resolves too, with its failed status", async () => {
    const source = playback(["queued", "failed"]);
    const result = await pollGeneration(source.fetchStatus, { intervalMs: INTERVAL });
    assert.equal(result.status, "failed");
    assert.equal(source.calls(), 2);
  });

  await t.test("aborting rejects with an AbortError and no further fetches happen", async () => {
    const preAborted = new AbortController();
    preAborted.abort();
    const idle = playback(["running"]);
    await assert.rejects(pollGeneration(idle.fetchStatus, { intervalMs: INTERVAL, signal: preAborted.signal }), { name: "AbortError" });
    assert.equal(idle.calls(), 0, "an already aborted signal fetches nothing");

    const duringFetch = new AbortController();
    let calls = 0;
    const fetchStatus = async () => {
      calls += 1;
      if (calls === 2) duringFetch.abort();
      return { status: "running" as const };
    };
    await assert.rejects(pollGeneration(fetchStatus, { intervalMs: INTERVAL, signal: duringFetch.signal }), { name: "AbortError" });
    await sleep(INTERVAL * 10);
    assert.equal(calls, 2, "no fetch after the abort");
  });

  await t.test("aborting while waiting for the next fetch stops at once instead of after the interval", { timeout: 3_000 }, async () => {
    const controller = new AbortController();
    const source = playback(["running"]);
    const polling = pollGeneration(source.fetchStatus, { intervalMs: 8_000, signal: controller.signal });
    await sleep(30);
    controller.abort();
    await assert.rejects(polling, { name: "AbortError" });
    assert.equal(source.calls(), 1);
  });

  await t.test("3 failed fetches in a row reject with the fetch error and stop polling", async () => {
    const source = playback([new Error("network down")]);
    await assert.rejects(pollGeneration(source.fetchStatus, { intervalMs: INTERVAL }), /network down/);
    assert.equal(source.calls(), 3);
    await sleep(INTERVAL * 10);
    assert.equal(source.calls(), 3, "no fetch after giving up");
  });

  await t.test("a single transient fetch error is tolerated", async () => {
    const source = playback(["running", new Error("blip"), "done"]);
    const result = await pollGeneration(source.fetchStatus, { intervalMs: INTERVAL });
    assert.equal(result.status, "done");
    assert.equal(source.calls(), 3);
  });

  await t.test("a successful fetch resets the count of failures in a row", async () => {
    const blip = new Error("blip");
    const source = playback([blip, blip, "running", blip, blip, "done"]);
    const result = await pollGeneration(source.fetchStatus, { intervalMs: INTERVAL });
    assert.equal(result.status, "done");
    assert.equal(source.calls(), 6);
  });
});
