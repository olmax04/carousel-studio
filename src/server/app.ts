import { framePolicy, localCrmOrigin } from "../shared/crm-embed.js";
import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { Database } from "./db.js";
import { mountDiscovery } from "./discovery.js";
import type { Renderer } from "./render/index.js";
import type { Storage } from "./storage/index.js";
import { putUpload, getUpload, listImages, listFonts, storeFont, putElement, listElements } from "./uploads.js";
import { collectFields, fillPages } from "./fields.js";
import { bodyLimit } from "hono/body-limit";
import { createPageRenderer, renderDesignRoute, renderSavedDesign } from "./render-design.js";
import { parseDataUrl, splitImage, SplitError, SPLIT_TYPES, type LayerImage } from "./layers.js";
import { ElementError, generateSvgElement, generateTransparentIllustration } from "./elements.js";
import { newPageCanvas } from "../shared/page-background.js";
import { mergeCanvas, readCanvas } from "../shared/canvas-merge.js";
import type { CarouselGenerator, StepGenerator } from "./carousel/generator.js";
import { mountCarouselRoutes } from "./carousel/routes.js";
import type { VidoroClient } from "./vidoro/client.js";
import { mountVidoroRoutes } from "./vidoro/routes.js";
import type { GraphClient } from "./instagram/graph.js";
import type { MediaHost } from "./instagram/media.js";
import { createPublisher, exportSlides, type Publisher } from "./instagram/publisher.js";
import { mountInstagramRoutes } from "./instagram/routes.js";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const isLoopback = (hostname: string | null) => hostname !== null && LOOPBACK.has(hostname);

function originHost(origin: string) {
  try {
    return new URL(origin).hostname;
  } catch {
    return null; // "null" from sandboxed frames and file: pages
  }
}

export interface ServerDeps {
  db: Database;
  storage: Storage;
  renderer: Renderer;
  config: { openrouterApiKey?: string; carouselModel?: string; crmEmbedOrigin?: string };
  /** Writes carousel plans; absent when ANTHROPIC_API_KEY is not set. */
  generator?: CarouselGenerator;
  /** Writes one step of the approval flow at a time; absent when ANTHROPIC_API_KEY is not set. */
  stepGenerator?: StepGenerator;
  /** Reads the VIDORO CRM for the offer import; absent when VIDORO_API_URL is not set. */
  vidoro?: VidoroClient;
  /** Instagram publishing: the Graph client and public media host, or what is missing to configure it. */
  instagram?: InstagramSetup;
}

export type InstagramSetup =
  | { graph: GraphClient; media: MediaHost; secrets: string[]; sleep?: (ms: number) => Promise<void> }
  | { missing: string[] };

const INSTAGRAM_UNSET = ["IG_USER_ID", "IG_ACCESS_TOKEN", "PUBLIC_MEDIA_BASE_URL"];

// Every route, wired to the dependencies it is handed: main.ts passes the real
// SQLite file, storage driver and browser; tests pass in-memory stand-ins.
// The returned app carries the Instagram publisher (when configured) for main.ts to schedule.
export function createServerApp({ db, storage, renderer, config, generator, stepGenerator, vidoro, instagram }: ServerDeps): OpenAPIHono & { publisher?: Publisher } {
  // A body that fails its schema answers 400 { error: "<field path>: <message>" }, like every other error.
  const app = new OpenAPIHono({
    defaultHook: (result, c) => {
      if (result.success) return;
      const issue = result.error.issues[0];
      return c.json({ error: issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message }, 400);
    },
  });
  const { query, get, run } = db;

  // No sign-in yet, so only the local machine may talk to the API. The Host
  // check stops DNS rebinding; the Origin check stops cross-site form posts.
  // Ports are not compared: the Vite dev proxy forwards localhost:5173.
  const ancestorPolicy = framePolicy(localCrmOrigin(config.crmEmbedOrigin));
  app.use("*", async (c, next) => {
    c.header("Content-Security-Policy", ancestorPolicy);
    if (!isLoopback(new URL(c.req.url).hostname)) return c.json({ error: "This server only answers requests for localhost." }, 403);
    const origin = c.req.header("Origin");
    if (origin !== undefined && !["GET", "HEAD", "OPTIONS"].includes(c.req.method) && !isLoopback(originHost(origin))) {
      return c.json({ error: "Cross-site requests are not allowed." }, 403);
    }
    await next();
  });

  // ── Schemas ──────────────────────────────────────────────────────────

  const DesignSchema = z.object({
    id: z.string(),
    name: z.string(),
    canvas_json: z.string(),
    width: z.number(),
    height: z.number(),
    thumbnail_url: z.string().nullable(),
    created_at: z.string(),
    updated_at: z.string(),
    is_template: z.number().optional(),
  });

  const TemplateSchema = z.object({
    id: z.string(),
    name: z.string(),
    category: z.string(),
    canvas_json: z.string(),
    width: z.number(),
    height: z.number(),
    thumbnail_url: z.string().nullable(),
    sort_order: z.number(),
    // Set when the template is one of your own designs. Starting from it copies
    // every page of that design (POST /api/designs/{id}/fill with save: true).
    design_id: z.string().nullable().optional(),
  });

  const PageSchema = z.object({
    id: z.string(),
    design_id: z.string(),
    title: z.string(),
    canvas_json: z.string(),
    sort_order: z.number(),
    created_at: z.string(),
  });

  const DesignWithPagesSchema = DesignSchema.extend({
    pages: z.array(PageSchema),
  });

  const ErrorSchema = z.object({ error: z.string() });

  // ── List designs ────────────────────────────────────────────────────

  const listDesigns = createRoute({
    method: "get",
    path: "/api/designs",
    responses: { 200: { content: { "application/json": { schema: z.array(DesignSchema) } }, description: "OK" } },
  });

  app.openapi(listDesigns, async (c) => {
    const rows = await query<z.infer<typeof DesignSchema>>("SELECT * FROM designs ORDER BY updated_at DESC");
    return c.json(rows, 200);
  });

  // ── Get design ──────────────────────────────────────────────────────

  const getDesign = createRoute({
    method: "get",
    path: "/api/designs/{id}",
    request: { params: z.object({ id: z.string() }) },
    responses: {
      200: { content: { "application/json": { schema: DesignWithPagesSchema } }, description: "OK" },
      404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    },
  });

  app.openapi(getDesign, async (c) => {
    const { id } = c.req.valid("param");
    const row = await get<z.infer<typeof DesignSchema>>("SELECT * FROM designs WHERE id = ?", [id]);
    if (!row) return c.json({ error: "Not found" }, 404);
    const pages = await query<z.infer<typeof PageSchema>>(
      "SELECT * FROM pages WHERE design_id = ? ORDER BY sort_order",
      [id]
    );
    return c.json({ ...row, pages: pages.map(p => ({...p, canvas_json: JSON.stringify(readCanvas(p.canvas_json))})) }, 200);
  });

  const renderPage = createPageRenderer({ storage, renderer });
  app.openapi(renderDesignRoute, renderSavedDesign({ db, renderPage }));

  // ── Create design ───────────────────────────────────────────────────

  const createDesign = createRoute({
    method: "post",
    path: "/api/designs",
    request: {
      body: {
        content: {
          "application/json": {
            schema: z.object({
              name: z.string().optional(),
              canvas_json: z.string().optional(),
              width: z.number().optional(),
              height: z.number().optional(),
            }),
          },
        },
      },
    },
    responses: { 200: { content: { "application/json": { schema: DesignSchema } }, description: "OK" } },
  });

  app.openapi(createDesign, async (c) => {
    const { name, canvas_json, width, height } = c.req.valid("json");
    const canvasData = canvas_json || newPageCanvas();
    // RETURNING hands back the row just inserted; "newest by created_at" can pick
    // another design created in the same second.
    const row = await get<z.infer<typeof DesignSchema>>(
      "INSERT INTO designs (name, canvas_json, width, height) VALUES (?, ?, ?, ?) RETURNING *",
      [name || "Untitled Design", canvasData, width || 1080, height || 1080]
    );
    // Auto-create first page
    await run(
      "INSERT INTO pages (design_id, title, canvas_json, sort_order) VALUES (?, ?, ?, ?)",
      [row!.id, "Page 1", canvasData, 0]
    );
    return c.json(row!, 200);
  });

  // ── Update design ───────────────────────────────────────────────────

  const updateDesign = createRoute({
    method: "put",
    path: "/api/designs/{id}",
    request: {
      params: z.object({ id: z.string() }),
      body: {
        content: {
          "application/json": {
            schema: z.object({
              name: z.string().optional(),
              canvas_json: z.string().optional(),
              width: z.number().optional(),
              height: z.number().optional(),
              thumbnail_url: z.string().optional(),
              is_template: z.boolean().optional().describe("Offer this design as a template to start from"),
            }),
          },
        },
      },
    },
    responses: {
      200: { content: { "application/json": { schema: DesignSchema } }, description: "OK" },
      404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    },
  });

  app.openapi(updateDesign, async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const existing = await get<z.infer<typeof DesignSchema>>("SELECT * FROM designs WHERE id = ?", [id]);
    if (!existing) return c.json({ error: "Not found" }, 404);

    await run(
      `UPDATE designs SET name = COALESCE(?, name), canvas_json = COALESCE(?, canvas_json), width = COALESCE(?, width), height = COALESCE(?, height), thumbnail_url = COALESCE(?, thumbnail_url), is_template = COALESCE(?, is_template), updated_at = datetime('now') WHERE id = ?`,
      [body.name ?? null, body.canvas_json ?? null, body.width ?? null, body.height ?? null, body.thumbnail_url ?? null,
       body.is_template === undefined ? null : body.is_template ? 1 : 0, id]
    );
    const row = await get<z.infer<typeof DesignSchema>>("SELECT * FROM designs WHERE id = ?", [id]);
    return c.json(row!, 200);
  });

  // ── Delete design ───────────────────────────────────────────────────

  const deleteDesign = createRoute({
    method: "delete",
    path: "/api/designs/{id}",
    request: { params: z.object({ id: z.string() }) },
    responses: {
      200: { content: { "application/json": { schema: z.object({ ok: z.boolean() }) } }, description: "OK" },
    },
  });

  app.openapi(deleteDesign, async (c) => {
    const { id } = c.req.valid("param");
    await run("DELETE FROM designs WHERE id = ?", [id]);
    return c.json({ ok: true }, 200);
  });

  // ── Template fields ─────────────────────────────────────────────────
  //
  // A design becomes a template the moment any object carries a `fieldName`.
  // `/fields` publishes the schema so a caller knows what it can fill; `/fill`
  // substitutes values without touching the stored design, or writes the result
  // as a new design when `save` is set. Together they cover "generate N variants
  // from a row of data" without the caller ever parsing canvas JSON.

  const FieldSchema = z.object({
    name: z.string(),
    type: z.enum(["text", "image"]),
    value: z.string(),
    page_ids: z.array(z.string()),
  });

  const listFields = createRoute({
    method: "get",
    path: "/api/designs/{id}/fields",
    request: { params: z.object({ id: z.string() }) },
    responses: {
      200: { content: { "application/json": { schema: z.array(FieldSchema) } }, description: "OK" },
      404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    },
  });

  app.openapi(listFields, async (c) => {
    const { id } = c.req.valid("param");
    const design = await get<{ id: string }>("SELECT id FROM designs WHERE id = ?", [id]);
    if (!design) return c.json({ error: "Not found" }, 404);
    const pages = await query<z.infer<typeof PageSchema>>(
      "SELECT * FROM pages WHERE design_id = ? ORDER BY sort_order",
      [id]
    );
    return c.json(collectFields(pages), 200);
  });

  // ── Fill a design ───────────────────────────────────────────────────

  const FilledPageSchema = z.object({
    id: z.string(),
    title: z.string(),
    sort_order: z.number(),
    canvas_json: z.string(),
  });

  const FillResponseSchema = z.object({
    design: DesignSchema,
    pages: z.array(FilledPageSchema),
    filled: z.array(z.string()),
    unmatched: z.array(z.string()),
  });

  const fillDesign = createRoute({
    method: "post",
    path: "/api/designs/{id}/fill",
    request: {
      params: z.object({ id: z.string() }),
      body: {
        content: {
          "application/json": {
            schema: z.object({
              values: z.record(z.union([z.string(), z.number()])),
              // Persist the result as a new design instead of only returning it.
              save: z.boolean().optional(),
              name: z.string().optional(),
            }),
          },
        },
      },
    },
    responses: {
      200: { content: { "application/json": { schema: FillResponseSchema } }, description: "OK" },
      404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    },
  });

  app.openapi(fillDesign, async (c) => {
    const { id } = c.req.valid("param");
    const { values, save, name } = c.req.valid("json");

    const design = await get<z.infer<typeof DesignSchema>>("SELECT * FROM designs WHERE id = ?", [id]);
    if (!design) return c.json({ error: "Not found" }, 404);

    const pages = await query<z.infer<typeof PageSchema>>(
      "SELECT * FROM pages WHERE design_id = ? ORDER BY sort_order",
      [id]
    );

    // Numbers are the common case for stat cards, so accept them and stringify
    // rather than making every caller do it.
    const strings = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v)]));
    const { pages: filledPages, filled, unmatched } = fillPages(pages, strings);

    const body = filledPages.map((p) => ({
      id: p.id,
      title: p.title,
      sort_order: p.sort_order,
      canvas_json: p.canvas_json,
    }));

    if (!save) return c.json({ design, pages: body, filled, unmatched }, 200);

    // Ids are generated here rather than by the column default so the new rows
    // can be linked without a racy "most recently created" lookup.
    const newDesignId = crypto.randomUUID();
    await run(
      "INSERT INTO designs (id, name, canvas_json, width, height) VALUES (?, ?, ?, ?, ?)",
      [
        newDesignId,
        name || `${design.name} (filled)`,
        // designs.canvas_json mirrors page 1, matching what the editor writes.
        filledPages[0]?.canvas_json ?? design.canvas_json,
        design.width,
        design.height,
      ]
    );

    const createdPages = filledPages.map((p) => ({ ...p, id: crypto.randomUUID() }));
    for (const p of createdPages) {
      await run(
        "INSERT INTO pages (id, design_id, title, canvas_json, sort_order) VALUES (?, ?, ?, ?, ?)",
        [p.id, newDesignId, p.title, p.canvas_json, p.sort_order]
      );
    }

    const created = await get<z.infer<typeof DesignSchema>>("SELECT * FROM designs WHERE id = ?", [newDesignId]);
    return c.json(
      {
        design: created!,
        pages: createdPages.map((p) => ({
          id: p.id,
          title: p.title,
          sort_order: p.sort_order,
          canvas_json: p.canvas_json,
        })),
        filled,
        unmatched,
      },
      200
    );
  });

  // ── Add page ───────────────────────────────────────────────────────

  const addPage = createRoute({
    method: "post",
    path: "/api/designs/{id}/pages",
    request: {
      params: z.object({ id: z.string() }),
      body: {
        content: {
          "application/json": {
            schema: z.object({
              title: z.string().optional(),
              canvas_json: z.string().optional(),
              after_sort_order: z.number().optional(),
            }),
          },
        },
      },
    },
    responses: { 200: { content: { "application/json": { schema: PageSchema } }, description: "OK" } },
  });

  app.openapi(addPage, async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const count = await get<{ c: number }>("SELECT COUNT(*) as c FROM pages WHERE design_id = ?", [id]);
    const title = body.title || `Page ${(count?.c ?? 0) + 1}`;

    const previous = await get<{ sort_order: number; canvas_json: string; width: number; height: number }>(
      `SELECT p.sort_order, p.canvas_json, d.width, d.height FROM pages p JOIN designs d ON p.design_id = d.id
       WHERE d.id = ? AND (? IS NULL OR p.sort_order <= ?) ORDER BY p.sort_order DESC, p.id DESC LIMIT 1`,
      [id, body.after_sort_order ?? null, body.after_sort_order ?? null]
    );
    const canvasData = body.canvas_json || newPageCanvas(previous?.canvas_json, previous);
    let insertOrder: number;
    if (body.after_sort_order !== undefined) {
      await run(
        "UPDATE pages SET sort_order = sort_order + 1 WHERE design_id = ? AND sort_order > ?",
        [id, body.after_sort_order]
      );
      insertOrder = body.after_sort_order + 1;
    } else {
      insertOrder = (previous?.sort_order ?? -1) + 1;
    }

    const page = await get<z.infer<typeof PageSchema>>(
      "INSERT INTO pages (design_id, title, canvas_json, sort_order) VALUES (?, ?, ?, ?) RETURNING *",
      [id, title, canvasData, insertOrder]
    );
    return c.json(page!, 200);
  });

  // ── Duplicate page ─────────────────────────────────────────────────

  const duplicatePage = createRoute({
    method: "post",
    path: "/api/pages/{pageId}/duplicate",
    request: { params: z.object({ pageId: z.string() }) },
    responses: {
      200: { content: { "application/json": { schema: PageSchema } }, description: "OK" },
      404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    },
  });

  app.openapi(duplicatePage, async (c) => {
    const { pageId } = c.req.valid("param");
    const original = await get<z.infer<typeof PageSchema>>("SELECT * FROM pages WHERE id = ?", [pageId]);
    if (!original) return c.json({ error: "Not found" }, 404);
    // Shift sort_order of pages after the original
    await run(
      "UPDATE pages SET sort_order = sort_order + 1 WHERE design_id = ? AND sort_order > ?",
      [original.design_id, original.sort_order]
    );
    await run(
      "INSERT INTO pages (design_id, title, canvas_json, sort_order) VALUES (?, ?, ?, ?)",
      [original.design_id, `${original.title} (copy)`, original.canvas_json, original.sort_order + 1]
    );
    const page = await get<z.infer<typeof PageSchema>>("SELECT * FROM pages WHERE design_id = ? AND sort_order = ?", [original.design_id, original.sort_order + 1]);
    return c.json(page!, 200);
  });

  // ── Update page ────────────────────────────────────────────────────

  const updatePage = createRoute({
    method: "put",
    path: "/api/pages/{pageId}",
    request: {
      params: z.object({ pageId: z.string() }),
      body: {
        content: {
          "application/json": {
            schema: z.object({
              title: z.string().optional(),
              canvas_json: z.string().optional(),
              base_canvas_json: z.string().optional().describe("Original canvas read before editing. Required when saving artwork."),
            }),
          },
        },
      },
    },
    responses: {
      200: { content: { "application/json": { schema: PageSchema } }, description: "OK" },
      400: {description: "Invalid canvas", content: {"application/json": {schema: ErrorSchema}}},
      428: {description: "Canvas base required", content: {"application/json": {schema: ErrorSchema}}},
      409: {description: "Concurrent edits", content: {"application/json": {schema: z.object({error: z.string(), current: PageSchema, conflicts: z.array(z.string())})}}},
      404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    },
  });

  app.openapi(updatePage, async (c) => {
    const { pageId } = c.req.valid("param");
    const body = c.req.valid("json");
    if (body.canvas_json !== undefined && !body.base_canvas_json)
      return c.json({error: "Read the page and include base_canvas_json when saving artwork."}, 428);
    for (let attempt = 0; attempt < 4; attempt++) {
      const existing = await get<z.infer<typeof PageSchema>>("SELECT * FROM pages WHERE id = ?", [pageId]);
      if (!existing) return c.json({error: "Not found"}, 404);
      let canvas = existing.canvas_json;
      if (body.canvas_json !== undefined) {
        let result;
        try { result = mergeCanvas(body.base_canvas_json!, body.canvas_json, existing.canvas_json); }
        catch { return c.json({error: "Invalid canvas or duplicate layer IDs"}, 400); }
        if (result.conflicts.length || attempt === 3) return c.json({
          error: "The page changed. Reconcile your edit with the current page.",
          current: existing, conflicts: result.conflicts,
        }, 409);
        canvas = result.json;
      }
      const updated = await get<z.infer<typeof PageSchema>>(
        "UPDATE pages SET title = COALESCE(?, title), canvas_json = ? WHERE id = ? AND canvas_json = ? RETURNING *",
        [body.title ?? null, canvas, pageId, existing.canvas_json]);
      if (!updated) continue;
      await run("UPDATE designs SET canvas_json = (SELECT canvas_json FROM pages WHERE design_id = designs.id ORDER BY sort_order, id LIMIT 1), updated_at = datetime('now') WHERE id = ?", [updated.design_id]);
      return c.json(updated, 200);
    }
    const current = await get<z.infer<typeof PageSchema>>("SELECT * FROM pages WHERE id = ?", [pageId]);
    if (!current) return c.json({error: "Not found"}, 404);
    return c.json({error: "Page changed while saving", current, conflicts: []}, 409);
  });

  // ── Delete page ────────────────────────────────────────────────────

  const deletePage = createRoute({
    method: "delete",
    path: "/api/pages/{pageId}",
    request: { params: z.object({ pageId: z.string() }) },
    responses: {
      200: { content: { "application/json": { schema: z.object({ ok: z.boolean() }) } }, description: "OK" },
      400: { content: { "application/json": { schema: ErrorSchema } }, description: "Cannot delete last page" },
    },
  });

  app.openapi(deletePage, async (c) => {
    const { pageId } = c.req.valid("param");
    const page = await get<z.infer<typeof PageSchema>>("SELECT * FROM pages WHERE id = ?", [pageId]);
    if (!page) return c.json({ ok: true }, 200);
    const count = await get<{ c: number }>("SELECT COUNT(*) as c FROM pages WHERE design_id = ?", [page.design_id]);
    if ((count?.c ?? 0) <= 1) return c.json({ error: "Cannot delete the last page" }, 400);
    await run("DELETE FROM pages WHERE id = ?", [pageId]);
    return c.json({ ok: true }, 200);
  });

  // ── List templates ──────────────────────────────────────────────────

  const listTemplates = createRoute({
    method: "get",
    path: "/api/templates",
    responses: { 200: { content: { "application/json": { schema: z.array(TemplateSchema) } }, description: "OK" } },
  });

  app.openapi(listTemplates, async (c) => {
    const starters = await query<z.infer<typeof TemplateSchema>>("SELECT * FROM templates ORDER BY sort_order");
    // Your own designs marked as templates come first: they are the ones made for this business.
    const yours = await query<{ id: string; name: string; canvas_json: string; width: number; height: number; thumbnail_url: string | null }>(
      "SELECT id, name, canvas_json, width, height, thumbnail_url FROM designs WHERE is_template = 1 ORDER BY updated_at DESC",
    );
    return c.json([
      ...yours.map((d) => ({ ...d, id: `design-${d.id}`, category: "yours", sort_order: 0, design_id: d.id })),
      ...starters.map((t) => ({ ...t, design_id: null })),
    ], 200);
  });

  // ── Get template ────────────────────────────────────────────────────

  const getTemplate = createRoute({
    method: "get",
    path: "/api/templates/{id}",
    request: { params: z.object({ id: z.string() }) },
    responses: {
      200: { content: { "application/json": { schema: TemplateSchema } }, description: "OK" },
      404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    },
  });

  app.openapi(getTemplate, async (c) => {
    const { id } = c.req.valid("param");
    const row = await get<z.infer<typeof TemplateSchema>>("SELECT * FROM templates WHERE id = ?", [id]);
    if (!row) return c.json({ error: "Not found" }, 404);
    return c.json(row, 200);
  });

  // ── Brand kits ──────────────────────────────────────────────────────

  // A brand kit is the colors / fonts / logos a team reuses across every design.
  // It is deliberately a plain, self-describing shape: the JSON the API returns is
  // exactly what "Export kit" writes to disk and what "Import kit" POSTs back, so a
  // kit can move between OpenDesign installs without anyone rebuilding it by hand.

  const HEX = /^#[0-9a-fA-F]{6}$/;

  const BrandKitBodySchema = z.object({
    name: z.string().min(1).max(80),
    colors: z.array(z.string().regex(HEX)).max(24),
    heading_font: z.string().min(1).max(60),
    body_font: z.string().min(1).max(60),
    logos: z.array(z.string().max(2048)).max(12),
  });

  const BrandKitSchema = BrandKitBodySchema.extend({
    id: z.string(),
    created_at: z.string(),
    updated_at: z.string(),
  });

  // Rows keep the list columns as TEXT; the API speaks real arrays.
  interface BrandKitRow {
    id: string;
    name: string;
    colors: string;
    heading_font: string;
    body_font: string;
    logos: string;
    created_at: string;
    updated_at: string;
  }

  function parseList(raw: string): string[] {
    try {
      const v = JSON.parse(raw);
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  }

  function toBrandKit(row: BrandKitRow): z.infer<typeof BrandKitSchema> {
    return { ...row, colors: parseList(row.colors), logos: parseList(row.logos) };
  }

  const listBrandKits = createRoute({
    method: "get",
    path: "/api/brand-kits",
    responses: { 200: { content: { "application/json": { schema: z.array(BrandKitSchema) } }, description: "OK" } },
  });

  app.openapi(listBrandKits, async (c) => {
    const rows = await query<BrandKitRow>("SELECT * FROM brand_kits ORDER BY created_at");
    return c.json(rows.map(toBrandKit), 200);
  });

  const createBrandKit = createRoute({
    method: "post",
    path: "/api/brand-kits",
    request: { body: { content: { "application/json": { schema: BrandKitBodySchema.partial() } } } },
    responses: { 200: { content: { "application/json": { schema: BrandKitSchema } }, description: "OK" } },
  });

  app.openapi(createBrandKit, async (c) => {
    const b = c.req.valid("json");
    await run(
      "INSERT INTO brand_kits (name, colors, heading_font, body_font, logos) VALUES (?, ?, ?, ?, ?)",
      [
        b.name ?? "My Brand",
        JSON.stringify(b.colors ?? []),
        b.heading_font ?? "Montserrat",
        b.body_font ?? "Inter",
        JSON.stringify(b.logos ?? []),
      ]
    );
    const row = await get<BrandKitRow>("SELECT * FROM brand_kits ORDER BY created_at DESC, rowid DESC LIMIT 1");
    return c.json(toBrandKit(row!), 200);
  });

  const updateBrandKit = createRoute({
    method: "put",
    path: "/api/brand-kits/{id}",
    request: {
      params: z.object({ id: z.string() }),
      body: { content: { "application/json": { schema: BrandKitBodySchema.partial() } } },
    },
    responses: {
      200: { content: { "application/json": { schema: BrandKitSchema } }, description: "OK" },
      404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    },
  });

  app.openapi(updateBrandKit, async (c) => {
    const { id } = c.req.valid("param");
    const b = c.req.valid("json");
    const existing = await get<BrandKitRow>("SELECT * FROM brand_kits WHERE id = ?", [id]);
    if (!existing) return c.json({ error: "Not found" }, 404);
    await run(
      `UPDATE brand_kits SET name = ?, colors = ?, heading_font = ?, body_font = ?, logos = ?, updated_at = datetime('now') WHERE id = ?`,
      [
        b.name ?? existing.name,
        b.colors ? JSON.stringify(b.colors) : existing.colors,
        b.heading_font ?? existing.heading_font,
        b.body_font ?? existing.body_font,
        b.logos ? JSON.stringify(b.logos) : existing.logos,
        id,
      ]
    );
    const row = await get<BrandKitRow>("SELECT * FROM brand_kits WHERE id = ?", [id]);
    return c.json(toBrandKit(row!), 200);
  });

  const deleteBrandKit = createRoute({
    method: "delete",
    path: "/api/brand-kits/{id}",
    request: { params: z.object({ id: z.string() }) },
    responses: { 200: { content: { "application/json": { schema: z.object({ ok: z.boolean() }) } }, description: "OK" } },
  });

  app.openapi(deleteBrandKit, async (c) => {
    const { id } = c.req.valid("param");
    await run("DELETE FROM brand_kits WHERE id = ?", [id]);
    return c.json({ ok: true }, 200);
  });

  // ── File uploads ────────────────────────────────────────────────────

  app.get("/api/fonts", async (c) => c.json(await listFonts(storage)));

  app.post("/api/fonts", bodyLimit({
    maxSize: 10 * 1024 * 1024 + 64 * 1024,
    onError: (c) => c.json({ error: "Fonts must be at most 10 MB." }, 413),
  }), async (c) => {
    const body = await c.req.parseBody();
    const file = body["file"];
    if (!(file instanceof File)) return c.json({ error: "No font file provided" }, 400);
    try {
      return c.json(await storeFont(storage, file), 200);
    } catch (error) {
      if (error instanceof TypeError) return c.json({ error: error.message }, 400);
      throw error;
    }
  });

  app.get("/api/uploads", async (c) => c.json(await listImages(storage, c.req.query("cursor"))));

  app.post("/api/uploads", bodyLimit({
    maxSize: 25 * 1024 * 1024,
    onError: (c) => c.json({ error: "Uploads must be at most 25 MB." }, 413),
  }), async (c) => {
    const body = await c.req.parseBody();
    const file = body["file"];
    if (!file || typeof file === "string") {
      return c.json({ error: "No file provided" }, 400);
    }

    const ext = file.name?.split(".").pop()?.toLowerCase() || "png";
    const allowed = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg"]);
    if (!allowed.has(ext)) {
      return c.json({ error: "Unsupported file type" }, 400);
    }

    // R2 lists keys in ascending order. Put new images before legacy timestamp
    // keys and put the most recent new images on the first page.
    const reverseTime = String(Number.MAX_SAFE_INTEGER - Date.now()).padStart(16, "0");
    const filename = `0-${reverseTime}-${crypto.randomUUID()}.${ext}`;
    const data = await file.arrayBuffer();
    const mime = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "webp" ? "image/webp" : ext === "gif" ? "image/gif" : ext === "svg" ? "image/svg+xml" : "image/png";
    const url = await putUpload(storage, filename, data, mime, file.name.slice(0, 255));

    return c.json({ url }, 200);
  });

  // ── Split an image into layers ──────────────────────────────────────

  const splitLayers = createRoute({
    method: "post",
    path: "/api/layers/split",
    middleware: [bodyLimit({
      maxSize: 21 * 1024 * 1024, // 15 MB of image as base64, plus JSON
      onError: (c) => c.json({ error: "Images to split must be at most 15 MB." }, 413),
    })] as const,
    request: {
      body: {
        content: {
          "application/json": {
            schema: z.object({
              url: z.string().regex(/^\/api\/uploads\/[a-zA-Z0-9._-]+$/).optional()
                .describe("An uploaded image, as /api/uploads/{filename}"),
              image: z.string().startsWith("data:image/").optional()
                .describe("Or the image itself, as a base64 data URL (PNG, JPEG or WebP)"),
              name: z.string().max(200).optional().describe("Name the stored layers are listed under"),
            }),
          },
        },
      },
    },
    responses: {
      200: {
        description: "The image split into layers, stored as uploads. The first is the inpainted background, " +
          "the rest each hold one element on a full-size transparent PNG at its original position, bottom to top. " +
          "Can take a few minutes.",
        content: { "application/json": { schema: z.object({
          layers: z.array(z.object({ url: z.string(), background: z.boolean() })),
        }) } },
      },
      400: { description: "No usable image", content: { "application/json": { schema: ErrorSchema } } },
      502: { description: "The image model failed or returned one layer", content: { "application/json": { schema: ErrorSchema } } },
      503: { description: "No OpenRouter key or credits", content: { "application/json": { schema: ErrorSchema } } },
    },
  });

  app.openapi(splitLayers, async (c) => {
    const { url, image, name } = c.req.valid("json");
    let source: LayerImage | null = null;
    if (url) {
      const stored = await getUpload(storage, url.slice("/api/uploads/".length));
      if (stored) source = { mime: stored.contentType, bytes: new Uint8Array(stored.data) };
    } else if (image) {
      source = parseDataUrl(image);
    }
    if (!source || !SPLIT_TYPES.has(source.mime)) {
      return c.json({ error: "Choose a PNG, JPEG or WebP image to split." }, 400);
    }
    if (source.bytes.length > 15 * 1024 * 1024) return c.json({ error: "Images to split must be at most 15 MB." }, 400);
    try {
      const layers = await splitImage(config.openrouterApiKey, source);
      const label = (name || "Image").replace(/[\x00-\x1f\x7f]/g, "").slice(0, 200);
      const reverseTime = String(Number.MAX_SAFE_INTEGER - Date.now()).padStart(16, "0");
      const stored = await Promise.all(layers.map(async (layer, i) => {
        const ext = layer.mime === "image/jpeg" ? "jpg" : layer.mime.split("/")[1];
        const file = `0-${reverseTime}-${crypto.randomUUID()}.${ext}`;
        const title = i === 0 ? `${label} - background` : `${label} - layer ${i}`;
        return { url: await putUpload(storage, file, layer.bytes, layer.mime, `${title}.${ext}`), background: i === 0 };
      }));
      return c.json({ layers: stored }, 200);
    } catch (error) {
      if (error instanceof SplitError) return c.json({ error: error.message }, error.status);
      throw error;
    }
  });

  // ── AI-generated elements (SVG & transparent illustration) ──────────

  const StoredElementSchema = z.object({
    name: z.string(),
    kind: z.enum(["svg", "illustration"]),
    url: z.string(),
  });

  app.get("/api/elements", async (c) => c.json(await listElements(storage, c.req.query("cursor"))));

  const generateSvgRoute = createRoute({
    method: "post",
    path: "/api/elements/svg",
    request: {
      body: {
        content: {
          "application/json": {
            schema: z.object({
              prompt: z.string().trim().min(1, "Describe the SVG element to generate.").max(1000),
            }),
          },
        },
      },
    },
    responses: {
      200: {
        description: "Sanitized SVG markup saved as a reusable element.",
        content: { "application/json": { schema: z.object({ svg: z.string(), element: StoredElementSchema }) } },
      },
      400: { description: "Invalid prompt", content: { "application/json": { schema: ErrorSchema } } },
      502: { description: "The AI model failed", content: { "application/json": { schema: ErrorSchema } } },
      503: { description: "No OpenRouter key or credits", content: { "application/json": { schema: ErrorSchema } } },
    },
  });

  app.openapi(generateSvgRoute, async (c) => {
    const { prompt } = c.req.valid("json");
    try {
      const svg = await generateSvgElement(config.openrouterApiKey, prompt);
      const element = await putElement(
        storage,
        new TextEncoder().encode(svg),
        "image/svg+xml",
        "svg",
        prompt,
        "svg",
      );
      return c.json({ svg, element }, 200);
    } catch (error) {
      if (error instanceof ElementError) return c.json({ error: error.message }, error.status);
      throw error;
    }
  });

  const generateIllustrationRoute = createRoute({
    method: "post",
    path: "/api/elements/illustration",
    request: {
      body: {
        content: {
          "application/json": {
            schema: z.object({
              prompt: z.string().trim().min(1, "Describe the illustration to generate.").max(1000),
            }),
          },
        },
      },
    },
    responses: {
      200: {
        description: "Transparent-background illustration saved as a reusable element.",
        content: { "application/json": { schema: z.object({ url: z.string(), element: StoredElementSchema }) } },
      },
      400: { description: "Invalid prompt", content: { "application/json": { schema: ErrorSchema } } },
      502: { description: "The image model failed", content: { "application/json": { schema: ErrorSchema } } },
      503: { description: "No OpenRouter key or credits", content: { "application/json": { schema: ErrorSchema } } },
    },
  });

  app.openapi(generateIllustrationRoute, async (c) => {
    const { prompt } = c.req.valid("json");
    try {
      const image = await generateTransparentIllustration(config.openrouterApiKey, prompt);
      const ext = image.mime === "image/jpeg" ? "jpg" : image.mime.split("/")[1] || "png";
      const element = await putElement(storage, image.bytes, image.mime, ext, prompt, "illustration");
      return c.json({ url: element.url, element }, 200);
    } catch (error) {
      if (error instanceof ElementError) return c.json({ error: error.message }, error.status);
      throw error;
    }
  });

  app.get("/api/uploads/:filename", async (c) => {
    const { filename } = c.req.param();
    const result = await getUpload(storage, filename);
    if (!result) return c.json({ error: "Not found" }, 404);

    return new Response(result.data as Uint8Array<ArrayBuffer>, {
      headers: {
        "Content-Type": result.contentType,
        "Cache-Control": "public, max-age=31536000",
        // Uploads include SVG, which can carry script. Opened directly, the file
        // must not run as a page on the app's origin; <img> and canvas are unaffected.
        "Content-Security-Policy": "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });

  mountCarouselRoutes(app, { db, storage, generator, stepGenerator, model: config.carouselModel, renderPage });
  mountVidoroRoutes(app, { db, storage, vidoro });

  const publisher = instagram && "graph" in instagram
    ? createPublisher({ db, graph: instagram.graph, media: instagram.media, secrets: instagram.secrets, sleep: instagram.sleep, renderSlides: exportSlides({ db, renderPage }) })
    : undefined;
  mountInstagramRoutes(app, { db, publisher, missing: instagram && "missing" in instagram ? instagram.missing : INSTAGRAM_UNSET });

  mountDiscovery(app, { title: "OpenDesign API", version: "1.0.0" });
  return Object.assign(app, { publisher });
}
