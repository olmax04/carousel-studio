import { useState, useEffect, useCallback } from "preact/hooks";
import { parseRoute } from "../lib/routes";

export function useRouter() {
  const [path, setPath] = useState(window.location.pathname);

  const navigate = useCallback((to: string) => {
    window.history.pushState(null, "", to);
    setPath(to);
  }, []);

  useEffect(() => {
    const handler = () => setPath(window.location.pathname);
    window.addEventListener("popstate", handler);
    return () => window.removeEventListener("popstate", handler);
  }, []);

  const route = parseRoute(path);
  const designId = route.name === "design" ? route.id : null;

  return { path, navigate, route, designId };
}
