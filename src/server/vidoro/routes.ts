// VIDORO CRM import: pick a VIDORO object and turn it into an offer, with its
// first 20 photos downloaded as uploads. vidoro_imports remembers which offer
// an object became, so importing it again refreshes that offer.

import { createRoute, z, type OpenAPIHono } from "@hono/zod-openapi";
import { preferredVidoroTheme } from "../../shared/carousel-theme-ids.js";
import { MAX_PHOTOS } from "../carousel/generations.js";
import { offerChanged } from "../carousel/steps.js";
import { OfferBodySchema, OfferSchema, THEME_NOT_TEMPLATE, insertOffer, toOffer, type OfferRow } from "../carousel/routes.js";
import { isTemplateDesign, listThemes } from "../carousel/themes.js";
import type { Database } from "../db.js";
import type { Storage } from "../storage/index.js";
import { putUpload } from "../uploads.js";
import { VidoroUnavailableError, type VidoroClient, type VidoroOffer } from "./client.js";
import { photosOf, toOfferFields, toSummary } from "./mapping.js";

export interface VidoroRouteDeps {
  db: Database;
  storage: Storage;
  /** Absent when VIDORO_API_URL is not set: every route answers 503. */
  vidoro?: VidoroClient;
}

const MAX_ITEMS = 60;
const PARALLEL_DOWNLOADS = 4;
const ALL_LANGUAGES = ["sk", "ru", "pl", "en"] as const;
const NOT_CONFIGURED = "VIDORO is not configured: set VIDORO_API_URL in the server's environment.";
const EXTENSIONS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };

const ErrorSchema = z.object({ error: z.string() });
const error = (description: string) => ({ description, content: { "application/json": { schema: ErrorSchema } } });
const json = <T extends z.ZodTypeAny>(schema: T, description = "OK") => ({ description, content: { "application/json": { schema } } });

const SummarySchema = z.object({
  id: z.string().describe("The VIDORO offer id, e.g. LKV"),
  title: z.string(),
  location: z.string(),
  deal: z.enum(["sale", "rent"]),
  property_type: z.string().nullable(),
  price: z.number().nullable().describe("null when VIDORO has no price"),
  currency: z.string(),
  beds: z.number().nullable(),
  area_m2: z.number().nullable(),
  photo: z.string().nullable().describe("The first photo, on VIDORO's host"),
  photo_count: z.number(),
  imported_offer_id: z.string().nullable().describe("The offer this object was imported as, if any"),
});

const ImportBodySchema = OfferBodySchema.pick({ theme_design_id: true, languages: true }).partial();
const ImportedSchema = z.object({
  offer: OfferSchema,
  created: z.boolean(),
  photos_failed: z.number().describe("Photos that could not be downloaded and were skipped"),
});

type ImportRow = { offer_id: string; source_photos: string };

const sameList = (a: string[], b: unknown) => Array.isArray(b) && a.length === b.length && a.every((value, index) => value === b[index]);

function parseList(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function mountVidoroRoutes(app: OpenAPIHono, { db, storage, vidoro }: VidoroRouteDeps) {
  /** VIDORO ids whose import is running in this process. */
  const importing = new Set<string>();

  /** Downloads the photos as uploads, at most PARALLEL_DOWNLOADS at a time; failures are skipped, the rest keep their order. */
  async function downloadPhotos(client: VidoroClient, offer: VidoroOffer, sources: string[]) {
    const uploads: (string | null)[] = new Array(sources.length).fill(null);
    let next = 0;
    async function worker() {
      while (next < sources.length) {
        const index = next++;
        try {
          const photo = await client.fetchPhoto(sources[index]);
          const ext = EXTENSIONS[photo.contentType];
          if (!ext) throw new Error(`${sources[index]} is not a PNG, JPEG, GIF or WebP image.`);
          const reverseTime = String(Number.MAX_SAFE_INTEGER - Date.now()).padStart(16, "0");
          const name = `VIDORO ${offer.offerId} ${index + 1}.${ext}`;
          uploads[index] = await putUpload(storage, `0-${reverseTime}-${crypto.randomUUID()}.${ext}`, photo.data, photo.contentType, name);
        } catch (failure) {
          console.warn(`VIDORO ${offer.offerId}: photo ${index + 1} skipped: ${failure instanceof Error ? failure.message : failure}`);
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(PARALLEL_DOWNLOADS, sources.length) }, worker));
    const photos = uploads.filter((url): url is string => url !== null);
    return { photos, failed: sources.length - photos.length };
  }

  /** New CRM imports start in the VIDORO theme, if available. */
  async function defaultTheme() {
    const themes = await listThemes(db);
    return preferredVidoroTheme(themes)?.id;
  }

  app.openapi(createRoute({
    method: "get",
    path: "/api/vidoro/objects",
    summary: "VIDORO CRM objects to import",
    description: `Matches query against the VIDORO id, title, location and property type, case-insensitively; at most ${MAX_ITEMS} items in VIDORO order.`,
    request: { query: z.object({ query: z.string().optional() }) },
    responses: {
      200: json(z.object({ items: z.array(SummarySchema), total: z.number().describe("All matches, beyond the items answered") })),
      502: error("VIDORO is unreachable or answered something unusable"),
      503: error("VIDORO_API_URL is not set"),
    },
  }), async (c) => {
    if (!vidoro) return c.json({ error: NOT_CONFIGURED }, 503);
    let offers: VidoroOffer[];
    try {
      offers = await vidoro.listOffers();
    } catch (failure) {
      if (failure instanceof VidoroUnavailableError) return c.json({ error: failure.message }, 502);
      throw failure;
    }
    const needle = (c.req.valid("query").query ?? "").trim().toLowerCase();
    const matches = offers.map(toSummary).filter((summary) =>
      !needle || [summary.id, summary.title, summary.location, summary.property_type ?? ""].some((field) => field.toLowerCase().includes(needle)));
    const imported = new Map((await db.query<{ vidoro_id: string; offer_id: string }>("SELECT vidoro_id, offer_id FROM vidoro_imports"))
      .map((row) => [row.vidoro_id, row.offer_id]));
    const items = matches.slice(0, MAX_ITEMS).map((summary) => ({ ...summary, imported_offer_id: imported.get(summary.id) ?? null }));
    return c.json({ items, total: matches.length }, 200);
  });

  app.openapi(createRoute({
    method: "get",
    path: "/api/vidoro/objects/{id}",
    summary: "Preview exactly one VIDORO listing before importing it",
    request: { params: z.object({ id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/) }) },
    responses: {
      200: json(SummarySchema),
      400: error("Invalid offer code"),
      404: error("VIDORO does not know the id"),
      502: error("VIDORO is unreachable or answered something unusable"),
      503: error("VIDORO_API_URL is not set"),
    },
  }), async (c) => {
    if (!vidoro) return c.json({ error: NOT_CONFIGURED }, 503);
    const { id } = c.req.valid("param");
    let source: VidoroOffer | null;
    try {
      source = await vidoro.getOffer(id);
    } catch (failure) {
      if (failure instanceof VidoroUnavailableError) return c.json({ error: failure.message }, 502);
      throw failure;
    }
    if (!source || source.offerId !== id) return c.json({ error: "VIDORO has no matching object." }, 404);
    const imported = await db.get<{ offer_id: string }>("SELECT offer_id FROM vidoro_imports WHERE vidoro_id = ?", [id]);
    return c.json({ ...toSummary(source), imported_offer_id: imported?.offer_id ?? null }, 200);
  });

  app.openapi(createRoute({
    method: "post",
    path: "/api/vidoro/objects/{id}/import",
    summary: "Import a VIDORO object as an offer, or refresh the offer it was imported as",
    description: `A new offer gets the object's fields, its first ${MAX_PHOTOS} photos as uploads, the theme given (default: VIDORO Night, then Estate, ` +
      "then the newest) and the languages given (default: all four). Importing again updates only the fields VIDORO knows; the photos are " +
      "downloaded again only when VIDORO's list changed or the last download was incomplete, and the theme and languages change only when given.",
    request: {
      params: z.object({ id: z.string() }),
      body: { content: { "application/json": { schema: ImportBodySchema } } },
    },
    responses: {
      200: json(ImportedSchema, "The existing offer, refreshed"),
      201: json(ImportedSchema, "A new offer"),
      400: error("Invalid theme or languages, or no theme exists"),
      404: error("VIDORO does not know the id"),
      409: error("This object is already being imported"),
      410: error("The imported offer was deleted while the import ran"),
      502: error("VIDORO is unreachable or answered something unusable"),
      503: error("VIDORO_API_URL is not set"),
    },
  }), async (c) => {
    if (!vidoro) return c.json({ error: NOT_CONFIGURED }, 503);
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    if (body.theme_design_id !== undefined && !await isTemplateDesign(db, body.theme_design_id)) return c.json({ error: THEME_NOT_TEMPLATE }, 400);

    let source: VidoroOffer | null;
    try {
      source = await vidoro.getOffer(id);
    } catch (failure) {
      if (failure instanceof VidoroUnavailableError) return c.json({ error: failure.message }, 502);
      throw failure;
    }
    if (!source) return c.json({ error: `VIDORO has no object ${id}.` }, 404);

    const vidoroId = source.offerId;
    if (importing.has(vidoroId)) return c.json({ error: `${vidoroId} is already being imported. Wait for it to finish.` }, 409);
    importing.add(vidoroId);
    try {
      const fields = toOfferFields(source);
      const sources = photosOf(source).slice(0, MAX_PHOTOS);
      const existing = await db.get<ImportRow>(
        "SELECT i.offer_id, i.source_photos FROM vidoro_imports i JOIN offers o ON o.id = i.offer_id WHERE i.vidoro_id = ?", [vidoroId]);

      if (existing) {
        const unchanged = sameList(sources, parseList(existing.source_photos));
        const downloaded = unchanged ? null : await downloadPhotos(vidoro, source, sources);
        // Not one photo came down although VIDORO has some: keep the offer's photos rather than empty them.
        const photos = downloaded && (downloaded.photos.length > 0 || sources.length === 0) ? downloaded.photos : null;
        const before = await db.get<OfferRow>("SELECT * FROM offers WHERE id = ?", [existing.offer_id]);
        const row = await db.get<OfferRow>(
          `UPDATE offers SET kind = ?, title = ?, location = ?, price = ?, currency = ?, area_m2 = ?, rooms = ?, rooms_unit = ?, features = ?, description = ?,
           photos = COALESCE(?, photos), languages = COALESCE(?, languages), theme_design_id = COALESCE(?, theme_design_id), updated_at = datetime('now')
           WHERE id = ? RETURNING *`,
          [fields.kind, fields.title, fields.location, fields.price, fields.currency, fields.area_m2, fields.rooms, fields.rooms_unit, JSON.stringify(fields.features),
            fields.description, photos ? JSON.stringify(photos) : null, body.languages ? JSON.stringify(body.languages) : null,
            body.theme_design_id ?? null, existing.offer_id],
        );
        // Deleted while the photos downloaded: nothing left to refresh.
        if (!row || !before) return c.json({ error: "The imported offer was deleted during the import. Import it again." }, 410);
        await offerChanged(db, toOffer(before), toOffer(row));
        // Only a complete download is remembered, so the next import retries an incomplete one.
        if (downloaded?.failed === 0) {
          await db.run("UPDATE vidoro_imports SET source_photos = ?, imported_at = datetime('now') WHERE vidoro_id = ?", [JSON.stringify(sources), vidoroId]);
        }
        return c.json({ offer: toOffer(row), created: false, photos_failed: downloaded?.failed ?? 0 }, 200);
      }

      const theme = body.theme_design_id ?? await defaultTheme();
      if (!theme) return c.json({ error: "theme_design_id: there is no theme yet; create a template design with a cover page first." }, 400);
      const downloaded = await downloadPhotos(vidoro, source, sources);
      const offer = await insertOffer(db, {
        ...fields,
        cta: "",
        contact: "",
        photos: downloaded.photos,
        languages: body.languages ?? [...ALL_LANGUAGES],
        theme_design_id: theme,
        brand_kit_id: null,
      });
      await db.run(
        `INSERT INTO vidoro_imports (vidoro_id, offer_id, source_photos) VALUES (?, ?, ?)
         ON CONFLICT (vidoro_id) DO UPDATE SET offer_id = excluded.offer_id, source_photos = excluded.source_photos, imported_at = datetime('now')`,
        [vidoroId, offer.id, JSON.stringify(downloaded.failed === 0 ? sources : [])],
      );
      return c.json({ offer, created: true, photos_failed: downloaded.failed }, 201);
    } finally {
      importing.delete(vidoroId);
    }
  });
}
