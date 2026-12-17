import type { ComponentChildren } from "preact";
import { ChevronLeft } from "lucide-preact";

interface ScreenHeaderProps {
  navigate: (to: string) => void;
  back: { to: string; label: string };
  title: string;
  children?: ComponentChildren;
}

/** The 40px bar on top of the offer screens: a way back, the screen's name, its actions. */
export function ScreenHeader({ navigate, back, title, children }: ScreenHeaderProps) {
  return (
    <div class="sticky top-0 z-10 h-10 bg-surface border-b border-border">
      <div class="max-w-[80rem] mx-auto h-full px-6 flex items-center justify-between gap-3">
        <div class="flex items-center gap-1 min-w-0">
          <a
            class="btn btn-ghost -ml-2 no-underline"
            href={back.to}
            onClick={(e) => {
              e.preventDefault();
              navigate(back.to);
            }}
          >
            <ChevronLeft size={16} />
            {back.label}
          </a>
          <span class="text-faint" aria-hidden="true">/</span>
          <h1 class="text-sm font-semibold text-foreground m-0 ml-1 truncate">{title}</h1>
        </div>
        {children && <div class="flex items-center gap-2 shrink-0">{children}</div>}
      </div>
    </div>
  );
}
