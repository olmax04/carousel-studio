// Download links for approved carousels: one ZIP per carousel, one for the whole offer.
// Red-phase stub: signatures only. The links are still to be written.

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
  void carousels;
  throw new Error("exportLinks is not implemented yet.");
}
