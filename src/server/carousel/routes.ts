// Carousel pipeline routes: offers, themes, generations, carousels.

import { createRoute, z, type OpenAPIHono } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { Database } from "../db.js";
import { RendererUnavailableError } from "../render/index.js";
import type { RenderPage } from "../render-design.js";
import type { Storage } from "../storage/index.js";
import { getUpload } from "../uploads.js";
import { contentDisposition, exportCarousel, exportOffer, ExportError } from "./export.js";
import { EXTRA_TEXTS, type CarouselGenerator, type Language } from "./generator.js";
import { themeFields, MAX_PHOTOS, loadTheme, startGeneration, type GenerationRow, type Offer } from "./generations.js";
import { isTemplateDesign, listThemes } from "./themes.js";
import type { StepGenerator } from "./generator.js";
import type { ImageEditor } from "./image-editor.js";
import { mountSceneRoutes } from "./scene-routes.js";
import { partsOf } from "./scenes.js";
import { mountStepRoutes } from "./step-routes.js";
import { offerChanged } from "./steps.js";

export interface CarouselRouteDeps {
  db: Database;
  storage: Storage;
  /** Absent when ANTHROPIC_API_KEY is not set: generating answers 503. */
  generator?: CarouselGenerator;
  /** Writes one step at a time; absent when ANTHROPIC_API_KEY is not set. */
  stepGenerator?: StepGenerator;
  /** Paints the skies and mattes of the scenes; absent when OPENROUTER_API_KEY is not set. */
  imageEditor?: ImageEditor;
  model?: string;
  renderPage: RenderPage;
}

const LANGUAGES = ["sk", "ru", "pl", "en"] as const;
const UPLOAD_URL = /^\/api\/uploads\/[A-Za-z0-9._-]+$/;

const ErrorSchema = z.object({ error: z.string() });
const error = (description: string) => ({ description, content: { "application/json": { schema: ErrorSchema } } });
const json = <T extends z.ZodTypeAny>(schema: T, description = "OK") => ({ description, content: { "application/json": { schema } } });
const IdParam = z.object({ id: z.string() });
const zip = { description: "ZIP", content: { "application/zip": { schema: z.string().openapi({ format: "binary" }) } } };
const exportErrors = {
  404: error("Not found"),
  409: error("Nothing approved to export"),
  422: error("A slide cannot be rendered or stays over Instagram's 8 MB"),
  502: error("The render failed"),
  503: error("Renderer unavailable"),
};

export const OfferBodySchema = z.object({
  kind: z.enum(["sale", "rent"]),
  title: z.string().trim().min(1).max(200),
  location: z.string().max(200).default(""),
  price: z.number().nonnegative().nullable().default(null),
  currency: z.string().regex(/^[A-Z]{3}$/).default("EUR"),
  area_m2: z.number().positive().nullable().default(null),
  rooms: z.number().int().nonnegative().nullable().default(null),
  rooms_unit: z.enum(["rooms", "bedrooms"]).default("rooms").describe("What rooms counts; VIDORO gives bedrooms"),
  floor: z.string().max(40).nullable().default(null),
  features: z.array(z.string().max(120)).max(40).default([]),
  description: z.string().max(5000).default(""),
  cta: z.string().max(200).default(""),
  contact: z.string().max(200).default(""),
  photos: z.array(z.string().regex(UPLOAD_URL, "photos must be /api/uploads/<file> URLs")).max(100).default([])
    .describe(`Uploaded photos (POST /api/uploads) in the order to offer them; at most ${MAX_PHOTOS} can be generated from`),
  languages: z.array(z.enum(LANGUAGES)).min(1, "languages needs at least one of sk, ru, pl, en")
    .refine((list) => new Set(list).size === list.length, "languages must not repeat")
    .describe("One carousel per language is generated"),
  theme_design_id: z.string().min(1).describe("A template design with a cover page (GET /api/themes)"),
  brand_kit_id: z.string().nullable().default(null).describe("Its first logo fills the theme's logo slots; none removes them"),
  format: z.enum(["4:5", "3:4"]).default("4:5").describe("Slide format: 4:5 is 1080×1350, 3:4 is 1080×1440"),
  seamless: z.boolean().default(false).describe("One wide photo runs across consecutive slides"),
  notes: z.string().max(1000).default("").describe("Directions for Claude when it writes the texts"),
});

export const OfferSchema = OfferBodySchema.extend({ id: z.string(), created_at: z.string(), updated_at: z.string() });

const GenerationSchema = z.object({
  id: z.string(),
  offer_id: z.string(),
  status: z.enum(["queued", "running", "done", "failed"]),
  error: z.string().nullable(),
  model: z.string().nullable(),
  created_at: z.string(),
  finished_at: z.string().nullable(),
  carousel_ids: z.array(z.string()),
});

const WarningSchema = z.object({ code: z.string() }).passthrough();

const CarouselSchema = z.object({
  id: z.string(),
  offer_id: z.string(),
  generation_id: z.string(),
  language: z.enum(LANGUAGES),
  design_id: z.string().describe("The carousel's pages; open and edit it like any design"),
  caption: z.string(),
  hashtags: z.array(z.string()),
  alt_texts: z.array(z.string()).describe("One per slide, in slide order"),
  warnings: z.array(WarningSchema).describe("Quality gates: number_not_in_offer, text_too_long, outside_safe_zone, photos_dropped, alt_texts_mismatch"),
  status: z.enum(["draft", "approved"]),
  approved_at: z.string().nullable(),
  created_at: z.string(),
});

const ThemeSchema = z.object({
  id: z.string(),
  name: z.string(),
  width: z.number(),
  height: z.number(),
  roles: z.array(z.enum(["cover", "gallery", "cta"])),
  requirements: z.array(z.string()).describe("What the theme asks of the offer, in words"),
  scene: z.boolean().describe("Needs a generated scene: POST /api/offers/{id}/scene"),
  extra_texts: z.array(z.enum(EXTRA_TEXTS)).describe("Optional slide texts it shows: highlights (up to three features, one per line), place (the location as the language writes it), region (about the place)"),
});

export type OfferRow = Omit<Offer, "features" | "photos" | "languages" | "seamless"> & {
  features: string; photos: string; languages: string; seamless: number; created_at: string; updated_at: string;
};
type CarouselRow = Omit<z.infer<typeof CarouselSchema>, "hashtags" | "alt_texts" | "warnings"> & { hashtags: string; alt_texts: string; warnings: string };

const list = <T>(raw: string): T[] => {
  try {
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
};

export const toOffer = (row: OfferRow): Offer & { created_at: string; updated_at: string } => ({
  ...row, features: list<string>(row.features), photos: list<string>(row.photos), languages: list<Language>(row.languages), seamless: row.seamless === 1,
});
const toCarousel = (row: CarouselRow) => ({
  ...row, hashtags: list<string>(row.hashtags), alt_texts: list<string>(row.alt_texts), warnings: list<z.infer<typeof WarningSchema>>(row.warnings),
});

export const THEME_NOT_TEMPLATE = "theme_design_id: the theme must be a template design (GET /api/themes).";

export async function insertOffer(db: Database, input: z.input<typeof OfferBodySchema>) {
  const body = OfferBodySchema.parse(input);
  const row = await db.get<OfferRow>(
    `INSERT INTO offers (kind, title, location, price, currency, area_m2, rooms, rooms_unit, floor, features, description, cta, contact, photos, languages,
       theme_design_id, brand_kit_id, format, seamless, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    [body.kind, body.title, body.location, body.price, body.currency, body.area_m2, body.rooms, body.rooms_unit, body.floor, JSON.stringify(body.features),
      body.description, body.cta, body.contact, JSON.stringify(body.photos), JSON.stringify(body.languages), body.theme_design_id, body.brand_kit_id,
      body.format, body.seamless, body.notes],
  );
  return toOffer(row!);
}

export function mountCarouselRoutes(app: OpenAPIHono, { db, storage, generator, stepGenerator, imageEditor, model, renderPage }: CarouselRouteDeps) {
  const { query, get, run } = db;
  mountStepRoutes(app, { db, storage, generator: stepGenerator, model });
  mountSceneRoutes(app, { db, storage, editor: imageEditor });

  const readOffer = async (id: string) => {
    const row = await get<OfferRow>("SELECT * FROM offers WHERE id = ?", [id]);
    return row && toOffer(row);
  };
  const withCarouselIds = async (generation: GenerationRow) => ({
    ...generation,
    carousel_ids: (await query<{ id: string }>("SELECT id FROM carousels WHERE generation_id = ? ORDER BY rowid", [generation.id])).map((row) => row.id),
  });
  const carouselsOf = async (offerId: string) => (await query<CarouselRow>(
    `SELECT c.* FROM carousels c JOIN generations g ON g.id = c.generation_id
     WHERE c.offer_id = ? ORDER BY g.rowid DESC, c.rowid`, [offerId])).map(toCarousel);

  /** The references a body names that zod cannot check; the message names the field. */
  async function invalidReference(body: { photos?: string[]; theme_design_id?: string; brand_kit_id?: string | null }) {
    for (const url of body.photos ?? []) {
      if (!await getUpload(storage, url.slice("/api/uploads/".length))) return `photos: ${url} is not an uploaded file.`;
    }
    if (body.theme_design_id !== undefined && !await isTemplateDesign(db, body.theme_design_id)) return THEME_NOT_TEMPLATE;
    if (body.brand_kit_id && !await get("SELECT id FROM brand_kits WHERE id = ?", [body.brand_kit_id])) {
      return "brand_kit_id: no brand kit with this id.";
    }
    return null;
  }

  // ── Themes ──────────────────────────────────────────────────────────

  app.openapi(createRoute({
    method: "get",
    path: "/api/themes",
    summary: "Carousel themes",
    description: "Template designs with a page titled cover (and optionally gallery and cta) that the pipeline can fill.",
    responses: { 200: json(z.array(ThemeSchema)) },
  }), async (c) => c.json(await listThemes(db), 200));

  // ── Offers ──────────────────────────────────────────────────────────

  app.openapi(createRoute({
    method: "post",
    path: "/api/offers",
    summary: "Create an offer",
    request: { body: { content: { "application/json": { schema: OfferBodySchema } } } },
    responses: { 201: json(OfferSchema, "Created"), 400: error("Invalid field, named in the error") },
  }), async (c) => {
    const body = c.req.valid("json");
    const invalid = await invalidReference(body);
    if (invalid) return c.json({ error: invalid }, 400);
    return c.json(await insertOffer(db, body), 201);
  });

  app.openapi(createRoute({
    method: "get",
    path: "/api/offers",
    summary: "List offers, newest first",
    responses: { 200: json(z.array(OfferSchema)) },
  }), async (c) => c.json((await query<OfferRow>("SELECT * FROM offers ORDER BY created_at DESC, rowid DESC")).map(toOffer), 200));

  app.openapi(createRoute({
    method: "get",
    path: "/api/offers/{id}",
    summary: "An offer with its latest generation and its carousels (newest generation first)",
    request: { params: IdParam },
    responses: {
      200: json(OfferSchema.extend({ generation: GenerationSchema.nullable(), carousels: z.array(CarouselSchema) })),
      404: error("Not found"),
    },
  }), async (c) => {
    const { id } = c.req.valid("param");
    const offer = await readOffer(id);
    if (!offer) return c.json({ error: "Not found" }, 404);
    const latest = await get<GenerationRow>(
      "SELECT id, offer_id, status, error, model, created_at, finished_at FROM generations WHERE offer_id = ? ORDER BY rowid DESC LIMIT 1", [id]);
    return c.json({ ...offer, generation: latest ? await withCarouselIds(latest) : null, carousels: await carouselsOf(id) }, 200);
  });

  app.openapi(createRoute({
    method: "put",
    path: "/api/offers/{id}",
    summary: "Change an offer; fields left out stay as they are",
    request: { params: IdParam, body: { content: { "application/json": { schema: OfferBodySchema.partial() } } } },
    responses: { 200: json(OfferSchema), 400: error("Invalid field, named in the error"), 404: error("Not found") },
  }), async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const existing = await readOffer(id);
    if (!existing) return c.json({ error: "Not found" }, 404);
    const invalid = await invalidReference(body);
    if (invalid) return c.json({ error: invalid }, 400);
    const next = { ...existing, ...Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined)) };
    const row = await get<OfferRow>(
      `UPDATE offers SET kind = ?, title = ?, location = ?, price = ?, currency = ?, area_m2 = ?, rooms = ?, rooms_unit = ?, floor = ?, features = ?, description = ?,
       cta = ?, contact = ?, photos = ?, languages = ?, theme_design_id = ?, brand_kit_id = ?, format = ?, seamless = ?, notes = ?,
       updated_at = datetime('now') WHERE id = ? RETURNING *`,
      [next.kind, next.title, next.location, next.price, next.currency, next.area_m2, next.rooms, next.rooms_unit, next.floor, JSON.stringify(next.features),
        next.description, next.cta, next.contact, JSON.stringify(next.photos), JSON.stringify(next.languages), next.theme_design_id, next.brand_kit_id,
        next.format, next.seamless, next.notes, id],
    );
    const updated = toOffer(row!);
    await offerChanged(db, existing, updated);
    return c.json(updated, 200);
  });

  app.openapi(createRoute({
    method: "delete",
    path: "/api/offers/{id}",
    summary: "Delete an offer with its generations and carousels",
    description: "The carousels' designs are kept: they stay in the gallery as ordinary designs.",
    request: { params: IdParam },
    responses: { 200: json(z.object({ ok: z.boolean() })) },
  }), async (c) => {
    await run("DELETE FROM offers WHERE id = ?", [c.req.valid("param").id]);
    return c.json({ ok: true }, 200);
  });

  // ── Generations ─────────────────────────────────────────────────────

  app.openapi(createRoute({
    method: "post",
    path: "/api/offers/{id}/generate",
    summary: "Generate one carousel per language of the offer",
    description: "Starts in the background; poll GET /api/generations/{id}. Claude picks the cover, the gallery pairs and the CTA photo " +
      "and writes the texts; each carousel is a new design built from the offer's theme.",
    request: { params: IdParam },
    responses: {
      202: json(z.object({ generation: GenerationSchema }), "Started"),
      400: error(`No photos, more than ${MAX_PHOTOS}, or the theme is not usable`),
      404: error("Not found"),
      409: error("A generation is already running for this offer"),
      503: error("ANTHROPIC_API_KEY is not set"),
    },
  }), async (c) => {
    const { id } = c.req.valid("param");
    const offer = await readOffer(id);
    if (!offer) return c.json({ error: "Not found" }, 404);
    if (!generator) return c.json({ error: "Carousel generation needs ANTHROPIC_API_KEY in the server's environment." }, 503);
    if (offer.photos.length === 0) return c.json({ error: "photos: add at least one photo to the offer." }, 400);
    if (offer.photos.length > MAX_PHOTOS) return c.json({ error: `photos: at most ${MAX_PHOTOS} photos can be generated from; remove ${offer.photos.length - MAX_PHOTOS}.` }, 400);
    if (offer.languages.length === 0) return c.json({ error: "languages: choose at least one language." }, 400);
    const theme = await loadTheme(db, offer.theme_design_id);
    if (!theme) return c.json({ error: "theme_design_id: the theme must be a template design with a cover page." }, 400);
    if (partsOf(themeFields(theme.pages)).length) return c.json({ error: "theme_design_id: this theme needs a scene, which is made and approved step by step (POST /api/offers/{id}/scene)." }, 400);
    const generation = await startGeneration({ db, storage, generator, model }, offer as Offer);
    if (!generation) return c.json({ error: "A generation is already running for this offer. Wait for it to finish." }, 409);
    return c.json({ generation: { ...generation, carousel_ids: [] } }, 202);
  });

  app.openapi(createRoute({
    method: "get",
    path: "/api/generations/{id}",
    summary: "A generation's status; carousel_ids once done",
    request: { params: IdParam },
    responses: { 200: json(GenerationSchema), 404: error("Not found") },
  }), async (c) => {
    const generation = await get<GenerationRow>(
      "SELECT id, offer_id, status, error, model, created_at, finished_at FROM generations WHERE id = ?", [c.req.valid("param").id]);
    if (!generation) return c.json({ error: "Not found" }, 404);
    return c.json(await withCarouselIds(generation), 200);
  });

  // ── Carousels ───────────────────────────────────────────────────────

  app.openapi(createRoute({
    method: "get",
    path: "/api/offers/{id}/carousels",
    summary: "An offer's carousels, newest generation first",
    request: { params: IdParam },
    responses: { 200: json(z.array(CarouselSchema)), 404: error("Not found") },
  }), async (c) => {
    const { id } = c.req.valid("param");
    if (!await get("SELECT id FROM offers WHERE id = ?", [id])) return c.json({ error: "Not found" }, 404);
    return c.json(await carouselsOf(id), 200);
  });

  app.openapi(createRoute({
    method: "put",
    path: "/api/carousels/{id}",
    summary: "Edit a carousel's caption and hashtags, or approve it",
    description: "status approved stamps approved_at; back to draft clears it. The slides themselves are edited through the carousel's design.",
    request: {
      params: IdParam,
      body: { content: { "application/json": { schema: z.object({
        caption: z.string().max(2200).optional(),
        hashtags: z.array(z.string().max(100)).max(30).optional(),
        status: z.enum(["draft", "approved"]).optional(),
      }) } } },
    },
    responses: { 200: json(CarouselSchema), 404: error("Not found") },
  }), async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const row = await get<CarouselRow>(
      `UPDATE carousels SET caption = COALESCE(?, caption), hashtags = COALESCE(?, hashtags), status = COALESCE(?, status),
       approved_at = CASE WHEN ? = 'approved' AND status <> 'approved' THEN datetime('now') WHEN ? = 'draft' THEN NULL ELSE approved_at END
       WHERE id = ? RETURNING *`,
      [body.caption ?? null, body.hashtags ? JSON.stringify(body.hashtags) : null, body.status ?? null, body.status ?? null, body.status ?? null, id],
    );
    if (!row) return c.json({ error: "Not found" }, 404);
    return c.json(toCarousel(row), 200);
  });

  // ── Export ──────────────────────────────────────────────────────────

  /** The ZIP as a download, or the error as JSON: never a partial ZIP. */
  async function download(c: Context, build: () => Promise<{ filename: string; zip: Uint8Array }>) {
    try {
      const { filename, zip: bytes } = await build();
      return new Response(bytes as Uint8Array<ArrayBuffer>, {
        headers: {
          "Content-Type": "application/zip",
          "Content-Disposition": contentDisposition(filename),
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch (e) {
      if (e instanceof ExportError) return c.json({ error: e.message }, e.status);
      if (e instanceof RendererUnavailableError) return c.json({ error: e.message }, 503);
      return c.json({ error: "Не удалось отрисовать слайды. Проверьте, что фото и шрифты карусели открываются в редакторе." }, 502);
    }
  }

  app.openapi(createRoute({
    method: "get",
    path: "/api/carousels/{id}/export",
    summary: "Download an approved carousel as a ZIP",
    description: "slide-01.jpg … in page order (1080×1350 JPEG, sRGB, 4:4:4, each under 8 MB), caption.txt (caption, a blank line, hashtags) " +
      "and alt-texts.txt (one `NN: text` line per slide). Named <offer slug>-<language>.zip. A draft answers 409.",
    request: { params: IdParam },
    responses: { 200: zip, ...exportErrors },
  }), (c) => download(c, () => exportCarousel({ db, renderPage }, c.req.valid("param").id)));

  app.openapi(createRoute({
    method: "get",
    path: "/api/offers/{id}/export",
    summary: "Download an offer's approved carousels as one ZIP",
    description: "The newest carousel of each language, if it is approved, in a folder per language (sk/, ru/, pl/, en/) with the files " +
      "of GET /api/carousels/{id}/export. Named <offer slug>-carousels.zip. None approved answers 409.",
    request: { params: IdParam },
    responses: { 200: zip, ...exportErrors },
  }), (c) => download(c, () => exportOffer({ db, renderPage }, c.req.valid("param").id)));
}
