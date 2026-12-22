// Routes of the approval flow: read the steps, edit a step's result, generate
// it (Claude, or the slide build) and approve it. See steps.ts.

import { createRoute, z, type OpenAPIHono } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { Database } from "../db.js";
import type { Storage } from "../storage/index.js";
import { getUpload } from "../uploads.js";
import {
  CAPTION_FIELDS, REWRITABLE_TEXTS, SLIDE_FIELDS, type CaptionField, type Language, type CaptionTexts, type RewritableText, type SlideTexts, type StepGenerator,
} from "./generator.js";
import { MAX_PHOTOS, loadTheme, type Offer } from "./generations.js";
import { toOffer, type OfferRow } from "./routes.js";
import { buildSlides, captionWarnings, slideTextWarnings, startStepRun, type RunOptions } from "./step-runs.js";
import { requireScene } from "./scenes.js";
import {
  CaptionTextsSchema, PhotoPrefsSchema, PhotosDataSchema, STEPS, SlideTextsSchema, StepError, approveStep, checkPhotoPlan, editStep, isPerLanguage,
  guardOpen, readSteps, rowsOf, stepData, type PhotosData, type SlidesData, type Step, type StepRow,
} from "./steps.js";

export interface StepRouteDeps {
  db: Database;
  storage: Storage;
  /** Absent when ANTHROPIC_API_KEY is not set: generating photos, texts or a caption answers 503. */
  generator?: StepGenerator;
  model?: string;
}

const LANGUAGES = ["sk", "ru", "pl", "en"] as const;
const ErrorSchema = z.object({ error: z.string() });
const error = (description: string) => ({ description, content: { "application/json": { schema: ErrorSchema } } });
const json = <T extends z.ZodTypeAny>(schema: T, description = "OK") => ({ description, content: { "application/json": { schema } } });

const StepParam = z.object({ id: z.string(), step: z.enum(STEPS) });
const LanguageQuery = z.object({ language: z.enum(LANGUAGES).optional().describe("Required for the per-language steps: texts, slides, caption") });

const StepViewSchema = z.object({
  step: z.enum(STEPS),
  language: z.enum(LANGUAGES).nullable(),
  status: z.enum(["empty", "generating", "ready", "approved", "stale", "failed"]),
  data: z.any().describe("photos: the photo plan; texts: slide texts; slides: {carousel_id, design_id, slides}; caption: {caption, hashtags, alt_texts}"),
  warnings: z.array(z.any()),
  error: z.string().nullable(),
  model: z.string().nullable(),
  updated_at: z.string(),
  approved_at: z.string().nullable(),
  blocked_by: z.object({ step: z.enum(STEPS), language: z.enum(LANGUAGES).nullable() }).nullable()
    .describe("The earlier step to approve before this one opens"),
});

const stepErrors = {
  400: error("Invalid change or result, named in the error"),
  404: error("Not found"),
  409: error("An earlier step is not approved, the step is generating, or it has nothing to approve"),
  502: error("The generation failed"),
  503: error("ANTHROPIC_API_KEY is not set"),
};

const GenerateBody = z.object({
  prefs: PhotoPrefsSchema.optional().describe("photos: a pinned cover and photos to leave out"),
  field: z.enum([...REWRITABLE_TEXTS, ...CAPTION_FIELDS]).optional().describe("texts or caption: rewrite only this field"),
}).default({});

export function mountStepRoutes(app: OpenAPIHono, { db, storage, generator, model }: StepRouteDeps) {
  const readOffer = async (id: string) => {
    const row = await db.get<OfferRow>("SELECT * FROM offers WHERE id = ?", [id]);
    return row && toOffer(row);
  };

  /** The offer and the language a step route addresses, or the error to answer. */
  async function target(c: Context, id: string, step: Step, language: string | undefined) {
    const offer = await readOffer(id);
    if (!offer) throw new StepError("Not found", 404);
    if (isPerLanguage(step)) {
      if (!language) throw new StepError(`language: the ${step} step is per language; add ?language=sk|ru|pl|en.`, 400);
      if (!offer.languages.includes(language as Offer["languages"][number])) {
        throw new StepError(`The offer has no ${language} carousel. Add the language on the design step.`, 404);
      }
      return { offer, language };
    }
    if (language) throw new StepError(`language: the ${step} step is shared by every language; leave language out.`, 400);
    void c;
    return { offer, language: "" };
  }

  const fail = (c: Context, e: unknown) => {
    if (e instanceof StepError) return c.json({ error: e.message }, e.status);
    throw e;
  };

  /** What approving a step checks, beyond it being open and having a result. */
  const checks: Record<Step, (offer: Offer, row: StepRow) => Promise<void> | void> = {
    async object(offer) {
      if (!offer.title.trim()) throw new StepError("title: the object needs a title.", 400);
      if (offer.photos.length === 0) throw new StepError("photos: add at least one photo.", 400);
      if (offer.photos.length > MAX_PHOTOS) throw new StepError(`photos: at most ${MAX_PHOTOS} photos; remove ${offer.photos.length - MAX_PHOTOS}.`, 400);
      for (const url of offer.photos) {
        if (!await getUpload(storage, url.slice("/api/uploads/".length))) throw new StepError(`photos: ${url} is no longer uploaded; replace it.`, 400);
      }
    },
    photos(offer, row) {
      const plan = stepData<PhotosData>(row);
      if (!plan) throw new StepError("There is no photo plan to approve yet.", 409);
      checkPhotoPlan(plan, offer.photos.length, plan.prefs);
    },
    async design(offer) {
      if (offer.languages.length === 0) throw new StepError("languages: choose at least one language.", 400);
      const theme = await loadTheme(db, offer.theme_design_id);
      if (!theme) throw new StepError("theme_design_id: the theme must be a template design with a cover page.", 400);
      await requireScene(db, storage, offer, theme);
      if (offer.brand_kit_id && !await db.get("SELECT id FROM brand_kits WHERE id = ?", [offer.brand_kit_id])) {
        throw new StepError("brand_kit_id: the brand kit no longer exists; choose another.", 400);
      }
    },
    texts(_offer, row) {
      const texts = stepData<SlideTexts>(row);
      for (const field of SLIDE_FIELDS) if (!texts?.[field]?.trim()) throw new StepError(`${field}: the text is empty.`, 400);
    },
    async slides(_offer, row) {
      const built = stepData<SlidesData>(row);
      if (!built || !await db.get("SELECT id FROM carousels WHERE id = ?", [built.carousel_id])) {
        throw new StepError("The slides are gone; build them again.", 409);
      }
    },
    caption(_offer, row) {
      if (!stepData<CaptionTexts>(row)?.caption.trim()) throw new StepError("caption: the caption is empty.", 400);
    },
  };

  app.openapi(createRoute({
    method: "get",
    path: "/api/offers/{id}/steps",
    summary: "The offer's approval flow: every step and its state",
    description: "In flow order: object, photos, design, then texts, slides and caption per language. A step opens when every earlier " +
      "step (of the same language) is approved; blocked_by names the one to approve first.",
    request: { params: z.object({ id: z.string() }) },
    responses: { 200: json(z.object({ steps: z.array(StepViewSchema) })), 404: error("Not found") },
  }), async (c) => {
    const offer = await readOffer(c.req.valid("param").id);
    if (!offer) return c.json({ error: "Not found" }, 404);
    return c.json({ steps: await readSteps(db, offer) }, 200);
  });

  app.openapi(createRoute({
    method: "put",
    path: "/api/offers/{id}/steps/{step}",
    summary: "Edit a step's result by hand",
    description: "photos: the whole plan; texts and caption: the fields to change. The step becomes ready again and later steps stale. " +
      "object and design are edited through PUT /api/offers/{id}; slides in the editor (GET /api/designs/{design_id}).",
    request: {
      params: StepParam,
      query: LanguageQuery,
      body: { content: { "application/json": { schema: z.record(z.string(), z.unknown()) } } },
    },
    responses: { 200: json(StepViewSchema), ...stepErrors },
  }), async (c) => {
    const { id, step } = c.req.valid("param");
    const body = c.req.valid("json");
    try {
      const { offer, language } = await target(c, id, step, c.req.valid("query").language);
      // Busy or blocked steps answer that before the body is checked.
      const current = await db.atomic((tx) => guardOpen(rowsOf(tx, offer), step, language));
      const parsed = (schema: z.ZodTypeAny, value: unknown) => {
        const result = schema.safeParse(value);
        if (!result.success) {
          const issue = result.error.issues[0];
          throw new StepError(`${issue.path.join(".") || step}: ${issue.message}`, 400);
        }
        return result.data;
      };
      if (step === "photos") {
        const plan = parsed(PhotosDataSchema, body) as PhotosData;
        checkPhotoPlan(plan, offer.photos.length, plan.prefs);
        const warnings = plan.dropped.length ? [{ code: "photos_dropped", count: plan.dropped.length }] : [];
        return c.json(await editStep(db, offer, step, language, plan, warnings), 200);
      }
      if (step === "texts") {
        const texts = parsed(SlideTextsSchema, { ...stepData<SlideTexts>(current), ...body }) as SlideTexts;
        return c.json(await editStep(db, offer, step, language, texts, slideTextWarnings(offer, texts, language as Language)), 200);
      }
      if (step === "caption") {
        const texts = parsed(CaptionTextsSchema, { ...stepData<CaptionTexts>(current), ...body }) as CaptionTexts;
        const rows = await db.atomic((tx) => rowsOf(tx, offer));
        const slides = stepData<SlidesData>(rows.find((row) => row.step === "slides" && row.language === language));
        return c.json(await editStep(db, offer, step, language, texts, captionWarnings(offer, texts, slides?.slides.length ?? null, language as Language)), 200);
      }
      throw new StepError(step === "slides"
        ? "The slides are edited in the editor; open the carousel's design."
        : `The ${step} step is edited through PUT /api/offers/{id}.`, 400);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.openapi(createRoute({
    method: "post",
    path: "/api/offers/{id}/steps/{step}/generate",
    summary: "Generate a step's result",
    description: "photos, texts, caption: Claude writes it in the background (202); poll GET /api/offers/{id}/steps until the step is no " +
      "longer generating. With field, only that text is rewritten. slides: the carousel is built from the approved steps right away (200); " +
      "a rebuild replaces its pages, edits made in the editor included.",
    request: {
      params: StepParam,
      query: LanguageQuery,
      body: { content: { "application/json": { schema: GenerateBody } }, required: false },
    },
    responses: {
      200: json(StepViewSchema, "Built (slides)"),
      202: json(z.object({ generation_id: z.string(), step: StepViewSchema }), "Started"),
      ...stepErrors,
    },
  }), async (c) => {
    const { id, step } = c.req.valid("param");
    let body: z.infer<typeof GenerateBody>;
    try {
      const raw = await c.req.text();
      body = raw.trim() ? GenerateBody.parse(JSON.parse(raw)) : {};
    } catch {
      return c.json({ error: "The body must be JSON: {prefs?, field?}." }, 400);
    }
    try {
      const { offer, language } = await target(c, id, step, c.req.valid("query").language);
      if (step === "slides") return c.json(await buildSlides({ db, storage }, offer, language), 200);
      if (step === "object" || step === "design") throw new StepError(`The ${step} step is filled in by hand, not generated.`, 400);
      if (!generator) throw new StepError("Generation needs ANTHROPIC_API_KEY in the server's environment.", 503);
      const field = body.field;
      let options: RunOptions;
      if (step === "photos") options = { step, prefs: body.prefs };
      else if (step === "texts") {
        if (field && !(REWRITABLE_TEXTS as readonly string[]).includes(field)) throw new StepError(`field: ${field} is not a slide text.`, 400);
        options = { step, field: field as RewritableText | undefined };
      } else {
        if (field && !(CAPTION_FIELDS as readonly string[]).includes(field)) throw new StepError(`field: ${field} is not part of the caption.`, 400);
        options = { step, field: field as CaptionField | undefined };
      }
      const started = await startStepRun({ db, storage, generator, model }, offer, language, options);
      return c.json({ generation_id: started.generation_id, step: started.view }, 202);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.openapi(createRoute({
    method: "post",
    path: "/api/offers/{id}/steps/{step}/approve",
    summary: "Approve a step",
    description: "Opens the next step. A stale step can be approved as it is. Approving a language's caption approves its carousel " +
      "(it can then be exported and published).",
    request: { params: StepParam, query: LanguageQuery },
    responses: { 200: json(StepViewSchema), ...stepErrors },
  }), async (c) => {
    const { id, step } = c.req.valid("param");
    try {
      const { offer, language } = await target(c, id, step, c.req.valid("query").language);
      return c.json(await approveStep(db, offer, step, language, (row) => checks[step](offer, row)), 200);
    } catch (e) {
      return fail(c, e);
    }
  });
}
