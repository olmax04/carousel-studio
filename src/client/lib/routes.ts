// Client routes: which screen a pathname shows.

export type Route =
  | { name: "home" }
  | { name: "design"; id: string }
  | { name: "offers" }
  | { name: "offer-new" }
  | { name: "offer"; id: string };

/** The screen for a pathname; anything unknown is the home screen. */
export function parseRoute(path: string): Route {
  if (path === "/offers") return { name: "offers" };
  if (path === "/offers/new") return { name: "offer-new" };
  const offer = path.match(/^\/offers\/([^/]+)$/);
  if (offer) return { name: "offer", id: offer[1] };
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
