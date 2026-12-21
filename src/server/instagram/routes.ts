// Instagram publishing routes: publish an approved carousel now or later, list and cancel.

import { createRoute, z, type OpenAPIHono } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { Database } from "../db.js";
import { cancelPublication, listPublications, PublishError, type Publisher } from "./publisher.js";

export interface InstagramRouteDeps {
  db: Database;
  /** Absent until publishing is configured; then the routes that need it answer 503 naming `missing`. */
  publisher?: Publisher;
  missing: string[];
}

const ErrorSchema = z.object({ error: z.string() });
const error = (description: string) => ({ description, content: { "application/json": { schema: ErrorSchema } } });
const json = <T extends z.ZodTypeAny>(schema: T, description = "OK") => ({ description, content: { "application/json": { schema } } });
const IdParam = z.object({ id: z.string() });
/** Every PublishError status, so one handler maps them on any route. */
const refusals = {
  400: error("Bad request"),
  404: error("Not found"),
  409: error("Not in a state that allows it"),
  422: error("The carousel cannot be posted as is"),
};

const PublicationSchema = z.object({
  id: z.string(),
  carousel_id: z.string(),
  status: z.enum(["scheduled", "publishing", "published", "failed", "cancelled"]),
  scheduled_at: z.string(),
  container_id: z.string().nullable().describe("The CAROUSEL container in the Graph API, once made"),
  media_id: z.string().nullable(),
  permalink: z.string().nullable(),
  error: z.string().nullable(),
  started_at: z.string().nullable(),
  published_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
}).openapi("Publication");


export function notConfiguredMessage(missing: string[]) {
  return `Публикация в Instagram не настроена. Задайте в .env и перезапустите сервер: ${missing.join("; ")}.`;
}

export function mountInstagramRoutes(app: OpenAPIHono, { db, publisher, missing }: InstagramRouteDeps) {
  const unavailable = (c: Context) => c.json({ error: notConfiguredMessage(missing) }, 503);
  const refused = (c: Context, e: unknown) => {
    if (e instanceof PublishError) return c.json({ error: e.message }, e.status);
    throw e;
  };

  app.openapi(createRoute({
    method: "get",
    path: "/api/instagram/status",
    summary: "Whether Instagram publishing is configured, and what is missing",
    responses: { 200: json(z.object({ configured: z.boolean(), missing: z.array(z.string()) })) },
  }), (c) => c.json({ configured: Boolean(publisher), missing: publisher ? [] : missing }, 200));

  app.openapi(createRoute({
    method: "post",
    path: "/api/carousels/{id}/publish",
    summary: "Publish an approved carousel to Instagram now, or at `at`",
    description: "Without `at` the publication starts at once (202, status scheduled → publishing). With `at` the in-process scheduler " +
      "publishes it within a minute of that time; the server must be running then. Only an approved carousel (slides and caption " +
      "approved) with 2–20 slides, a caption with hashtags up to 2200 characters and at most 30 hashtags.",
    request: {
      params: IdParam,
      body: { required: false, content: { "application/json": { schema: z.object({
        at: z.string().datetime({ offset: true }).optional().describe("ISO 8601 time to publish at; left out: now"),
      }) } } },
    },
    responses: {
      202: json(PublicationSchema, "Queued"),
      400: error("The time has passed"),
      404: error("Not found"),
      409: error("Not approved, already scheduled or published"),
      422: error("Too many or too few slides, caption or hashtags over Instagram's limits"),
      503: error("Publishing is not configured"),
    },
  }), async (c) => {
    if (!publisher) return unavailable(c);
    const { id } = c.req.valid("param");
    let at: Date | undefined;
    if (c.req.header("Content-Type")?.includes("application/json")) {
      const body = c.req.valid("json") as { at?: string } | undefined;
      if (body?.at) at = new Date(body.at);
    }
    try {
      return c.json(await publisher.schedule(id, at), 202);
    } catch (e) {
      return refused(c, e);
    }
  });

  app.openapi(createRoute({
    method: "get",
    path: "/api/carousels/{id}/publications",
    summary: "A carousel's Instagram publications, newest first",
    request: { params: IdParam },
    responses: { 200: json(z.array(PublicationSchema)), ...refusals },
  }), async (c) => {
    try {
      // Readable without the Graph settings: the history stays visible.
      return c.json(await listPublications(db, c.req.valid("param").id), 200);
    } catch (e) {
      return refused(c, e);
    }
  });

  app.openapi(createRoute({
    method: "delete",
    path: "/api/publications/{id}",
    summary: "Cancel a scheduled publication",
    request: { params: IdParam },
    responses: {
      200: json(PublicationSchema, "Cancelled"),
      ...refusals,
      409: error("Already started or ended"),
    },
  }), async (c) => {
    try {
      // Cancelling needs no Graph call, so it works even when publishing is not configured.
      return c.json(await cancelPublication(db, c.req.valid("param").id), 200);
    } catch (e) {
      return refused(c, e);
    }
  });
}
