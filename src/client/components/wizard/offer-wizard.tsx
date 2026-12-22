import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../../api";
import { useOfferSteps } from "../../hooks/use-offer-steps";
import type { BrandKit } from "../../types";
import type { Language, Offer } from "../../lib/offer-form";
import { stepLanguage, stepPath } from "../../lib/routes";
import { firstPending, findStep, screenLanguage, STEP_LABELS, type ExtraText, type ServerStep, type StepView, type WizardStep } from "../../lib/wizard-steps";
import { ScreenHeader } from "../screen-header";
import { CaptionStep } from "./caption-step";
import { DesignStep } from "./design-step";
import { ObjectStep } from "./object-step";
import { PhotosStep } from "./photos-step";
import { PublishStep } from "./publish-step";
import { SlidesStep } from "./slides-step";
import { Stepper } from "./stepper";
import { TextsStep } from "./texts-step";

export interface Theme {
  id: string;
  name: string;
  width: number;
  height: number;
  /** What the theme asks of the object, in words. */
  requirements: string[];
  /** Its cover is built around a generated scene. */
  scene: boolean;
  /** Optional texts it shows beyond the ones every theme has. */
  extra_texts: ExtraText[];
}

/** What every step screen gets. */
export interface ScreenProps {
  offer: Offer;
  steps: StepView[];
  /** The language a per-language screen shows; null on the shared ones. */
  language: Language | null;
  /** The screen's own step, as the server keeps it. */
  view: StepView;
  themes: Theme[];
  brandKits: BrandKit[];
  /** Reads the steps again. */
  reload: () => Promise<StepView[]>;
  /** After an approval: reads the steps and goes to the next step not approved. */
  advance: () => Promise<void>;
  /** Goes somewhere in the app, asking first when the screen has unsaved changes. */
  go: (to: string) => void;
  /** The screen tells whether it has unsaved changes. */
  setDirty: (dirty: boolean) => void;
  onOfferSaved: (offer: Offer) => void;
}

interface Loaded {
  themes: Theme[];
  brandKits: BrandKit[];
  offer: Offer | null;
}

interface OfferWizardProps {
  offerId: string | null;
  step: WizardStep | null;
  search: string;
  /** A VIDORO object to open the picker on (/offers/new?vidoro=…). */
  sourceId?: string | null;
  navigate: (to: string, options?: { replace?: boolean }) => void;
}

/** An offer made step by step: object → photos → design → texts → slides → caption → publish. */
export function OfferWizard({ offerId, step, search, sourceId = null, navigate }: OfferWizardProps) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { steps, error: stepsError, reload } = useOfferSteps(offerId);
  const [dirty, setDirtyState] = useState(false);
  const dirtyRef = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);
  const setDirty = (value: boolean) => {
    dirtyRef.current = value;
    setDirtyState(value);
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      api<Theme[]>("GET", "/api/themes"),
      api<BrandKit[]>("GET", "/api/brand-kits"),
      offerId ? api<Offer>("GET", `/api/offers/${offerId}`) : Promise.resolve(null),
    ])
      .then(([themes, brandKits, offer]) => { if (active) setLoaded({ themes, brandKits, offer }); })
      .catch((e: Error) => { if (active) setLoadError(e.message); });
    return () => { active = false; };
  }, [offerId]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // /offers/{id} opens the first step that is not approved.
  useEffect(() => {
    if (offerId && step === null && steps) {
      const place = firstPending(steps);
      navigate(stepPath(offerId, place.step, place.language), { replace: true });
    }
  }, [offerId, step, steps]);

  // Each step opens at its top.
  useEffect(() => scroller.current?.scrollTo({ top: 0 }), [step, search]);

  /** Leaving a screen asks first while it has unsaved changes. */
  const canLeave = () => !dirtyRef.current || window.confirm("Изменения на этом шаге не сохранены. Уйти без сохранения?");
  const go = (to: string) => {
    if (!canLeave()) return;
    setDirty(false);
    navigate(to);
  };

  const advance = async () => {
    if (!offerId) return;
    const next = firstPending(await reload());
    setDirty(false);
    navigate(stepPath(offerId, next.step, next.language));
  };

  const offer = loaded?.offer ?? null;
  const title = offerId ? (offer?.title ?? "Оффер") : "Новый оффер";
  const header = (
    <ScreenHeader navigate={go} back={{ to: "/offers", label: "Карусели" }} title={title}>
      {dirty && <span class="text-fine text-muted">Есть несохранённые изменения</span>}
    </ScreenHeader>
  );
  const error = loadError ?? stepsError;
  // A file dropped anywhere but the photo block would open in the tab and lose the screen.
  const ignoreDrop = (e: DragEvent) => e.preventDefault();

  if (error || !loaded || (offerId && (!steps || step === null))) {
    return (
      <div class="h-full overflow-y-auto bg-background">
        {header}
        {error ? (
          <div class="text-center py-20" role="alert">
            <p class="text-heading-3 text-foreground mb-1">{error === "Not found" ? "Такого оффера нет" : "Не удалось открыть оффер"}</p>
            <p class="text-body-sm text-muted mb-4">{error === "Not found" ? "Возможно, его удалили." : error}</p>
            <a class="btn btn-secondary no-underline" href="/offers" onClick={(e) => { e.preventDefault(); navigate("/offers"); }}>
              К списку офферов
            </a>
          </div>
        ) : (
          <p class="text-body-sm text-muted py-20 text-center" role="status">Загрузка…</p>
        )}
      </div>
    );
  }

  if (!offerId || !offer || !steps || step === null) {
    // A new offer: only its facts, until it is created.
    return (
      <div class="h-full overflow-y-auto bg-background" onDragOver={ignoreDrop} onDrop={ignoreDrop}>
        {header}
        <main class="max-w-[52rem] mx-auto px-6 py-6">
          <ObjectStep
            offer={null}
            view={null}
            themes={loaded.themes}
            sourceId={sourceId}
            navigate={navigate}
            setDirty={setDirty}
            canLeave={canLeave}
            onCreated={(created) => { setDirty(false); navigate(`/offers/${created.id}`); }}
          />
        </main>
      </div>
    );
  }

  const language = screenLanguage(steps, step, stepLanguage(search));
  const view = step === "publish" ? null : findStep(steps, step as ServerStep, language);
  const onOfferSaved = (saved: Offer) => {
    setLoaded((prev) => (prev ? { ...prev, offer: saved } : prev));
    void reload().catch(() => {});
  };
  const props = (v: StepView): ScreenProps => ({
    offer, steps, language, view: v, themes: loaded.themes, brandKits: loaded.brandKits, reload, advance, go, setDirty, onOfferSaved,
  });

  let screen;
  if (step === "publish") screen = <PublishStep offer={offer} steps={steps} go={go} />;
  else if (!view) screen = <p class="text-body-sm text-muted m-0">У оффера нет языков: выберите их на шаге «{STEP_LABELS.design}».</p>;
  else if (step === "object") {
    screen = <ObjectStep offer={offer} view={view} themes={loaded.themes} navigate={navigate} setDirty={setDirty} canLeave={canLeave}
      onSaved={onOfferSaved} advance={advance} reload={reload} />;
  } else if (step === "photos") screen = <PhotosStep key={offer.id} {...props(view)} />;
  else if (step === "design") screen = <DesignStep {...props(view)} />;
  else if (step === "texts") screen = <TextsStep key={language ?? ""} {...props(view)} />;
  else if (step === "slides") screen = <SlidesStep key={language ?? ""} {...props(view)} />;
  else screen = <CaptionStep key={language ?? ""} {...props(view)} />;

  return (
    <div ref={scroller} class="h-full overflow-y-auto bg-background" onDragOver={ignoreDrop} onDrop={ignoreDrop}>
      {header}
      <Stepper offerId={offer.id} steps={steps} current={step} language={language} go={go} />
      <main class="max-w-[80rem] mx-auto px-6 py-6">{screen}</main>
    </div>
  );
}
