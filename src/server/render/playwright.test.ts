import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import type { BrowserType } from "playwright";
import { RendererUnavailableError } from "./index";
import { createPlaywrightRenderer } from "./playwright";

// No real Chromium here: the renderer gets a fake browserType whose browsers,
// contexts and pages only record what was asked of them.

const ENDPOINT = "ws://renderer:3000/";
const HTML = `<main id="ready">slide</main>`;
const OPTIONS = { width: 1080, height: 1350, selector: "#ready" };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x2a]);
// What Playwright puts in a failed connect: a first line, then a call log.
const CONNECT_ERROR = `browserType.connect: connect ECONNREFUSED 172.18.0.3:3000\nCall log:\n  - <ws connecting> ${ENDPOINT}`;

interface FakeContext {
  closed: number;
  newPage(): Promise<object>;
  close(): Promise<void>;
}

class FakeBrowser extends EventEmitter {
  contexts: FakeContext[] = [];
  closed = 0;

  constructor(private readonly page: () => object) {
    super();
  }

  async newContext() {
    const context: FakeContext = {
      closed: 0,
      newPage: async () => this.page(),
      close: async () => { context.closed++; },
    };
    this.contexts.push(context);
    return context;
  }

  async close() {
    this.closed++;
    this.emit("disconnected");
  }
}

function fakeChromium({ failedConnects = 0, setContentError }: { failedConnects?: number; setContentError?: Error } = {}) {
  const calls = { launch: [] as unknown[][], connect: [] as unknown[][] };
  const browsers: FakeBrowser[] = [];
  let failuresLeft = failedConnects;

  const page = () => ({
    setContent: async () => { if (setContentError) throw setContentError; },
    waitForSelector: async () => null,
    screenshot: async () => Buffer.from(PNG),
  });
  const start = () => {
    const browser = new FakeBrowser(page);
    browsers.push(browser);
    return browser;
  };

  const browserType = {
    launch: async (...args: unknown[]) => {
      calls.launch.push(args);
      return start();
    },
    connect: async (...args: unknown[]) => {
      calls.connect.push(args);
      if (failuresLeft > 0) {
        failuresLeft--;
        throw new Error(CONNECT_ERROR);
      }
      return start();
    },
  };

  return { browserType: browserType as unknown as Pick<BrowserType, "launch" | "connect">, calls, browsers };
}

test("a renderer with a remote endpoint connects to it once, never launches Chromium, and gives each render its own context", async (t) => {
  const { browserType, calls, browsers } = fakeChromium();
  const renderer = createPlaywrightRenderer({ wsEndpoint: ENDPOINT, browserType });
  t.after(() => renderer.close());

  const first = await renderer.render(HTML, OPTIONS);
  const second = await renderer.render(HTML, OPTIONS);

  assert.equal(calls.connect.length, 1, "connects once and reuses the browser");
  assert.equal(calls.connect[0]?.[0], ENDPOINT);
  assert.equal(calls.launch.length, 0, "never launches a local Chromium");
  assert.deepEqual([...first], [...PNG]);
  assert.deepEqual([...second], [...PNG]);
  assert.equal(browsers.length, 1);
  assert.deepEqual(browsers[0]?.contexts.map((context) => context.closed), [1, 1], "two renders, two contexts, each closed once");
});

test("a renderer without an endpoint launches Chromium locally and does not connect anywhere", async (t) => {
  const { browserType, calls } = fakeChromium();
  const renderer = createPlaywrightRenderer({ browserType });
  t.after(() => renderer.close());

  const png = await renderer.render(HTML, OPTIONS);

  assert.equal(calls.launch.length, 1);
  assert.equal(calls.connect.length, 0);
  assert.deepEqual([...png], [...PNG]);
});

test("when the remote renderer cannot be reached the render is unavailable, and the next render connects again", async (t) => {
  const { browserType, calls } = fakeChromium({ failedConnects: 1 });
  const renderer = createPlaywrightRenderer({ wsEndpoint: ENDPOINT, browserType });
  t.after(() => renderer.close());

  await assert.rejects(renderer.render(HTML, OPTIONS), (error: Error) => {
    assert.ok(error instanceof RendererUnavailableError, `expected RendererUnavailableError, got ${error.name}: ${error.message}`);
    assert.match(error.message, /ws:\/\/renderer:3000|remote/i, "says which renderer could not be reached");
    assert.doesNotMatch(error.message, /Call log/, "only the first line of the cause, no call log");
    return true;
  });

  const png = await renderer.render(HTML, OPTIONS);

  assert.equal(calls.connect.length, 2, "a failed connect is not remembered");
  assert.deepEqual([...png], [...PNG]);
});

test("after the remote browser disconnects the next render connects again", async (t) => {
  const { browserType, calls, browsers } = fakeChromium();
  const renderer = createPlaywrightRenderer({ wsEndpoint: ENDPOINT, browserType });
  t.after(() => renderer.close());

  await renderer.render(HTML, OPTIONS);
  assert.equal(calls.connect.length, 1);
  browsers[0]?.emit("disconnected");

  const png = await renderer.render(HTML, OPTIONS);

  assert.equal(calls.connect.length, 2);
  assert.equal(browsers[1]?.contexts.length, 1, "the render ran in the new browser");
  assert.deepEqual([...png], [...PNG]);
});

test("a page that fails while loading the HTML still has its context closed and its error passed through", async (t) => {
  const pageError = new Error("Target page, context or browser has been closed");
  const { browserType, browsers } = fakeChromium({ setContentError: pageError });
  const renderer = createPlaywrightRenderer({ wsEndpoint: ENDPOINT, browserType });
  t.after(() => renderer.close());

  await assert.rejects(renderer.render(HTML, OPTIONS), (error: Error) => {
    assert.equal(error, pageError);
    assert.ok(!(error instanceof RendererUnavailableError), "a page error is not a missing renderer");
    return true;
  });

  assert.deepEqual(browsers[0]?.contexts.map((context) => context.closed), [1]);
});

test("closing the renderer closes the connected browser once, and closing an unused renderer is harmless", async () => {
  const used = fakeChromium();
  const renderer = createPlaywrightRenderer({ wsEndpoint: ENDPOINT, browserType: used.browserType });
  await renderer.render(HTML, OPTIONS);

  await renderer.close();

  assert.equal(used.browsers.length, 1);
  assert.equal(used.browsers[0]?.closed, 1);

  const idle = fakeChromium();
  const unused = createPlaywrightRenderer({ wsEndpoint: ENDPOINT, browserType: idle.browserType });
  await assert.doesNotReject(unused.close());
  assert.equal(idle.calls.connect.length, 0, "closing does not open a connection");
});

test("connecting to the remote renderer gives up after a finite timeout instead of waiting forever", async (t) => {
  const { browserType, calls } = fakeChromium();
  const renderer = createPlaywrightRenderer({ wsEndpoint: ENDPOINT, browserType });
  t.after(() => renderer.close());

  await renderer.render(HTML, OPTIONS);

  const timeout = (calls.connect[0]?.[1] as { timeout?: number } | undefined)?.timeout;
  assert.ok(typeof timeout === "number" && timeout > 0 && Number.isFinite(timeout), `connect timeout is a positive finite number, got ${timeout}`);
});

test("an unreachable remote renderer is named without its credentials or query", async (t) => {
  const endpoint = "wss://user:secret@render.example.com/?token=abc";
  const browserType = {
    launch: async () => { throw new Error("not used"); },
    connect: async (url: string) => { throw new Error(`browserType.connect: WebSocket error: ${url} 401 Unauthorized\nCall log:\n  - <ws connecting> ${url}`); },
  } as unknown as Pick<BrowserType, "launch" | "connect">;
  const renderer = createPlaywrightRenderer({ wsEndpoint: endpoint, browserType });
  t.after(() => renderer.close());

  await assert.rejects(renderer.render(HTML, OPTIONS), (error: Error) => {
    assert.ok(error instanceof RendererUnavailableError);
    assert.match(error.message, /render\.example\.com/);
    assert.doesNotMatch(error.message, /secret/);
    assert.doesNotMatch(error.message, /abc/);
    return true;
  });
});

test("a late disconnect from a browser closed earlier does not drop the browser started after it", async (t) => {
  const { browserType, calls, browsers } = fakeChromium();
  const renderer = createPlaywrightRenderer({ wsEndpoint: ENDPOINT, browserType });
  t.after(() => renderer.close());

  await renderer.render(HTML, OPTIONS);
  await renderer.close();
  await renderer.render(HTML, OPTIONS);
  assert.equal(calls.connect.length, 2);

  browsers[0]?.emit("disconnected");
  await renderer.render(HTML, OPTIONS);

  assert.equal(calls.connect.length, 2, "the newer browser is reused");
  assert.equal(browsers[1]?.contexts.length, 2);
});

test("a render that hangs is cut off as unavailable, and the next render starts on a fresh browser", async (t) => {
  class HungBrowser extends FakeBrowser {
    override newContext(): Promise<FakeContext> {
      return new Promise(() => {});
    }
  }
  const page = () => ({ setContent: async () => {}, waitForSelector: async () => null, screenshot: async () => Buffer.from(PNG) });
  const browsers: FakeBrowser[] = [];
  let connects = 0;
  const browserType = {
    launch: async () => { throw new Error("not used"); },
    connect: async () => {
      const browser = connects++ === 0 ? new HungBrowser(page) : new FakeBrowser(page);
      browsers.push(browser);
      return browser;
    },
  } as unknown as Pick<BrowserType, "launch" | "connect">;
  const renderer = createPlaywrightRenderer({ wsEndpoint: ENDPOINT, browserType, renderTimeoutMs: 50 });
  t.after(() => renderer.close());

  await assert.rejects(renderer.render(HTML, OPTIONS), (error: Error) => {
    assert.ok(error instanceof RendererUnavailableError, `expected RendererUnavailableError, got ${error.name}: ${error.message}`);
    return true;
  });
  assert.equal(browsers[0]?.closed, 1, "the hung browser is closed");

  const png = await renderer.render(HTML, OPTIONS);

  assert.equal(connects, 2, "the next render connects again");
  assert.deepEqual([...png], [...PNG]);
});
