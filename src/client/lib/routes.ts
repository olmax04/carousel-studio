// Client routes: which screen a pathname shows.

export type Route =
  | { name: "home" }
  | { name: "design"; id: string }
  | { name: "offers" }
  | { name: "offer-new" }
  | { name: "offer"; id: string };

/** The screen for a pathname; anything unknown is the home screen. */
export function parseRoute(path: string): Route {
  throw new Error("Not implemented");
}
