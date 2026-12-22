import { useEffect } from "preact/hooks";
import { LoaderCircle, Save, Sparkles, WandSparkles } from "lucide-preact";
import { languageName } from "../../lib/offer-labels";
import { SLIDE_FIELDS, TEXT_LIMITS, fieldWarnings, type ExtraText, type SlideField, type SlideTexts } from "../../lib/wizard-steps";
import type { ScreenProps } from "./offer-wizard";
import { BlockedNotice, Counter, FieldWarnings, LanguageTabs, StepBar, StepNotices, useDraft, useStepCalls } from "./step-ui";

export const SLIDE_FIELD_LABELS: Record<SlideField, string> = {
  headline: "Заголовок обложки",
  subline: "Подзаголовок обложки",
  price: "Цена на обложке",
  cta_title: "Заголовок финального слайда",
  cta_button: "Кнопка на финальном слайде",
};

/** Texts some themes show; they may stay empty. */
const EXTRA_TEXTS: Record<ExtraText, { label: string; hint: string }> = {
  highlights: { label: "Особенности на слайде с фактами", hint: "До трёх строк, по одной особенности в строке. Можно оставить пустым." },
  place: { label: "Название места", hint: "Как его пишут на этом языке. Пусто — на слайде будет расположение из объекта." },
  region: { label: "Описание района", hint: "Одно-два предложения под названием места, до 130 знаков. Проверьте факты: Claude мог взять их не из объекта. Можно оставить пустым." },
};

const blank = (): SlideTexts => Object.fromEntries(SLIDE_FIELDS.map((field) => [field, ""])) as SlideTexts;

/** Step 4, per language: the texts on the slides. */
export function TextsStep({ offer, themes, steps, language, view, reload, advance, go, setDirty }: ScreenProps) {
  const calls = useStepCalls(offer.id, "texts", language, reload);
  const saved = (view.data as SlideTexts | null) ?? blank();
  const { draft, setDraft, dirty, saving } = useDraft<SlideTexts>(saved, `${view.updated_at}:${view.status}`);
  useEffect(() => setDirty(dirty), [dirty]);
  useEffect(() => () => setDirty(false), []);

  if (view.blocked_by) return <BlockedNotice view={view} offerId={offer.id} navigate={go} />;

  const generating = view.status === "generating";
  const busy = !!calls.busy || generating;
  const extras = themes.find((theme) => theme.id === offer.theme_design_id)?.extra_texts ?? [];
  const empty = SLIDE_FIELDS.filter((field) => !draft[field].trim());

  /** Saves the edits; true when there was nothing to save or the server took them. */
  const save = async () => {
    if (!dirty) return true;
    saving();
    return (await calls.edit({ ...draft })) !== null;
  };
  const rewrite = async (field?: SlideField | ExtraText) => {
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
        {extras.map((name) => (
          <div key={name} class="min-w-0">
            <div class="flex items-end justify-between gap-2">
              <label class="field-label" for={`texts-${name}`}>{EXTRA_TEXTS[name].label}</label>
              {view.data !== null && (
                <button class="btn btn-ghost h-6 px-1.5 text-fine mb-1" disabled={busy} onClick={() => void rewrite(name)} title="Claude перепишет только это поле">
                  <WandSparkles size={12} />
                  Переписать поле
                </button>
              )}
            </div>
            <textarea
              id={`texts-${name}`}
              class="field h-auto py-2"
              rows={3}
              maxLength={300}
              value={draft[name] ?? ""}
              disabled={generating}
              aria-describedby={`texts-${name}-hint`}
              onInput={(e) => setDraft((d) => ({ ...d, [name]: (e.target as HTMLTextAreaElement).value }))}
            />
            <p id={`texts-${name}-hint`} class="text-fine text-muted m-0 mt-1">{EXTRA_TEXTS[name].hint}</p>
            {!dirty && <FieldWarnings warnings={fieldWarnings(view.warnings, name)} />}
          </div>
        ))}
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
