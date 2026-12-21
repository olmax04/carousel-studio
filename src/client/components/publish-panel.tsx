import { useCallback, useEffect, useState } from "preact/hooks";
import { CalendarClock, ExternalLink, LoaderCircle, Send, TriangleAlert } from "lucide-preact";

// Publishing one carousel (one language) to Instagram: now or at a set time, the
// publications so far with their status and post link. Meant for the "Публикация"
// step of the offer flow; it needs only the carousel id and whether it is approved.

type PublicationStatus = "scheduled" | "publishing" | "published" | "failed" | "cancelled";

interface Publication {
  id: string;
  status: PublicationStatus;
  scheduled_at: string;
  permalink: string | null;
  error: string | null;
  published_at: string | null;
}

interface PublishPanelProps {
  carouselId: string;
  /** Slides and caption of this language approved; otherwise the actions are disabled. */
  approved: boolean;
}

const STATUS_LABELS: Record<PublicationStatus, string> = {
  scheduled: "Запланирована",
  publishing: "Публикуется…",
  published: "Опубликована",
  failed: "Ошибка",
  cancelled: "Отменена",
};

const STATUS_CLASSES: Record<PublicationStatus, string> = {
  scheduled: "bg-surface-sunken text-muted",
  publishing: "bg-surface-sunken text-muted",
  published: "bg-success-tint text-success",
  failed: "bg-danger-tint text-danger",
  cancelled: "bg-surface-sunken text-faint",
};

const formatTime = (iso: string) => new Date(iso).toLocaleString("ru-RU", { dateStyle: "medium", timeStyle: "short" });

/** A datetime-local value (local time) an hour from now, rounded to the minute. */
function inAnHour() {
  const date = new Date(Date.now() + 60 * 60 * 1000);
  date.setSeconds(0, 0);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

async function readError(response: Response) {
  const body = await response.json().catch(() => null) as { error?: string } | null;
  return body?.error ?? `Ошибка сервера (${response.status})`;
}

export function PublishPanel({ carouselId, approved }: PublishPanelProps) {
  const [publications, setPublications] = useState<Publication[] | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [at, setAt] = useState(inAnHour);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [status, list] = await Promise.all([
      fetch("/api/instagram/status").then((r) => (r.ok ? r.json() as Promise<{ configured: boolean; missing: string[] }> : null)).catch(() => null),
      fetch(`/api/carousels/${carouselId}/publications`).then((r) => (r.ok ? r.json() as Promise<Publication[]> : null)).catch(() => null),
    ]);
    if (status) setMissing(status.configured ? [] : status.missing);
    if (list) setPublications(list);
  }, [carouselId]);

  useEffect(() => {
    void load();
  }, [load]);

  // While one is under way, follow it; a scheduled one is checked every 30 s.
  const active = publications?.some((p) => p.status === "publishing" || p.status === "scheduled");
  const running = publications?.some((p) => p.status === "publishing" || (p.status === "scheduled" && Date.parse(p.scheduled_at) <= Date.now()));
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => void load(), running ? 3000 : 30_000);
    return () => clearInterval(timer);
  }, [active, running, load]);

  const publish = async (when?: string) => {
    if (!when && !confirm("Пост будет опубликован в Instagram сейчас и сразу станет виден всем. Продолжить?")) return;
    setBusy(true);
    setError(null);
    const response = await fetch(`/api/carousels/${carouselId}/publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(when ? { at: new Date(when).toISOString() } : {}),
    }).catch(() => null);
    setBusy(false);
    if (!response) setError("Сервер недоступен.");
    else if (!response.ok) setError(await readError(response));
    await load();
  };

  const cancel = async (id: string) => {
    setError(null);
    const response = await fetch(`/api/publications/${id}`, { method: "DELETE" }).catch(() => null);
    if (!response) setError("Сервер недоступен.");
    else if (!response.ok) setError(await readError(response));
    await load();
  };

  const configured = missing.length === 0;
  const published = publications?.some((p) => p.status === "published");
  const disabled = busy || !approved || !configured || Boolean(active) || Boolean(published);

  return (
    <section class="card p-4 flex flex-col gap-3" aria-label="Публикация в Instagram">
      <h4 class="text-heading-3 text-foreground m-0">Публикация в Instagram</h4>

      {!configured && (
        <p class="text-body-sm text-danger m-0" role="alert">
          Публикация не настроена. Задайте в .env и перезапустите сервер: {missing.join("; ")}.
        </p>
      )}
      {configured && !approved && (
        <p class="text-body-sm text-muted m-0">Утвердите слайды и подпись этого языка, чтобы публиковать.</p>
      )}

      <div class="rounded-sm bg-warning-tint text-warning px-3 py-2 flex gap-2 items-start">
        <TriangleAlert size={16} class="shrink-0 mt-0.5" />
        <p class="text-body-sm m-0">
          Публикует сам сервер Carousel Studio: в запланированное время он должен быть запущен, иначе пост выйдет
          после следующего запуска. Пост в Instagram публичный.
        </p>
      </div>

      <div class="flex flex-wrap items-end gap-2">
        <button class="btn btn-primary" disabled={disabled} aria-busy={busy} onClick={() => void publish()}>
          {busy ? <LoaderCircle size={14} class="motion-safe:animate-spin" /> : <Send size={14} />}
          Опубликовать сейчас
        </button>
        <div class="flex flex-col gap-1">
          <label class="field-label" for={`publish-at-${carouselId}`}>Или в</label>
          <input
            id={`publish-at-${carouselId}`}
            type="datetime-local"
            class="field"
            value={at}
            min={new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16)}
            onInput={(event) => setAt((event.target as HTMLInputElement).value)}
          />
        </div>
        <button class="btn btn-secondary" disabled={disabled || !at} onClick={() => void publish(at)}>
          <CalendarClock size={14} />
          Запланировать
        </button>
      </div>
      {error && <p class="text-fine text-danger m-0" role="alert">{error}</p>}

      {publications && publications.length > 0 && (
        <ul class="list-none p-0 m-0 flex flex-col gap-2" aria-label="Публикации">
          {publications.map((p) => (
            <li key={p.id} class="flex flex-col gap-1 border-t border-border pt-2">
              <div class="flex flex-wrap items-center gap-2">
                <span class={`text-fine font-medium px-2 py-0.5 rounded-xs ${STATUS_CLASSES[p.status]}`}>{STATUS_LABELS[p.status]}</span>
                <span class="text-body-sm text-muted">
                  {p.status === "published" && p.published_at ? formatTime(p.published_at) : formatTime(p.scheduled_at)}
                </span>
                {p.permalink && (
                  <a class="text-body-sm inline-flex items-center gap-1" href={p.permalink} target="_blank" rel="noopener noreferrer">
                    Открыть пост <ExternalLink size={12} />
                  </a>
                )}
                {p.status === "scheduled" && (
                  <button class="btn btn-ghost ml-auto" onClick={() => void cancel(p.id)}>Отменить</button>
                )}
              </div>
              {p.error && <p class={`text-fine m-0 ${p.status === "failed" ? "text-danger" : "text-muted"}`}>{p.error}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
