import { useState } from "preact/hooks";
import { ArrowLeftRight, Ban, ListOrdered, LoaderCircle, Pin, Sparkles, Star, Undo2, X } from "lucide-preact";
import {
  NO_PREFS, defaultPhotoPlan, excludePhoto, includePhoto, makeCover, noteOf, pinCover, roleLabel, roleOf, swapPhotos,
  type PhotoPlan, type PhotoPrefs, type PhotoRole,
} from "../../lib/photo-plan";
import type { ScreenProps } from "./offer-wizard";
import { BlockedNotice, StepBar, StepNotices, useStepCalls } from "./step-ui";

const BADGE: Record<PhotoRole["kind"], string> = {
  cover: "bg-primary text-on-primary",
  pair: "bg-accent-tint text-accent-text",
  cta: "bg-info-tint text-info",
  panorama: "bg-info-tint text-info",
  excluded: "bg-danger-tint text-danger",
  unused: "bg-surface-sunken text-muted",
};

/** Step 2: which photo is the cover, which go in pairs, which one closes the carousel. */
export function PhotosStep({ offer, view, reload, advance, go }: ScreenProps) {
  const calls = useStepCalls(offer.id, "photos", null, reload);
  const count = offer.photos.length;
  const plan = view.data as PhotoPlan | null;
  /** What is fixed for the next selection when there is no plan yet. */
  const [prefs, setPrefs] = useState<PhotoPrefs>(plan?.prefs ?? NO_PREFS);
  /** The photo picked to swap with the next one clicked. */
  const [swapping, setSwapping] = useState<number | null>(null);
  const generating = view.status === "generating";
  const busy = !!calls.busy || generating;

  if (view.blocked_by) return <BlockedNotice view={view} offerId={offer.id} navigate={go} />;

  const currentPrefs = plan?.prefs ?? prefs;
  const savePlan = (next: PhotoPlan | null) => {
    setSwapping(null);
    if (next && next !== plan) void calls.edit({ ...next });
  };
  const choose = () => void calls.generate({ prefs: currentPrefs });
  const byHand = () => savePlan(defaultPhotoPlan(count, currentPrefs));

  const pick = (index: number) => {
    if (!plan) return;
    if (swapping === null) setSwapping(index);
    else if (swapping === index) setSwapping(null);
    else savePlan(swapPhotos(plan, swapping, index, count));
  };

  /** Without a plan, the person can pin a cover and leave photos out before asking Claude. */
  const togglePref = (index: number, kind: "cover" | "exclude") => {
    setPrefs((p) => kind === "cover"
      ? { cover: p.cover === index ? null : index, excluded: p.excluded.filter((i) => i !== index) }
      : { cover: p.cover === index ? null : p.cover, excluded: p.excluded.includes(index) ? p.excluded.filter((i) => i !== index) : [...p.excluded, index] });
  };

  const approve = async () => { if (await calls.approve()) await advance(); };
  const approveHint = !plan ? "Сначала подберите фото или расставьте их по порядку." : null;

  return (
    <div class="flex flex-col gap-6">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="text-heading-2 text-foreground m-0">Фото</h2>
          <p class="text-body-sm text-muted m-0 mt-1 max-w-[44rem]">
            {plan
              ? "Обложка, пары для слайдов галереи и фото финального слайда. Чтобы поменять два фото местами, нажмите «Поменять» на одном и затем на другом."
              : "Claude выберет обложку, разложит фото по парам и объяснит выбор. Можно заранее закрепить обложку и исключить лишние фото."}
          </p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button class="btn btn-secondary" disabled={busy} onClick={byHand} title="Обложка — первое фото, дальше пары по порядку">
            <ListOrdered size={16} />
            {plan ? "Расставить по порядку" : "Расставить вручную"}
          </button>
          <button class="btn btn-primary" disabled={busy} onClick={choose}>
            {calls.busy === "generate" || generating ? <LoaderCircle size={16} class="motion-safe:animate-spin" /> : <Sparkles size={16} />}
            {plan ? "Подобрать заново" : "Подобрать фото"}
          </button>
        </div>
      </div>
      {plan && (currentPrefs.cover !== null || currentPrefs.excluded.length > 0) && (
        <p class="text-fine text-muted m-0 -mt-3">
          Для нового подбора: {[
            currentPrefs.cover !== null ? `обложка — фото ${currentPrefs.cover + 1}` : null,
            currentPrefs.excluded.length ? `исключены ${currentPrefs.excluded.map((i) => i + 1).join(", ")}` : null,
          ].filter(Boolean).join("; ")}.
        </p>
      )}

      <StepNotices view={view} busy={calls.busy} problem={calls.problem} onApprove={approve} regenerate={{ label: "Подобрать заново", run: choose }}
        generatingText="Claude смотрит фото: выбирает обложку, пары и финал. Обычно это занимает до минуты." />

      {count === 0 ? (
        <p class="text-body-sm text-muted m-0">У оффера нет фото — добавьте их на шаге «Объект».</p>
      ) : (
        <ul class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 list-none p-0 m-0">
          {offer.photos.map((url, index) => {
            const role: PhotoRole = plan ? roleOf(plan, index)
              : prefs.cover === index ? { kind: "cover" } : prefs.excluded.includes(index) ? { kind: "excluded" } : { kind: "unused" };
            const note = plan ? noteOf(plan, index) : "";
            const picked = swapping === index;
            return (
              <li key={url} class={`card p-0 overflow-hidden flex flex-col ${picked ? "ring-2 ring-primary" : ""} ${role.kind === "excluded" ? "opacity-60" : ""}`}>
                <div class="relative aspect-[4/5] bg-surface-sunken">
                  <img src={url} alt={`Фото ${index + 1}`} class="w-full h-full object-cover" loading="lazy" />
                  <span class="absolute top-1.5 left-1.5 text-fine font-medium px-1.5 py-0.5 rounded-xs bg-surface/90 text-foreground tabular-nums">{index + 1}</span>
                  {(plan || role.kind !== "unused") && (
                    <span class={`absolute bottom-1.5 left-1.5 text-fine font-medium px-1.5 py-0.5 rounded-xs ${BADGE[role.kind]}`}>
                      {plan ? roleLabel(role) : role.kind === "cover" ? "обложка (закреплена)" : "исключено"}
                    </span>
                  )}
                </div>
                <div class="flex-1 flex flex-col gap-2 p-2">
                  {note && <p class="text-fine text-muted m-0 line-clamp-4" title={note}>{note}</p>}
                  <div class="mt-auto flex flex-wrap gap-1">
                    {plan ? (
                      <>
                        {role.kind !== "excluded" && (
                          <button class={`btn ${picked ? "btn-primary" : "btn-ghost"} h-7 px-2 text-fine`} disabled={busy} onClick={() => pick(index)}
                            aria-pressed={picked} title={swapping !== null && !picked ? `Поменять с фото ${swapping + 1}` : "Поменять местами с другим фото"}>
                            <ArrowLeftRight size={12} />
                            {picked ? "Отмена" : swapping !== null ? "Сюда" : "Поменять"}
                          </button>
                        )}
                        {role.kind === "cover" ? (
                          <button class="btn btn-ghost h-7 px-2 text-fine" disabled={busy} onClick={() => savePlan(pinCover(plan, plan.prefs.cover === null))}
                            aria-pressed={plan.prefs.cover !== null} title="Закреплённая обложка останется при новом подборе">
                            <Pin size={12} />
                            {plan.prefs.cover !== null ? "Закреплена" : "Закрепить"}
                          </button>
                        ) : (
                          <button class="btn btn-ghost h-7 px-2 text-fine" disabled={busy} onClick={() => savePlan(makeCover(plan, index, count))}>
                            <Star size={12} />
                            Обложкой
                          </button>
                        )}
                        {role.kind === "excluded" ? (
                          <button class="btn btn-ghost h-7 px-2 text-fine" disabled={busy} onClick={() => savePlan(includePhoto(plan, index, count))}>
                            <Undo2 size={12} />
                            Вернуть
                          </button>
                        ) : role.kind !== "cover" && (
                          <button class="btn btn-ghost h-7 px-2 text-fine" disabled={busy} onClick={() => savePlan(excludePhoto(plan, index, count))}>
                            <Ban size={12} />
                            Исключить
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <button class="btn btn-ghost h-7 px-2 text-fine" disabled={busy} aria-pressed={prefs.cover === index} onClick={() => togglePref(index, "cover")}>
                          {prefs.cover === index ? <X size={12} /> : <Star size={12} />}
                          {prefs.cover === index ? "Не закреплять" : "Обложкой"}
                        </button>
                        <button class="btn btn-ghost h-7 px-2 text-fine" disabled={busy} aria-pressed={prefs.excluded.includes(index)} onClick={() => togglePref(index, "exclude")}>
                          {prefs.excluded.includes(index) ? <Undo2 size={12} /> : <Ban size={12} />}
                          {prefs.excluded.includes(index) ? "Вернуть" : "Исключить"}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <StepBar
        view={view}
        busy={calls.busy}
        approveLabel="Утвердить фото"
        onApprove={approve}
        approveHint={approveHint}
      />
    </div>
  );
}
