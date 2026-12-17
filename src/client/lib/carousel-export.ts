// Downloads of approved carousels: one ZIP per carousel, one for the whole offer.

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

export type ZipDownload = { ok: true; blob: Blob; filename: string } | { ok: false; error: string };

const UNREACHABLE = "Не удалось связаться с сервером. Проверьте, что приложение запущено, и попробуйте ещё раз.";

/** The file name of a download: the exact `filename*`, else the ASCII `filename`, else carousels.zip. */
export function downloadFilename(disposition: string | null): string {
  const exact = /filename\*=UTF-8''([^;\s]+)/i.exec(disposition ?? "");
  if (exact) {
    try {
      return decodeURIComponent(exact[1]);
    } catch {
      // Malformed encoding: fall back to the ASCII name.
    }
  }
  return /filename="([^"]+)"/i.exec(disposition ?? "")?.[1] ?? "carousels.zip";
}

/** Requests a ZIP: the file and its name, or why it failed in words the user can act on. */
export async function fetchZip(request: () => Promise<Response>): Promise<ZipDownload> {
  try {
    const res = await request();
    if (!res.ok) {
      const body = await res.json().catch(() => null) as { error?: unknown } | null;
      const error = typeof body?.error === "string" && body.error ? body.error : `Не удалось скачать ZIP (ошибка ${res.status}).`;
      return { ok: false, error };
    }
    return { ok: true, blob: await res.blob(), filename: downloadFilename(res.headers.get("content-disposition")) };
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
}
