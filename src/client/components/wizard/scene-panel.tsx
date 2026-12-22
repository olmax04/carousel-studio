import { useEffect, useState } from "preact/hooks";
import { Check, CircleDashed, LoaderCircle, TriangleAlert, WandSparkles } from "lucide-preact";
import { api } from "../../api";
import type { Offer } from "../../lib/offer-form";
import type { Theme } from "./offer-wizard";

interface SceneView {
  needed: boolean;
  uses_ai: boolean;
  note: string | null;
  status: "none" | "generating" | "ready" | "stale" | "failed";
  requirements: { text: string; ok: boolean | null }[];
  parts: Record<string, string>;
  error: string | null;
}

const POLL_MS = 3000;

/** The scene of the offer's saved theme, read again while it is being made. */
export function useScene(offer: Offer, reload: () => Promise<unknown>) {
  const [view, setView] = useState<SceneView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const path = `/api/offers/${offer.id}/scene`;

  useEffect(() => {
    let active = true;
    api<SceneView>("GET", path)
      .then((next) => { if (active) { setView(next); setProblem(null); } })
      .catch((e: Error) => { if (active) setProblem(e.message); });
    return () => { active = false; };
  }, [path, offer.updated_at, offer.theme_design_id]);

  useEffect(() => {
    if (view?.status !== "generating") return;
    let active = true;
    const timer = setTimeout(() => {
      api<SceneView>("GET", path)
        .then(async (next) => {
          if (!active) return;
          setView(next);
          // A finished scene takes back the step's approval.
          if (next.status !== "generating") await reload().catch(() => {});
        })
        // A missed poll is asked again.
        .catch(() => { if (active) setView((current) => current && { ...current }); });
    }, POLL_MS);
    return () => { active = false; clearTimeout(timer); };
  }, [path, view]);

  const make = async () => {
    setProblem(null);
    try {
      setView(await api<SceneView>("POST", path));
    } catch (e) {
      setProblem((e as Error).message);
    }
  };
  return { view, problem, make };
}

const MARKS = {
  met: { icon: Check, tone: "text-success", label: "выполнено" },
  unmet: { icon: TriangleAlert, tone: "text-danger", label: "не выполнено" },
  open: { icon: CircleDashed, tone: "text-muted", label: "проверится при создании сцены" },
};

/** Under the themes: what the chosen one asks of the object, and the scene its cover is built from. */
export function ScenePanel({ theme, scene, saved, busy, save }: {
  theme: Theme;
  scene: ReturnType<typeof useScene>;
  /** The theme shown is the one saved with the offer, so its checks are known. */
  saved: boolean;
  busy: boolean;
  save: () => Promise<boolean>;
}) {
  const view = saved ? scene.view : null;
  const requirements = view?.requirements.length ? view.requirements : theme.requirements.map((text) => ({ text, ok: null }));
  const status = view?.status ?? "none";
  const generating = status === "generating";
  const make = async () => { if (await save()) await scene.make(); };
  // Layers of one frame are shown as one picture.
  const layers = ["scene_cutout", "scene_poster", "scene_digits"].flatMap((part) => (view?.parts[part] ? [view.parts[part]] : []));

  return (
    <div class="rounded-md border border-border p-4 flex flex-col gap-3 mt-3">
      <h3 class="text-heading-3 text-foreground m-0">Требования темы «{theme.name}»</h3>
      <ul class="list-none p-0 m-0 flex flex-col gap-1">
        {requirements.map(({ text, ok }) => {
          const { icon: Icon, tone, label } = MARKS[ok === null ? (status === "ready" ? "met" : "open") : ok ? "met" : "unmet"];
          return (
            <li key={text} class="flex items-start gap-2 text-body-sm text-foreground">
              <Icon size={16} class={`shrink-0 mt-0.5 ${tone}`} aria-label={label} />
              {text}
            </li>
          );
        })}
      </ul>
      {theme.scene && (
        <>
          <p class="text-body-sm text-muted m-0">
            {view && !view.uses_ai
              ? "Обложка собирается из ваших фото, без нейросети."
              : "Нейросеть отделяет дом от фона, а если над ним мало места, продлевает небо. Сам дом остаётся таким, как на фото."}
          </p>
          {layers.length > 0 && (
            <div class={`flex flex-wrap gap-3 ${status === "ready" ? "" : "opacity-50"}`}>
              {layers.map((url) => <img key={url} src={url} alt="Сцена для обложки" class="h-60 w-auto rounded-sm bg-surface-sunken" />)}
            </div>
          )}
          {generating && (
            <p class="flex items-center gap-2 text-body-sm text-info m-0" role="status">
              <LoaderCircle size={14} class="motion-safe:animate-spin" />
              Сцена создаётся. Это может занять несколько минут.
            </p>
          )}
          {view?.note && <p class="text-body-sm text-warning m-0" role="status">{view.note}</p>}
          {status === "stale" && <p class="text-body-sm text-warning m-0" role="status">Сцена устарела: изменились тема, фото или площадь.</p>}
          {(scene.problem ?? view?.error) && <p class="text-body-sm text-danger m-0" role="alert">{scene.problem ?? view?.error}</p>}
          <div>
            <button type="button" class={`btn ${status === "ready" ? "btn-secondary" : "btn-primary"}`}
              disabled={busy || generating || requirements.some(({ ok }) => ok === false)} onClick={() => void make()}>
              <WandSparkles size={16} />
              {status === "none" || status === "generating" ? "Создать сцену" : "Создать заново"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
