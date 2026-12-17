import { useRef, useState } from "preact/hooks";
import { ChevronLeft, ChevronRight, ImagePlus, X } from "lucide-preact";
import { MAX_OFFER_PHOTOS } from "../lib/offer-form";
import { movePhoto, removePhoto } from "../lib/photos";

interface OfferPhotosProps {
  photos: string[];
  onChange: (photos: string[]) => void;
  /** True while files are uploading. */
  onUploading: (uploading: boolean) => void;
  error?: string;
}

const ACCEPT = "image/png,image/jpeg,image/webp,image/gif";

async function upload(file: File): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  const resp = await fetch("/api/uploads", { method: "POST", body: form });
  const data = await resp.json().catch(() => ({})) as { url?: string; error?: string };
  if (!resp.ok || !data.url) throw new Error(data.error || `ошибка ${resp.status}`);
  return data.url;
}

export function OfferPhotos({ photos, onChange, onUploading, error }: OfferPhotosProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [failures, setFailures] = useState<string[]>([]);
  // Uploads finish one by one; each adds to the latest list, not the one the upload started from.
  const latest = useRef(photos);
  latest.current = photos;

  const addFiles = async (files: FileList | null) => {
    const list = Array.from(files ?? []);
    if (list.length === 0 || progress !== null) return;
    setFailures([]);
    onUploading(true);
    for (const [i, file] of list.entries()) {
      setProgress(`Загрузка ${i + 1} из ${list.length}…`);
      try {
        const url = await upload(file);
        latest.current = [...latest.current, url];
        onChange(latest.current);
      } catch (e) {
        setFailures((prev) => [...prev, `${file.name}: ${(e as Error).message}`]);
      }
    }
    setProgress(null);
    onUploading(false);
    if (inputRef.current) inputRef.current.value = "";
  };

  const describedBy = [error && "offer-photos-error", "offer-photos-hint"].filter(Boolean).join(" ");

  return (
    <div
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void addFiles(e.dataTransfer?.files ?? null);
      }}
    >
      <div class="flex items-baseline justify-between mb-2">
        <h3 id="offer-photos-label" class="text-heading-3 text-foreground m-0">Фото</h3>
        <span id="offer-photos-hint" class="text-fine text-muted tabular-nums">{photos.length} из {MAX_OFFER_PHOTOS}</span>
      </div>
      <ol
        class="grid grid-cols-3 gap-2 list-none p-0 m-0"
        aria-labelledby="offer-photos-label"
        aria-describedby={describedBy}
      >
        {photos.map((url, i) => (
          <li key={url} class="relative aspect-[4/5] rounded-sm overflow-hidden bg-surface-sunken shadow-edge">
            <img src={url} alt={`Фото ${i + 1}`} class="w-full h-full object-cover" />
            <span class="absolute top-1 left-1 min-w-5 h-5 px-1 rounded-xs bg-surface text-fine text-foreground tabular-nums flex items-center justify-center shadow-raised">
              {i + 1}
            </span>
            <div class="absolute bottom-1 inset-x-1 flex justify-between gap-0.5 p-0.5 rounded-sm bg-surface shadow-raised">
              <div class="flex gap-0.5">
                <button
                  type="button"
                  class="btn btn-ghost btn-icon h-6 w-6"
                  aria-label={`Сдвинуть фото ${i + 1} раньше`}
                  disabled={i === 0}
                  onClick={() => onChange(movePhoto(photos, i, i - 1))}
                >
                  <ChevronLeft size={14} />
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-icon h-6 w-6"
                  aria-label={`Сдвинуть фото ${i + 1} позже`}
                  disabled={i === photos.length - 1}
                  onClick={() => onChange(movePhoto(photos, i, i + 1))}
                >
                  <ChevronRight size={14} />
                </button>
              </div>
              <button
                type="button"
                class="btn btn-ghost btn-icon is-danger h-6 w-6"
                aria-label={`Убрать фото ${i + 1}`}
                onClick={() => onChange(removePhoto(photos, i))}
              >
                <X size={14} />
              </button>
            </div>
          </li>
        ))}
        <li class="aspect-[4/5]">
          <button
            type="button"
            class="dropzone w-full h-full flex flex-col items-center justify-center gap-1.5 p-2 text-center"
            id="offer-photos"
            onClick={() => inputRef.current?.click()}
            disabled={progress !== null}
          >
            <ImagePlus size={18} />
            <span class="text-label">{progress ?? "Добавить фото"}</span>
          </button>
        </li>
      </ol>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        multiple
        class="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => addFiles((e.target as HTMLInputElement).files)}
      />
      <p class="text-fine text-muted mt-1.5 m-0">
        Порядок — подсказка для Claude: обложку и последовательность он выберет сам, потом их можно поправить.
      </p>
      {error && <p id="offer-photos-error" class="text-fine text-danger mt-1 m-0">{error}</p>}
      {failures.map((failure) => <p key={failure} class="text-fine text-danger mt-1 m-0">Не загрузилось — {failure}</p>)}
    </div>
  );
}
