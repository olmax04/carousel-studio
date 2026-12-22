// One slide of a carousel as PNG, for the wizard's previews: the slides step
// shows them before approving, the caption step next to each alt text.

import { createRoute, z, type OpenAPIHono } from "@hono/zod-openapi";
import type { Database } from "../db.js";
import { RendererUnavailableError } from "../render/index.js";
import { RenderInputError, type PageSize, type RenderPage } from "../render-design.js";

export interface SlideRouteDeps {
  db: Database;
  renderPage: RenderPage;
}

const ErrorSchema = z.object({ error: z.string() });
const error = (description: string) => ({ description, content: { "application/json": { schema: ErrorSchema } } });

const slideRoute = createRoute({
  method: "get",
  path: "/api/carousels/{id}/slides/{slide}",
  summary: "One slide of a carousel as PNG",
  description: "Slides are numbered from 1 in the carousel's page order: /api/carousels/{id}/slides/1.png is the cover. " +
    "Drawn as saved, editor changes included.",
  request: {
    params: z.object({
      id: z.string(),
      slide: z.string().regex(/^[1-9]\d{0,2}\.png$/, "slide: a slide number from 1, then .png, e.g. 1.png"),
    }),
    query: z.object({
      max_size: z.coerce.number().int().min(64).max(2160).optional().describe("Fits the PNG within this many pixels on its longest edge"),
    }),
  },
  responses: {
    200: { description: "PNG", content: { "image/png": { schema: z.string().openapi({ format: "binary" }) } } },
    400: error("Invalid slide number or size"),
    404: error("No such carousel or slide"),
    422: error("The slide cannot be rendered as saved"),
    502: error("The render failed"),
    503: error("Renderer unavailable"),
  },
});

export function mountSlideRoutes(app: OpenAPIHono, { db, renderPage }: SlideRouteDeps) {
  app.openapi(slideRoute, async (c) => {
    const { id, slide } = c.req.valid("param");
    const { max_size: maxSize } = c.req.valid("query");
    const number = Number.parseInt(slide, 10);
    const design = await db.get<PageSize>(
      "SELECT d.width, d.height, d.canvas_json FROM carousels c JOIN designs d ON d.id = c.design_id WHERE c.id = ?", [id]);
    if (!design) return c.json({ error: "Carousel not found." }, 404);
    const page = await db.get<{ canvas_json: string }>(
      "SELECT p.canvas_json FROM carousels c JOIN pages p ON p.design_id = c.design_id WHERE c.id = ? ORDER BY p.sort_order LIMIT 1 OFFSET ?",
      [id, number - 1]);
    if (!page) return c.json({ error: `The carousel has no slide ${number}.` }, 404);
    try {
      const { png } = await renderPage({ design, page, scale: 1, maxSize });
      return new Response(png as Uint8Array<ArrayBuffer>, {
        headers: {
          "Content-Type": "image/png",
          // A rebuild or an editor change redraws the slide under the same address.
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch (e) {
      if (e instanceof RenderInputError) return c.json({ error: e.message }, 422);
      if (e instanceof RendererUnavailableError) return c.json({ error: e.message }, 503);
      return c.json({ error: "Could not render this slide. Open it in the editor to check its images and fonts." }, 502);
    }
  });
}
