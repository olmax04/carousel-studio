import { chromium, type Browser, type BrowserType } from "playwright";
import { RendererUnavailableError, type Renderer } from "./index.js";

export interface PlaywrightRendererOptions {
  /** A `playwright run-server` to connect to; without it Chromium is launched locally. */
  wsEndpoint?: string;
  browserType?: Pick<BrowserType, "launch" | "connect">;
}

const CONNECT_TIMEOUT_MS = 10_000;

// One headless Chromium for the whole server, started (or connected to) on the
// first render. Every render gets its own context, so pages share no state.
export function createPlaywrightRenderer({ wsEndpoint, browserType = chromium }: PlaywrightRendererOptions = {}): Renderer {
  let browser: Promise<Browser> | undefined;

  function start() {
    browser ??= (wsEndpoint ? browserType.connect(wsEndpoint, { timeout: CONNECT_TIMEOUT_MS }) : browserType.launch()).then(
      (started) => {
        started.on("disconnected", () => { browser = undefined; });
        return started;
      },
      (error: Error) => {
        browser = undefined;
        const reason = error.message.split("\n")[0];
        throw new RendererUnavailableError(wsEndpoint
          ? `Remote renderer at ${wsEndpoint} could not be reached: ${reason}`
          : `Headless Chromium could not start: ${reason}`);
      },
    );
    return browser;
  }

  return {
    async render(html, { width, height, selector }) {
      const context = await (await start()).newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
      try {
        const page = await context.newPage();
        await page.setContent(html);
        await page.waitForSelector(selector);
        return await page.screenshot({ type: "png", omitBackground: true });
      } finally {
        await context.close();
      }
    },
    async close() {
      const running = browser;
      browser = undefined;
      await (await running?.catch(() => undefined))?.close();
    },
  };
}
