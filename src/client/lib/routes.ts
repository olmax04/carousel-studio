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
