import type { ComponentChildren } from "preact";
import type { OfferField, OfferFormErrors, OfferFormState } from "../../lib/offer-form";

export const inputId = (field: OfferField) => `offer-${field}`;
export const errorId = (field: OfferField) => `offer-${field}-error`;

/** A labelled input with its error under it. */
export function FieldRow({ field, label, error, children }: { field: OfferField; label: string; error?: string; children: ComponentChildren }) {
  return (
    <div class="min-w-0">
      <label class="field-label" for={inputId(field)}>{label}</label>
      {children}
      {error && <p id={errorId(field)} class="text-fine text-danger mt-1 m-0">{error}</p>}
    </div>
  );
}

/** A titled group of fields. */
export function Section({ title, children }: { title: string; children: ComponentChildren }) {
  return (
    <fieldset class="border-0 p-0 m-0 min-w-0 flex flex-col gap-3">
      <legend class="text-heading-3 text-foreground p-0 mb-3">{title}</legend>
      {children}
    </fieldset>
  );
}

/** Props binding a text input or textarea to a form field. */
export function makeBind(form: OfferFormState, errors: OfferFormErrors, set: (field: OfferField, value: string) => void) {
  return (field: OfferField) => ({
    id: inputId(field),
    value: form[field] as string,
    onInput: (e: Event) => set(field, (e.target as HTMLInputElement).value),
    "aria-invalid": errors[field] ? true : undefined,
    "aria-describedby": errors[field] ? errorId(field) : undefined,
  });
}
