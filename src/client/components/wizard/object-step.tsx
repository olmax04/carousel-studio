import { useState } from "preact/hooks";
import { Save } from "lucide-preact";
import { useOfferForm } from "../../hooks/use-offer-form";
import { emptyOfferForm, type Offer, type OfferField } from "../../lib/offer-form";
import { LANGUAGES } from "../../lib/offer-labels";
import type { StepView } from "../../lib/wizard-steps";
import { OfferPhotos } from "../offer-photos";
import { VidoroButton } from "../vidoro-picker";
import { FieldRow, Section, errorId, inputId, makeBind } from "./form-parts";
import type { Theme } from "./offer-wizard";
import { StepBar, StepNotices, useStepCalls } from "./step-ui";

const CURRENCIES = ["EUR", "CZK", "PLN", "USD"];
const OBJECT_FIELDS: readonly OfferField[] = [
  "kind", "title", "location", "price", "currency", "area_m2", "rooms", "rooms_unit", "floor", "features", "description", "cta", "contact", "photos",
];

type ObjectStepProps = {
  themes: Theme[];
  navigate: (to: string) => void;
  setDirty: (dirty: boolean) => void;
  canLeave: () => boolean;
} & (
  | { offer: null; view: null; sourceId: string | null; onCreated: (offer: Offer) => void }
  | { offer: Offer; view: StepView; onSaved: (offer: Offer) => void; advance: () => Promise<void>; reload: () => Promise<unknown> }
);

/** Step 1: the facts of the object and its photos; a new offer is created from here. */
export function ObjectStep(props: ObjectStepProps) {
  const { offer, themes, navigate, setDirty, canLeave } = props;
  const [uploading, setUploading] = useState(false);
  const initial = () => {
    // A new offer gets every language and the Estate theme; both can be changed on the design step.
    const estate = themes.find((theme) => /estate/i.test(theme.name)) ?? themes[0];
    return { ...emptyOfferForm(), languages: LANGUAGES.map((l) => l.code), theme_design_id: estate?.id ?? "" };
  };
  const { form, set, errors, generalError, setGeneralError, saving, dirty, save } = useOfferForm({
    offer,
    initial: initial(),
    only: [...OBJECT_FIELDS, "languages", "theme_design_id"],
    onSaved: (saved, created) => {
      if (created && props.offer === null) props.onCreated(saved);
      else if (props.offer !== null) props.onSaved(saved);
    },
    onDirty: setDirty,
  });
  const calls = useStepCalls(props.offer?.id ?? "", "object", null, props.offer ? props.reload : async () => {});
  const bind = makeBind(form, errors, (field, value) => set(field, value));

  const saveChecked = async () => {
    if (uploading) {
      setGeneralError("Дождитесь, пока загрузятся фото.");
      return false;
    }
    return save();
  };
  const approve = async () => {
    if (props.offer === null) return;
    if (!await saveChecked()) return;
    if (await calls.approve()) await props.advance();
  };

  return (
    <form
      id="offer-form"
      class="flex flex-col gap-8"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void saveChecked();
      }}
    >
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="text-heading-2 text-foreground m-0">Объект</h2>
          <p class="text-body-sm text-muted m-0 mt-1">Факты об объекте: из них Claude пишет тексты, и только им можно доверять.</p>
        </div>
        <VidoroButton initialId={props.offer === null ? props.sourceId : null} navigate={navigate} canLeave={canLeave} />
      </div>
      {generalError && <p class="text-body-sm text-danger m-0" role="alert">{generalError}</p>}
      {props.offer !== null && <StepNotices view={props.view} busy={calls.busy} problem={calls.problem} onApprove={approve} />}

      <div class="grid gap-8 lg:grid-cols-2 items-start">
        <div class="flex flex-col gap-8">
          <Section title="Сделка и цена">
            <div>
              <span id="offer-kind-label" class="field-label">Сделка</span>
              <div class="segmented" role="group" aria-labelledby="offer-kind-label">
                {([["sale", "Продажа"], ["rent", "Аренда"]] as const).map(([kind, label]) => (
                  <button key={kind} type="button" class="segmented-item w-auto px-3 text-label" aria-pressed={form.kind === kind} onClick={() => set("kind", kind)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <FieldRow field="title" label="Заголовок" error={errors.title}>
              <input class="field" maxLength={200} placeholder="Трёхкомнатная квартира у Дуная" {...bind("title")} />
            </FieldRow>
            <FieldRow field="location" label="Где находится" error={errors.location}>
              <input class="field" maxLength={200} placeholder="Bratislava, Staré Mesto" {...bind("location")} />
            </FieldRow>
            <div class="grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
              <FieldRow field="price" label="Цена" error={errors.price}>
                <input class="field tabular-nums" inputMode="decimal" placeholder="250 000" {...bind("price")} />
              </FieldRow>
              <FieldRow field="currency" label="Валюта" error={errors.currency}>
                <select
                  class="field cursor-pointer"
                  id={inputId("currency")}
                  value={form.currency}
                  aria-invalid={errors.currency ? true : undefined}
                  aria-describedby={errors.currency ? errorId("currency") : undefined}
                  onChange={(e) => set("currency", (e.target as HTMLSelectElement).value)}
                >
                  {[...new Set([...CURRENCIES, form.currency || "EUR"])].map((code) => <option key={code} value={code}>{code}</option>)}
                </select>
              </FieldRow>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <FieldRow field="area_m2" label="Площадь, м²" error={errors.area_m2}>
                <input class="field tabular-nums" inputMode="decimal" placeholder="85,5" {...bind("area_m2")} />
              </FieldRow>
              <FieldRow field="floor" label="Этаж" error={errors.floor}>
                <input class="field" maxLength={40} placeholder="4/7" {...bind("floor")} />
              </FieldRow>
              <FieldRow field="rooms" label="Комнаты или спальни" error={errors.rooms}>
                <input class="field tabular-nums" inputMode="numeric" placeholder="3" {...bind("rooms")} />
              </FieldRow>
              <FieldRow field="rooms_unit" label="Что считаем" error={errors.rooms_unit}>
                <select
                  class="field cursor-pointer"
                  id={inputId("rooms_unit")}
                  value={form.rooms_unit}
                  onChange={(e) => set("rooms_unit", (e.target as HTMLSelectElement).value as "rooms" | "bedrooms")}
                >
                  <option value="rooms">Комнаты</option>
                  <option value="bedrooms">Спальни</option>
                </select>
              </FieldRow>
            </div>
          </Section>

          <Section title="Описание">
            <FieldRow field="features" label="Преимущества, по одному на строку" error={errors.features}>
              <textarea class="field h-auto py-2 resize-y" rows={4} placeholder={"Балкон с видом на реку\nПарковка во дворе"} {...bind("features")} />
            </FieldRow>
            <FieldRow field="description" label="Описание" error={errors.description}>
              <textarea class="field h-auto py-2 resize-y" rows={5} maxLength={5000} {...bind("description")} />
            </FieldRow>
            <FieldRow field="cta" label="Призыв на последнем слайде" error={errors.cta}>
              <input class="field" maxLength={200} placeholder="Запишитесь на просмотр" {...bind("cta")} />
            </FieldRow>
            <FieldRow field="contact" label="Контакт" error={errors.contact}>
              <input class="field" maxLength={200} placeholder="+421 900 000 000" {...bind("contact")} />
            </FieldRow>
          </Section>
        </div>

        <section aria-labelledby="offer-photos-label">
          <OfferPhotos photos={form.photos} onChange={(photos) => set("photos", photos)} onUploading={setUploading} error={errors.photos} />
        </section>
      </div>

      {props.offer === null ? (
        <div class="flex justify-end">
          <button type="submit" class="btn btn-primary" disabled={saving || uploading}>
            {saving ? "Создание…" : uploading ? "Загружаются фото…" : "Создать оффер"}
          </button>
        </div>
      ) : (
        (
          <StepBar
            view={props.view}
            busy={calls.busy ?? (saving ? "save" : null)}
            approveLabel="Утвердить факты"
            onApprove={approve}
            approveHint={uploading ? "Дождитесь, пока загрузятся фото." : null}
          >
            <button type="submit" class="btn btn-secondary" disabled={!dirty || saving || uploading}>
              <Save size={14} />
              {saving ? "Сохранение…" : "Сохранить"}
            </button>
            {dirty && props.view.status === "approved" && (
              <span class="text-fine text-muted">После сохранения шаг нужно утвердить заново, а следующие станут устаревшими</span>
            )}
          </StepBar>
        )
      )}
    </form>
  );
}
