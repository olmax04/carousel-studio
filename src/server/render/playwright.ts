import { chromium, type Browser } from "playwright";
import { RendererUnavailableError, type Renderer } from "./index.js";

// One headless Chromium for the whole server, started on the first render.
// Every render gets its own context, so pages share no state.
export function createPlaywrightRenderer(): Renderer {
  let browser: Promise<Browser> | undefined;

  function launch() {
    browser ??= chromium.launch().then(
      (started) => {
        started.on("disconnected", () => { browser = undefined; });
        return started;
      },
      (error: Error) => {
        browser = undefined;
        throw new RendererUnavailableError(`Headless Chromium could not start: ${error.message.split("\n")[0]}`);
      },
    );
    return browser;
  }

  return {
    async render(html, { width, height, selector }) {
      const context = await (await launch()).newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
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
