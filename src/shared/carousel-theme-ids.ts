export const VIDORO_THEME_ID = "theme-vidoro";
export const VIDORO_LIGHT_THEME_ID = "theme-vidoro-light";
export const ESTATE_ID = "theme-estate";
export const LIMESTONE_THEME_ID = "theme-vidoro-limestone";
export const OBSIDIAN_THEME_ID = "theme-vidoro-obsidian";
export const ROCS_SIGNATURE_ID = "theme-rocs-signature";
export const ROCS_OFFER_ID = "theme-rocs-offer";

/** Slide formats an offer can be made in. */
export type SlideFormat = "4:5" | "3:4";
export const SLIDE_FORMATS: readonly SlideFormat[] = ["4:5", "3:4"];
/** Page size of each format; 3:4 is Instagram's native portrait. */
export const FORMAT_SIZE: Record<SlideFormat, { width: number; height: number }> = {
  "4:5": { width: 1080, height: 1350 },
  "3:4": { width: 1080, height: 1440 },
};

/** The format a page size is, or null for any other size. */
export function formatOfSize(width: number, height: number): SlideFormat | null {
  return SLIDE_FORMATS.find((format) => FORMAT_SIZE[format].width === width && FORMAT_SIZE[format].height === height) ?? null;
}

/** The 3:4 variant of a built-in theme: the same id with a suffix. */
const threeByFour = (id: string) => `${id}-3x4`;

/** Built-in theme families: one theme per format, the same look laid out for each page size. */
export const THEME_FAMILIES: Record<string, Record<SlideFormat, string>> = Object.fromEntries(
  ([
    ["estate", ESTATE_ID],
    ["vidoro-night", VIDORO_THEME_ID],
    ["vidoro-light", VIDORO_LIGHT_THEME_ID],
    ["vidoro-limestone", LIMESTONE_THEME_ID],
    ["vidoro-obsidian", OBSIDIAN_THEME_ID],
    ["rocs-signature", ROCS_SIGNATURE_ID],
    ["rocs-offer", ROCS_OFFER_ID],
  ] as const).map(([family, id]) => [family, { "4:5": id, "3:4": threeByFour(id) }]),
);

/** The family a built-in theme belongs to, or null for a theme of the user's own. */
export function themeFamilyOf(themeId: string): string | null {
  for (const [family, variants] of Object.entries(THEME_FAMILIES)) {
    if (Object.values(variants).includes(themeId)) return family;
  }
  return null;
}

/** The family's theme for a format, or null for an unknown family. */
export function themeForFormat(family: string, format: SlideFormat): string | null {
  return Object.hasOwn(THEME_FAMILIES, family) ? THEME_FAMILIES[family][format] : null;
}

/** The id of a theme's variant in a format: its family's theme, or null when it has no family. */
export function themeVariantId(themeId: string, format: SlideFormat): string | null {
  const family = themeFamilyOf(themeId);
  return family ? themeForFormat(family, format) : null;
}

/** Keep an explicit selection when possible; prefer the branded theme for CRM imports. */
export function preferredVidoroTheme<T extends { id: string; name: string }>(themes: readonly T[]): T | undefined {
  return themes.find(({ id }) => id === VIDORO_THEME_ID)
    ?? themes.find(({ name }) => /estate/i.test(name))
    ?? themes[0];
}
