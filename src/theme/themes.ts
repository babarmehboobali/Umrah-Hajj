/**
 * v11.3.0 hand-tuned themes (all free). Every dark theme keeps dark surfaces on purpose.
 * v11.6.0 adds one light theme, 'daylight' (WCAG AA), plus a 'system' preference that follows the phone's light/dark
 * setting. Hard-coded white text on theme surfaces was moved to the `textStrong` token for that pass.
 * The default stays 'madinah' (dark) until 11.7.0, which adds 'platinum' (Platinum redesign, Hajj gold accent) as default;
 * a saved 'madinah' (or any other) preference is kept. Each palette is checked for WCAG AA in __tests__/themes.test.ts.
 */
import { DarkColors, ShapeTokens, type ThemeColors } from './tokens';
import { hexA } from './color';
import { HAJJ_PLATINUM_DARK_THEME, HAJJ_PLATINUM_DAYLIGHT_THEME, applyPlatinumExtras } from './platinumTokens';

export { hexA };

export type ThemeId =
  // 11.7.0: Platinum redesign (default).
  | 'platinum'
  | 'madinah' | 'night' | 'sand' | 'haram' | 'contrast'
  // v11.4.1 (user t260u): six new free Islamic palettes. All dark-surface, all pass WCAG AA (see __tests__/themes.test.ts).
  | 'kaaba' | 'rose' | 'ottoman' | 'mihrab' | 'pearl' | 'olive'
  // v11.6.0: light theme for bright sun.
  | 'daylight';
export const THEME_IDS: ThemeId[] = [
  'platinum', 'madinah', 'kaaba', 'haram', 'sand', 'ottoman', 'mihrab', 'rose', 'olive', 'night', 'pearl', 'contrast', 'daylight',
];
/** v11.6.0: the stored preference may also be 'system' (Daylight when the phone is in light mode, otherwise the default Platinum). */
export type ThemePref = ThemeId | 'system';
export const LIGHT_THEME_IDS: ThemeId[] = ['daylight'];
export const DEFAULT_THEME_ID: ThemeId = 'platinum';
export function isLightTheme(id: ThemeId): boolean {
  return LIGHT_THEME_IDS.includes(id);
}
export function resolveThemePref(pref: unknown, systemScheme: 'light' | 'dark' | null | undefined): ThemeId {
  if (pref === 'system') return systemScheme === 'light' ? 'daylight' : DEFAULT_THEME_ID;
  return resolveThemeId(pref);
}
export const THEME_STORAGE_KEY = 'umrah-theme-v11-3';

type Core = Pick<ThemeColors,
  'bg' | 'surface' | 'surfaceElevated' | 'border' | 'gold' | 'goldDim' | 'emerald' | 'cyan' | 'amber' | 'danger' |
  'textPrimary' | 'textSecondary' | 'textMuted' | 'inkOnGold'> & { textStrong?: string };

function complete(c: Core): ThemeColors {
  return {
    ...DarkColors,
    ...c,
    emeraldSoft: hexA(c.emerald, 0.16),
    dangerSoft: hexA(c.danger, 0.2),
    primary: c.gold,
    success: c.emerald,
    warning: c.amber,
    text: c.textPrimary,
    overlay: hexA(c.bg, 0.78),
    textStrong: c.textStrong ?? '#FFFFFF',
    inkOnDanger: '#FFFFFF',
    background: c.bg,
    accent: c.gold,
  };
}


const MADINAH: Core = {
  bg: '#0F1A16', surface: '#1A2A24', surfaceElevated: '#22342E', border: '#2A3D36', gold: '#D9C3A0', goldDim: '#A8916B',
  emerald: '#5FB58A', cyan: '#8FB8B0', amber: '#D9A55B', danger: '#C93C3C',
  textPrimary: '#F2EEE6', textSecondary: '#CFC8BA', textMuted: '#A39E92', inkOnGold: '#0F1A16',
};

export const THEMES: Record<ThemeId, { colors: ThemeColors; swatch: [string, string, string] }> = {
  // 11.7.0 Platinum (new default): Platinum graphite surfaces with the Hajj sand-gold accent.
  platinum: { colors: HAJJ_PLATINUM_DARK_THEME, swatch: ['#0C1411', '#19261F', '#2FBF71'] },
  madinah: { colors: complete(MADINAH), swatch: ['#0F1A16', '#22342E', '#D9C3A0'] },
  haram: {
    colors: complete({
      bg: '#121314', surface: '#202123', surfaceElevated: '#2A2C2F', border: '#34373A', gold: '#D8C08A', goldDim: '#A8946A',
      emerald: '#6FBF95', cyan: '#A6BFC4', amber: '#DDAA5E', danger: '#C93C3C',
      textPrimary: '#F4F2EE', textSecondary: '#CFCBC3', textMuted: '#A19D95', inkOnGold: '#121314',
    }),
    swatch: ['#121314', '#232527', '#D8C08A'],
  },
  sand: {
    colors: complete({
      bg: '#1A1510', surface: '#29221A', surfaceElevated: '#332A20', border: '#3D3226', gold: '#E3C58E', goldDim: '#B39867',
      emerald: '#7DBE8F', cyan: '#A9C2B4', amber: '#E0A55A', danger: '#C93C3C',
      textPrimary: '#F5EDE0', textSecondary: '#D8CCB8', textMuted: '#ABA08D', inkOnGold: '#1A1510',
    }),
    swatch: ['#1A1510', '#2D251C', '#E3C58E'],
  },
  night: {
    colors: complete({
      bg: '#0E1420', surface: '#192232', surfaceElevated: '#222C3D', border: '#2A3547', gold: '#C9B98F', goldDim: '#9C8E6A',
      emerald: '#6CC29A', cyan: '#9BB8D3', amber: '#E0AE62', danger: '#C93C3C',
      textPrimary: '#EEF1F5', textSecondary: '#C4CAD4', textMuted: '#9AA3B2', inkOnGold: '#0E1420',
    }),
    swatch: ['#0E1420', '#1C2636', '#C9B98F'],
  },
  kaaba: {
    colors: complete({
      bg: '#0A0A0B', surface: '#161616', surfaceElevated: '#202021', border: '#3A3A3C', gold: '#E6C66A', goldDim: '#B89A48',
      emerald: '#64C196', cyan: '#A7BCC2', amber: '#E2B55F', danger: '#C93C3C',
      textPrimary: '#F6F3EC', textSecondary: '#D2CCBE', textMuted: '#A6A096', inkOnGold: '#0A0A0B',
    }),
    swatch: ['#0A0A0B', '#202021', '#E6C66A'],
  },
  rose: {
    colors: complete({
      bg: '#1A1014', surface: '#281A20', surfaceElevated: '#32222A', border: '#3E2C34', gold: '#E7B7C0', goldDim: '#B98791',
      emerald: '#7CC2A0', cyan: '#C3A9B4', amber: '#E2A05F', danger: '#C93C3C',
      textPrimary: '#F6ECEF', textSecondary: '#D9C8CE', textMuted: '#AC9BA1', inkOnGold: '#1A1014',
    }),
    swatch: ['#1A1014', '#32222A', '#E7B7C0'],
  },
  ottoman: {
    colors: complete({
      bg: '#07191C', surface: '#0F282C', surfaceElevated: '#163338', border: '#204249', gold: '#D9C58F', goldDim: '#A8946A',
      emerald: '#5CC9B8', cyan: '#86CBD3', amber: '#DDAE64', danger: '#C93C3C',
      textPrimary: '#EAF4F4', textSecondary: '#C3D3D4', textMuted: '#95A7A9', inkOnGold: '#07191C',
    }),
    swatch: ['#07191C', '#163338', '#5CC9B8'],
  },
  mihrab: {
    colors: complete({
      bg: '#0C1718', surface: '#17282A', surfaceElevated: '#203335', border: '#2A4042', gold: '#D7C193', goldDim: '#A79468',
      emerald: '#67C0A2', cyan: '#9DC0BE', amber: '#DCAB61', danger: '#C93C3C',
      textPrimary: '#ECF2F1', textSecondary: '#CAD3D1', textMuted: '#9BA6A4', inkOnGold: '#0C1718',
    }),
    swatch: ['#0C1718', '#203335', '#D7C193'],
  },
  pearl: {
    colors: complete({
      bg: '#101215', surface: '#1D2126', surfaceElevated: '#272C33', border: '#343B44', gold: '#CFC3A6', goldDim: '#A0957C',
      emerald: '#6FBF9C', cyan: '#A7B6C4', amber: '#DBAE68', danger: '#C93C3C',
      textPrimary: '#EEF0F3', textSecondary: '#C9CED6', textMuted: '#9AA1AC', inkOnGold: '#101215',
    }),
    swatch: ['#101215', '#272C33', '#CFC3A6'],
  },
  olive: {
    colors: complete({
      bg: '#13160C', surface: '#202417', surfaceElevated: '#2C3220', border: '#363D28', gold: '#DCC784', goldDim: '#AC9960',
      emerald: '#86BE72', cyan: '#B2C09A', amber: '#DBB05C', danger: '#C93C3C',
      textPrimary: '#F1F2E6', textSecondary: '#D3D4C0', textMuted: '#A5A792', inkOnGold: '#13160C',
    }),
    swatch: ['#13160C', '#202417', '#DCC784'],
  },
  contrast: {
    colors: complete({
      bg: '#000000', surface: '#0D0D0D', surfaceElevated: '#1A1A1A', border: '#5C5C5C', gold: '#FFD84D', goldDim: '#E0B800',
      emerald: '#4CE08A', cyan: '#7FDBFF', amber: '#FFB547', danger: '#C62828',
      textPrimary: '#FFFFFF', textSecondary: '#F0F0F0', textMuted: '#CFCFCF', inkOnGold: '#000000',
    }),
    swatch: ['#000000', '#1A1A1A', '#FFD84D'],
  },
  // 11.7.0 Platinum Daylight (Hajj teal accent).
  daylight: { colors: HAJJ_PLATINUM_DAYLIGHT_THEME, swatch: ['#F4F7F5', '#FFFFFF', '#0F6B3A'] },
};

export function resolveThemeId(v: unknown): ThemeId {
  return typeof v === 'string' && (THEME_IDS as string[]).includes(v) ? (v as ThemeId) : DEFAULT_THEME_ID;
}

/** Mutates the shared dark palette in place (call once, before any StyleSheet is created). */
export function applyThemeColors(id: ThemeId): void {
  Object.assign(DarkColors, THEMES[id].colors);
  // Platinum: a 1px hairline on every card (Platinum dark included) is part of the look.
  ShapeTokens.cardBorder = id === 'contrast' || id === 'platinum' || isLightTheme(id) ? 1 : 0;
  applyPlatinumExtras(id, THEMES[id].colors, isLightTheme(id));
}
