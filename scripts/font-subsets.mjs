// Carousels are written in Slovak, Polish, Russian and English, so the bundled
// canvas fonts keep the latin, latin-ext and cyrillic faces of each @fontsource
// weight stylesheet (each with its own unicode-range) and drop the rest
// (greek, vietnamese, cyrillic-ext, math …). Used by Vite and the render bundle.

/** A @fontsource weight stylesheet such as @fontsource/inter/400.css. */
export const FONTSOURCE_WEIGHT_CSS = /@fontsource[\\/][^\\/]+[\\/]\d+\.css$/;

const KEPT_FACE = /-(?:latin|latin-ext|cyrillic)-\d+-normal\.woff2\)/;

export function keepFontSubsets(css) {
  return css.replace(/(?:\/\*[^*]*\*\/\s*)?@font-face\s*\{[^}]*\}\s*/g, (rule) => (KEPT_FACE.test(rule) ? rule : ""));
}

/** Vite plugin: filters the stylesheets before Vite resolves their font files. */
export function fontSubsets() {
  return {
    name: "font-subsets",
    enforce: "pre",
    transform(code, id) {
      return FONTSOURCE_WEIGHT_CSS.test(id.split("?")[0]) ? { code: keepFontSubsets(code), map: null } : null;
    },
  };
}
