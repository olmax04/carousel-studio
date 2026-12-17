import { createHash } from "node:crypto";
import { createRoute, z } from "@hono/zod-openapi";
import sharp from "sharp";
import { WHITE_BACKGROUND } from "../shared/page-background.js";
import type { Database } from "./db.js";
import { RendererUnavailableError, type Renderer } from "./render/index.js";
import { fontCss, script, scriptHash } from "./render-bundle.generated.js";
import type { Storage } from "./storage/index.js";
import { listFonts, uploadKey } from "./uploads.js";
import type { Context } from "hono";

const MAX_INPUT_BYTES = 8 * 1024 * 1024;
const MAX_CANVAS_EDGE = 8192;
const MAX_CANVAS_PIXELS = 16_777_216;
const LOCAL_UPLOAD = /^\/api\/uploads\/([a-zA-Z0-9._-]+)$/;
const RASTER_OR_SVG = /^image\/(png|jpeg|webp|gif|svg\+xml)$/;
const FONT_MIME = /^font\/(ttf|otf|woff2?)$/;
const ErrorBody = z.object({ error: z.string() });
const renderError = { description: "Render unavailable", content: { "application/json": { schema: ErrorBody } } };
// Rendered PNGs kept in memory, keyed by the page HTML they came from.
const CACHE_ENTRIES = 50;
// Photos larger than this on their long edge are inlined downscaled, so a page of
// phone photos stays under the input limit; kept per upload key, which never changes.
const MAX_INLINE_EDGE = 2160;
const DOWNSCALABLE = /^image\/(png|jpeg|webp)$/;
const DOWNSCALED_ENTRIES = 20;

export const renderDesignRoute = createRoute({
  method: "get",
  path: "/api/designs/{id}/render",
  summary: "Render one saved design page as PNG",
  description: "Omit page_id for the first page, or pass max_size to fit the output within that many pixels on its longest edge. Pass download=1 to download the same PNG.",
  request: {
    params: z.object({ id: z.string().min(1).max(128) }),
    query: z.object({
      page_id: z.string().min(1).max(128).optional(),
      scale: z.enum(["1", "2"]).optional(),
      download: z.literal("1").optional(),
      max_size: z.coerce.number().int().min(64).max(MAX_CANVAS_EDGE).optional(),
    }),
  },
  responses: {
    200: { description: "PNG image", content: { "image/png": { schema: z.string().openapi({ format: "binary" }) } } },
    404: renderError,
    422: renderError,
    502: renderError,
    503: renderError,
  },
});

export class RenderInputError extends Error {}

/** Least recently used first; a hit moves the entry to the end. */
function lru<T>(entries: number) {
  const map = new Map<string, T>();
  return {
    get(key: string) {
      const value = map.get(key);
      if (value !== undefined) {
        map.delete(key);
        map.set(key, value);
      }
      return value;
    },
    set(key: string, value: T) {
      if (map.size >= entries) map.delete(map.keys().next().value!);
      map.set(key, value);
    },
  };
}

interface Downscaled { contentType: string; bytes: Uint8Array; factor: number }

/** The photo upright at most MAX_INLINE_EDGE on its long edge, or null when it already fits. */
async function downscale(bytes: Uint8Array): Promise<Downscaled | null> {
  try {
    const meta = await sharp(bytes).metadata();
    const width = meta.autoOrient?.width ?? meta.width;
    const height = meta.autoOrient?.height ?? meta.height;
    const factor = MAX_INLINE_EDGE / Math.max(width, height);
    if (factor >= 1) return null;
    const resized = sharp(bytes).rotate().resize({ width: Math.round(width * factor), height: Math.round(height * factor), fit: "fill" });
    const png = meta.hasAlpha;
    const output = png ? await resized.png().toBuffer() : await resized.jpeg({ quality: 90 }).toBuffer();
    return { contentType: png ? "image/png" : "image/jpeg", bytes: new Uint8Array(output), factor };
  } catch {
    return null;
  }
}

/** Keeps an image's crop and displayed size when its source is shrunk by factor. */
function rescaleImage(object: Record<string, unknown>, factor: number) {
  for (const key of ["cropX", "cropY", "width", "height"]) {
    if (typeof object[key] === "number") object[key] = object[key] * factor;
  }
  for (const key of ["scaleX", "scaleY"]) {
    object[key] = (typeof object[key] === "number" ? object[key] : 1) / factor;
  }
}

function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

function* objects(value: unknown): Generator<Record<string, unknown>> {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) yield* objects(item);
    return;
  }
  const record = value as Record<string, unknown>;
  yield record;
  for (const child of Object.values(record)) yield* objects(child);
}

async function prepareAssets(canvas: Record<string, unknown>, storage: Storage, downscaled: ReturnType<typeof lru<Downscaled>>, initialSize: number) {
  let remaining = MAX_INPUT_BYTES - initialSize;
  const assets = new Map<string, { data: string; factor: number }>();
  const families = new Set<string>();

  /** The upload as a data URI; with fit, a photo over MAX_INLINE_EDGE comes downscaled by factor. */
  async function inlineUpload(url: string, types: RegExp, fit = false) {
    const match = LOCAL_UPLOAD.exec(url);
    if (!match) throw new RenderInputError("Import linked images into this workspace before rendering.");
    const cacheKey = `${fit ? "fit" : "full"}:${url}`;
    const cached = assets.get(cacheKey);
    if (cached) return cached;
    const key = uploadKey(match[1]);
    let inline = key && fit ? downscaled.get(key) ?? null : null;
    if (!inline) {
      const object = key && await storage.get(key);
      if (!object) throw new RenderInputError("An image or font used in this page could not be found.");
      if (!types.test(object.contentType)) throw new RenderInputError("An image or font used in this page has an unsupported file type.");
      inline = fit && DOWNSCALABLE.test(object.contentType) ? await downscale(object.bytes) : null;
      if (inline) downscaled.set(key!, inline);
      else inline = { contentType: object.contentType, bytes: object.bytes, factor: 1 };
    }
    const encodedBytes = Math.ceil(inline.bytes.length / 3) * 4;
    if (encodedBytes > remaining) throw new RenderInputError("This page exceeds the render input limit.");
    remaining -= encodedBytes;
    const asset = { data: `data:${inline.contentType};base64,${base64(inline.bytes)}`, factor: inline.factor };
    assets.set(cacheKey, asset);
    return asset;
  }

  for (const object of objects(canvas)) {
    if (typeof object.fontFamily === "string") {
      families.add(object.fontFamily);
    }
    const type = String(object.type).toLowerCase();
    const key = type === "image" ? "src" : type === "pattern" ? "source" : null;
    if (!key || typeof object[key] !== "string") continue;
    const source = object[key];
    if (/^data:image\/(png|jpeg|webp|gif|svg\+xml)[;,]/.test(source)) continue;
    // Patterns tile at the source's own size, and an image's clip path, shadow and stroke
    // scale with it, so only plain images are downscaled.
    const fit = type === "image" && !object.clipPath && !object.shadow && !object.stroke;
    const { data, factor } = await inlineUpload(source, RASTER_OR_SVG, fit);
    object[key] = data;
    if (factor !== 1) rescaleImage(object, factor);
  }

  const fonts = [];
  const customFamilies = [...families].filter((family) => family.startsWith("Custom-"));
  if (customFamilies.length) {
    const uploaded = await listFonts(storage);
    for (const family of customFamilies) {
      const font = uploaded.find((entry) => entry.family === family);
      if (!font) throw new RenderInputError("A font used in this page could not be found.");
      fonts.push({ ...font, url: (await inlineUpload(font.url, FONT_MIME)).data });
    }
  }
  const css = [...families].filter((family) => Object.hasOwn(fontCss, family)).map((family) => fontCss[family]).join("");
  return { fonts, css };
}

function renderHtml(input: object, css: string): string {
  const data = JSON.stringify(input).replaceAll("<", "\\u003c");
  // Only the app's bundled renderer can execute. Uploaded design assets are
  // passed as data and the capture browser has no workspace credentials.
  return `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'sha256-${scriptHash}'">
<style>body{margin:0}img{display:block}${css}</style>
<body><script type="application/json" id="design-input">${data}</script>
<script>${script}</script>`;
}

export interface PageSize { width: number; height: number; canvas_json: string }

export type RenderPage = (input: {
  design: PageSize;
  /** The page to draw; the design's own canvas when left out. */
  page?: { canvas_json: string };
  scale: number;
  /** Fits the output within this many pixels on its longest edge. */
  maxSize?: number;
}) => Promise<{ png: Uint8Array; width: number; height: number }>;

/**
 * Renders saved design pages to PNG. The rendered PNGs and downscaled photos are cached
 * for the life of these deps. Throws RenderInputError for a page that cannot be rendered
 * as saved, and the renderer's own errors (RendererUnavailableError when it is down).
 */
export function createPageRenderer({ storage, renderer }: { storage: Storage; renderer: Renderer }): RenderPage {
  const pngs = lru<Uint8Array>(CACHE_ENTRIES);
  const downscaled = lru<Downscaled>(DOWNSCALED_ENTRIES);

  async function screenshot(html: string, width: number, height: number) {
    const key = createHash("sha256").update(html).digest("hex");
    let png = pngs.get(key);
    if (!png) {
      png = await renderer.render(html, { width, height, selector: "#rendered-page" });
      pngs.set(key, png);
    }
    return png;
  }

  return async ({ design, page, scale, maxSize }) => {
    const { width, height } = design;
    const longestEdge = Math.max(width, height);
    const multiplier = Math.min(scale, maxSize ? maxSize / longestEdge : Infinity);
    const outputWidth = Math.max(1, Math.floor(width * multiplier));
    const outputHeight = Math.max(1, Math.floor(height * multiplier));
    if (![width, height].every(Number.isSafeInteger) || width < 1 || height < 1 ||
        longestEdge > MAX_CANVAS_EDGE || width * height > MAX_CANVAS_PIXELS) {
      throw new RenderInputError("This canvas is larger than the renderer can load.");
    }
    if (Math.max(outputWidth, outputHeight) > MAX_CANVAS_EDGE || outputWidth * outputHeight > MAX_CANVAS_PIXELS) {
      throw new RenderInputError("The design exceeds the render dimensions. Use max_size for a smaller export.");
    }

    const json = page?.canvas_json ?? design.canvas_json;
    if (json.length > MAX_INPUT_BYTES) throw new RenderInputError("This page exceeds the render input limit.");
    let canvas: Record<string, unknown>;
    try {
      canvas = JSON.parse(json);
    } catch {
      throw new RenderInputError("The saved design has invalid canvas data.");
    }
    if (!canvas || Array.isArray(canvas) || typeof canvas !== "object") {
      throw new RenderInputError("The saved design has invalid canvas data.");
    }
    canvas.background ||= WHITE_BACKGROUND;
    const { fonts, css } = await prepareAssets(canvas, storage, downscaled, json.length);
    const html = renderHtml({ canvas, fonts, width, height, scale: multiplier }, css);
    if (new TextEncoder().encode(html).byteLength > MAX_INPUT_BYTES) {
      throw new RenderInputError("This page exceeds the render input limit.");
    }
    return { png: await screenshot(html, outputWidth, outputHeight), width: outputWidth, height: outputHeight };
  };
}

export function renderSavedDesign({ db, renderPage }: { db: Database; renderPage: RenderPage }) {
  return async (c: Context<object, string, {
    out: { param: { id: string }; query: { page_id?: string; scale?: "1" | "2"; max_size?: number; download?: "1" } };
  }>) => {
    const { id } = c.req.valid("param");
    const { page_id: pageId, scale = "1", max_size: maxSize, download } = c.req.valid("query");
    const design = await db.get<PageSize & { name: string }>(
      "SELECT name, width, height, canvas_json FROM designs WHERE id = ?", [id],
    );
    if (!design) return c.json({ error: "Design not found." }, 404);

    const page = pageId
      ? await db.get<{ canvas_json: string }>("SELECT canvas_json FROM pages WHERE design_id = ? AND id = ?", [id, pageId])
      : await db.get<{ canvas_json: string }>("SELECT canvas_json FROM pages WHERE design_id = ? ORDER BY sort_order LIMIT 1", [id]);
    if (pageId && !page) return c.json({ error: "Page not found in this design." }, 404);

    try {
      const { png } = await renderPage({ design, page, scale: Number(scale), maxSize });
      const filename = design.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "design";
      return new Response(png as Uint8Array<ArrayBuffer>, {
        headers: {
          "Content-Type": "image/png",
          "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}.png"`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch (error) {
      if (error instanceof RenderInputError) return c.json({ error: error.message }, 422);
      if (error instanceof RendererUnavailableError) return c.json({ error: error.message }, 503);
      return c.json({ error: "Could not render this design. Check that its images and fonts load in the editor." }, 502);
    }
  };
}
