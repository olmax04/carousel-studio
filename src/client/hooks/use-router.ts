import { useState, useEffect, useCallback } from "preact/hooks";
import { parseRoute, routeSearch } from "../lib/routes";

const here = () => window.location.pathname + window.location.search;

export function useRouter() {
  const [path, setPath] = useState(here);

  const navigate = useCallback((to: string) => {
    window.history.pushState(null, "", to);
    setPath(to);
  }, []);

  useEffect(() => {
    const handler = () => setPath(here);
    window.addEventListener("popstate", handler);
    return () => window.removeEventListener("popstate", handler);
  }, []);

  const route = parseRoute(path.split("?")[0]);
  const search = routeSearch(path);
  const designId = route.name === "design" ? route.id : null;

  return { path, search, navigate, route, designId };
}
