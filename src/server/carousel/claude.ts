// Claude (Anthropic API) implementation of CarouselGenerator: one request with
// the offer's photos and facts, answered with a structured plan.

import type Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import * as z from "zod/v4";
import { GenerationError, type CarouselGenerator, type GenerationInput, type Plan } from "./generator.js";

export interface ClaudeGeneratorOptions {
  /** An Anthropic SDK client (`new Anthropic({ apiKey })`); tests pass a fake. */
  client: Anthropic;
  /** Model id from config (CAROUSEL_MODEL, default claude-sonnet-5-5). */
  model: string;
}

const LANGUAGE_NAMES = { sk: "Slovak", ru: "Russian", pl: "Polish", en: "English" } as const;

// Indices and languages are checked by the pipeline (validatePlan) against the offer, so the schema only pins the shape.
const PlanSchema = z.object({
  cover: z.int().describe("Index of the cover photo"),
  pairs: z.array(z.array(z.int()).length(2)).describe("Gallery pages, each [left photo index, right photo index]"),
  cta_photo: z.int().nullable().describe("Photo for the closing call-to-action slide, or null to reuse the cover"),
  dropped: z.array(z.int()).describe("Indices of photos left out as weak, duplicate or off-topic"),
  languages: z.array(z.object({
    language: z.enum(["sk", "ru", "pl", "en"]),
    headline: z.string(),
    subline: z.string(),
    price: z.string(),
    cta_title: z.string(),
    cta_button: z.string(),
    caption: z.string(),
    hashtags: z.array(z.string()),
    alt_texts: z.array(z.string()).describe("One per slide, in the slide order given with the offer"),
  })),
});

const SYSTEM_PROMPT = `You plan Instagram carousels for a real-estate agency in Slovakia: one property, a 4:5 editorial carousel.

Slide kinds: the cover (one full-bleed photo with the headline, a meta line and the price), gallery pages (two photos side by side, each shown as a tall 1:2.5 crop, one page per pair you choose), the closing call-to-action slide (one photo on its right half), and the agency's own fixed pages, which you do not fill. The order of the slides is given with each offer.

Photos
- The photos are attached in the offer's order and numbered from 0. Refer to them only by that number.
- Pick the strongest, brightest, most representative photo as the cover: usually the main living space or the exterior, never a bathroom, a hallway or a floor plan.
- Build gallery pairs that read well side by side (two rooms that belong together, or a room and its detail). Prefer vertical compositions: every photo is cropped to a tall centre strip.
- Leave out photos that are blurry, dark, duplicates, or not of the property, and list them in "dropped". Never use a photo twice.
- Use cta_photo for an inviting shot not used elsewhere, or null to reuse the cover.

Texts, for every requested language
- Write natively in each language; do not translate word for word. Keep the agency's tone: factual, warm, no hype, no emoji in slide texts.
- Use only facts from the offer. Never invent a number: every number you write must be the price, the area, the room count or the floor exactly as given. When rooms_unit is "bedrooms", rooms counts bedrooms: call them bedrooms, and never make a flat type ("2-izbový") from it.
- headline: the property in a few words (for example the type and its best feature).
- subline: a compact meta line in CAPITAL LETTERS joined with " · ": deal type, location, area, rooms.
- price: the price with its currency, thousands separated by a space (for example "€250 000"); for rent add the period.
- cta_title: an invitation to view the property; cta_button: a short action on a button.
- caption: the Instagram caption: a hook line, the key facts, the features, and the call to action with the contact. Emoji are fine here, sparingly.
- hashtags: 5 to 12, in the language of the caption, each starting with #.
- alt_texts: one plain description per slide, in the slide order given with the offer, for screen readers: exactly one per slide, with one gallery entry per pair you chose.
- Respect the character limits given with the offer.`;

function slideText(slides: string[]) {
  const named = slides.map((slide) =>
    slide === "cover" ? "the cover" : slide === "gallery" ? "the gallery pages (one per pair)" : slide === "cta" ? "the call-to-action slide" : `the agency's fixed page "${slide}"`);
  return `Slides, in order: ${named.join(", then ")}.`;
}

function offerText({ offer, languages, photos, galleryPairs, slides, limits }: GenerationInput) {
  return [
    ...(slides ? [slideText(slides)] : []),
    `Offer: ${offer.title}`,
    JSON.stringify(offer, null, 2),
    `${photos.length} photos are attached, numbered 0 to ${photos.length - 1}.`,
    `Gallery: aim for ${galleryPairs} pair(s); fewer if the photos do not support them.`,
    `Languages: ${languages.map((language) => `${language} (${LANGUAGE_NAMES[language]})`).join(", ")}. Write one entry per language.`,
    `Character limits: ${Object.entries(limits).map(([field, limit]) => `${field} ${limit}`).join(", ")}.`,
  ].join("\n\n");
}

/** Maps an SDK error by its HTTP status; the message is shown to the user as is. */
export function generationError(error: unknown): GenerationError {
  if (error instanceof GenerationError) return error;
  const status = (error as { status?: unknown }).status;
  if (status === 401 || status === 403) return new GenerationError("The Anthropic API rejected the key. Check ANTHROPIC_API_KEY.", 503);
  if (status === 429) return new GenerationError("The Anthropic API is rate limiting this key. Try again in a minute.", 503);
  if (status === 529 || status === 503) return new GenerationError("Claude is overloaded right now. Try again in a few minutes.", 502);
  if (typeof status === "number") return new GenerationError(`The Anthropic API answered ${status}. Try again.`, 502);
  const name = (error as { name?: unknown }).name;
  if (name === "APIConnectionTimeoutError") return new GenerationError("Claude did not answer in time. Try again.", 502);
  if (name === "APIConnectionError") return new GenerationError("Could not reach the Anthropic API. Check the server's internet connection.", 502);
  return new GenerationError("Claude's answer was not a usable carousel plan. Try again.", 502);
}

export function createClaudeGenerator({ client, model }: ClaudeGeneratorOptions): CarouselGenerator {
  return {
    async generate(input) {
      const format = betaZodOutputFormat(PlanSchema);
      let response;
      try {
        response = await client.beta.messages.create({
          model,
          max_tokens: 16000,
          // Structured outputs is the header messages.parse() would add.
          betas: ["server-side-fallback-2026-07-01", "structured-outputs-2025-12-15"],
          // On a refusal, the API retries on the model's default fallback.
          fallbacks: "default",
          system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
          messages: [{
            role: "user",
            content: [
              ...input.photos.map(({ jpeg }) => ({
                type: "image" as const,
                source: { type: "base64" as const, media_type: "image/jpeg" as const, data: Buffer.from(jpeg).toString("base64") },
              })),
              { type: "text" as const, text: offerText(input) },
            ],
          }],
          output_config: { effort: "medium", format },
        });
      } catch (error) {
        throw generationError(error);
      }
      if (response.stop_reason === "refusal") throw new GenerationError("Claude declined to write this carousel. Check the offer's texts and photos.", 502);
      if (response.stop_reason === "max_tokens") throw new GenerationError("Claude's plan was cut off before it was complete. Try again.", 502);
      // After a server-side fallback the content holds the declined model's partial text, a fallback
      // block, then the fallback model's answer: the plan is the last text after the last fallback block.
      const blocks = response.content;
      const answer = blocks.slice(blocks.findLastIndex((block) => block.type === "fallback") + 1).findLast((block) => block.type === "text");
      try {
        if (answer?.type !== "text") throw new Error("no text");
        return format.parse(answer.text) as Plan;
      } catch {
        throw new GenerationError("Claude's answer was not a usable carousel plan. Try again.", 502);
      }
    },
  };
}
