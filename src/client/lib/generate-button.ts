// The «Сгенерировать» button: whether it can be pressed, whether it spins, and why it cannot.

export interface GenerateButtonInputs {
  /** The offer exists on the server. */
  saved: boolean;
  /** A generation is queued or running. */
  running: boolean;
  /** The start request is in flight (including the save before it). */
  starting: boolean;
  /** The offer form is being saved. */
  saving: boolean;
  /** Photos are still uploading. */
  uploading: boolean;
}

export function generateButton({ saved, running, starting, saving, uploading }: GenerateButtonInputs) {
  const busy = running || starting;
  const hint = uploading ? "Дождитесь, пока загрузятся фото." : saving && !starting ? "Сохраняем оффер…" : null;
  return { disabled: !saved || busy || saving || uploading, busy, hint };
}
