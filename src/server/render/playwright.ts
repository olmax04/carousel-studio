import { chromium, type Browser, type BrowserType } from "playwright";
import { RendererUnavailableError, type Renderer } from "./index.js";

export interface PlaywrightRendererOptions {
  /** A `playwright run-server` to connect to; without it Chromium is launched locally. */
  wsEndpoint?: string;
  browserType?: Pick<BrowserType, "launch" | "connect">;
  /** Longest one render may take before the browser is dropped as hung. */
  renderTimeoutMs?: number;
}

const CONNECT_TIMEOUT_MS = 10_000;
const RENDER_TIMEOUT_MS = 30_000;

/** The endpoint as it is safe to print: no credentials, no query. */
export function redactEndpoint(endpoint: string): string {
  const url = URL.parse(endpoint);
  return url ? `${url.protocol}//${url.host}${url.pathname}` : "(invalid endpoint)";
}

// One headless Chromium for the whole server, started (or connected to) on the
// first render. Every render gets its own context, so pages share no state.
export function createPlaywrightRenderer({
  wsEndpoint,
  browserType = chromium,
  renderTimeoutMs = RENDER_TIMEOUT_MS,
}: PlaywrightRendererOptions = {}): Renderer {
  let browser: Promise<Browser> | undefined;
  const where = wsEndpoint && redactEndpoint(wsEndpoint);

  function start() {
    if (browser) return browser;
    const pending: Promise<Browser> = (wsEndpoint ? browserType.connect(wsEndpoint, { timeout: CONNECT_TIMEOUT_MS }) : browserType.launch()).then(
      (started) => {
        started.on("disconnected", () => { if (browser === pending) browser = undefined; });
        return started;
      },
      (error: Error) => {
        if (browser === pending) browser = undefined;
        const reason = error.message.split("\n")[0]!;
        throw new RendererUnavailableError(wsEndpoint
          ? `Remote renderer at ${where} could not be reached: ${reason.replaceAll(wsEndpoint, where!)}`
          : `Headless Chromium could not start (install it with: pnpm exec playwright install chromium): ${reason}`);
      },
    );
    browser = pending;
    return pending;
  }

  function drop(current: Promise<Browser>) {
    if (browser === current) browser = undefined;
    current.then((started) => started.close()).catch(() => {});
  }

  return {
    async render(html, { width, height, selector }) {
      const current = start();
      const draw = async () => {
        const context = await (await current).newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
        try {
          const page = await context.newPage();
          await page.setContent(html);
          await page.waitForSelector(selector);
          return await page.screenshot({ type: "png", omitBackground: true });
        } finally {
          await context.close();
        }
      };
      let timer: NodeJS.Timeout | undefined;
      const timedOut = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          drop(current);
          reject(new RendererUnavailableError(`Render did not finish within ${renderTimeoutMs / 1000} s; the browser was reset.`));
        }, renderTimeoutMs);
      });
      try {
        return await Promise.race([draw(), timedOut]);
      } finally {
        clearTimeout(timer);
      }
    },
    async close() {
      const running = browser;
      browser = undefined;
      await (await running?.catch(() => undefined))?.close();
    },
  };
}
