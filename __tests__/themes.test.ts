/** v11.3.0 themes: every palette passes WCAG AA for text and accent; ids resolve safely. */
import { THEMES, THEME_IDS, resolveThemeId, resolveThemePref, isLightTheme, hexA } from '../src/theme/themes';
import { contrastRatio } from '../src/theme/contrast';

describe('v11.3 themes', () => {
  it.each(THEME_IDS)('%s meets AA for text, accent, success, SOS', (id) => {
    const c = THEMES[id].colors;
    for (const fg of [c.textPrimary, c.textSecondary, c.textMuted, c.gold, c.emerald, c.cyan, c.amber]) {
      for (const bg of [c.bg, c.surface, c.surfaceElevated]) expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastRatio(c.inkOnGold, c.gold)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#FFFFFF', c.danger)).toBeGreaterThanOrEqual(4.5);
    // Hard-coded white text in components must stay readable on every surface.
    if (!isLightTheme(id)) expect(contrastRatio('#FFFFFF', c.surfaceElevated)).toBeGreaterThanOrEqual(7);
    // v11.6.0: the colour that replaced hard-coded white text must read on every surface in every theme.
    for (const bg of [c.bg, c.surface, c.surfaceElevated]) expect(contrastRatio(c.textStrong, bg)).toBeGreaterThanOrEqual(7);
    // Daylight also keeps WCAG AA for secondary text on the page background.
    expect(contrastRatio(c.textMuted, c.bg)).toBeGreaterThanOrEqual(4.5);
  });
  it('resolves unknown ids to the default', () => {
    expect(resolveThemeId('night')).toBe('night');
    expect(resolveThemeId('neon')).toBe('platinum');
    expect(resolveThemeId('madinah')).toBe('madinah');
    expect(resolveThemeId(null)).toBe('platinum');
  });
  it('follows the system scheme only when asked to; default is Platinum (dark) since 11.7.0', () => {
    expect(resolveThemePref('system', 'light')).toBe('daylight');
    expect(resolveThemePref('system', 'dark')).toBe('platinum');
    expect(resolveThemePref('system', null)).toBe('platinum');
    expect(resolveThemePref('night', 'light')).toBe('night');
    expect(resolveThemePref('daylight', 'dark')).toBe('daylight');
    expect(resolveThemePref(undefined, 'light')).toBe('platinum');
    expect(resolveThemePref('madinah', 'light')).toBe('madinah');
    expect(isLightTheme('daylight')).toBe(true);
    expect(isLightTheme('madinah')).toBe(false);
  });
  it('every dark theme keeps white text-strong (default look unchanged)', () => {
    for (const id of THEME_IDS) if (!isLightTheme(id)) expect(THEMES[id].colors.textStrong).toBe('#FFFFFF');
  });
  it('hexA makes rgba', () => {
    expect(hexA('#0F1A16', 0.5)).toBe('rgba(15, 26, 22, 0.5)');
  });
});
