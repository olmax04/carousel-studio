import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../api";
import type { BrandKit } from "../types";
import {
  emptyOfferForm,
  fieldFromApiError,
  fromOffer,
  isOfferFormDirty,
  toOfferPayload,
  validateOfferForm,
  type Language,
  type Offer,
  type OfferField,
  type OfferFormErrors,
  type OfferFormState,
} from "../lib/offer-form";
import type { Generation } from "../lib/generation-poll";
import { LANGUAGES } from "../lib/offer-labels";
import type { Carousel } from "./carousel-card";
import { OfferCarousels } from "./offer-carousels";
import { OfferPhotos } from "./offer-photos";
import { ScreenHeader } from "./screen-header";
import { VidoroButton } from "./vidoro-picker";

interface Theme {
  id: string;
  name: string;
  width: number;
  height: number;
}

type OfferDetail = Offer & { generation: Generation | null; carousels: Carousel[] };

interface Loaded {
  themes: Theme[];
  brandKits: BrandKit[];
  detail: OfferDetail | null;
}

const CURRENCIES = ["EUR", "CZK", "PLN", "USD"];

const inputId = (field: OfferField) => `offer-${field}`;
const errorId = (field: OfferField) => `offer-${field}-error`;

function FieldRow({ field, label, error, children }: { field: OfferField; label: string; error?: string; children: ComponentChildren }) {
  return (
    <div class="min-w-0">
      <label class="field-label" for={inputId(field)}>{label}</label>
      {children}
      {error && <p id={errorId(field)} class="text-fine text-danger mt-1 m-0">{error}</p>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ComponentChildren }) {
  return (
    <fieldset class="border-0 p-0 m-0 min-w-0 flex flex-col gap-3">
      <legend class="text-heading-3 text-foreground p-0 mb-3">{title}</legend>
      {children}
    </fieldset>
  );
}

export function OfferPage({ offerId, sourceId = null, navigate }: { offerId: string | null; sourceId?: string | null; navigate: (to: string) => void }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<OfferFormState>(emptyOfferForm);
  const [saved, setSaved] = useState<Offer | null>(null);
  const [errors, setErrors] = useState<OfferFormErrors>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  /** What the form is compared with to tell unsaved changes; null until loaded. */
  const [baseline, setBaseline] = useState<OfferFormState | null>(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      api<Theme[]>("GET", "/api/themes"),
      api<BrandKit[]>("GET", "/api/brand-kits"),
      offerId ? api<OfferDetail>("GET", `/api/offers/${offerId}`) : Promise.resolve(null),
    ])
      .then(([themes, brandKits, detail]) => {
        if (!active) return;
        setLoaded({ themes, brandKits, detail });
        if (detail) {
          setForm(fromOffer(detail));
          setBaseline(fromOffer(detail));
          setSaved(detail);
        } else {
          const estate = themes.find((theme) => /estate/i.test(theme.name)) ?? themes[0];
          const blank = { ...emptyOfferForm(), theme_design_id: estate?.id ?? "" };
          setForm(blank);
          setBaseline(blank);
        }
      })
      .catch((e: Error) => { if (active) setLoadError(e.message); });
    return () => { active = false; };
  }, [offerId]);

  const dirty = baseline !== null && isOfferFormDirty(form, baseline);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  /** Leaving the page asks first while there are unsaved changes. */
  const canLeave = () => !dirtyRef.current || window.confirm("Изменения в оффере не сохранены. Уйти со страницы без сохранения?");
  const leave = (to: string) => {
    if (canLeave()) navigate(to);
  };

  const set = <K extends OfferField>(field: K, value: OfferFormState[K]) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
    setNote(null);
  };

  /** Props binding a text input or textarea to a form field. */
  const bind = (field: OfferField) => ({
    id: inputId(field),
    value: form[field] as string,
    onInput: (e: Event) => set(field, (e.target as HTMLInputElement).value),
    "aria-invalid": errors[field] ? true : undefined,
    "aria-describedby": errors[field] ? errorId(field) : undefined,
  });

  const save = async (): Promise<boolean> => {
    setGeneralError(null);
    setNote(null);
    if (uploading) {
      setGeneralError("Дождитесь, пока загрузятся фото.");
      return false;
    }
    const found = validateOfferForm(form);
    setErrors(found);
    const firstInvalid = Object.keys(found)[0] as OfferField | undefined;
    if (firstInvalid) {
      setGeneralError("Оффер не сохранён: исправьте отмеченные поля.");
      document.getElementById(inputId(firstInvalid))?.focus();
      return false;
    }
    setSaving(true);
    try {
      const payload = toOfferPayload(form);
      if (!offerId) {
        const created = await api<Offer>("POST", "/api/offers", payload);
        navigate(`/offers/${created.id}`);
        return false;
      }
      const updated = await api<Offer>("PUT", `/api/offers/${offerId}`, payload);
      setSaved(updated);
      setBaseline(fromOffer(updated));
      setNote("Сохранено");
      return true;
    } catch (e) {
      const message = (e as Error).message;
      const field = fieldFromApiError(message);
      if (field) {
        setErrors({ [field]: message });
        document.getElementById(inputId(field))?.focus();
      }
      setGeneralError(field ? "Оффер не сохранён: исправьте отмеченные поля." : `Оффер не сохранён: ${message}`);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const title = offerId ? (saved?.title ?? "Оффер") : "Новый оффер";
  const header = (
    <ScreenHeader navigate={leave} back={{ to: "/offers", label: "Карусели" }} title={title}>
      {loaded && (
        <>
          {note && !dirty && <span class="text-fine text-muted" role="status">{note}</span>}
          {uploading ? (
            <span class="text-fine text-muted">Загружаются фото…</span>
          ) : (
            dirty && <span class="text-fine text-muted">Есть несохранённые изменения</span>
          )}
          {!offerId && <VidoroButton initialId={sourceId} navigate={navigate} canLeave={canLeave} />}
          <button
            type="submit"
            form="offer-form"
            class={`btn ${offerId ? "btn-secondary" : "btn-primary"}`}
            disabled={saving || uploading || (!!offerId && !dirty)}
          >
            {saving ? "Сохранение…" : offerId ? "Сохранить" : "Создать оффер"}
          </button>
        </>
      )}
    </ScreenHeader>
  );

  if (loadError || !loaded) {
    return (
      <div class="h-full overflow-y-auto bg-background">
        {header}
        {loadError ? (
          <div class="text-center py-20" role="alert">
            <p class="text-heading-3 text-foreground mb-1">{loadError === "Not found" ? "Такого оффера нет" : "Не удалось открыть оффер"}</p>
            <p class="text-body-sm text-muted mb-4">{loadError === "Not found" ? "Возможно, его удалили." : loadError}</p>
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

  const themeMissing = loaded.themes.length === 0;
  const toggleLanguage = (code: Language, on: boolean) =>
    set("languages", LANGUAGES.map((l) => l.code).filter((c) => (c === code ? on : form.languages.includes(c))));

  // A file dropped anywhere but the photo block would open in the tab and lose the form.
  const ignoreDrop = (e: DragEvent) => e.preventDefault();

  return (
    <div class="h-full overflow-y-auto bg-background" onDragOver={ignoreDrop} onDrop={ignoreDrop}>
      {header}
      <div class="max-w-[80rem] mx-auto px-6 py-6 grid gap-10 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] items-start">
        <form
          id="offer-form"
          class="flex flex-col gap-8"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          {generalError && <p class="text-body-sm text-danger m-0" role="alert">{generalError}</p>}

          <Section title="Объект">
            <div>
              <span id="offer-kind-label" class="field-label">Сделка</span>
              <div class="segmented" role="group" aria-labelledby="offer-kind-label">
                {([["sale", "Продажа"], ["rent", "Аренда"]] as const).map(([kind, label]) => (
                  <button
                    key={kind}
                    type="button"
                    class="segmented-item w-auto px-3 text-label"
                    aria-pressed={form.kind === kind}
                    onClick={() => set("kind", kind)}
                  >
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
            <div class="grid grid-cols-3 gap-2">
              <FieldRow field="area_m2" label="Площадь, м²" error={errors.area_m2}>
                <input class="field tabular-nums" inputMode="decimal" placeholder="85,5" {...bind("area_m2")} />
              </FieldRow>
              <FieldRow field="rooms" label="Комнат" error={errors.rooms}>
                <input class="field tabular-nums" inputMode="numeric" placeholder="3" {...bind("rooms")} />
              </FieldRow>
              <FieldRow field="floor" label="Этаж" error={errors.floor}>
                <input class="field" maxLength={40} placeholder="4/7" {...bind("floor")} />
              </FieldRow>
            </div>
          </Section>

          <section aria-labelledby="offer-photos-label">
            <OfferPhotos photos={form.photos} onChange={(photos) => set("photos", photos)} onUploading={setUploading} error={errors.photos} />
          </section>

          <Section title="Тексты">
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

          <Section title="Карусель">
            <fieldset
              class="border-0 p-0 m-0"
              aria-invalid={errors.languages ? true : undefined}
              aria-describedby={errors.languages ? errorId("languages") : undefined}
            >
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
            <FieldRow field="theme_design_id" label="Тема" error={errors.theme_design_id}>
              <select
                class="field cursor-pointer"
                id={inputId("theme_design_id")}
                value={form.theme_design_id}
                disabled={themeMissing}
                aria-invalid={errors.theme_design_id ? true : undefined}
                aria-describedby={errors.theme_design_id ? errorId("theme_design_id") : undefined}
                onChange={(e) => set("theme_design_id", (e.target as HTMLSelectElement).value)}
              >
                {themeMissing && <option value="">Нет тем</option>}
                {loaded.themes.map((theme) => <option key={theme.id} value={theme.id}>{theme.name}</option>)}
              </select>
              {themeMissing && (
                <p class="text-fine text-muted mt-1 m-0">Тема — это шаблон со страницей Cover. Создайте его в редакторе.</p>
              )}
            </FieldRow>
            <FieldRow field="brand_kit_id" label="Бренд-кит" error={errors.brand_kit_id}>
              <select
                class="field cursor-pointer"
                id={inputId("brand_kit_id")}
                value={form.brand_kit_id}
                aria-invalid={errors.brand_kit_id ? true : undefined}
                aria-describedby={errors.brand_kit_id ? errorId("brand_kit_id") : undefined}
                onChange={(e) => set("brand_kit_id", (e.target as HTMLSelectElement).value)}
              >
                <option value="">Без бренд-кита</option>
                {loaded.brandKits.map((kit) => <option key={kit.id} value={kit.id}>{kit.name}</option>)}
              </select>
              <p class="text-fine text-muted mt-1 m-0">Его первый логотип встанет на слайды.</p>
            </FieldRow>
          </Section>
        </form>

        <OfferCarousels
          offerId={offerId}
          generation={loaded.detail?.generation ?? null}
          carousels={loaded.detail?.carousels ?? []}
          navigate={leave}
          saving={saving}
          uploading={uploading}
          beforeGenerate={async () => (dirty ? save() : true)}
        />
      </div>
    </div>
  );
}
