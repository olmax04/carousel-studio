import type { OpenAPIHono } from "@hono/zod-openapi";

// Self-description for API callers and agents: the OpenAPI document, an
// llms.txt index of every endpoint, and a JSON 404 for unknown /api paths.

type Info = { title: string; version: string };

const OWN_PATHS = new Set(["/api/openapi.json", "/llms.txt"]);
const toOpenApiPath = (path: string) => path.replace(/:([A-Za-z0-9_]+)/g, "{$1}");

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any app env
type App = OpenAPIHono<any>;

function buildDoc(app: App, info: Info) {
  try {
    return app.getOpenAPI31Document({ openapi: "3.1.0", info });
  } catch {
    // A schema the generator cannot express must not take the doc down: list
    // every /api route without schemas instead.
    const paths: Record<string, Record<string, { responses: { "200": { description: string } } }>> = {};
    for (const route of apiRoutes(app)) {
      (paths[toOpenApiPath(route.path)] ??= {})[route.method.toLowerCase()] = { responses: { "200": { description: "OK" } } };
    }
    return { openapi: "3.1.0", info, paths };
  }
}

function apiRoutes(app: App) {
  const seen = new Set<string>();
  const out: { method: string; path: string }[] = [];
  for (const { method, path } of app.routes) {
    if (method === "ALL" || !path.startsWith("/api") || OWN_PATHS.has(path)) continue;
    const key = `${method.toUpperCase()} ${path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ method: method.toUpperCase(), path });
  }
  return out;
}

function llmsIndex(app: App, info: Info) {
  const doc = buildDoc(app, info);
  const entries: string[] = [];
  const documented = new Set<string>();
  for (const [path, ops] of Object.entries(doc.paths ?? {})) {
    for (const [method, op] of Object.entries(ops ?? {})) {
      const { summary, description } = (op ?? {}) as { summary?: string; description?: string };
      const note = summary || description;
      documented.add(`${method.toUpperCase()} ${path}`);
      entries.push(`- \`${method.toUpperCase()} ${path}\`${note ? ` — ${note}` : ""}`);
    }
  }
  for (const route of apiRoutes(app)) {
    if (!documented.has(`${route.method} ${toOpenApiPath(route.path)}`)) entries.push(`- \`${route.method} ${route.path}\``);
  }
  const lines = [`# ${info.title}`];
  if (entries.length) lines.push("", "## API", ...entries);
  lines.push("", "Full machine-readable spec: [/api/openapi.json](/api/openapi.json)");
  return lines.join("\n") + "\n";
}

export function mountDiscovery(app: App, info: Info) {
  app.get("/api/openapi.json", (c) => c.json(buildDoc(app, info)));
  app.get("/llms.txt", (c) => c.text(llmsIndex(app, info), 200, {
    "Content-Type": "text/markdown; charset=utf-8",
    "Cache-Control": "public, max-age=300",
  }));
  app.notFound((c) => {
    if (!c.req.path.startsWith("/api")) return c.text("404 Not Found", 404);
    return c.json({
      error: "not_found",
      message: `No route for ${c.req.method} ${c.req.path} on this app.`,
      hint: "GET /llms.txt lists every endpoint; GET /api/openapi.json has full request/response schemas.",
    }, 404);
  });
}
