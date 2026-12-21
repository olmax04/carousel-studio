import { useEffect, useRef, useState } from "preact/hooks";
import { ImageOff, Import, Search, X } from "lucide-preact";
import { preferredVidoroTheme } from "../../shared/carousel-theme-ids";
import { api, ApiError } from "../api";
import type { Offer } from "../lib/offer-form";
import { countLine, importErrorText, IMPORTED_PHOTOS, objectsPath, partialImportText, summaryMeta, type VidoroSummary } from "../lib/vidoro";

interface Theme {
  id: string;
  name: string;
}

type Listing =
  | { state: "loading" }
  | { state: "ready"; items: VidoroSummary[]; total: number }
  | { state: "off" }
  | { state: "error"; message: string };

const FOCUSABLE = "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex='-1'])";

const photoNote = (count: number) =>
  count === 0 ? "без фото" : count > IMPORTED_PHOTOS ? `${count} фото, импортируются первые ${IMPORTED_PHOTOS}` : `${count} фото`;

/**
 * «Выбрать из VIDORO»: opens the picker; an import opens the offer it became.
 * canLeave is asked before the picker opens, since an import leaves the current page.
 */
export function VidoroButton({ navigate, canLeave, initialId = null }: { navigate: (to: string) => void; canLeave?: () => boolean; initialId?: string | null }) {
  const [open, setOpen] = useState(!!initialId);
  return (
    <>
      <button type="button" class="btn btn-secondary" aria-label="Выбрать из VIDORO" onClick={() => { if (!canLeave || canLeave()) setOpen(true); }}>
        <Import size={16} />
        <span><span class="max-sm:hidden">Выбрать из </span>VIDORO</span>
      </button>
      {open && <VidoroPicker exactId={initialId} navigate={navigate} onClose={() => setOpen(false)} />}
    </>
  );
}

function VidoroPicker({ navigate, onClose, exactId }: { navigate: (to: string) => void; onClose: () => void; exactId: string | null }) {
  const [query, setQuery] = useState("");
  const [listing, setListing] = useState<Listing>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [themes, setThemes] = useState<Theme[] | null>(null);
  const [themeId, setThemeId] = useState("");
  const [importing, setImporting] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [partial, setPartial] = useState<{ offer: Offer; failed: number; item: VidoroSummary } | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const firstLoad = useRef(true);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    (searchInput.current ?? panel.current)?.focus();
    return () => opener?.focus();
  }, []);

  useEffect(() => {
    let active = true;
    api<Theme[]>("GET", "/api/themes")
      .then((list) => {
        if (!active) return;
        setThemes(list);
        setThemeId(preferredVidoroTheme(list)?.id ?? "");
      })
      .catch(() => { if (active) setThemes([]); });
    return () => { active = false; };
  }, []);

  // Typing waits 250 ms before asking; an answer to an older query is dropped.
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      const request = exactId
        ? api<VidoroSummary>("GET", `/api/vidoro/objects/${encodeURIComponent(exactId)}`).then((item) => ({ items: [item], total: 1 }))
        : api<{ items: VidoroSummary[]; total: number }>("GET", objectsPath(query));
      request.then(({ items, total }) => { if (active) setListing({ state: "ready", items, total }); })
        .catch((e: Error) => {
          if (!active) return;
          setListing(e instanceof ApiError && e.status === 503 ? { state: "off" } : { state: "error", message: e.message });
        });
    }, firstLoad.current ? 0 : 250);
    firstLoad.current = false;
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, attempt, exactId]);

  // The search field is gone when VIDORO is not configured: focus stays in the dialog.
  useEffect(() => {
    if (listing.state === "off") closeButton.current?.focus();
  }, [listing.state]);

  const close = () => {
    if (!importing) onClose();
  };

  // On the document, not the panel: focus can fall out of it when a focused control unmounts or is disabled.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (!importing) onClose();
        return;
      }
      if (e.key !== "Tab" || !panel.current) return;
      const focusable = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const inside = panel.current.contains(document.activeElement);
      if (!first) {
        e.preventDefault();
        panel.current.focus();
      } else if (!inside || document.activeElement === (e.shiftKey ? first : last)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [importing, onClose]);

  const openOffer = (id: string) => {
    onClose();
    navigate(`/offers/${encodeURIComponent(id)}`);
  };

  const importObject = async (item: VidoroSummary) => {
    setImporting(item.id);
    setImportError(null);
    try {
      // The theme is for new offers; an imported one keeps the theme chosen on its page.
      const body = !item.imported_offer_id && themeId ? { theme_design_id: themeId } : undefined;
      const result = await api<{ offer: Offer; photos_failed: number }>("POST", `/api/vidoro/objects/${encodeURIComponent(item.id)}/import`, body);
      if (result.photos_failed) {
        setPartial({ offer: result.offer, failed: result.photos_failed, item: { ...item, imported_offer_id: result.offer.id } });
        setAttempt((n) => n + 1);
      } else {
        openOffer(result.offer.id);
      }
    } catch (e) {
      setImportError(e instanceof ApiError ? importErrorText(e.status, e.message) : `Не удалось импортировать: ${(e as Error).message}`);
      // What was imported may have changed: the list shows it again.
      setAttempt((n) => n + 1);
    } finally {
      setImporting(null);
    }
  };

  const retry = () => {
    setListing({ state: "loading" });
    setAttempt((n) => n + 1);
  };

  const noTheme = themes !== null && themes.length === 0;

  return (
    <div
      class="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-black/40 p-4 text-left"
      onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="vidoro-picker-title"
        tabIndex={-1}
        class="bg-surface rounded-lg shadow-float w-full max-w-[44rem] max-h-[min(44rem,calc(100dvh-2rem))] flex flex-col overflow-hidden outline-none"
      >
        <div class="flex items-center justify-between gap-3 h-12 shrink-0 px-4 border-b border-border">
          <h2 id="vidoro-picker-title" class="text-heading-2 text-foreground m-0">Объект из VIDORO</h2>
          <button ref={closeButton} type="button" class="btn btn-ghost btn-icon -mr-1.5" aria-label="Закрыть" disabled={!!importing} onClick={close}>
            <X size={16} />
          </button>
        </div>

        {listing.state === "off" ? (
          <div class="px-6 py-14 text-center max-w-[26rem] mx-auto">
            <p class="text-heading-3 text-foreground mb-1 m-0">VIDORO не подключён</p>
            <p class="text-body-sm text-muted m-0">
              Задайте <code>VIDORO_API_URL</code> в <code>.env</code> и перезапустите сервер.
            </p>
          </div>
        ) : (
          <>
            <div class="shrink-0 flex flex-col sm:flex-row sm:items-end gap-3 px-4 pt-3 pb-2">
              {exactId ? (
                <p class="flex-1 min-w-0 text-body-sm text-muted m-0">Оффер из CRM: <strong>{exactId}</strong></p>
              ) : (
              <div class="flex-1 min-w-0">
                <label class="field-label" for="vidoro-search">Поиск</label>
                <div class="relative">
                  <Search size={14} class="absolute left-2.5 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
                  <input
                    ref={searchInput}
                    id="vidoro-search"
                    type="search"
                    class="field pl-8"
                    placeholder="Код, название, город или тип"
                    autocomplete="off"
                    value={query}
                    onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
                  />
                </div>
              </div>
              )}
              <div class="sm:w-56">
                <label class="field-label" for="vidoro-theme">Тема новых офферов</label>
                <select
                  id="vidoro-theme"
                  class="field cursor-pointer"
                  value={themeId}
                  disabled={!themes || noTheme || !!importing}
                  onChange={(e) => setThemeId((e.target as HTMLSelectElement).value)}
                >
                  {!themes && <option value="">Загрузка…</option>}
                  {noTheme && <option value="">Нет тем</option>}
                  {themes?.map((theme) => <option key={theme.id} value={theme.id}>{theme.name}</option>)}
                </select>
              </div>
            </div>

            <div class="shrink-0 px-4 pb-2" role="status">
              {noTheme && <p class="text-fine text-muted m-0">Для нового оффера нужна тема: создайте шаблон со страницей Cover в редакторе.</p>}
              {listing.state === "ready" && <p class="text-fine text-muted m-0">{countLine(listing.items.length, listing.total, query)}</p>}
            </div>
            {importError && <p class="shrink-0 text-body-sm text-danger px-4 pb-2 m-0" role="alert">{importError}</p>}
            {partial && (
              <div class="mx-4 mb-2 p-3 border border-border rounded-sm shrink-0">
                <p class="text-body-sm text-foreground m-0" role="status">{partialImportText(partial.failed, partial.offer.photos.length)}</p>
                <div class="flex flex-wrap gap-2 mt-2">
                  <button type="button" class="btn btn-secondary" disabled={!!importing} onClick={() => importObject(partial.item)}>Повторить загрузку фото</button>
                  <button type="button" class="btn btn-primary" disabled={!!importing} onClick={() => openOffer(partial.offer.id)}>Открыть оффер</button>
                </div>
              </div>
            )}

            {listing.state === "loading" ? (
              <p class="text-body-sm text-muted py-14 text-center m-0" role="status">Загрузка объектов…</p>
            ) : listing.state === "error" ? (
              <div class="py-12 px-6 text-center" role="alert">
                <p class="text-heading-3 text-foreground mb-1 m-0">VIDORO не ответил</p>
                <p class="text-body-sm text-muted mb-4 m-0">{listing.message}</p>
                <button type="button" class="btn btn-secondary" onClick={retry}>Повторить</button>
              </div>
            ) : (
              <ul class="flex-1 min-h-0 overflow-y-auto list-none m-0 px-4 pb-2 divide-y divide-border">
                {listing.items.map((item) => {
                  const imported = !!item.imported_offer_id;
                  return (
                    <li key={item.id} class="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-2 py-2.5">
                      <div class="w-14 aspect-[4/5] shrink-0 rounded-sm overflow-hidden bg-surface-sunken flex items-center justify-center">
                        {item.photo ? (
                          <img src={item.photo} alt="" class="w-full h-full object-cover" loading="lazy" referrerpolicy="no-referrer" />
                        ) : (
                          <ImageOff size={16} class="text-faint" />
                        )}
                      </div>
                      <div class="flex-1 basis-[calc(100%-4.25rem)] sm:basis-auto min-w-0 flex flex-col gap-0.5">
                        <p class="text-label text-foreground truncate m-0">{item.title}</p>
                        {item.location && <p class="text-fine text-muted truncate m-0">{item.location}</p>}
                        <p class="text-fine text-foreground tabular-nums m-0">{summaryMeta(item)}</p>
                        <p class="text-fine text-faint m-0">{item.id}, {photoNote(item.photo_count)}</p>
                      </div>
                      <div class="w-full sm:w-auto shrink-0 flex sm:flex-col items-center sm:items-end justify-end gap-x-3 gap-y-1">
                        {imported && <span class="text-fine text-success">Уже импортирован</span>}
                        {exactId && item.imported_offer_id && (
                          <button type="button" class="btn btn-primary" disabled={!!importing}
                            onClick={() => openOffer(item.imported_offer_id!)}>
                            Открыть оффер
                          </button>
                        )}
                        <button
                          type="button"
                          class="btn btn-secondary"
                          disabled={!!importing || (!imported && noTheme)}
                          aria-busy={importing === item.id ? true : undefined}
                          onClick={() => importObject(item)}
                        >
                          {importing === item.id ? "Скачиваю фото…" : imported ? "Обновить из VIDORO" : "Импортировать"}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}
