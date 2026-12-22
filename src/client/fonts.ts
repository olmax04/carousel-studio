// Canvas fonts, bundled with the app so designs render the same
// wherever the app runs, with no request to a third-party font CDN. Each weight
// stylesheet declares every subset with its unicode-range; the build keeps only
// latin, latin-ext and cyrillic (scripts/font-subsets.mjs).
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/inter/800.css";
import "@fontsource/inter/900.css";
import "@fontsource/playfair-display/400.css";
import "@fontsource/playfair-display/500.css";
import "@fontsource/playfair-display/600.css";
import "@fontsource/playfair-display/700.css";
import "@fontsource/playfair-display/800.css";
import "@fontsource/playfair-display/900.css";
import "@fontsource/montserrat/400.css";
import "@fontsource/montserrat/500.css";
import "@fontsource/montserrat/600.css";
import "@fontsource/montserrat/700.css";
import "@fontsource/montserrat/800.css";
import "@fontsource/montserrat/900.css";
import "@fontsource/poppins/400.css";
import "@fontsource/poppins/500.css";
import "@fontsource/poppins/600.css";
import "@fontsource/poppins/700.css";
import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "@fontsource/roboto/700.css";
import "@fontsource/open-sans/400.css";
import "@fontsource/open-sans/600.css";
import "@fontsource/open-sans/700.css";
import "@fontsource/lora/400.css";
import "@fontsource/lora/700.css";
import "@fontsource/raleway/400.css";
import "@fontsource/raleway/500.css";
import "@fontsource/raleway/600.css";
import "@fontsource/source-sans-pro/400.css";
import "@fontsource/source-sans-pro/600.css";
import "@fontsource/source-sans-pro/700.css";
import "@fontsource/merriweather/400.css";
import "@fontsource/merriweather/700.css";
import "@fontsource/commissioner/400.css";
import "@fontsource/commissioner/500.css";
import "@fontsource/commissioner/600.css";
import "@fontsource/commissioner/700.css";
import "@fontsource/spectral/400.css";
import "@fontsource/spectral/500.css";
import "@fontsource/spectral/600.css";
import "@fontsource/spectral/700.css";
import { useEffect, useState } from "preact/hooks";
import { api } from "./api";
import type { CustomFont } from "./types";

const FAMILIES: Record<string, number[]> = {
  // 800 and 900 for display headlines, which otherwise need an uploaded font.
  Inter: [400, 500, 600, 700, 800, 900],
  "Playfair Display": [400, 500, 600, 700, 800, 900],
  Montserrat: [400, 500, 600, 700, 800, 900],
  Poppins: [400, 500, 600, 700],
  Roboto: [400, 500, 700],
  "Open Sans": [400, 600, 700],
  Lora: [400, 700],
  Raleway: [400, 500, 600],
  "Source Sans Pro": [400, 600, 700],
  Merriweather: [400, 700],
  Commissioner: [400, 500, 600, 700],
  Spectral: [400, 500, 600, 700],
};

/** The bundled canvas fonts. Imported fonts are offered alongside these. */
export const FONT_FAMILIES = Object.keys(FAMILIES);

// One letter from each bundled subset (latin, latin-ext, cyrillic): a face only
// loads when the text asked for falls in its unicode-range.
const SUBSET_SAMPLE = "AľłЖ";

/** Start loading every canvas font. The canvas draws text with whatever is loaded. */
export async function loadFonts(): Promise<void> {
  const pending: Promise<FontFace[]>[] = [];
  for (const [family, weights] of Object.entries(FAMILIES)) {
    for (const weight of weights) {
      pending.push(document.fonts.load(`${weight} 16px "${family}"`, SUBSET_SAMPLE));
    }
  }
  await Promise.all(pending);
}

export async function loadCustomFont(font: CustomFont) {
  const face = await new FontFace(font.family, `url("${font.url}")`).load();
  document.fonts.add(face);
}

export async function importCustomFont(file: File): Promise<CustomFont> {
  if (!/\.(ttf|otf|woff2?)$/i.test(file.name)) throw new Error("Choose a TTF, OTF, WOFF or WOFF2 font file.");
  if (!file.size || file.size > 10 * 1024 * 1024) throw new Error("Fonts must be between 1 byte and 10 MB.");
  // Decode before saving, so a broken font never enters the shared library.
  let face: FontFace;
  try {
    face = await new FontFace("Custom-preview", await file.arrayBuffer()).load();
  } catch {
    throw new Error("That file could not be decoded as a font.");
  }
  const form = new FormData();
  form.append("file", file);
  const response = await fetch("/api/fonts", { method: "POST", body: form });
  const font = await response.json();
  if (!response.ok) throw new Error(font.error || "Could not save the font.");
  face.family = font.family;
  document.fonts.add(face);
  return font;
}

export function useFonts() {
  const [customFonts, setCustomFonts] = useState<CustomFont[]>([]);
  const [fontsLoading, setFontsLoading] = useState(true);
  const [fontsError, setFontsError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [, fonts] = await Promise.all([loadFonts(), api<CustomFont[]>("GET", "/api/fonts")]);
        // ponytail: preload the library; load by design if large font libraries slow startup.
        // A font that fails to decode is left out rather than blocking the app:
        // the API only checks the file signature, so a corrupt upload can get in.
        const loaded = await Promise.allSettled(fonts.map(loadCustomFont));
        setCustomFonts(fonts.filter((_, i) => loaded[i].status === "fulfilled"));
      } catch {
        setFontsError("Could not load the fonts. Reload to try again.");
      } finally {
        setFontsLoading(false);
      }
    })();
  }, []);

  const importFont = async (file: File) => {
    const font = await importCustomFont(file);
    setCustomFonts((prev) => [...prev, font]);
    return font.family;
  };

  return { customFonts, importFont, fontsLoading, fontsError };
}
