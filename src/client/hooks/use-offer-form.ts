import { useEffect, useState } from "preact/hooks";
import { api } from "../api";
import {
  fieldFromApiError, fromOffer, isOfferFormDirty, toOfferPayload, validateOfferForm,
  type Offer, type OfferField, type OfferFormErrors, type OfferFormState,
} from "../lib/offer-form";
import { inputId } from "../components/wizard/form-parts";

/**
 * The offer's fields as one form, for the object and design screens. Saving
 * sends the whole offer: the server unapproves only the step whose fields changed.
 * `only` limits the checks to the fields this screen shows.
 */
export function useOfferForm({ offer, initial, only, onSaved, onDirty }: {
  offer: Offer | null;
  /** The form a new offer starts from. */
  initial: OfferFormState;
  only: readonly OfferField[];
  onSaved: (offer: Offer, created: boolean) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const [form, setForm] = useState<OfferFormState>(() => (offer ? fromOffer(offer) : initial));
  const [baseline, setBaseline] = useState<OfferFormState>(form);
  const [errors, setErrors] = useState<OfferFormErrors>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const dirty = isOfferFormDirty(form, baseline);
  useEffect(() => onDirty(dirty), [dirty]);
  useEffect(() => () => onDirty(false), []);

  const set = <K extends OfferField>(field: K, value: OfferFormState[K]) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
    setGeneralError(null);
  };

  /** Saves when there is something to save; false when the form has errors or the server refused it. */
  const save = async (): Promise<boolean> => {
    setGeneralError(null);
    if (offer && !dirty) return true;
    const found = Object.fromEntries(Object.entries(validateOfferForm(form)).filter(([field]) => only.includes(field as OfferField))) as OfferFormErrors;
    setErrors(found);
    const firstInvalid = Object.keys(found)[0] as OfferField | undefined;
    if (firstInvalid) {
      setGeneralError("Не сохранено: исправьте отмеченные поля.");
      document.getElementById(inputId(firstInvalid))?.focus();
      return false;
    }
    setSaving(true);
    try {
      const payload = toOfferPayload(form);
      const saved = offer ? await api<Offer>("PUT", `/api/offers/${offer.id}`, payload) : await api<Offer>("POST", "/api/offers", payload);
      const state = fromOffer(saved);
      setForm(state);
      setBaseline(state);
      onDirty(false);
      onSaved(saved, !offer);
      return true;
    } catch (e) {
      const message = (e as Error).message;
      const field = fieldFromApiError(message);
      if (field) {
        setErrors({ [field]: message });
        document.getElementById(inputId(field))?.focus();
      }
      setGeneralError(field ? "Не сохранено: исправьте отмеченные поля." : `Не сохранено: ${message}`);
      return false;
    } finally {
      setSaving(false);
    }
  };

  return { form, set, errors, generalError, setGeneralError, saving, dirty, save };
}
