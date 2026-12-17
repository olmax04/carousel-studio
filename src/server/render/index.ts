// Turns a self-contained HTML page into a PNG: render-design.ts builds the
// page, a Renderer takes the screenshot once `selector` appears.

export interface RenderOptions {
  width: number;
  height: number;
  selector: string;
}

export interface Renderer {
  render(html: string, options: RenderOptions): Promise<Uint8Array>;
  close(): Promise<void>;
}

/** The headless browser cannot start here, e.g. Chromium is not installed. */
export class RendererUnavailableError extends Error {}
