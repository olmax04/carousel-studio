import { useEffect, useState } from "preact/hooks";
import { KeyRound, LoaderCircle, Sparkles } from "lucide-preact";
import { api, ApiError } from "../api";
import { pollGeneration, type Generation } from "../lib/generation-poll";
import { CarouselCard, type Carousel } from "./carousel-card";

interface OfferCarouselsProps {
  offerId: string | null;
  generation: Generation | null;
  carousels: Carousel[];
  navigate: (to: string) => void;
  /** Saves unsaved form edits first; false when the form has errors. */
  beforeGenerate: () => Promise<boolean>;
}

type Problem = { kind: "key" } | { kind: "message"; text: string };

const inProgress = (generation: Generation | null) => generation?.status === "queued" || generation?.status === "running";

/** Carousels newest generation first, grouped by the generation that made them. */
function byGeneration(carousels: Carousel[]) {
  const groups: Carousel[][] = [];
  for (const carousel of carousels) {
    const group = groups.find((g) => g[0].generation_id === carousel.generation_id);
    if (group) group.push(carousel);
    else groups.push([carousel]);
  }
  return groups;
}

export function OfferCarousels({ offerId, generation: initialGeneration, carousels: initialCarousels, navigate, beforeGenerate }: OfferCarouselsProps) {
  const [generation, setGeneration] = useState(initialGeneration);
  const [carousels, setCarousels] = useState(initialCarousels);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const running = inProgress(generation);

  useEffect(() => {
    if (!offerId || !generation || !running) return;
    const controller = new AbortController();
    pollGeneration(() => api<Generation>("GET", `/api/generations/${generation.id}`), { intervalMs: 2000, signal: controller.signal })
      .then(async (finished) => {
        setGeneration(finished);
        setCarousels(await api<Carousel[]>("GET", `/api/offers/${offerId}/carousels`));
      })
      .catch((e: Error) => {
        if (e.name !== "AbortError") setProblem({ kind: "message", text: `Не удалось узнать, как идёт генерация: ${e.message}` });
      });
    return () => controller.abort();
  }, [offerId, generation?.id, running]);

  const generate = async () => {
    if (!offerId) return;
    setProblem(null);
    if (!await beforeGenerate()) return;
    setStarting(true);
    try {
      const started = await api<{ generation: Generation }>("POST", `/api/offers/${offerId}/generate`);
      setGeneration(started.generation);
    } catch (e) {
      if (e instanceof ApiError && e.status === 503) setProblem({ kind: "key" });
      else if (e instanceof ApiError && e.status === 409) {
        setProblem({ kind: "message", text: "Генерация уже идёт — дождитесь, пока она закончится." });
        const detail = await api<{ generation: Generation | null }>("GET", `/api/offers/${offerId}`).catch(() => null);
        if (detail) setGeneration(detail.generation);
      } else setProblem({ kind: "message", text: `Генерация не запустилась: ${(e as Error).message}` });
    } finally {
      setStarting(false);
    }
  };

  const replace = (updated: Carousel) => setCarousels((list) => list.map((c) => (c.id === updated.id ? updated : c)));
  const [latest, ...older] = byGeneration(carousels);

  return (
    <section class="flex flex-col gap-4 min-w-0" aria-labelledby="carousels-title">
      <div class="flex items-center justify-between gap-3">
        <h2 id="carousels-title" class="text-heading-2 text-foreground m-0">Карусели</h2>
        <button class={`btn ${offerId ? "btn-primary" : "btn-secondary"}`} onClick={generate} disabled={!offerId || running || starting}>
          {running || starting ? <LoaderCircle size={16} class="motion-safe:animate-spin" /> : <Sparkles size={16} />}
          {carousels.length > 0 ? "Сгенерировать заново" : "Сгенерировать"}
        </button>
      </div>

      {problem?.kind === "key" && (
        <div class="rounded-md bg-warning-tint text-warning p-4 flex gap-3" role="alert">
          <KeyRound size={18} class="shrink-0 mt-0.5" />
          <div class="flex flex-col gap-1">
            <p class="text-heading-3 m-0">Генерация недоступна: нет ключа Anthropic</p>
            <p class="text-body-sm m-0">
              Добавьте <code class="font-mono">ANTHROPIC_API_KEY</code> в файл <code class="font-mono">.env</code> рядом с
              приложением и перезапустите сервер. Оффер уже сохранён.
            </p>
          </div>
        </div>
      )}
      {problem?.kind === "message" && <p class="text-body-sm text-danger m-0" role="alert">{problem.text}</p>}

      {running && (
        <p class="flex items-center gap-2 text-body-sm text-info m-0" role="status">
          <LoaderCircle size={14} class="motion-safe:animate-spin" />
          {generation?.status === "queued"
            ? "Генерация в очереди…"
            : "Claude подбирает обложку и порядок фото и пишет тексты. Обычно это занимает до минуты."}
        </p>
      )}
      {generation?.status === "failed" && (
        <p class="text-body-sm text-danger m-0" role="alert">
          Последняя генерация не удалась{generation.error ? `: ${generation.error}` : "."}
        </p>
      )}

      {!offerId ? (
        <div class="rounded-md border border-dashed border-border text-muted text-center px-6 py-12">
          <p class="text-body-sm m-0">Сохраните оффер — после этого здесь можно будет сгенерировать карусели.</p>
        </div>
      ) : !latest ? (
        !running && (
          <div class="rounded-md border border-dashed border-border text-muted text-center px-6 py-12">
            <p class="text-heading-3 text-foreground m-0 mb-1">Каруселей пока нет</p>
            <p class="text-body-sm m-0 max-w-[30rem] mx-auto">
              Claude выберет обложку и порядок фото и напишет тексты — по карусели на каждый язык оффера.
            </p>
          </div>
        )
      ) : (
        <>
          <div class="flex flex-col gap-4">
            {latest.map((carousel) => (
              <CarouselCard key={carousel.id} carousel={carousel} navigate={navigate} onChange={replace} />
            ))}
          </div>
          {older.length > 0 && (
            <details>
              <summary class="cursor-pointer text-label text-muted py-1">Предыдущие генерации: {older.length}</summary>
              <div class="flex flex-col gap-4 mt-3">
                {older.flat().map((carousel) => (
                  <CarouselCard key={carousel.id} carousel={carousel} navigate={navigate} onChange={replace} />
                ))}
              </div>
            </details>
          )}
        </>
      )}
    </section>
  );
}
