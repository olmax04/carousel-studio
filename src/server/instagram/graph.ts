// Meta Graph API client for Instagram content publishing: plain fetch with a timeout.
//
// The access token travels only in the Authorization header, never in a URL or a body,
// and every text that leaves this module (errors) goes through `redact` first, so a
// Graph error that echoes the token or a URL with access_token=… cannot leak it.

/** Container states (GET /{container-id}?fields=status_code). */
export type ContainerStatus = "IN_PROGRESS" | "FINISHED" | "PUBLISHED" | "ERROR" | "EXPIRED";

export interface RecentMedia { id: string; permalink?: string; timestamp?: string; caption?: string }

export interface GraphClient {
  /** A carousel item container for an image at a public URL; alt text only when not empty. */
  createImageItem(input: { imageUrl: string; altText?: string }): Promise<string>;
  /** The CAROUSEL container over item containers, in order, with the post's caption. */
  createCarousel(input: { children: string[]; caption: string }): Promise<string>;
  containerStatus(containerId: string): Promise<{ statusCode: ContainerStatus; status?: string }>;
  /** Publishes a FINISHED container; returns the new media id. */
  publish(containerId: string): Promise<string>;
  permalink(mediaId: string): Promise<string | null>;
  /** Posts published through the API in the last 24 hours, and the allowance. */
  publishingLimit(): Promise<{ usage: number; total: number }>;
  /** The account's newest media, newest first. */
  recentMedia(limit: number): Promise<RecentMedia[]>;
}

/** A failed Graph API call: its message is already redacted and safe to show. */
export class GraphError extends Error {
  constructor(message: string, readonly status?: number, readonly code?: number) {
    super(message);
    this.name = "GraphError";
  }
}

export interface GraphClientOptions {
  userId: string;
  accessToken: string;
  version: string;
  host?: string;
  /** Per request, default 30 s. */
  timeoutMs?: number;
  fetch?: typeof fetch;
}

/** Removes the token (and any access_token / Bearer value) from a text. */
export function redact(text: string, secrets: (string | undefined)[] = []): string {
  let result = text;
  for (const secret of secrets) if (secret && secret.length >= 4) result = result.split(secret).join("[redacted]");
  return result
    .replace(/(access_token|input_token|client_secret|appsecret_proof)=[^&\s"']+/gi, "$1=[redacted]")
    .replace(/("(?:access_token|input_token|client_secret)"\s*:\s*")[^"]*"/gi, '$1[redacted]"')
    .replace(/\b(Bearer|OAuth)\s+[A-Za-z0-9._|-]{8,}/g, "$1 [redacted]");
}

interface GraphErrorBody { error?: { message?: string; type?: string; code?: number; error_subcode?: number; error_user_msg?: string } }

export function createGraphClient({ userId, accessToken, version, host = "graph.facebook.com", timeoutMs = 30_000, fetch: doFetch = fetch }: GraphClientOptions): GraphClient {
  const base = `https://${host}/${version}`;
  const clean = (text: string) => redact(text, [accessToken]);

  async function call<T>(method: "GET" | "POST", path: string, params: Record<string, string> = {}): Promise<T> {
    const url = new URL(`${base}/${path}`);
    const init: RequestInit = {
      method,
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    };
    if (method === "GET") for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    else init.body = new URLSearchParams(params);

    let response: Response;
    try {
      response = await doFetch(url, init);
    } catch (error) {
      const timedOut = (error as Error)?.name === "TimeoutError" || (error as Error)?.name === "AbortError";
      throw new GraphError(timedOut
        ? `Graph API не ответил за ${Math.round(timeoutMs / 1000)} с (${method} /${path}).`
        : clean(`Graph API недоступен (${method} /${path}): ${(error as Error)?.message ?? String(error)}`));
    }
    const text = await response.text().catch(() => "");
    let body: unknown;
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      throw new GraphError(`Graph API ответил не JSON (HTTP ${response.status}, ${method} /${path}).`, response.status);
    }
    const graphError = (body as GraphErrorBody).error;
    if (!response.ok || graphError) {
      const message = graphError?.error_user_msg || graphError?.message || `HTTP ${response.status}`;
      const code = graphError?.code;
      const detail = [code !== undefined && `code ${code}`, graphError?.error_subcode !== undefined && `subcode ${graphError.error_subcode}`].filter(Boolean).join(", ");
      throw new GraphError(clean(`Graph API: ${message}${detail ? ` (${detail})` : ""}`), response.status, code);
    }
    return body as T;
  }

  const idOf = (body: { id?: unknown }, what: string) => {
    if (typeof body.id !== "string" && typeof body.id !== "number") throw new GraphError(`Graph API не вернул id (${what}).`);
    return String(body.id);
  };

  return {
    async createImageItem({ imageUrl, altText }) {
      const params: Record<string, string> = { image_url: imageUrl, is_carousel_item: "true" };
      if (altText) params.alt_text = altText;
      return idOf(await call<{ id?: string }>("POST", `${userId}/media`, params), "элемент карусели");
    },
    async createCarousel({ children, caption }) {
      return idOf(await call<{ id?: string }>("POST", `${userId}/media`, { media_type: "CAROUSEL", children: children.join(","), caption }), "карусель");
    },
    async containerStatus(containerId) {
      const body = await call<{ status_code?: ContainerStatus; status?: string }>("GET", encodeURIComponent(containerId), { fields: "status_code,status" });
      if (!body.status_code) throw new GraphError("Graph API не вернул status_code контейнера.");
      return { statusCode: body.status_code, status: body.status };
    },
    async publish(containerId) {
      return idOf(await call<{ id?: string }>("POST", `${userId}/media_publish`, { creation_id: containerId }), "публикация");
    },
    async permalink(mediaId) {
      const body = await call<{ permalink?: string }>("GET", encodeURIComponent(mediaId), { fields: "permalink" });
      return typeof body.permalink === "string" ? body.permalink : null;
    },
    async publishingLimit() {
      const body = await call<{ data?: { quota_usage?: number; config?: { quota_total?: number } }[] }>(
        "GET", `${userId}/content_publishing_limit`, { fields: "quota_usage,config" });
      const row = body.data?.[0];
      return { usage: Number(row?.quota_usage ?? 0), total: Number(row?.config?.quota_total ?? 50) };
    },
    async recentMedia(limit) {
      const body = await call<{ data?: RecentMedia[] }>("GET", `${userId}/media`, { fields: "id,permalink,timestamp,caption", limit: String(limit) });
      return body.data ?? [];
    },
  };
}
