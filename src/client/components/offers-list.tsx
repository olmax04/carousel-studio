import { useEffect, useState } from "preact/hooks";
import { ImageOff, Plus } from "lucide-preact";
import { api } from "../api";
import type { Offer } from "../lib/offer-form";
import { formatPrice, languageName } from "../lib/offer-labels";
import { offerProgress, type StepView } from "../lib/wizard-steps";
import { ScreenHeader } from "./screen-header";
import { VidoroButton } from "./vidoro-picker";

/** Where the offer is in the wizard: «Шаг 4 из 7 · Тексты», and which languages are done. */
function Progress({ steps }: { steps: StepView[] | undefined }) {
  if (!steps) return <p class="text-fine text-faint m-0 mt-1">&nbsp;</p>;
  const progress = offerProgress(steps);
  const finished = progress.step === "publish" && progress.languages.every((l) => l.done);
  return (
    <div class="flex flex-col gap-1 mt-1">
      <p class={`text-fine m-0 ${finished ? "text-success" : "text-muted"}`}>
        {finished ? "Все карусели утверждены" : `Шаг ${progress.number} из ${progress.total} · ${progress.label}`}
      </p>
      <div class="h-1 rounded-full bg-surface-sunken overflow-hidden" aria-hidden="true">
        <div class={`h-full ${finished ? "bg-success-solid" : "bg-primary"}`} style={{ width: `${((progress.number - (finished ? 0 : 1)) / progress.total) * 100}%` }} />
      </div>
      <p class="flex gap-1.5 m-0">
        {progress.languages.map(({ language, done }) => (
          <span key={language} class={`text-fine font-medium uppercase ${done ? "text-success" : "text-faint"}`}
            title={`${languageName(language)}: ${done ? "карусель утверждена" : "в работе"}`}>
            {language}{done ? " ✓" : ""}
          </span>
        ))}
      </p>
    </div>
  );
}

export function OffersList({ navigate }: { navigate: (to: string) => void }) {
  const [offers, setOffers] = useState<Offer[] | null>(null);
  const [progress, setProgress] = useState<Record<string, StepView[]>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api<Offer[]>("GET", "/api/offers")
      .then((list) => {
        if (!active) return;
        setOffers(list);
        // The list has no step state; each offer's steps do.
        for (const offer of list) {
          api<{ steps: StepView[] }>("GET", `/api/offers/${offer.id}/steps`)
            .then(({ steps }) => { if (active) setProgress((prev) => ({ ...prev, [offer.id]: steps })); })
            .catch(() => {});
        }
      })
      .catch((e: Error) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, []);

  const open = (to: string) => (e: Event) => {
    e.preventDefault();
    navigate(to);
  };

  return (
    <div class="h-full overflow-y-auto bg-background">
      <ScreenHeader navigate={navigate} back={{ to: "/", label: "Дизайны" }} title="Карусели">
        {offers && offers.length > 0 && (
          <>
            <VidoroButton navigate={navigate} />
            <a class="btn btn-primary no-underline" href="/offers/new" onClick={open("/offers/new")}>
              <Plus size={16} />
              Новый оффер
            </a>
          </>
        )}
      </ScreenHeader>

      <div class="max-w-[80rem] mx-auto px-6 py-6">
        {error ? (
          <div class="text-center py-20" role="alert">
            <p class="text-heading-3 text-foreground mb-1">Не удалось загрузить офферы</p>
            <p class="text-body-sm text-muted mb-4">{error}</p>
            <button class="btn btn-secondary" onClick={() => window.location.reload()}>Обновить страницу</button>
          </div>
        ) : !offers ? (
          <p class="text-body-sm text-muted py-20 text-center" role="status">Загрузка…</p>
        ) : offers.length === 0 ? (
          <div class="text-center py-20 max-w-[26rem] mx-auto">
            <p class="text-heading-3 text-foreground mb-1">Офферов пока нет</p>
            <p class="text-body-sm text-muted mb-4">
              Оффер — это объект с фото, ценой и описанием. Карусель собирается по шагам — объект, фото, дизайн, тексты, слайды, подпись — и каждый шаг вы утверждаете сами.
            </p>
            <div class="flex items-center justify-center gap-2">
              <VidoroButton navigate={navigate} />
              <a class="btn btn-primary no-underline" href="/offers/new" onClick={open("/offers/new")}>
                <Plus size={16} />
                Новый оффер
              </a>
            </div>
          </div>
        ) : (
          <>
            <h2 class="text-heading-2 text-foreground mb-3 m-0">Офферы</h2>
            <ul class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 list-none p-0 m-0">
              {offers.map((offer) => {
                return (
                  <li key={offer.id}>
                    <a
                      class="card is-interactive flex flex-col no-underline text-foreground h-full"
                      href={`/offers/${offer.id}`}
                      onClick={open(`/offers/${offer.id}`)}
                    >
                      <div class="aspect-[4/5] bg-surface-sunken flex items-center justify-center">
                        {offer.photos[0] ? (
                          <img src={offer.photos[0]} alt="" class="w-full h-full object-cover" loading="lazy" />
                        ) : (
                          <ImageOff size={20} class="text-faint" />
                        )}
                      </div>
                      <div class="flex-1 flex flex-col gap-0.5 px-2.5 py-2 border-t border-border">
                        <p class="text-label text-foreground line-clamp-2 break-words m-0">{offer.title}</p>
                        {offer.location && <p class="text-fine text-muted truncate m-0">{offer.location}</p>}
                        <p class="text-fine text-foreground tabular-nums m-0">
                          {[offer.kind === "rent" ? "Аренда" : "Продажа", formatPrice(offer.price, offer.currency)].filter(Boolean).join(", ")}
                        </p>
                        <Progress steps={progress[offer.id]} />
                      </div>
                    </a>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
