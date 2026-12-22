import { useEffect } from "preact/hooks";
import { LoaderCircle, Save, Sparkles, WandSparkles } from "lucide-preact";
import { languageName } from "../../lib/offer-labels";
import { SLIDE_FIELDS, TEXT_LIMITS, fieldWarnings, type SlideField, type SlideTexts } from "../../lib/wizard-steps";
import type { ScreenProps } from "./offer-wizard";
import { BlockedNotice, Counter, FieldWarnings, LanguageTabs, StepBar, StepNotices, useDraft, useStepCalls } from "./step-ui";

export const SLIDE_FIELD_LABELS: Record<SlideField, string> = {
  headline: "Заголовок обложки",
  subline: "Подзаголовок обложки",
  price: "Цена на обложке",
  cta_title: "Заголовок финального слайда",
  cta_button: "Кнопка на финальном слайде",
};

const blank = (): SlideTexts => Object.fromEntries(SLIDE_FIELDS.map((field) => [field, ""])) as SlideTexts;

/** Step 4, per language: the texts on the slides. */
export function TextsStep({ offer, steps, language, view, reload, advance, go, setDirty }: ScreenProps) {
  const calls = useStepCalls(offer.id, "texts", language, reload);
  const saved = (view.data as SlideTexts | null) ?? blank();
  const { draft, setDraft, dirty, saving } = useDraft<SlideTexts>(saved, `${view.updated_at}:${view.status}`);
  useEffect(() => setDirty(dirty), [dirty]);
  useEffect(() => () => setDirty(false), []);

  if (view.blocked_by) return <BlockedNotice view={view} offerId={offer.id} navigate={go} />;

  const generating = view.status === "generating";
  const busy = !!calls.busy || generating;
  const empty = SLIDE_FIELDS.filter((field) => !draft[field].trim());

  /** Saves the edits; true when there was nothing to save or the server took them. */
  const save = async () => {
    if (!dirty) return true;
    saving();
    return (await calls.edit({ ...draft })) !== null;
  };
  const rewrite = async (field?: SlideField) => {
    if (!await save()) return;
    await calls.generate(field ? { field } : {});
  };
  const approve = async () => {
    if (!await save()) return;
    if (await calls.approve()) await advance();
  };

  return (
    <div class="flex flex-col gap-6">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="text-heading-2 text-foreground m-0">Тексты — {languageName(language ?? "").toLowerCase()}</h2>
          <p class="text-body-sm text-muted m-0 mt-1">Тексты слайдов по утверждённым фактам и фото. Каждый язык утверждается отдельно.</p>
        </div>
        <button class="btn btn-primary" disabled={busy} onClick={() => void rewrite()}>
          {calls.busy === "generate" || generating ? <LoaderCircle size={16} class="motion-safe:animate-spin" /> : <Sparkles size={16} />}
          {view.data ? "Переписать язык" : "Написать тексты"}
        </button>
      </div>
      <LanguageTabs offerId={offer.id} steps={steps} step="texts" language={language} go={go} />
      <StepNotices view={view} busy={calls.busy} problem={calls.problem} onApprove={approve} regenerate={{ label: "Переписать язык", run: () => void rewrite() }}
        generatingText="Claude пишет тексты слайдов. Обычно это занимает до минуты." />

      <div class="grid gap-4 max-w-[48rem]">
        {SLIDE_FIELDS.map((field) => {
          const id = `texts-${field}`;
          const limit = TEXT_LIMITS[field];
          return (
            <div key={field} class="min-w-0">
              <div class="flex items-end justify-between gap-2">
                <label class="field-label" for={id}>{SLIDE_FIELD_LABELS[field]}</label>
                <span class="flex items-center gap-2 mb-1">
                  <Counter length={draft[field].length} limit={limit} />
                  {view.data !== null && (
                    <button class="btn btn-ghost h-6 px-1.5 text-fine" disabled={busy} onClick={() => void rewrite(field)} title="Claude перепишет только это поле">
                      <WandSparkles size={12} />
                      Переписать поле
                    </button>
                  )}
                </span>
              </div>
              <input
                id={id}
                class="field"
                maxLength={300}
                value={draft[field]}
                disabled={generating}
                onInput={(e) => setDraft((d) => ({ ...d, [field]: (e.target as HTMLInputElement).value }))}
              />
              {!dirty && <FieldWarnings warnings={fieldWarnings(view.warnings, field)} />}
            </div>
          );
        })}
      </div>

      <StepBar
        view={view}
        busy={calls.busy}
        approveLabel="Утвердить язык"
        onApprove={approve}
        approveHint={empty.length ? `Заполните: ${empty.map((field) => SLIDE_FIELD_LABELS[field].toLowerCase()).join(", ")}.` : null}
      >
        <button class="btn btn-secondary" disabled={!dirty || busy} onClick={() => void save()}>
          <Save size={14} />
          {calls.busy === "edit" ? "Сохранение…" : "Сохранить"}
        </button>
      </StepBar>
    </div>
  );
}
