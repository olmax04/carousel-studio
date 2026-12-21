// The VIDORO CRM API (api.vidoro.net/api/v1): its offers are read anonymously,
// so no Authorization header is ever sent. Photos come from the hosts VIDORO
// links to and are only accepted as https raster images up to 25 MB.

import { resolvePhotoUrl } from "./mapping.js";

/** An offer as VIDORO answers it. Only offerId is checked; mapping.ts reads the rest defensively. */
export interface VidoroOffer {
  offerId: string;
  organizationId?: unknown;
  title?: unknown;
  location?: unknown;
  /** Deal stage: sale-ready, sale-offplan, resale-ready… */
  type?: unknown;
  /** Property kind: villa, apartment… */
  kind?: unknown;
  priceAmount?: unknown;
  priceCurrency?: unknown;
  beds?: unknown;
  areaM2?: unknown;
  features?: unknown;
  photos?: unknown;
  description?: unknown;
}

export interface VidoroPhoto {
  data: Uint8Array;
  contentType: string;
}

export interface VidoroClient {
  listOffers(): Promise<VidoroOffer[]>;
  /** null when VIDORO does not know the id. */
  getOffer(id: string): Promise<VidoroOffer | null>;
  fetchPhoto(url: string): Promise<VidoroPhoto>;
}

/** VIDORO could not be reached or answered something unusable. The message never carries the answer's body. */
export class VidoroUnavailableError extends Error {
  override name = "VidoroUnavailableError";
}

const PHOTO_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
const MAX_PHOTO_BYTES = 25 * 1024 * 1024;
const LIST_TTL_MS = 60_000;

const isOffer = (value: unknown): value is VidoroOffer =>
  typeof value === "object" && value !== null && typeof (value as { offerId?: unknown }).offerId === "string";

async function readCapped(response: Response, max: number) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (response.body) {
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > max) throw new Error(`${response.url} is larger than ${max / 1024 / 1024} MB.`);
      chunks.push(chunk);
    }
  }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return data;
}

export function createVidoroClient(config: { apiUrl: string; organizationId?: string }, fetchImpl: typeof fetch = fetch): VidoroClient {
  let listed: { at: number; offers: Promise<VidoroOffer[]> } | null = null;
  const included = (offer: VidoroOffer) => !config.organizationId || offer.organizationId === config.organizationId;

  /** JSON from VIDORO; null for a 404 when `missing` allows it. */
  async function getJson(url: string, { missing = false } = {}): Promise<unknown> {
    let response: Response;
    try {
      response = await fetchImpl(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
    } catch {
      throw new VidoroUnavailableError("VIDORO could not be reached.");
    }
    if (missing && response.status === 404) return null;
    if (!response.ok) throw new VidoroUnavailableError(`VIDORO answered HTTP ${response.status}.`);
    try {
      return await response.json();
    } catch {
      throw new VidoroUnavailableError("VIDORO answered something that is not JSON.");
    }
  }

  async function fetchList() {
    const url = new URL(`${config.apiUrl}/offers`);
    if (config.organizationId) url.searchParams.set("organizationId", config.organizationId);
    const data = await getJson(url.href);
    if (!Array.isArray(data)) throw new VidoroUnavailableError("VIDORO did not answer a list of offers.");
    return data.filter(isOffer).filter(included);
  }

  return {
    listOffers() {
      if (!listed || Date.now() - listed.at >= LIST_TTL_MS) {
        const offers = fetchList();
        const entry = { at: Date.now(), offers };
        listed = entry;
        // A failed listing is not remembered: the next call asks again.
        offers.catch(() => {
          if (listed === entry) listed = null;
        });
      }
      return listed.offers;
    },

    async getOffer(id) {
      const data = await getJson(`${config.apiUrl}/offers/${encodeURIComponent(id)}`, { missing: true });
      if (data === null) return null;
      if (!isOffer(data)) throw new VidoroUnavailableError("VIDORO did not answer an offer.");
      return included(data) ? data : null;
    },

    async fetchPhoto(raw) {
      const url = resolvePhotoUrl(raw);
      if (!url) throw new Error(`Only https photo URLs are downloaded, got ${JSON.stringify(raw.slice(0, 100))}.`);
      const response = await fetchImpl(url, { redirect: "follow", signal: AbortSignal.timeout(30_000) });
      const contentType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
      const problem = !response.ok ? `answered HTTP ${response.status}`
        : URL.parse(response.url)?.protocol !== "https:" ? "redirected away from https"
        : !PHOTO_TYPES.includes(contentType) ? `is not a PNG, JPEG, GIF or WebP image (${contentType || "no content type"})`
        : Number(response.headers.get("content-length")) > MAX_PHOTO_BYTES ? "is larger than 25 MB"
        : null;
      if (problem) {
        await response.body?.cancel();
        throw new Error(`${url} ${problem}.`);
      }
      return { data: await readCapped(response, MAX_PHOTO_BYTES), contentType };
    },
  };
}
