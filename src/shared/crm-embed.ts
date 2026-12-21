const localHosts = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function localCrmOrigin(value?: string): string | undefined {
  if (!value) return undefined;
  const url = URL.parse(value);
  if (!url || url.protocol !== "http:" || !localHosts.has(url.hostname) || !url.port
      || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("VIDORO_CRM_EMBED_ORIGIN must be one http:// loopback origin with an explicit port, e.g. http://localhost:3000.");
  }
  return url.origin;
}

export const framePolicy = (origin?: string) => `frame-ancestors ${origin ?? "'none'"}`;
