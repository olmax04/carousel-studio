import { Check, LoaderCircle, TriangleAlert, X } from "lucide-preact";
import type { Language } from "../../lib/offer-form";
import { languageName } from "../../lib/offer-labels";
import { stepPath } from "../../lib/routes";
import {
  STATUS_LABELS, STEP_LABELS, WIZARD_STEPS, findStep, isPerLanguage, screenOpen, screenStatus, stepLanguages,
  type ServerStep, type StepStatus, type StepView, type WizardStep,
} from "../../lib/wizard-steps";

const DOT: Record<StepStatus, string> = {
  empty: "border border-border text-muted bg-surface",
  generating: "bg-info-tint text-info",
  ready: "border border-foreground text-foreground bg-surface",
  approved: "bg-success-solid text-on-primary",
  stale: "bg-warning-tint text-warning",
  failed: "bg-danger-tint text-danger",
};

const CHIP: Record<StepStatus, string> = {
  empty: "text-faint",
  generating: "text-info",
  ready: "text-foreground",
  approved: "text-success",
  stale: "text-warning",
  failed: "text-danger",
};

function Mark({ status, number }: { status: StepStatus; number: number }) {
  const icon = status === "approved" ? <Check size={12} />
    : status === "generating" ? <LoaderCircle size={12} class="motion-safe:animate-spin" />
    : status === "stale" ? <TriangleAlert size={12} />
    : status === "failed" ? <X size={12} />
    : number;
  return <span class={`size-5 shrink-0 rounded-full flex items-center justify-center text-fine font-semibold ${DOT[status]}`}>{icon}</span>;
}

interface StepperProps {
  offerId: string;
  steps: StepView[];
  current: WizardStep;
  language: Language | null;
  /** Goes to a step; asks first when the screen has unsaved changes. */
  go: (to: string) => void;
}

/** The seven steps of the wizard with their status; per-language steps with a status for each language. */
export function Stepper({ offerId, steps, current, language, go }: StepperProps) {
  const languages = stepLanguages(steps);
  const link = (to: string) => (e: Event) => {
    e.preventDefault();
    go(to);
  };
  return (
    <nav aria-label="Шаги карусели" class="bg-surface border-b border-border">
      <ol class="max-w-[80rem] mx-auto px-6 py-2 flex gap-1 overflow-x-auto list-none m-0">
        {WIZARD_STEPS.map((step, index) => {
          const status = screenStatus(steps, step);
          const open = screenOpen(steps, step);
          const here = step === current;
          const to = stepPath(offerId, step, isPerLanguage(step) && here ? language : null);
          return (
            <li key={step} class={`shrink-0 rounded-md px-2 py-1 flex flex-col gap-0.5 ${here ? "bg-surface-sunken" : ""}`}>
              <a
                href={to}
                onClick={link(to)}
                aria-current={here ? "step" : undefined}
                class={`flex items-center gap-1.5 no-underline text-label ${here ? "text-foreground font-semibold" : open || status === "approved" ? "text-foreground" : "text-muted"}`}
                title={`${STEP_LABELS[step]}: ${step === "publish" ? (open ? "можно выгрузить" : "ещё нечего выгружать") : STATUS_LABELS[status].toLowerCase()}`}
              >
                <Mark status={status} number={index + 1} />
                {STEP_LABELS[step]}
              </a>
              {isPerLanguage(step) && languages.length > 0 && (
                <span class="flex gap-1 pl-[1.625rem]">
                  {languages.map((code) => {
                    const view = findStep(steps, step as ServerStep, code);
                    const chipStatus = view?.status ?? "empty";
                    const chipTo = stepPath(offerId, step, code);
                    const active = here && language === code;
                    return (
                      <a
                        key={code}
                        href={chipTo}
                        onClick={link(chipTo)}
                        class={`text-fine font-medium no-underline uppercase px-1 rounded-xs ${CHIP[chipStatus]} ${active ? "bg-surface ring-1 ring-border" : ""}`}
                        title={`${languageName(code)}: ${STATUS_LABELS[chipStatus].toLowerCase()}`}
                        aria-label={`${STEP_LABELS[step]}, ${languageName(code)}: ${STATUS_LABELS[chipStatus].toLowerCase()}`}
                      >
                        {code}{chipStatus === "approved" ? " ✓" : ""}
                      </a>
                    );
                  })}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
