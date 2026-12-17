// Download links for approved carousels: one ZIP per carousel, one for the whole offer.

export interface ExportableCarousel {
  id: string;
  offer_id: string;
  status: "draft" | "approved";
}

export interface ExportLinks {
  /** «Скачать все утверждённые»: the offer's ZIP, only while at least one carousel is approved. */
  offer: string | null;
  /** Each carousel's own ZIP by carousel id; null for drafts. */
  carousels: Record<string, string | null>;
}

export function exportLinks(carousels: ExportableCarousel[]): ExportLinks {
  const approved = carousels.find((carousel) => carousel.status === "approved");
  return {
    offer: approved ? `/api/offers/${encodeURIComponent(approved.offer_id)}/export` : null,
    carousels: Object.fromEntries(carousels.map((carousel) =>
      [carousel.id, carousel.status === "approved" ? `/api/carousels/${encodeURIComponent(carousel.id)}/export` : null])),
  };
}
