import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Check, KeyRound, LoaderCircle, Lock, RefreshCw, TriangleAlert } from "lucide-preact";
import { api, ApiError } from "../../api";
import type { Language } from "../../lib/offer-form";
import { languageName } from "../../lib/offer-labels";
import { stepPath } from "../../lib/routes";
import { describeWarning, type AnyWarning } from "../../lib/warnings";
import {
  STATUS_LABELS, STEP_LABELS, findStep, stepLanguages, type ServerStep, type StepStatus, type StepView,
} from "../../lib/wizard-steps";

const TONES: Record<StepStatus, string> = {
  empty: "bg-surface-sunken text-muted",
  generating: "bg-info-tint text-info",
  ready: "bg-surface-sunken text-foreground",
  approved: "bg-success-tint text-success",
  stale: "bg-warning-tint text-warning",
  failed: "bg-danger-tint text-danger",
};

export function StatusBadge({ status }: { status: StepStatus }) {
  return <span class={`text-fine font-medium px-2 py-0.5 rounded-xs whitespace-nowrap ${TONES[status]}`}>{STATUS_LABELS[status]}</span>;
}

export type Problem = { kind: "key" } | { kind: "message"; text: string };

/**
 * Calls on one step (generate, edit, approve): one at a time, the steps read
 * again after each. A generation the server cannot start for want of an API
 * key is a problem of its own, shown with what to do instead.
 */
export function useStepCalls(offerId: string, step: ServerStep, language: Language | null, reload: () => Promise<unknown>) {
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const query = language ? `?language=${language}` : "";
  const base = `/api/offers/${offerId}/steps/${step}`;

  async function call<T>(action: string, request: () => Promise<T>): Promise<T | null> {
    setBusy(action);
    setProblem(null);
    try {
      const result = await request();
      await reload().catch(() => {});
      return result;
    } catch (e) {
      if (action === "generate" && e instanceof ApiError && e.status === 503) setProblem({ kind: "key" });
      else setProblem({ kind: "message", text: (e as Error).message });
      await reload().catch(() => {});
      return null;
    } finally {
      setBusy(null);
    }
  }

  return {
    busy,
    problem,
    setProblem,
    generate: (body: Record<string, unknown> = {}) => call("generate", () => api<unknown>("POST", `${base}/generate${query}`, body)).then((r) => r !== null),
    edit: (body: Record<string, unknown>) => call("edit", () => api<StepView>("PUT", `${base}${query}`, body)),
    approve: () => call("approve", () => api<StepView>("POST", `${base}/approve${query}`)).then((r) => r !== null),
  };
}

/** Under a field: the quality warnings about it. */
export function FieldWarnings({ warnings }: { warnings: AnyWarning[] }) {
  if (warnings.length === 0) return null;
  return (
    <ul class="list-none p-0 m-0 mt-1 flex flex-col gap-0.5">
      {warnings.map((warning, i) => (
        <li key={i} class="flex items-start gap-1 text-fine text-warning">
          <TriangleAlert size={12} class="shrink-0 mt-0.5" />
          {describeWarning(warning)}
        </li>
      ))}
    </ul>
  );
}

/** A character counter: muted under the limit, red over it. */
export function Counter({ length, limit }: { length: number; limit: number }) {
  return <span class={`text-fine tabular-nums ${length > limit ? "text-danger" : "text-faint"}`}>{length} / {limit}</span>;
}

/** The screen of a step that an earlier, unapproved step keeps closed. */
export function BlockedNotice({ view, offerId, navigate }: { view: StepView; offerId: string; navigate: (to: string) => void }) {
  const blocker = view.blocked_by!;
  const to = stepPath(offerId, blocker.step, blocker.language);
  const name = `«${STEP_LABELS[blocker.step]}»${blocker.language ? ` (${languageName(blocker.language).toLowerCase()})` : ""}`;
  return (
    <div class="rounded-md border border-dashed border-border text-center px-6 py-12 flex flex-col items-center gap-3">
      <Lock size={20} class="text-faint" />
      <p class="text-body-sm text-muted m-0">Этот шаг откроется, когда будет утверждён шаг {name}.</p>
      <a class="btn btn-secondary no-underline" href={to} onClick={(e) => { e.preventDefault(); navigate(to); }}>Перейти к шагу {name}</a>
    </div>
  );
}

interface StepProps {
  view: StepView;
  busy: string | null;
  onApprove: () => void;
}

interface StepNoticesProps extends StepProps {
  problem: Problem | null;
  /** What a stale step offers to make again; leave out for steps filled in by hand. */
  regenerate?: { label: string; run: () => void };
  /** What generating means for this step. */
  generatingText?: string;
}

/** Above a step's content: a failed call, generating, a failed generation, a stale result and the step's warnings. */
export function StepNotices({ view, busy, onApprove, problem, regenerate, generatingText }: StepNoticesProps) {
  const warnings = view.warnings.filter((warning) => !("field" in warning));
  return (
    <>
      {problem?.kind === "key" && (
        <div class="rounded-md bg-warning-tint text-warning p-4 flex gap-3" role="alert">
          <KeyRound size={18} class="shrink-0 mt-0.5" />
          <div class="flex flex-col gap-1">
            <p class="text-heading-3 m-0">Claude недоступен: нет ключа Anthropic</p>
            <p class="text-body-sm m-0">
              Заполните шаг вручную — всё остальное работает. Чтобы генерировать, добавьте <code class="font-mono">ANTHROPIC_API_KEY</code> в
              файл <code class="font-mono">.env</code> и перезапустите сервер.
            </p>
          </div>
        </div>
      )}
      {problem?.kind === "message" && <p class="text-body-sm text-danger m-0" role="alert">{problem.text}</p>}
      {view.status === "generating" && (
        <p class="flex items-center gap-2 text-body-sm text-info m-0" role="status">
          <LoaderCircle size={14} class="motion-safe:animate-spin" />
          {generatingText ?? "Claude работает над шагом. Обычно это занимает до минуты."}
        </p>
      )}
      {view.status === "failed" && (
        <p class="text-body-sm text-danger m-0" role="alert">Генерация не удалась{view.error ? `: ${view.error}` : "."} Прежний результат сохранён.</p>
      )}
      {view.status === "stale" && (
        <div class="rounded-md bg-warning-tint text-warning p-4 flex flex-col gap-2" role="status">
          <p class="flex items-center gap-1.5 text-heading-3 m-0"><TriangleAlert size={16} />Шаг устарел</p>
          <p class="text-body-sm m-0">Один из предыдущих шагов изменился после того, как этот был сделан. Сделайте шаг заново или утвердите его как есть.</p>
          <div class="flex flex-wrap gap-2">
            {regenerate && (
              <button class="btn btn-secondary" disabled={!!busy} onClick={regenerate.run}>
                <RefreshCw size={14} />
                {regenerate.label}
              </button>
            )}
            <button class="btn btn-secondary" disabled={!!busy} onClick={onApprove}>
              <Check size={14} />
              Утвердить как есть
            </button>
          </div>
        </div>
      )}
      {warnings.length > 0 && (
        <div class="rounded-sm bg-warning-tint text-warning px-3 py-2">
          <p class="flex items-center gap-1.5 text-label m-0 mb-1"><TriangleAlert size={14} />Проверьте</p>
          <ul class="text-body-sm m-0 pl-5 list-disc flex flex-col gap-0.5">
            {warnings.map((warning, i) => <li key={i}>{describeWarning(warning)}</li>)}
          </ul>
        </div>
      )}
    </>
  );
}

interface StepBarProps extends StepProps {
  approveLabel: string;
  /** Why approving is not possible yet; the button is disabled while set. */
  approveHint?: string | null;
  children?: ComponentChildren;
}

/** Under a step's content: its own actions, and the approve button (none while stale: the notice above offers it). */
export function StepBar({ view, busy, approveLabel, onApprove, approveHint, children }: StepBarProps) {
  const generating = view.status === "generating";
  return (
    <div class="flex flex-col gap-2 border-t border-border pt-4">
      <div class="flex flex-wrap items-center gap-2">
        {children}
        <span class="flex-1" />
        {view.status === "approved" ? (
          <span class="flex items-center gap-1.5 text-body-sm text-success"><Check size={16} />Утверждено</span>
        ) : view.status === "stale" ? null : (
          <button class="btn btn-primary" disabled={!!busy || generating || !!approveHint} onClick={onApprove} title={approveHint ?? undefined}>
            {busy === "approve" ? <LoaderCircle size={16} class="motion-safe:animate-spin" /> : <Check size={16} />}
            {approveLabel}
          </button>
        )}
      </div>
      {approveHint && view.status !== "approved" && view.status !== "stale" && <p class="text-fine text-muted text-right m-0">{approveHint}</p>}
    </div>
  );
}

/**
 * The inputs of a step: what was saved, changed by the person. When the saved
 * result changes (a save, a generation), untouched inputs take it over; edits
 * the person has not saved stay.
 */
export function useDraft<T>(saved: T, version: string) {
  const [draft, setDraft] = useState<T>(saved);
  const base = useRef(saved);
  const adopt = useRef(false);
  useEffect(() => {
    setDraft((current) => (adopt.current || JSON.stringify(current) === JSON.stringify(base.current) ? saved : current));
    base.current = saved;
    adopt.current = false;
  }, [version]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  /** The inputs are being saved: the next saved result replaces them, as the server wrote it. */
  const saving = () => { adopt.current = true; };
  return { draft, setDraft, dirty, saving };
}

/** Tabs for the languages of a per-language step, each with its status. */
export function LanguageTabs({ offerId, steps, step, language, go }: {
  offerId: string; steps: StepView[]; step: ServerStep; language: Language | null; go: (to: string) => void;
}) {
  const languages = stepLanguages(steps);
  if (languages.length < 2) return null;
  return (
    <div role="tablist" aria-label="Языки" class="flex flex-wrap gap-1 border-b border-border">
      {languages.map((code) => {
        const status = findStep(steps, step, code)?.status ?? "empty";
        const to = stepPath(offerId, step, code);
        const active = code === language;
        return (
          <a
            key={code}
            role="tab"
            aria-selected={active}
            href={to}
            onClick={(e) => { e.preventDefault(); if (!active) go(to); }}
            class={`no-underline flex items-center gap-2 px-3 py-2 -mb-px border-b-2 text-label ${active ? "border-primary text-foreground" : "border-transparent text-muted hover:text-foreground"}`}
          >
            {languageName(code)}
            <StatusBadge status={status} />
          </a>
        );
      })}
    </div>
  );
}
