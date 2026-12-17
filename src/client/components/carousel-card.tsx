import { useEffect, useState } from "preact/hooks";
import { Check, ImageOff, PenLine, TriangleAlert, Undo2 } from "lucide-preact";
import { api } from "../api";
import type { Language } from "../lib/offer-form";
import { languageName, parseHashtags } from "../lib/offer-labels";
import { describeWarning, type AnyWarning } from "../lib/warnings";

export interface Carousel {
  id: string;
  offer_id: string;
  generation_id: string;
  language: Language;
  design_id: string;
  caption: string;
  hashtags: string[];
  alt_texts: string[];
  warnings: AnyWarning[];
  status: "draft" | "approved";
  approved_at: string | null;
  created_at: string;
}

interface DesignPages {
  width: number;
  height: number;
  pages: Array<{ id: string; sort_order: number }>;
}

/** One slide as the renderer draws it; a quiet placeholder when the renderer is down. */
function Slide({ src, alt, ratio }: { src: string; alt: string; ratio: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <li class="w-36 shrink-0 rounded-sm overflow-hidden bg-surface-sunken shadow-edge" style={{ aspectRatio: ratio }}>
      {failed ? (
        <div class="w-full h-full flex flex-col items-center justify-center gap-1 p-2 text-center" title={alt}>
          <ImageOff size={16} class="text-faint" />
          <span class="text-fine text-faint">Превью недоступно</span>
        </div>
      ) : (
        <img src={src} alt={alt} class="w-full h-full object-cover" loading="lazy" onError={() => setFailed(true)} />
      )}
    </li>
  );
}

interface CarouselCardProps {
  carousel: Carousel;
  navigate: (to: string) => void;
  onChange: (carousel: Carousel) => void;
}

export function CarouselCard({ carousel, navigate, onChange }: CarouselCardProps) {
  const [design, setDesign] = useState<DesignPages | null>(null);
  const [designError, setDesignError] = useState(false);
  const [caption, setCaption] = useState(carousel.caption);
  const [hashtags, setHashtags] = useState(carousel.hashtags.join(" "));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const approved = carousel.status === "approved";
  const fieldId = `carousel-${carousel.id}`;

  useEffect(() => {
    let active = true;
    api<DesignPages>("GET", `/api/designs/${carousel.design_id}`)
      .then((loaded) => { if (active) setDesign(loaded); })
      .catch(() => { if (active) setDesignError(true); });
    return () => { active = false; };
  }, [carousel.design_id]);

  const edits = () => {
    const tags = parseHashtags(hashtags);
    return {
      ...(caption !== carousel.caption && { caption }),
      ...(tags.join(" ") !== carousel.hashtags.join(" ") && { hashtags: tags }),
    };
  };

  const save = async (change: { caption?: string; hashtags?: string[]; status?: Carousel["status"] }, done: string) => {
    if (Object.keys(change).length === 0) return;
    setBusy(true);
    setNote(null);
    try {
      const updated = await api<Carousel>("PUT", `/api/carousels/${carousel.id}`, change);
      onChange(updated);
      setHashtags(updated.hashtags.join(" "));
      setNote({ text: done });
    } catch (e) {
      setNote({ text: `Не сохранилось: ${(e as Error).message}`, error: true });
    } finally {
      setBusy(false);
    }
  };

  const pages = design ? [...design.pages].sort((a, b) => a.sort_order - b.sort_order) : [];

  return (
    <article class="card p-4 flex flex-col gap-3" aria-labelledby={`${fieldId}-title`}>
      <header class="flex items-center justify-between gap-3">
        <h4 id={`${fieldId}-title`} class="text-heading-3 text-foreground m-0">{languageName(carousel.language)}</h4>
        <span
          class={`text-fine font-medium px-2 py-0.5 rounded-xs ${approved ? "bg-success-tint text-success" : "bg-surface-sunken text-muted"}`}
        >
          {approved ? "Утверждена" : "Черновик"}
        </span>
      </header>

      {designError ? (
        <p class="text-body-sm text-danger m-0">Не удалось загрузить слайды этой карусели.</p>
      ) : !design ? (
        <div class="h-[11.25rem] rounded-sm bg-surface-sunken" aria-busy="true" aria-label="Загрузка слайдов" />
      ) : (
        <ol class="flex gap-2 overflow-x-auto list-none p-0 m-0 pb-1" aria-label="Слайды">
          {pages.map((page, i) => (
            <Slide
              key={page.id}
              src={`/api/designs/${carousel.design_id}/render?page_id=${encodeURIComponent(page.id)}&max_size=360`}
              alt={carousel.alt_texts[i] || `Слайд ${i + 1}`}
              ratio={`${design.width} / ${design.height}`}
            />
          ))}
        </ol>
      )}

      {carousel.warnings.length > 0 && (
        <div class="rounded-sm bg-warning-tint text-warning px-3 py-2">
          <p class="flex items-center gap-1.5 text-label m-0 mb-1">
            <TriangleAlert size={14} />
            Проверьте перед публикацией
          </p>
          <ul class="text-body-sm m-0 pl-5 list-disc flex flex-col gap-0.5">
            {carousel.warnings.map((warning, i) => <li key={i}>{describeWarning(warning)}</li>)}
          </ul>
        </div>
      )}

      <div>
        <label class="field-label" for={`${fieldId}-caption`}>Подпись к посту</label>
        <textarea
          id={`${fieldId}-caption`}
          class="field h-auto py-2 resize-y"
          rows={5}
          maxLength={2200}
          value={caption}
          onInput={(e) => setCaption((e.target as HTMLTextAreaElement).value)}
          onBlur={() => save(edits(), "Подпись сохранена")}
        />
      </div>
      <div>
        <label class="field-label" for={`${fieldId}-hashtags`}>Хэштеги</label>
        <input
          id={`${fieldId}-hashtags`}
          class="field"
          value={hashtags}
          onInput={(e) => setHashtags((e.target as HTMLInputElement).value)}
          onBlur={() => save(edits(), "Хэштеги сохранены")}
        />
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <a
          class="btn btn-secondary no-underline"
          href={`/design/${carousel.design_id}`}
          onClick={(e) => {
            e.preventDefault();
            navigate(`/design/${carousel.design_id}`);
          }}
        >
          <PenLine size={14} />
          Открыть в редакторе
        </a>
        {approved ? (
          <button class="btn btn-ghost" disabled={busy} onClick={() => save({ ...edits(), status: "draft" }, "Возвращена в черновик")}>
            <Undo2 size={14} />
            Вернуть в черновик
          </button>
        ) : (
          <button class="btn btn-secondary" disabled={busy} onClick={() => save({ ...edits(), status: "approved" }, "Карусель утверждена")}>
            <Check size={14} />
            Утвердить
          </button>
        )}
        {note && (
          <span class={`text-fine ${note.error ? "text-danger" : "text-muted"}`} role="status">{note.text}</span>
        )}
      </div>
    </article>
  );
}
