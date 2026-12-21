import { useEffect } from "preact/hooks";
import { LoaderCircle, Save, Sparkles, WandSparkles } from "lucide-preact";
import { languageName, parseHashtags } from "../../lib/offer-labels";
import { TEXT_LIMITS, fieldWarnings, findStep, type CaptionTexts, type SlidesData } from "../../lib/wizard-steps";
import type { ScreenProps } from "./offer-wizard";
import { SlideImage, slideSrc, useCarouselPages } from "./slides-step";
import { BlockedNotice, Counter, FieldWarnings, LanguageTabs, StepBar, StepNotices, useDraft, useStepCalls } from "./step-ui";

interface CaptionDraft {
  caption: string;
  /** As typed: separated by spaces. */
  hashtags: string;
  alt_texts: string[];
}

type CaptionField = keyof CaptionTexts;

const toDraft = (texts: CaptionTexts | null): CaptionDraft => ({
  caption: texts?.caption ?? "",
  hashtags: texts?.hashtags.join(" ") ?? "",
  alt_texts: texts?.alt_texts ?? [],
});

function RewriteButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return (
    <button class="btn btn-ghost h-6 px-1.5 text-fine" disabled={disabled} onClick={onClick} title="Claude перепишет только это">
      <WandSparkles size={12} />
      Переписать
    </button>
  );
}

/** Step 6, per language: the post's caption, hashtags and a description of each slide. */
export function CaptionStep({ offer, steps, language, view, reload, advance, go, setDirty }: ScreenProps) {
  const calls = useStepCalls(offer.id, "caption", language, reload);
  const saved = toDraft(view.data as CaptionTexts | null);
  const { draft, setDraft, dirty, saving } = useDraft<CaptionDraft>(saved, `${view.updated_at}:${view.status}`);
  useEffect(() => setDirty(dirty), [dirty]);
  useEffect(() => () => setDirty(false), []);
  const slides = findStep(steps, "slides", language)?.data as SlidesData | null;
  const { design, version } = useCarouselPages(slides, findStep(steps, "slides", language)?.updated_at ?? "");

  if (view.blocked_by) return <BlockedNotice view={view} offerId={offer.id} navigate={go} />;

  const generating = view.status === "generating";
  const busy = !!calls.busy || generating;
  const slideCount = design?.pages.length ?? slides?.slides.length ?? draft.alt_texts.length;
  const alts = Array.from({ length: slideCount }, (_, i) => draft.alt_texts[i] ?? "");

  const save = async () => {
    if (!dirty) return true;
    const body: CaptionTexts = { caption: draft.caption, hashtags: parseHashtags(draft.hashtags), alt_texts: alts };
    saving();
    return (await calls.edit({ ...body })) !== null;
  };
  const rewrite = async (field?: CaptionField) => {
    if (!await save()) return;
    await calls.generate(field ? { field } : {});
  };
  const approve = async () => {
    if (!await save()) return;
    if (await calls.approve()) await advance();
  };
  const setAlt = (index: number, text: string) =>
    setDraft((d) => ({ ...d, alt_texts: Array.from({ length: Math.max(slideCount, d.alt_texts.length) }, (_, i) => (i === index ? text : d.alt_texts[i] ?? "")) }));
  const canRewriteField = view.data !== null && !busy;
  const altWarnings = view.warnings.filter((warning) => warning.code === "alt_texts_mismatch");

  return (
    <div class="flex flex-col gap-6">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="text-heading-2 text-foreground m-0">Подпись — {languageName(language ?? "").toLowerCase()}</h2>
          <p class="text-body-sm text-muted m-0 mt-1">Текст поста, хэштеги и описание каждого слайда для незрячих (alt).</p>
        </div>
        <button class="btn btn-primary" disabled={busy} onClick={() => void rewrite()}>
          {calls.busy === "generate" || generating ? <LoaderCircle size={16} class="motion-safe:animate-spin" /> : <Sparkles size={16} />}
          {view.data ? "Переписать" : "Написать подпись"}
        </button>
      </div>
      <LanguageTabs offerId={offer.id} steps={steps} step="caption" language={language} go={go} />
      <StepNotices view={{ ...view, warnings: view.warnings.filter((warning) => warning.code !== "alt_texts_mismatch") }} busy={calls.busy}
        problem={calls.problem} onApprove={approve} regenerate={{ label: "Переписать", run: () => void rewrite() }}
        generatingText="Claude пишет подпись, хэштеги и описания слайдов. Обычно это занимает до минуты." />

      <div class="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start">
        <div class="flex flex-col gap-4">
          <div>
            <div class="flex items-end justify-between gap-2">
              <label class="field-label" for="caption-text">Подпись к посту</label>
              <span class="flex items-center gap-2 mb-1">
                <Counter length={draft.caption.length} limit={TEXT_LIMITS.caption} />
                {view.data !== null && <RewriteButton disabled={!canRewriteField} onClick={() => void rewrite("caption")} />}
              </span>
            </div>
            <textarea id="caption-text" class="field h-auto py-2 resize-y" rows={10} maxLength={2200} value={draft.caption} disabled={generating}
              onInput={(e) => setDraft((d) => ({ ...d, caption: (e.target as HTMLTextAreaElement).value }))} />
            {!dirty && <FieldWarnings warnings={fieldWarnings(view.warnings, "caption")} />}
          </div>
          <div>
            <div class="flex items-end justify-between gap-2">
              <label class="field-label" for="caption-hashtags">Хэштеги</label>
              <span class="flex items-center gap-2 mb-1">
                <Counter length={parseHashtags(draft.hashtags).length} limit={30} />
                {view.data !== null && <RewriteButton disabled={!canRewriteField} onClick={() => void rewrite("hashtags")} />}
              </span>
            </div>
            <input id="caption-hashtags" class="field" value={draft.hashtags} disabled={generating} placeholder="#недвижимость #братислава"
              onInput={(e) => setDraft((d) => ({ ...d, hashtags: (e.target as HTMLInputElement).value }))} />
          </div>
        </div>

        <section aria-labelledby="alt-title" class="flex flex-col gap-3">
          <div class="flex items-center justify-between gap-2">
            <h3 id="alt-title" class="text-heading-3 text-foreground m-0">Описания слайдов</h3>
            {view.data !== null && <RewriteButton disabled={!canRewriteField} onClick={() => void rewrite("alt_texts")} />}
          </div>
          {!dirty && <FieldWarnings warnings={altWarnings} />}
          {slideCount === 0 ? (
            <p class="text-body-sm text-muted m-0">Слайдов нет — соберите их на шаге «Слайды».</p>
          ) : (
            <ol class="list-none p-0 m-0 flex flex-col gap-3">
              {alts.map((alt, i) => (
                <li key={i} class="grid grid-cols-[5rem_minmax(0,1fr)] gap-3 items-start">
                  {slides && design ? (
                    <SlideImage src={slideSrc(slides.carousel_id, i + 1, version, 200)} alt={`Слайд ${i + 1}`} ratio={`${design.width} / ${design.height}`} />
                  ) : (
                    <div class="aspect-[4/5] rounded-sm bg-surface-sunken" />
                  )}
                  <div>
                    <label class="field-label" for={`alt-${i}`}>Слайд {i + 1}</label>
                    <textarea id={`alt-${i}`} class="field h-auto py-2 resize-y" rows={2} maxLength={1000} value={alt} disabled={generating}
                      onInput={(e) => setAlt(i, (e.target as HTMLTextAreaElement).value)} />
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <StepBar
        view={view}
        busy={calls.busy}
        approveLabel="Утвердить язык"
        onApprove={approve}
        approveHint={draft.caption.trim() ? null : "Напишите подпись к посту."}
      >
        <button class="btn btn-secondary" disabled={!dirty || busy} onClick={() => void save()}>
          <Save size={14} />
          {calls.busy === "edit" ? "Сохранение…" : "Сохранить"}
        </button>
      </StepBar>
    </div>
  );
}
