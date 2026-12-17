import { useState } from "preact/hooks";
import { Download, LoaderCircle } from "lucide-preact";
import { fetchZip } from "../lib/carousel-export";

interface ZipDownloadButtonProps {
  href: string;
  label: string;
  iconSize?: number;
  /** Which side the button and its error line up on. */
  align?: "start" | "end";
}

/** Downloads a ZIP the server builds on request; busy while it does, its error under the button. */
export function ZipDownloadButton({ href, label, iconSize = 14, align = "start" }: ZipDownloadButtonProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const download = async () => {
    setBusy(true);
    setError(null);
    const result = await fetchZip(() => fetch(href));
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const url = URL.createObjectURL(result.blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = result.filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div class={`flex flex-col gap-1 ${align === "end" ? "items-end text-right" : "items-start"}`}>
      <button class="btn btn-secondary" onClick={download} disabled={busy} aria-busy={busy}>
        {busy ? <LoaderCircle size={iconSize} class="motion-safe:animate-spin" /> : <Download size={iconSize} />}
        {busy ? "Готовим ZIP…" : label}
      </button>
      {error && <span class="text-fine text-danger max-w-[24rem]" role="alert">{error}</span>}
    </div>
  );
}
