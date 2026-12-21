export const VIDORO_THEME_ID = "theme-vidoro";
export const VIDORO_LIGHT_THEME_ID = "theme-vidoro-light";

/** Keep an explicit selection when possible; prefer the branded theme for CRM imports. */
export function preferredVidoroTheme<T extends { id: string; name: string }>(themes: readonly T[]): T | undefined {
  return themes.find(({ id }) => id === VIDORO_THEME_ID)
    ?? themes.find(({ name }) => /estate/i.test(name))
    ?? themes[0];
}
