// Routes of an offer's scene, the generated pictures of a concept theme. See scenes.ts.

import { createRoute, z, type OpenAPIHono } from "@hono/zod-openapi";
import type { Context } from "hono";
import { loadTheme } from "./generations.js";
import { toOffer, type OfferRow } from "./routes.js";
import { readScene, startScene, type SceneDeps } from "./scenes.js";
import { StepError } from "./steps.js";

const ErrorSchema = z.object({ error: z.string() });
const error = (description: string) => ({ description, content: { "application/json": { schema: ErrorSchema } } });
const SceneSchema = z.object({
  needed: z.boolean(),
  uses_ai: z.boolean().describe("Making it calls the image model (OPENROUTER_API_KEY)"),
  status: z.enum(["none", "generating", "ready", "stale", "failed"]),
  requirements: z.array(z.object({ text: z.string(), ok: z.boolean().nullable().describe("null: only checked while the scene is made") })),
  parts: z.record(z.string(), z.string()).describe("Upload URLs by theme field: scene_cutout, scene_poster, scene_object, scene_digits"),
  error: z.string().nullable(),
  note: z.string().nullable().describe("Advice about the finished scene"),
});
const scene = (description: string) => ({ description, content: { "application/json": { schema: SceneSchema } } });
const params = z.object({ id: z.string() });

export function mountSceneRoutes(app: OpenAPIHono, deps: SceneDeps) {
  const { db, storage } = deps;
  async function target(id: string) {
    const row = await db.get<OfferRow>("SELECT * FROM offers WHERE id = ?", [id]);
    if (!row) throw new StepError("Not found", 404);
    const offer = toOffer(row);
    const theme = await loadTheme(db, offer.theme_design_id);
    if (!theme) throw new StepError("theme_design_id: the theme must be a template design with a cover page.", 400);
    return { offer, theme };
  }
  const fail = (c: Context, e: unknown) => {
    if (e instanceof StepError) return c.json({ error: e.message }, e.status);
    throw e;
  };
  const errors = { 400: error("The theme needs no scene, or the offer does not meet its requirements"), 404: error("Not found"),
    409: error("The photos are not approved, or the scene is being made"), 502: error("The generation failed"), 503: error("OPENROUTER_API_KEY is not set") };

  app.openapi(createRoute({
    method: "get", path: "/api/offers/{id}/scene",
    summary: "The scene of the offer's theme and the theme's requirements",
    request: { params }, responses: { 200: scene("OK"), ...errors },
  }), async (c) => {
    try {
      const { offer, theme } = await target(c.req.valid("param").id);
      return c.json(await readScene(db, storage, offer, theme), 200);
    } catch (e) { return fail(c, e); }
  });

  app.openapi(createRoute({
    method: "post", path: "/api/offers/{id}/scene",
    summary: "Make the scene (again)",
    description: "Runs in the background; poll GET /api/offers/{id}/scene. The image model only continues the sky and separates the building " +
      "from it: the property's own pixels stay the photo's. A new scene takes back the design step's approval.",
    request: { params }, responses: { 202: scene("Started"), ...errors },
  }), async (c) => {
    try {
      const { offer, theme } = await target(c.req.valid("param").id);
      return c.json(await startScene(deps, offer, theme), 202);
    } catch (e) { return fail(c, e); }
  });
}
