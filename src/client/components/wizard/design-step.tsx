import { useState } from "preact/hooks";
import { ImageOff, Save } from "lucide-preact";
import { useOfferForm } from "../../hooks/use-offer-form";
import { emptyOfferForm, type Language, type OfferField, type SlideFormat } from "../../lib/offer-form";
import { LANGUAGES } from "../../lib/offer-labels";
import { FieldRow, Section, errorId, inputId } from "./form-parts";
import type { ScreenProps } from "./offer-wizard";
import { ScenePanel, useScene } from "./scene-panel";
import { StepBar, StepNotices, useStepCalls } from "./step-ui";

const DESIGN_FIELDS: readonly OfferField[] = ["languages", "theme_design_id", "brand_kit_id", "format", "seamless", "notes"];
const FORMATS: { value: SlideFormat; label: string; size: string }[] = [
  { value: "4:5", label: "4:5", size: "1080 × 1350" },
  { value: "3:4", label: "3:4", size: "1080 × 1440" },
];

function ThemePreview({ id, name, ratio }: { id: string; name: string; ratio: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div class="w-full bg-surface-sunken flex items-center justify-center" style={{ aspectRatio: ratio }}>
      {failed ? (
        <span class="flex flex-col items-center gap-1 text-fine text-faint"><ImageOff size={16} />Превью недоступно</span>
      ) : (
        <img src={`/api/designs/${id}/render?max_size=360`} alt={`Обложка темы ${name}`} class="w-full h-full object-cover" loading="lazy" onError={() => setFailed(true)} />
      )}
    </div>
  );
}

/** Step 3: how the carousel looks and in which languages it is made. */
export function DesignStep({ offer, view, themes, brandKits, reload, advance, setDirty, onOfferSaved }: ScreenProps) {
  const { form, set, errors, generalError, saving, dirty, save } = useOfferForm({
    offer, initial: emptyOfferForm(), only: DESIGN_FIELDS, onSaved: onOfferSaved, onDirty: setDirty,
  });
  const calls = useStepCalls(offer.id, "design", null, reload);
  const toggleLanguage = (code: Language, on: boolean) =>
    set("languages", LANGUAGES.map((l) => l.code).filter((c) => (c === code ? on : form.languages.includes(c))));
  const theme = themes.find(({ id }) => id === form.theme_design_id);
  const scene = useScene(offer, reload);
  // The scene belongs to the saved theme; another one chosen here has none yet.
  const themeSaved = form.theme_design_id === offer.theme_design_id;
  const approveHint = theme?.scene && !(themeSaved && scene.view?.status === "ready") ? "Сначала создайте сцену для обложки." : null;
  const approve = async () => {
    if (!await save()) return;
    if (await calls.approve()) await advance();
  };

  return (
    <form class="flex flex-col gap-8" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div>
        <h2 class="text-heading-2 text-foreground m-0">Дизайн</h2>
        <p class="text-body-sm text-muted m-0 mt-1">Тема и формат слайдов, бренд-кит, языки каруселей и указания для Claude.</p>
      </div>
      {generalError && <p class="text-body-sm text-danger m-0" role="alert">{generalError}</p>}
      <StepNotices view={view} busy={calls.busy} problem={calls.problem} onApprove={approve} />

      <Section title="Тема">
        {themes.length === 0 ? (
          <p class="text-body-sm text-muted m-0">Тем нет. Тема — это шаблон со страницей Cover; создайте его в редакторе.</p>
        ) : (
          <div role="radiogroup" aria-label="Тема" id={inputId("theme_design_id")} class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
            {themes.map((theme) => {
              const chosen = form.theme_design_id === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  role="radio"
                  aria-checked={chosen}
                  class={`card is-interactive p-0 overflow-hidden text-left flex flex-col ${chosen ? "ring-2 ring-primary" : ""}`}
                  onClick={() => set("theme_design_id", theme.id)}
                >
                  <ThemePreview id={theme.id} name={theme.name} ratio={`${theme.width} / ${theme.height}`} />
                  <span class="px-2 py-1.5 text-label text-foreground border-t border-border truncate">{theme.name}</span>
                </button>
              );
            })}
          </div>
        )}
        {errors.theme_design_id && <p id={errorId("theme_design_id")} class="text-fine text-danger m-0">{errors.theme_design_id}</p>}
        {theme && theme.requirements.length > 0 && <ScenePanel theme={theme} scene={scene} saved={themeSaved} busy={saving || !!calls.busy} save={save} />}
      </Section>

      <div class="grid gap-8 lg:grid-cols-2 items-start">
        <Section title="Слайды">
          <div>
            <span id="offer-format-label" class="field-label">Формат</span>
            <div class="segmented" role="group" aria-labelledby="offer-format-label">
              {FORMATS.map((format) => (
                <button key={format.value} type="button" class="segmented-item w-auto px-3 text-label" aria-pressed={form.format === format.value}
                  onClick={() => set("format", format.value)} title={format.size}>
                  {format.label} <span class="text-faint ml-1">{format.size}</span>
                </button>
              ))}
            </div>
          </div>
          <label class="flex items-start gap-2 text-body-sm text-foreground cursor-pointer">
            <input type="checkbox" class="accent-primary mt-1" checked={form.seamless} onChange={(e) => set("seamless", (e.target as HTMLInputElement).checked)} />
            <span>
              Бесшовная карусель
              <span class="block text-fine text-muted">Одно широкое фото переходит со слайда на слайд.</span>
            </span>
          </label>
          <FieldRow field="brand_kit_id" label="Бренд-кит" error={errors.brand_kit_id}>
            <select
              class="field cursor-pointer"
              id={inputId("brand_kit_id")}
              value={form.brand_kit_id}
              onChange={(e) => set("brand_kit_id", (e.target as HTMLSelectElement).value)}
            >
              <option value="">Без бренд-кита</option>
              {brandKits.map((kit) => <option key={kit.id} value={kit.id}>{kit.name}</option>)}
            </select>
            <p class="text-fine text-muted mt-1 m-0">Его первый логотип встанет на слайды.</p>
          </FieldRow>
        </Section>

        <Section title="Языки и указания">
          <fieldset class="border-0 p-0 m-0" aria-invalid={errors.languages ? true : undefined} aria-describedby={errors.languages ? errorId("languages") : undefined}>
            <legend class="field-label">Языки</legend>
            <div class="flex flex-wrap gap-x-4 gap-y-2">
              {LANGUAGES.map(({ code, name }) => (
                <label key={code} class="flex items-center gap-1.5 text-body-sm text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    class="accent-primary"
                    id={code === "sk" ? inputId("languages") : undefined}
                    checked={form.languages.includes(code)}
                    onChange={(e) => toggleLanguage(code, (e.target as HTMLInputElement).checked)}
                  />
                  {name}
                </label>
              ))}
            </div>
            <p class="text-fine text-muted mt-1.5 m-0">На каждый язык — своя карусель.</p>
            {errors.languages && <p id={errorId("languages")} class="text-fine text-danger mt-1 m-0">{errors.languages}</p>}
          </fieldset>
          <FieldRow field="notes" label="Указания для Claude" error={errors.notes}>
            <textarea
              id={inputId("notes")}
              class="field h-auto py-2 resize-y"
              rows={4}
              maxLength={1000}
              placeholder="Например: без восклицательных знаков, акцент на виде из окна"
              value={form.notes}
              onInput={(e) => set("notes", (e.target as HTMLTextAreaElement).value)}
            />
            <p class="text-fine text-faint mt-1 m-0 text-right tabular-nums">{form.notes.length} / 1000</p>
          </FieldRow>
        </Section>
      </div>

      <StepBar view={view} busy={calls.busy ?? (saving ? "save" : null)} approveLabel="Утвердить дизайн" approveHint={approveHint} onApprove={approve}>
        <button type="submit" class="btn btn-secondary" disabled={!dirty || saving}>
          <Save size={14} />
          {saving ? "Сохранение…" : "Сохранить"}
        </button>
      </StepBar>
    </form>
  );
}
