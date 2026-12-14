/**
 * Platinum design tokens (1.1.3 redesign). Adapted from the Gemini design spec (docs/design/gemini_platinum_2026-11-26.md),
 * but merged into the existing theme system instead of replacing it:
 *  - ThemeColors (tokens.ts) keeps every legacy slot; in the Hajj app "platinum" (new default) and "daylight" carry the
 *    Platinum palettes with the Hajj accents (see HAJJ_PLATINUM_*).
 *  - The extra Platinum slots (presence rings, chat bubbles, radar, glass, ad frame) live in `PlatinumExtras`, which is
 *    mutated once at startup by applyThemeColors, exactly like DarkColors, so StyleSheets created afterwards see them.
 *  - Contrast: every text/accent pair here is checked in __tests__/platinumTheme.test.ts (>= 4.5:1). Where the Gemini
 *    values failed AA (danger #EF4444 under white text = 3.8:1, tertiary text #687789 on cards = 3.4:1) they were darkened.
 */
import { hexA } from './color';
import { pickReadable } from './contrast';
import type { ThemeColors } from './tokens';

export interface PlatinumExtrasShape {
  bgElevated: string;
  surfaceGlass: string;
  surfaceInput: string;
  surfacePressed: string;
  borderSubtle: string;
  borderStrong: string;
  /** 1px top-light edge that makes cards read as machined metal. */
  borderSpecular: string;
  platinum: string;
  platinumSoft: string;
  primarySoft: string;
  successSoft: string;
  warningSoft: string;
  /** Readable red for text/icons on dark surfaces (danger itself is tuned for white-on-red buttons). */
  dangerText: string;
  dangerPressed: string;
  presenceDirect: string;
  presenceHop: string;
  presenceLinked: string;
  presenceOffline: string;
  bubbleOutBg: string;
  bubbleOutBorder: string;
  bubbleOutText: string;
  bubbleInBg: string;
  bubbleInBorder: string;
  bubbleInText: string;
  radarBgCenter: string;
  radarBgEdge: string;
  radarRing: string;
  radarGrid: string;
  radarSweep: string;
  radarRim: string;
  scrim: string;
  adFrameBg: string;
  adFrameBorder: string;
  /** t615u design boards: dark-green app bar, its text, and the chat wallpaper behind bubbles. */
  appBar: string;
  appBarText: string;
  wallpaper: string;
  /** Soft shadow colour for cards / floating bars. */
  shadow: string;
  isLight: boolean;
}

export const PLATINUM_DARK_THEME: ThemeColors = {
  bg: '#0C1411',
  surface: '#121C18',
  surfaceElevated: '#19261F',
  border: '#25362D',
  gold: '#2FBF71',
  goldDim: '#10B981',
  emerald: '#10B981',
  emeraldSoft: 'rgba(16, 185, 129, 0.15)',
  cyan: '#7DD3FC',
  amber: '#F59E0B',
  danger: '#DC2626',
  dangerSoft: 'rgba(239, 68, 68, 0.16)',
  textPrimary: '#EEF4F0',
  textStrong: '#FFFFFF',
  textSecondary: '#A5B8AD',
  textMuted: '#8CA195',
  elderlyBg: '#000000',
  elderlyCard: '#111827',
  elderlyYellow: '#FACC15',
  primary: '#2FBF71',
  success: '#10B981',
  warning: '#F59E0B',
  text: '#EEF4F0',
  overlay: 'rgba(4, 7, 11, 0.78)',
  inkOnGold: '#04140C',
  inkOnDanger: '#FFFFFF',
  background: '#0C1411',
  accent: '#2FBF71',
};

export const PLATINUM_DAYLIGHT_THEME: ThemeColors = {
  bg: '#FAF8F2',
  surface: '#FFFFFF',
  surfaceElevated: '#F0EEE5',
  border: '#D3DED8',
  gold: '#0F6B3A',
  goldDim: '#0B5D3B',
  emerald: '#0F6B3A',
  emeraldSoft: 'rgba(4, 120, 87, 0.12)',
  cyan: '#0A6B8C',
  amber: '#9A5A04',
  danger: '#C81E1E',
  dangerSoft: 'rgba(200, 30, 30, 0.11)',
  textPrimary: '#0F172A',
  textStrong: '#0F172A',
  textSecondary: '#3F5148',
  textMuted: '#566860',
  elderlyBg: '#FFFFFF',
  elderlyCard: '#F1F5F9',
  elderlyYellow: '#854D0E',
  primary: '#0F6B3A',
  success: '#0F6B3A',
  warning: '#9A5A04',
  text: '#0F172A',
  overlay: 'rgba(15, 23, 42, 0.55)',
  inkOnGold: '#FFFFFF',
  inkOnDanger: '#FFFFFF',
  background: '#FAF8F2',
  accent: '#0F6B3A',
};

const DARK_EXTRAS: PlatinumExtrasShape = {
  bgElevated: '#0A100E',
  surfaceGlass: 'rgba(18, 24, 32, 0.92)',
  surfaceInput: '#0F1713',
  surfacePressed: '#1F2937',
  borderSubtle: 'rgba(226, 232, 240, 0.06)',
  borderStrong: 'rgba(226, 232, 240, 0.20)',
  borderSpecular: 'rgba(248, 250, 252, 0.14)',
  platinum: '#D8E0EA',
  platinumSoft: 'rgba(216, 224, 234, 0.12)',
  primarySoft: 'rgba(52, 211, 153, 0.14)',
  successSoft: 'rgba(16, 185, 129, 0.15)',
  warningSoft: 'rgba(245, 158, 11, 0.15)',
  dangerText: '#F87171',
  dangerPressed: '#B91C1C',
  presenceDirect: '#10B981',
  presenceHop: '#38BDF8',
  presenceLinked: '#A78BFA',
  presenceOffline: '#64748B',
  bubbleOutBg: '#0F4D33',
  bubbleOutBorder: 'rgba(52, 211, 153, 0.30)',
  bubbleOutText: '#F0FFF6',
  bubbleInBg: '#17221D',
  bubbleInBorder: 'rgba(226, 232, 240, 0.10)',
  bubbleInText: '#F3F6FA',
  radarBgCenter: '#102230',
  radarBgEdge: '#080E14',
  radarRing: 'rgba(148, 163, 184, 0.28)',
  radarGrid: 'rgba(148, 163, 184, 0.13)',
  radarSweep: 'rgba(56, 189, 248, 0.28)',
  radarRim: '#334155',
  scrim: 'rgba(4, 7, 11, 0.72)',
  adFrameBg: '#0E1319',
  adFrameBorder: 'rgba(226, 232, 240, 0.08)',
  appBar: '#083A24',
  appBarText: '#FFFFFF',
  wallpaper: '#0B1210',
  shadow: '#000000',
  isLight: false,
};

const DAYLIGHT_EXTRAS: PlatinumExtrasShape = {
  bgElevated: '#ECEFF4',
  surfaceGlass: 'rgba(255, 255, 255, 0.94)',
  surfaceInput: '#F1F4EE',
  surfacePressed: '#E1E8F0',
  borderSubtle: 'rgba(15, 23, 42, 0.06)',
  borderStrong: 'rgba(15, 23, 42, 0.22)',
  borderSpecular: 'rgba(255, 255, 255, 0.95)',
  platinum: '#334155',
  platinumSoft: 'rgba(51, 65, 85, 0.09)',
  primarySoft: 'rgba(21, 122, 67, 0.10)',
  successSoft: 'rgba(4, 120, 87, 0.12)',
  warningSoft: 'rgba(154, 90, 4, 0.12)',
  dangerText: '#B91C1C',
  dangerPressed: '#991B1B',
  presenceDirect: '#157A43',
  presenceHop: '#0A6B8C',
  presenceLinked: '#6D28D9',
  presenceOffline: '#94A3B8',
  bubbleOutBg: '#D8F4DC',
  bubbleOutBorder: 'rgba(21, 122, 67, 0.25)',
  bubbleOutText: '#0F172A',
  bubbleInBg: '#FFFFFF',
  bubbleInBorder: 'rgba(15, 23, 42, 0.10)',
  bubbleInText: '#0F172A',
  radarBgCenter: '#E3EFF7',
  radarBgEdge: '#F8FAFC',
  radarRing: 'rgba(15, 23, 42, 0.16)',
  radarGrid: 'rgba(15, 23, 42, 0.08)',
  radarSweep: 'rgba(3, 105, 161, 0.20)',
  radarRim: '#B6C4D3',
  scrim: 'rgba(15, 23, 42, 0.45)',
  adFrameBg: '#EEF2F6',
  adFrameBorder: 'rgba(15, 23, 42, 0.08)',
  appBar: '#0A4D2E',
  appBarText: '#FFFFFF',
  wallpaper: '#F5F1E8',
  shadow: '#0F172A',
  isLight: true,
};

/**
 * Hajj & Umrah 11.9.0 (t615u design boards): darker Hajj green on the light/dark green boards (the old sand-gold / teal accents are retired).
 * Earlier note (11.7.0): the Platinum surfaces carrying the app's own accents, so the redesign keeps the Hajj identity.
 *  - 'platinum' (new default dark): Platinum graphite surfaces + the Hajj sand-gold accent (#D9C3A0, from Madinah).
 *  - 'daylight': Platinum Daylight surfaces + the Hajj teal accent (#0D6B63, from the 11.6.0 Daylight theme).
 */
export const HAJJ_PLATINUM_DARK_THEME: ThemeColors = {
  ...PLATINUM_DARK_THEME,
};

export const HAJJ_PLATINUM_DAYLIGHT_THEME: ThemeColors = {
  ...PLATINUM_DAYLIGHT_THEME,
  cyan: '#0B6074',
};

const HAJJ_DARK_EXTRAS: PlatinumExtrasShape = {
  ...DARK_EXTRAS,
};

const HAJJ_DAYLIGHT_EXTRAS: PlatinumExtrasShape = {
  ...DAYLIGHT_EXTRAS,
};

/** Extras for the other (legacy) palettes: derived from their own colours so they stay coherent. */
export function deriveExtras(c: ThemeColors, light: boolean): PlatinumExtrasShape {
  const base = light ? DAYLIGHT_EXTRAS : DARK_EXTRAS;
  return {
    ...base,
    bgElevated: c.surface,
    appBar: c.surfaceElevated,
    appBarText: c.textStrong,
    wallpaper: c.bg,
    surfaceGlass: hexA(c.surface, 0.92),
    surfaceInput: c.bg,
    surfacePressed: c.surfaceElevated,
    platinum: c.textSecondary,
    primarySoft: hexA(c.gold, 0.14),
    successSoft: hexA(c.emerald, 0.15),
    warningSoft: hexA(c.amber, 0.15),
    dangerText: pickReadable([light ? c.danger : '#FFB4AB', c.textPrimary], c.surface),
    presenceDirect: c.emerald,
    presenceHop: c.gold,
    presenceLinked: c.cyan,
    bubbleOutBg: hexA(c.gold, light ? 0.16 : 0.22),
    bubbleOutBorder: hexA(c.gold, 0.35),
    bubbleOutText: c.textStrong,
    bubbleInBg: c.surfaceElevated,
    bubbleInText: c.textPrimary,
    radarBgCenter: c.surfaceElevated,
    radarBgEdge: c.bg,
    radarSweep: hexA(c.gold, 0.26),
    radarRim: c.border,
    adFrameBg: c.surface,
  };
}

export const SPACE = { xxs: 4, xs: 8, sm: 12, md: 16, lg: 20, xl: 24, xxl: 32, xxxl: 40 } as const;
/** Concentric radii: inner = outer - padding (22 card, 12 inner chip/button with 10 inset). */
export const RADIUS = { xs: 8, sm: 12, md: 16, lg: 20, xl: 24, pill: 999 } as const;
export const TOUCH_TARGET = { min: 48, elderly: 60, sos: 68 } as const;

/** Mutable, filled by applyThemeColors before any StyleSheet is created (same contract as DarkColors). */
export const PlatinumExtras: PlatinumExtrasShape = { ...DARK_EXTRAS };

export function applyPlatinumExtras(id: string, c: ThemeColors, light: boolean): void {
  const next =
    id === 'platinum' ? HAJJ_DARK_EXTRAS : id === 'daylight' ? HAJJ_DAYLIGHT_EXTRAS : deriveExtras(c, light);
  Object.assign(PlatinumExtras, next);
}

export const PLATINUM_EXTRAS_DARK = DARK_EXTRAS;
export const PLATINUM_EXTRAS_DAYLIGHT = DAYLIGHT_EXTRAS;
export const HAJJ_PLATINUM_EXTRAS_DARK = HAJJ_DARK_EXTRAS;
export const HAJJ_PLATINUM_EXTRAS_DAYLIGHT = HAJJ_DAYLIGHT_EXTRAS;
