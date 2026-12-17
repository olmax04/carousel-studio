import { useEffect, useState } from "preact/hooks";
import { ImageOff, Plus } from "lucide-preact";
import { api } from "../api";
import type { Offer } from "../lib/offer-form";
import type { Generation } from "../lib/generation-poll";
import { formatPrice } from "../lib/offer-labels";
import type { Carousel } from "./carousel-card";
import { ScreenHeader } from "./screen-header";
import { VidoroButton } from "./vidoro-picker";

type OfferDetail = Offer & { generation: Generation | null; carousels: Carousel[] };

/** One line about the offer's carousels: what the latest generation is doing or how many are approved. */
function carouselSummary(detail: OfferDetail | undefined) {
  if (!detail) return { text: " ", tone: "text-faint" };
  const { generation, carousels } = detail;
  if (!generation) return { text: "Карусели ещё не создавались", tone: "text-faint" };
  if (generation.status === "queued" || generation.status === "running") return { text: "Идёт генерация…", tone: "text-info" };
  if (generation.status === "failed") return { text: "Генерация не удалась", tone: "text-danger" };
  const latest = carousels.filter((carousel) => carousel.generation_id === generation.id);
  const approved = latest.filter((carousel) => carousel.status === "approved").length;
  return approved === latest.length
    ? { text: `Все карусели утверждены: ${approved}`, tone: "text-success" }
    : { text: `Утверждено ${approved} из ${latest.length}`, tone: "text-muted" };
}

export function OffersList({ navigate }: { navigate: (to: string) => void }) {
  const [offers, setOffers] = useState<Offer[] | null>(null);
  const [details, setDetails] = useState<Record<string, OfferDetail>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api<Offer[]>("GET", "/api/offers")
      .then((list) => {
        if (!active) return;
        setOffers(list);
        // The list has no generation state; each offer's page does.
        for (const offer of list) {
          api<OfferDetail>("GET", `/api/offers/${offer.id}`)
            .then((detail) => { if (active) setDetails((prev) => ({ ...prev, [offer.id]: detail })); })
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
              Оффер — это объект с фото, ценой и описанием. Из него Claude соберёт карусель на каждый выбранный язык.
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
                const summary = carouselSummary(details[offer.id]);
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
                        <p class="text-fine text-faint m-0 mt-1">{offer.languages.map((code) => code.toUpperCase()).join(" ")}</p>
                        <p class={`text-fine m-0 ${summary.tone}`}>{summary.text}</p>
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
