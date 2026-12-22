import { Check, Instagram } from "lucide-preact";
import type { Offer } from "../../lib/offer-form";
import { languageName } from "../../lib/offer-labels";
import { stepPath } from "../../lib/routes";
import { SERVER_STEPS, STEP_LABELS, findStep, languageDone, stepLanguages, type SlidesData, type StepView } from "../../lib/wizard-steps";
import { ZipDownloadButton } from "../zip-download-button";

/** Step 7: the approved carousels, ready to download; publishing to Instagram comes later. */
export function PublishStep({ offer, steps, go }: { offer: Offer; steps: StepView[]; go: (to: string) => void }) {
  const languages = stepLanguages(steps);
  const anyDone = languages.some((language) => languageDone(steps, language));

  return (
    <div class="flex flex-col gap-6 max-w-[48rem]">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="text-heading-2 text-foreground m-0">Публикация</h2>
          <p class="text-body-sm text-muted m-0 mt-1">
            ZIP со слайдами в JPEG, подписью и описаниями слайдов — для каждой утверждённой карусели.
          </p>
        </div>
        {anyDone && <ZipDownloadButton href={`/api/offers/${encodeURIComponent(offer.id)}/export`} label="Скачать все утверждённые" iconSize={16} align="end" />}
      </div>

      <ul class="list-none p-0 m-0 flex flex-col gap-2">
        {languages.map((language) => {
          const done = languageDone(steps, language);
          const carousel = (findStep(steps, "slides", language)?.data as SlidesData | null)?.carousel_id;
          const pending = SERVER_STEPS.find((step) => findStep(steps, step, language)?.status !== "approved");
          const to = pending ? stepPath(offer.id, pending, language) : null;
          return (
            <li key={language} class="card p-3 flex flex-wrap items-center gap-3">
              <span class="text-heading-3 text-foreground min-w-[8rem]">{languageName(language)}</span>
              {done && carousel ? (
                <>
                  <span class="flex items-center gap-1 text-body-sm text-success"><Check size={14} />Утверждена</span>
                  <span class="flex-1" />
                  <ZipDownloadButton href={`/api/carousels/${encodeURIComponent(carousel)}/export`} label="Скачать ZIP" align="end" />
                </>
              ) : (
                <>
                  <span class="text-body-sm text-muted">Не готова{pending ? `: ждёт шаг «${STEP_LABELS[pending]}»` : ""}</span>
                  <span class="flex-1" />
                  {to && <a class="btn btn-secondary no-underline" href={to} onClick={(e) => { e.preventDefault(); go(to); }}>Перейти</a>}
                </>
              )}
            </li>
          );
        })}
      </ul>

      <div class="rounded-md border border-dashed border-border text-muted px-4 py-3 flex items-center gap-3">
        <Instagram size={18} class="shrink-0" />
        <p class="text-body-sm m-0">Публикация прямо в Instagram появится здесь позже.</p>
      </div>
    </div>
  );
}
