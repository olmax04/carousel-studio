// The offer wizard: its seven screens, the state the server keeps for each
// step (GET /api/offers/{id}/steps, see src/server/carousel/steps.ts) and what
// the screens make of it.
//
//   object → photos → design → texts[lang] → slides[lang] → caption[lang] → publish
//
// publish has no state of its own: it opens once a language's caption is approved.

import type { Language } from "./offer-form";
import type { AnyWarning } from "./warnings";

export const SERVER_STEPS = ["object", "photos", "design", "texts", "slides", "caption"] as const;
export type ServerStep = (typeof SERVER_STEPS)[number];
export const WIZARD_STEPS = [...SERVER_STEPS, "publish"] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];

export const PER_LANGUAGE: readonly WizardStep[] = ["texts", "slides", "caption"];
export const isPerLanguage = (step: WizardStep) => PER_LANGUAGE.includes(step);

export const STEP_LABELS: Record<WizardStep, string> = {
  object: "Объект",
  photos: "Фото",
  design: "Дизайн",
  texts: "Тексты",
  slides: "Слайды",
  caption: "Подпись",
  publish: "Публикация",
};

export type StepStatus = "empty" | "generating" | "ready" | "approved" | "stale" | "failed";

export const STATUS_LABELS: Record<StepStatus, string> = {
  empty: "Пусто",
  generating: "Генерируется",
  ready: "Готово",
  approved: "Утверждено",
  stale: "Устарело",
  failed: "Ошибка",
};

export interface StepView<T = unknown> {
  step: ServerStep;
  language: Language | null;
  status: StepStatus;
  data: T | null;
  warnings: AnyWarning[];
  error: string | null;
  model: string | null;
  updated_at: string;
  approved_at: string | null;
  /** The earlier step to approve first; null when this one is open. */
  blocked_by: { step: ServerStep; language: Language | null } | null;
}

export const SLIDE_FIELDS = ["headline", "subline", "price", "cta_title", "cta_button"] as const;
export type SlideField = (typeof SLIDE_FIELDS)[number];
/** Optional texts only some themes show: up to three features, one per line; a few words about the place. */
export type ExtraText = "highlights" | "place" | "region";
export type SlideTexts = Record<SlideField, string> & Partial<Record<ExtraText, string>>;

/** Character limits the texts are written to (src/server/carousel/quality.ts). */
export const TEXT_LIMITS: Record<SlideField | "caption", number> = {
  headline: 60,
  subline: 80,
  price: 24,
  cta_title: 60,
  cta_button: 24,
  caption: 1500,
};

export interface CaptionTexts {
  caption: string;
  hashtags: string[];
  /** One per slide, in slide order. */
  alt_texts: string[];
}

export interface SlidesData {
  carousel_id: string;
  design_id: string;
  /** Kinds of the slides in order: cover, gallery, cta… */
  slides: string[];
}

/** Finds a step's view; per-language steps by language. */
export function findStep(steps: StepView[], step: ServerStep, language: Language | null = null) {
  return steps.find((view) => view.step === step && (isPerLanguage(step) ? view.language === language : true));
}

/** The languages the offer's per-language steps exist for, in flow order. */
export const stepLanguages = (steps: StepView[]) =>
  steps.filter((view) => view.step === "texts" && view.language).map((view) => view.language as Language);

/** Whether a language's carousel is done: its caption is approved, so it can be exported. */
export const languageDone = (steps: StepView[], language: Language) => findStep(steps, "caption", language)?.status === "approved";

/**
 * One status for a screen of the stepper. A shared step is its own status; a
 * per-language one is the most urgent of its languages: generating, failed,
 * stale, then ready, empty; approved only when every language is.
 */
export function screenStatus(steps: StepView[], step: WizardStep): StepStatus {
  if (step === "publish") return stepLanguages(steps).some((language) => languageDone(steps, language)) ? "ready" : "empty";
  const views = steps.filter((view) => view.step === step);
  if (views.length === 0) return "empty";
  for (const status of ["generating", "failed", "stale", "ready", "empty"] as const) {
    if (views.some((view) => view.status === status)) return status;
  }
  return "approved";
}

/** Whether a screen can be worked on: every earlier step is approved (for any language, on per-language screens). */
export function screenOpen(steps: StepView[], step: WizardStep): boolean {
  if (step === "publish") return screenStatus(steps, "publish") === "ready";
  return steps.some((view) => view.step === step && view.blocked_by === null);
}

export interface Place {
  step: WizardStep;
  language: Language | null;
}

/**
 * Where to go next: the first step, in flow order, that is not approved
 * (per-language steps language by language); publish once everything is.
 */
export function firstPending(steps: StepView[]): Place {
  for (const step of SERVER_STEPS) {
    const pending = steps.find((view) => view.step === step && view.status !== "approved");
    if (pending) return { step, language: pending.language };
  }
  return { step: "publish", language: null };
}

/**
 * The language a per-language screen shows: the asked one if the offer has it,
 * else the first that can be worked on and is not approved, else the first not
 * approved, else the first.
 */
export function screenLanguage(steps: StepView[], step: WizardStep, asked: Language | null): Language | null {
  if (!isPerLanguage(step)) return null;
  const languages = stepLanguages(steps);
  if (asked && languages.includes(asked)) return asked;
  const view = (language: Language) => findStep(steps, step as ServerStep, language);
  return languages.find((language) => view(language)?.status !== "approved" && view(language)?.blocked_by === null)
    ?? languages.find((language) => view(language)?.status !== "approved")
    ?? languages[0] ?? null;
}

/** Progress of an offer for the list: the step it is on (1–7) and the languages whose carousel is done. */
export function offerProgress(steps: StepView[]) {
  const place = firstPending(steps);
  const languages = stepLanguages(steps);
  return {
    number: WIZARD_STEPS.indexOf(place.step) + 1,
    total: WIZARD_STEPS.length,
    step: place.step,
    label: STEP_LABELS[place.step],
    languages: languages.map((language) => ({ language, done: languageDone(steps, language) })),
  };
}

/** True while any step is generating: the wizard polls the steps until none is. */
export const anyGenerating = (steps: StepView[]) => steps.some((view) => view.status === "generating");

/** The warnings about one text field, to show next to it. */
export const fieldWarnings = (warnings: AnyWarning[], field: string) =>
  warnings.filter((warning) => (warning as { field?: unknown }).field === field);
