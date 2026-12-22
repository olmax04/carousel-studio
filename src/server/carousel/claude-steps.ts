// Claude (Anthropic API) implementation of StepGenerator: one request per step
// of the approval flow (photo plan, one language's slide texts, one language's
// caption), each with the Agent Skills of that step.
//
// With CAROUSEL_SKILLS set, the skills are loaded in a code-execution container
// (container.skills) at the pinned versions; without it, the same texts from
// `skills/` go into the system prompt. Answers are structured outputs; a
// paused turn (pause_turn) is continued in the same container.

import type Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import * as z from "zod/v4";
import { generationError } from "./claude.js";
import {
  GenerationError, SLIDE_FIELDS, type CaptionStepInput, type CaptionTexts, type Language, type PhotoPlan, type PhotosStepInput,
  type SlideTexts, type StepGenerator, type TextsStepInput,
} from "./generator.js";
import { STEP_SKILLS, inlineSkills, type GeneratedStep, type SkillLibrary, type SkillRefs } from "./skills.js";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface ClaudeStepOptions {
  /** An Anthropic SDK client; tests pass a fake. */
  client: Anthropic;
  /** CAROUSEL_MODEL, default claude-opus-5-5. */
  model: string;
  /** CAROUSEL_EFFORT, default high. */
  effort?: Effort;
  /** The texts of `skills/` (loadSkillLibrary). */
  library: SkillLibrary;
  /** CAROUSEL_SKILLS: the uploaded skills. Without every skill of a step, that step puts the texts in the prompt. */
  skills?: SkillRefs;
}

/** A turn that keeps pausing (long code execution) is given up after this many continuations. */
const MAX_CONTINUATIONS = 5;
const CODE_EXECUTION = { type: "code_execution_20250825", name: "code_execution" } as const;
const LANGUAGE_NAMES: Record<Language, string> = { sk: "Slovak", ru: "Russian", pl: "Polish", en: "English" };

const Index = z.int().min(0);
const PhotoPlanSchema = z.object({
  cover: Index.describe("Photo number of the cover"),
  pairs: z.array(z.array(Index).length(2)).describe("Gallery pages in order, each [left photo, right photo]"),
  cta_photo: Index.nullable().describe("Photo for the closing slide, or null to reuse the cover"),
  panorama: z.object({ photo: Index, pages: z.int().min(2).max(3) }).nullable().describe("A wide photo across 2-3 slides, only when asked; else null"),
  dropped: z.array(Index).describe("Photos left out as weak, duplicate or off-topic (not the excluded ones)"),
  notes: z.array(z.object({ photo: Index, note: z.string() })).describe("One short note for the cover, each paired photo and each dropped photo"),
});
const SlideTextsSchema = z.object(Object.fromEntries(SLIDE_FIELDS.map((field) => [field, z.string()])) as Record<(typeof SLIDE_FIELDS)[number], z.ZodString>);
const Highlights = z.array(z.string()).describe("The property's strongest features, best first; empty when the offer names none");
const Place = z.string().describe("The offer's location as the slide's language writes it");
const Region = z.string().describe("What the place is like; empty when that is not known for certain");
const CaptionSchema = z.object({
  caption: z.string(),
  hashtags: z.array(z.string()),
  alt_texts: z.array(z.string()).describe("Exactly one per slide, in slide order"),
});

const ROLE = {
  photos: "You curate the photos of a real-estate listing for an Instagram carousel (4:5 or 3:4 slides) of an agency in Slovakia.",
  texts: "You write the on-slide texts of an Instagram real-estate carousel for an agency in Slovakia.",
  caption: "You write the Instagram caption, hashtags and alt texts of a real-estate carousel for an agency in Slovakia.",
} satisfies Record<GeneratedStep, string>;

const describeSlides = (slides: string[]) => slides.map((kind, index) => {
  const what = kind === "cover" ? "cover" : kind === "gallery" ? "gallery page (two photos)" : kind === "cta" ? "closing call-to-action slide"
    : kind === "panorama" ? "panorama slice" : kind.toLowerCase() === "facts" ? "key facts of the property (area, rooms, floor, price)"
    : kind.toLowerCase() === "details" ? "two photos of the property with a short caption" : `the agency's fixed page "${kind}"`;
  return `${index + 1}. ${what}`;
}).join("\n");

const problemsText = (problems: string[] | undefined) =>
  problems?.length ? `\n\nYour previous answer had these problems; fix every one:\n${problems.map((problem) => `- ${problem}`).join("\n")}` : "";

export function createClaudeStepGenerator({ client, model, effort = "high", library, skills }: ClaudeStepOptions): StepGenerator {
  /** The system prompt and, when every skill of the step is uploaded, the container skills. */
  function setup(step: GeneratedStep, context: { language?: Language; brand?: string | null }) {
    const names = STEP_SKILLS[step];
    const refs = skills && names.every((name) => skills[name]) ? names.map((name) => skills[name]!) : null;
    const system = refs
      ? `${ROLE[step]}\n\nYour environment has these Agent Skills: ${names.join(", ")}. Before answering, read each one's SKILL.md and the reference files it points to for this request (language and brand are given in the request), and follow them. Answer only with the requested JSON.`
      : `${ROLE[step]} Follow the skills below. Answer only with the requested JSON.\n\n${inlineSkills(library, names, context)}`;
    return { system, refs };
  }

  async function ask<T extends z.ZodType>(step: GeneratedStep, schema: T, content: Anthropic.Beta.BetaContentBlockParam[],
    context: { language?: Language; brand?: string | null }): Promise<z.infer<T>> {
    const { system, refs } = setup(step, context);
    const format = betaZodOutputFormat(schema);
    const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content }];
    let containerId: string | undefined;
    for (let turn = 0; ; turn++) {
      let response: Anthropic.Beta.BetaMessage;
      try {
        response = await client.beta.messages.stream({
          model,
          max_tokens: 32000,
          betas: ["server-side-fallback-2026-07-01", "structured-outputs-2025-12-15"],
          // On a refusal, the API retries on the model's default fallback.
          fallbacks: "default",
          system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
          messages,
          ...(refs ? {
            tools: [CODE_EXECUTION],
            container: { ...(containerId ? { id: containerId } : {}), skills: refs.map((ref) => ({ type: "custom" as const, ...ref })) },
          } : {}),
          output_config: { effort, format },
        }).finalMessage();
      } catch (error) {
        throw generationError(error);
      }
      if (response.stop_reason === "pause_turn") {
        if (turn >= MAX_CONTINUATIONS) throw new GenerationError("Claude kept working without finishing an answer. Try again.", 502);
        messages.push({ role: "assistant", content: response.content as Anthropic.Beta.BetaContentBlockParam[] });
        containerId = response.container?.id ?? containerId;
        continue;
      }
      if (response.stop_reason === "refusal") throw new GenerationError("Claude declined to write this. Check the offer's texts and photos.", 502);
      if (response.stop_reason === "max_tokens") throw new GenerationError("Claude's answer was cut off before it was complete. Try again.", 502);
      // After a server-side fallback the answer is the last text after the last fallback block.
      const blocks = response.content;
      const answer = blocks.slice(blocks.findLastIndex((block) => block.type === "fallback") + 1).findLast((block) => block.type === "text");
      try {
        if (answer?.type !== "text") throw new Error("no text");
        return format.parse(answer.text) as z.infer<T>;
      } catch {
        throw new GenerationError("Claude's answer did not have the expected shape. Try again.", 502);
      }
    }
  }

  return {
    async photos(input: PhotosStepInput): Promise<PhotoPlan> {
      const { offer, photos, galleryPairs, seamless, needsSky, prefs, problems } = input;
      const content: Anthropic.Beta.BetaContentBlockParam[] = photos.flatMap(({ index, jpeg }) => [
        { type: "text" as const, text: `Photo ${index}${prefs.excluded.includes(index) ? " (excluded: do not use)" : ""}` },
        { type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data: Buffer.from(jpeg).toString("base64") } },
      ]);
      content.push({
        type: "text",
        text: [
          `Listing: ${offer.title}`,
          JSON.stringify(offer, null, 2),
          `${photos.length} photos, numbered 0 to ${photos.length - 1}.`,
          `Gallery: aim for ${galleryPairs} pair(s); fewer if the photos do not support them.`,
          prefs.cover !== null ? `The agent pinned photo ${prefs.cover} as the cover.` : "Choose the cover yourself.",
          needsSky && prefs.cover === null
            ? "The theme needs an exterior cover: the whole building, its roof not cut off by the frame, with clear sky above it. If no photo has that, take the closest one and say so in its note."
            : "",
          prefs.excluded.length ? `Excluded by the agent, never use: ${prefs.excluded.join(", ")}.` : "",
          seamless ? "A panorama across slides is wanted if one photo is wide enough; otherwise null." : "No panorama: return null.",
        ].filter(Boolean).join("\n\n") + problemsText(problems),
      });
      const plan = await ask("photos", PhotoPlanSchema, content, {});
      return { ...plan, pairs: plan.pairs.map(([left, right]) => [left, right] as [number, number]), panorama: seamless ? plan.panorama : null };
    },

    async texts(input: TextsStepInput): Promise<SlideTexts> {
      const { offer, language, plan, limits, tagline, highlights, region, place, brand, notes, current, field, problems } = input;
      const shots = plan.notes.map(({ photo, note }) => `photo ${photo}: ${note}`).join("; ");
      const text = [
        `Language: ${language} (${LANGUAGE_NAMES[language]}). Brand: ${brand ?? "none"}.`,
        `Listing: ${offer.title}`,
        JSON.stringify(offer, null, 2),
        `Photos chosen: cover photo ${plan.cover}${shots ? ` (${shots})` : ""}.`,
        `Character limits: ${Object.entries(limits).map(([name, limit]) => `${name} ${limit}`).join(", ")}.`,
        tagline
          ? "Subline: a tagline. One short phrase on what living there offers, taken only from this offer's features and description, naming what the headline does not. No deal type, price, area, room count or location: other slides show them."
          : "Subline: a meta line of facts.",
        highlights
          ? `Highlights: up to ${highlights.max} lines of at most ${highlights.length} characters, each one feature from the offer's features or description, written in ${LANGUAGE_NAMES[language]}. Choose what a buyer pays for (view, pool, terrace, parking), not fittings (tiles, glazing). Do not repeat the headline or the subline, nor the area, rooms, floor, price or location. Return an empty list when the offer names nothing suitable.`
          : "",
        place
          ? `Place: the offer's "location" as ${LANGUAGE_NAMES[language]} writes it: the established name if there is one, otherwise transcribed into Cyrillic for Russian and left as it is for the other languages. Capitalise it properly. The same places in the same order, nothing added or left out.`
          : "",
        region
          ? `Region: one or two sentences, at most ${region.length} characters, in ${LANGUAGE_NAMES[language]}, on what the place in "location" is like. Take it from the offer's description; beyond that only lasting, widely known facts about this very place that you are certain of (coast or mountains, the town it belongs to, its character). No distances, travel times, prices, statistics, superlatives, or names of businesses. Do not start with the place's name: it stands right above. Return an empty string when you are not certain which place it is or what it is like.`
          : "",
        notes.trim() ? `Directions from the agent: ${notes.trim()}` : "",
        current && field
          ? `Current texts:\n${JSON.stringify(current, null, 2)}\n\nRewrite only "${field}"; return the other fields unchanged.`
          : current ? `The current texts, to improve on:\n${JSON.stringify(current, null, 2)}` : "",
      ].filter(Boolean).join("\n\n") + problemsText(problems);
      const schema = SlideTextsSchema.extend({ ...(highlights ? { highlights: Highlights } : {}), ...(place ? { place: Place } : {}), ...(region ? { region: Region } : {}) });
      const { highlights: lines, region: about, place: name, ...texts } = await ask("texts", schema, [{ type: "text", text }], { language, brand }) as
        Record<(typeof SLIDE_FIELDS)[number], string> & { highlights?: string[]; region?: string; place?: string };
      return {
        ...texts,
        ...(lines ? { highlights: lines.map((line) => line.trim()).filter(Boolean).join("\n") } : {}),
        ...(name === undefined ? {} : { place: name.trim() }),
        ...(about === undefined ? {} : { region: about.trim() }),
      };
    },

    async caption(input: CaptionStepInput): Promise<CaptionTexts> {
      const { offer, language, texts, slides, brand, notes, limit, current, field, problems } = input;
      const text = [
        `Language: ${language} (${LANGUAGE_NAMES[language]}). Brand: ${brand ?? "none"}.`,
        `Listing: ${offer.title}`,
        JSON.stringify(offer, null, 2),
        `Texts on the slides:\n${JSON.stringify(texts, null, 2)}`,
        `Slides, in order (${slides.length}; write exactly ${slides.length} alt texts):\n${describeSlides(slides)}`,
        `Caption limit: ${limit} characters.`,
        notes.trim() ? `Directions from the agent: ${notes.trim()}` : "",
        current && field
          ? `Current caption:\n${JSON.stringify(current, null, 2)}\n\nRewrite only "${field}"; return the rest unchanged.`
          : current ? `The current caption, to improve on:\n${JSON.stringify(current, null, 2)}` : "",
      ].filter(Boolean).join("\n\n") + problemsText(problems);
      return ask("caption", CaptionSchema, [{ type: "text", text }], { language, brand });
    },
  };
}
