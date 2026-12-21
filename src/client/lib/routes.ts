// Client routes: which screen a pathname shows.

import { WIZARD_STEPS, type WizardStep } from "./wizard-steps";

export type Route =
  | { name: "home" }
  | { name: "design"; id: string }
  | { name: "offers" }
  | { name: "offer-new" }
  /** An offer's wizard; `step` is null for /offers/{id}, which opens the first step not yet approved. */
  | { name: "offer"; id: string; step: WizardStep | null };

/** The screen for a pathname; anything unknown is the home screen. */
export function parseRoute(path: string): Route {
  if (path === "/offers") return { name: "offers" };
  if (path === "/offers/new") return { name: "offer-new" };
  const offer = path.match(/^\/offers\/([^/]+)(?:\/([^/]+))?$/);
  if (offer && offer[1] !== "new") {
    if (offer[2] === undefined) return { name: "offer", id: offer[1], step: null };
    const step = WIZARD_STEPS.find((candidate) => candidate === offer[2]);
    if (step) return { name: "offer", id: offer[1], step };
  }
  const design = path.match(/^\/design\/([^/]+)$/);
  if (design) return { name: "design", id: design[1] };
  return { name: "home" };
}


export const routeSearch = (path: string) => path.includes("?") ? path.slice(path.indexOf("?")) : "";

function oneParam(search: string, key: string, pattern: RegExp): string | null {
  const values = new URLSearchParams(search).getAll(key);
  return values.length === 1 && pattern.test(values[0]) ? values[0] : null;
}

export const previewVidoroId = (search: string) => oneParam(search, "vidoro", /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/);
export const editorOfferId = (search: string) => oneParam(search, "offer", /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i);

/** The language a per-language wizard step shows: ?lang=sk. */
export const stepLanguage = (search: string) => oneParam(search, "lang", /^(sk|ru|pl|en)$/) as "sk" | "ru" | "pl" | "en" | null;

/** The address of a wizard step; per-language steps carry their language. */
export function stepPath(offerId: string, step: WizardStep, language?: string | null) {
  return `/offers/${encodeURIComponent(offerId)}/${step}${language ? `?lang=${language}` : ""}`;
}
