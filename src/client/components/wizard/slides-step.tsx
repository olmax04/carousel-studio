import { useEffect, useState } from "preact/hooks";
import { Hammer, ImageOff, LoaderCircle, PenLine } from "lucide-preact";
import { api } from "../../api";
import { languageName } from "../../lib/offer-labels";
import type { SlidesData } from "../../lib/wizard-steps";
import type { ScreenProps } from "./offer-wizard";
import { BlockedNotice, LanguageTabs, StepBar, StepNotices, useStepCalls } from "./step-ui";

export interface DesignPages {
  width: number;
  height: number;
  pages: Array<{ id: string; sort_order: number }>;
}

const KIND_LABELS: Record<string, string> = { cover: "Обложка", gallery: "Галерея", cta: "Финал", Facts: "Факты", Details: "Детали" };

/** A slide's PNG, `n` from 1; `version` makes the browser draw it again after a change. */
export const slideSrc = (carouselId: string, n: number, version: string, maxSize = 360) =>
  `/api/carousels/${encodeURIComponent(carouselId)}/slides/${n}.png?max_size=${maxSize}&v=${encodeURIComponent(version)}`;

/** One slide as the renderer draws it; a quiet placeholder when the renderer is down. */
export function SlideImage({ src, alt, ratio, class: className = "" }: { src: string; alt: string; ratio: string; class?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return (
    <div class={`rounded-sm overflow-hidden bg-surface-sunken shadow-edge ${className}`} style={{ aspectRatio: ratio }}>
      {failed ? (
        <div class="w-full h-full flex flex-col items-center justify-center gap-1 p-2 text-center" title={alt}>
          <ImageOff size={16} class="text-faint" />
          <span class="text-fine text-faint">Превью недоступно</span>
        </div>
      ) : (
        <img src={src} alt={alt} class="w-full h-full object-cover" loading="lazy" onError={() => setFailed(true)} />
      )}
    </div>
  );
}

/** The pages of a built carousel, read again when the step changes. */
export function useCarouselPages(data: SlidesData | null, version: string) {
  const [design, setDesign] = useState<DesignPages | null>(null);
  const [error, setError] = useState(false);
  // Opened once per visit: a slide changed in the editor is drawn again on coming back.
  const [visit] = useState(() => String(Date.now()));
  useEffect(() => {
    setDesign(null);
    setError(false);
    if (!data) return;
    let active = true;
    api<DesignPages>("GET", `/api/designs/${data.design_id}`)
      .then((loaded) => { if (active) setDesign(loaded); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [data?.design_id, version]);
  return { design, error, version: `${version}:${visit}` };
}

/** Step 5, per language: the slides built from the theme, the photos and the texts. */
export function SlidesStep({ offer, steps, language, view, reload, advance, go }: ScreenProps) {
  const calls = useStepCalls(offer.id, "slides", language, reload);
  const data = view.data as SlidesData | null;
  const { design, error, version } = useCarouselPages(data, view.updated_at);

  if (view.blocked_by) return <BlockedNotice view={view} offerId={offer.id} navigate={go} />;

  const build = () => {
    if (data && !window.confirm("Слайды соберутся заново из темы, фото и текстов. Правки, сделанные в редакторе, пропадут. Продолжить?")) return;
    void calls.generate();
  };
  const approve = async () => { if (await calls.approve()) await advance(); };
  const editor = data ? `/design/${data.design_id}?offer=${encodeURIComponent(offer.id)}` : null;

  return (
    <div class="flex flex-col gap-6">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="text-heading-2 text-foreground m-0">Слайды — {languageName(language ?? "").toLowerCase()}</h2>
          <p class="text-body-sm text-muted m-0 mt-1">Карусель собирается из темы, утверждённых фото и текстов. Любой слайд можно поправить в редакторе.</p>
        </div>
        <div class="flex flex-wrap gap-2">
          {editor && (
            <a class="btn btn-secondary no-underline" href={editor} onClick={(e) => { e.preventDefault(); go(editor); }}>
              <PenLine size={16} />
              Открыть в редакторе
            </a>
          )}
          <button class={`btn ${data ? "btn-secondary" : "btn-primary"}`} disabled={!!calls.busy} onClick={build}>
            {calls.busy === "generate" ? <LoaderCircle size={16} class="motion-safe:animate-spin" /> : <Hammer size={16} />}
            {data ? "Пересобрать" : "Собрать слайды"}
          </button>
        </div>
      </div>
      <LanguageTabs offerId={offer.id} steps={steps} step="slides" language={language} go={go} />
      <StepNotices view={view} busy={calls.busy} problem={calls.problem} onApprove={approve} regenerate={{ label: "Пересобрать", run: build }} />

      {!data ? (
        <div class="rounded-md border border-dashed border-border text-muted text-center px-6 py-12">
          <p class="text-body-sm m-0">Слайдов пока нет. Нажмите «Собрать слайды» — это быстро и без Claude.</p>
        </div>
      ) : error ? (
        <p class="text-body-sm text-danger m-0" role="alert">Не удалось загрузить слайды этой карусели.</p>
      ) : !design ? (
        <div class="h-[15rem] rounded-sm bg-surface-sunken" aria-busy="true" aria-label="Загрузка слайдов" />
      ) : (
        <ol class="flex gap-3 overflow-x-auto list-none p-0 m-0 pb-2" aria-label="Слайды">
          {design.pages.map((page, i) => (
            <li key={page.id} class="w-48 shrink-0 flex flex-col gap-1">
              <SlideImage src={slideSrc(data.carousel_id, i + 1, version)} alt={`Слайд ${i + 1}`} ratio={`${design.width} / ${design.height}`} />
              <span class="text-fine text-muted">{i + 1}. {KIND_LABELS[data.slides[i]] ?? "Слайд"}</span>
            </li>
          ))}
        </ol>
      )}

      <StepBar
        view={view}
        busy={calls.busy}
        approveLabel="Утвердить язык"
        onApprove={approve}
        approveHint={data ? null : "Сначала соберите слайды."}
      />
    </div>
  );
}
