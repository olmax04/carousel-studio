// VIDORO offer JSON → our offer fields and the picker's summaries. The JSON is
// untrusted: every field may be missing, null or of another type.

import type { VidoroOffer } from "./client.js";

/** Legacy Strapi photos are paths on this host. */
const CMS_ORIGIN = "https://cms.cyprusglobal.eu";

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** An absolute https URL for a VIDORO photo, or null when it is anything else. */
export function resolvePhotoUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const url = raw.startsWith("/") && !raw.startsWith("//") ? URL.parse(raw, CMS_ORIGIN) : URL.parse(raw);
  return url?.protocol === "https:" ? url.href : null;
}

/** The offer's usable photo URLs in VIDORO order. */
export const photosOf = (offer: VidoroOffer): string[] =>
  (Array.isArray(offer.photos) ? offer.photos : []).map(resolvePhotoUrl).filter((url): url is string => url !== null);

const deal = (offer: VidoroOffer): "sale" | "rent" => (text(offer.type).toLowerCase().includes("rent") ? "rent" : "sale");
const title = (offer: VidoroOffer) => text(offer.title).trim().slice(0, 200) || offer.offerId;
const location = (offer: VidoroOffer) => text(offer.location).trim().slice(0, 200);
const positive = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null);
const currency = (offer: VidoroOffer) => (typeof offer.priceCurrency === "string" && /^[A-Z]{3}$/.test(offer.priceCurrency) ? offer.priceCurrency : "EUR");
const beds = (offer: VidoroOffer) => (typeof offer.beds === "number" && Number.isInteger(offer.beds) && offer.beds >= 0 ? offer.beds : null);

export interface VidoroSummary {
  id: string;
  title: string;
  location: string;
  deal: "sale" | "rent";
  property_type: string | null;
  price: number | null;
  currency: string;
  beds: number | null;
  area_m2: number | null;
  photo: string | null;
  photo_count: number;
}

export function toSummary(offer: VidoroOffer): VidoroSummary {
  const photos = photosOf(offer);
  return {
    id: offer.offerId,
    title: title(offer),
    location: location(offer),
    deal: deal(offer),
    property_type: text(offer.kind).trim() || null,
    price: positive(offer.priceAmount),
    currency: currency(offer),
    beds: beds(offer),
    area_m2: positive(offer.areaM2),
    photo: photos[0] ?? null,
    photo_count: photos.length,
  };
}

/** The offer fields VIDORO knows; floor is not among them. */
export function toOfferFields(offer: VidoroOffer) {
  return {
    kind: deal(offer),
    title: title(offer),
    location: location(offer),
    price: positive(offer.priceAmount),
    currency: currency(offer),
    area_m2: positive(offer.areaM2),
    rooms: beds(offer),
    rooms_unit: "bedrooms" as const,
    floor: null as string | null,
    features: (Array.isArray(offer.features) ? offer.features : [])
      .filter((feature): feature is string => typeof feature === "string")
      .map((feature) => feature.trim().slice(0, 120).trim())
      .filter(Boolean)
      .slice(0, 40),
    description: text(offer.description).slice(0, 5000),
  };
}
