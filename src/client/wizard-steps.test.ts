import test from "node:test";
import assert from "node:assert/strict";
import type { Language } from "./lib/offer-form";
import {
  anyGenerating, fieldWarnings, firstPending, offerProgress, screenLanguage, screenOpen, screenStatus,
  type ServerStep, type StepStatus, type StepView,
} from "./lib/wizard-steps";

const ORDER: ServerStep[] = ["object", "photos", "design", "texts", "slides", "caption"];

/** The steps of an offer as GET /api/offers/{id}/steps lists them, with blocked_by worked out the way the server does. */
function stepsOf(languages: Language[], statuses: Partial<Record<string, StepStatus>> = {}): StepView[] {
  const rows = ORDER.flatMap((step) => (["texts", "slides", "caption"].includes(step) ? languages : [null]).map((language) => ({
    step, language,
    status: statuses[language ? `${step}.${language}` : step] ?? (step === "object" || step === "design" ? "ready" : "empty") as StepStatus,
  })));
  return rows.map((row) => {
    const before = ORDER.slice(0, ORDER.indexOf(row.step));
    const blocker = before.map((step) => rows.find((other) => other.step === step && (other.language === null || other.language === row.language))!)
      .find((other) => other.status !== "approved");
    return {
      ...row, data: null, warnings: [], error: null, model: null, updated_at: "", approved_at: null,
      blocked_by: blocker ? { step: blocker.step, language: blocker.language } : null,
    };
  });
}

const approvedUpTo = (languages: Language[], extra: Partial<Record<string, StepStatus>> = {}) =>
  stepsOf(languages, { object: "approved", photos: "approved", design: "approved", ...extra });

test("a new offer opens on the object step, and only the object step can be worked on", () => {
  const steps = stepsOf(["sk", "ru"]);
  assert.deepEqual(firstPending(steps), { step: "object", language: null });
  assert.equal(screenOpen(steps, "object"), true);
  for (const step of ["photos", "design", "texts", "slides", "caption", "publish"] as const) assert.equal(screenOpen(steps, step), false, step);
});

test("the wizard goes to the first step not approved, language by language, and to publishing once all is approved", () => {
  assert.deepEqual(firstPending(stepsOf(["sk"], { object: "approved" })), { step: "photos", language: null });
  assert.deepEqual(firstPending(approvedUpTo(["sk", "ru"], { "texts.sk": "approved" })), { step: "texts", language: "ru" });
  assert.deepEqual(firstPending(approvedUpTo(["sk", "ru"], { "texts.sk": "approved", "texts.ru": "approved" })), { step: "slides", language: "sk" });
  const done = approvedUpTo(["sk"], { "texts.sk": "approved", "slides.sk": "approved", "caption.sk": "approved" });
  assert.deepEqual(firstPending(done), { step: "publish", language: null });
  assert.equal(screenOpen(done, "publish"), true);
});

test("a per-language screen opens once one language can be worked on, and shows the language asked for or the first one left", () => {
  const steps = approvedUpTo(["sk", "ru"], { "texts.sk": "approved" });
  assert.equal(screenOpen(steps, "slides"), true, "sk's slides are open though ru's texts are not approved");
  assert.equal(screenLanguage(steps, "texts", null), "ru");
  assert.equal(screenLanguage(steps, "texts", "sk"), "sk");
  assert.equal(screenLanguage(steps, "texts", "pl"), "ru", "a language the offer has not falls back");
  assert.equal(screenLanguage(steps, "photos", "sk"), null);
  const skDone = approvedUpTo(["sk", "ru", "en"], { "texts.sk": "approved", "slides.sk": "approved", "texts.en": "approved" });
  assert.equal(screenLanguage(skDone, "slides", null), "en", "the first language whose slides can be worked on, not ru, whose texts are not approved");
  assert.equal(screenLanguage(approvedUpTo(["sk", "ru"]), "slides", null), "sk", "nothing open: the first not approved");
});

test("the stepper shows the most urgent status of a screen's languages", () => {
  assert.equal(screenStatus(approvedUpTo(["sk", "ru"], { "texts.sk": "approved", "texts.ru": "ready" }), "texts"), "ready");
  assert.equal(screenStatus(approvedUpTo(["sk", "ru"], { "texts.sk": "stale", "texts.ru": "generating" }), "texts"), "generating");
  assert.equal(screenStatus(approvedUpTo(["sk", "ru"], { "texts.sk": "stale", "texts.ru": "failed" }), "texts"), "failed");
  assert.equal(screenStatus(approvedUpTo(["sk", "ru"], { "texts.sk": "approved", "texts.ru": "approved" }), "texts"), "approved");
  assert.equal(screenStatus(stepsOf(["sk"]), "photos"), "empty");
  assert.equal(screenStatus(stepsOf(["sk"]), "publish"), "empty");
});

test("progress for the offers list: the step the offer is on and which languages are done", () => {
  const steps = approvedUpTo(["sk", "ru"], { "texts.sk": "approved", "slides.sk": "approved", "caption.sk": "approved" });
  assert.deepEqual(offerProgress(steps), {
    number: 4, total: 7, step: "texts", label: "Тексты",
    languages: [{ language: "sk", done: true }, { language: "ru", done: false }],
  });
  assert.equal(offerProgress(stepsOf(["en"])).number, 1);
});

test("polling runs while a step is generating; field warnings are picked by field", () => {
  assert.equal(anyGenerating(stepsOf(["sk"])), false);
  assert.equal(anyGenerating(stepsOf(["sk"], { photos: "generating" })), true);
  const warnings = [
    { code: "text_too_long", field: "headline", length: 70, limit: 60 },
    { code: "number_not_in_offer", field: "price", value: "300" },
    { code: "photos_dropped", count: 2 },
  ];
  assert.deepEqual(fieldWarnings(warnings, "headline").map((w) => w.code), ["text_too_long"]);
  assert.deepEqual(fieldWarnings(warnings, "subline"), []);
});
