import { Platform, type TextStyle, type ViewStyle } from 'react-native';

export const MIN_TAP_DP = 48;
export const ELDERLY_MIN_TAP_DP = 58;

export const HIT_SLOP_48 = {
  top: 8,
  bottom: 8,
  left: 8,
  right: 8,
} as const;

export interface ThemeColors {
  bg: string;
  surface: string;
  surfaceElevated: string;
  border: string;
  gold: string;
  goldDim: string;
  emerald: string;
  emeraldSoft: string;
  cyan: string;
  amber: string;
  danger: string;
  dangerSoft: string;
  textPrimary: string;
  /** Text that was hard-coded white on theme surfaces: white on dark themes, near-black on Daylight. */
  textStrong: string;
  textSecondary: string;
  textMuted: string;
  elderlyBg: string;
  elderlyCard: string;
  elderlyYellow: string;
  primary: string;
  success: string;
  warning: string;
  text: string;
  overlay: string;
  inkOnGold: string;
  inkOnDanger: string;
  /** alias of bg (Gemini screens) */
  background: string;
  /** alias of gold (Gemini screens) */
  accent: string;
}

export const DarkColors: ThemeColors = {
  bg: '#0F1A16',
  surface: '#1A2A24',
  surfaceElevated: '#22342E',
  border: '#2A3D36',
  gold: '#D9C3A0',
  goldDim: '#A8916B',
  emerald: '#5FB58A',
  emeraldSoft: 'rgba(95, 181, 138, 0.16)',
  cyan: '#8FB8B0',
  amber: '#D9A55B',
  danger: '#C93C3C',
  dangerSoft: 'rgba(201, 60, 60, 0.2)',
  textPrimary: '#F2EEE6',
  textStrong: '#FFFFFF',
  textSecondary: '#CFC8BA',
  textMuted: '#A39E92',
  elderlyBg: '#000000',
  elderlyCard: '#111827',
  elderlyYellow: '#FACC15',
  primary: '#D9C3A0',
  success: '#5FB58A',
  warning: '#D9A55B',
  text: '#F2EEE6',
  overlay: 'rgba(15, 26, 22, 0.78)',
  inkOnGold: '#0F1A16',
  inkOnDanger: '#FFFFFF',
  background: '#0F1A16',
  accent: '#D9C3A0',
};

export const LightColors: ThemeColors = {
  bg: '#F4F7F8',
  surface: '#FFFFFF',
  surfaceElevated: '#EAF1F4',
  border: '#C6D6DD',
  gold: '#9A6B12',
  goldDim: '#7C540B',
  emerald: '#0B7A56',
  emeraldSoft: 'rgba(11, 122, 86, 0.14)',
  cyan: '#0E6E82',
  amber: '#A15C07',
  danger: '#B91C1C',
  dangerSoft: 'rgba(185, 28, 28, 0.14)',
  textPrimary: '#0B1920',
  textStrong: '#0B1920',
  textSecondary: '#334E5C',
  textMuted: '#526D7A',
  elderlyBg: '#FFFFFF',
  elderlyCard: '#F1F5F9',
  elderlyYellow: '#854D0E',
  primary: '#9A6B12',
  success: '#0B7A56',
  warning: '#A15C07',
  text: '#0B1920',
  overlay: 'rgba(11, 25, 32, 0.55)',
  inkOnGold: '#FFFFFF',
  inkOnDanger: '#FFFFFF',
  background: '#F4F7F8',
  accent: '#9A6B12',
};

export const SpaceScale = {
  4: 4,
  8: 8,
  12: 12,
  16: 16,
  24: 24,
  32: 32,
} as const;

export const SpacingTokens = {
  xs: SpaceScale[4],
  sm: SpaceScale[8],
  md: SpaceScale[16],
  lg: SpaceScale[24],
  xl: SpaceScale[32],
} as const;

/**
 * v11.3.0 design pass: surface shape. Cards are separated by tone and spacing, not outlines;
 * the high-contrast (elderly) theme turns outlines back on. Mutated once at startup by applyThemeColors.
 */
export const ShapeTokens: { cardBorder: number } = { cardBorder: 0 };

export const RadiusTokens = {
  sm: 10,
  md: 14,
  lg: 20,
  full: 999,
} as const;

export const TypographyTokens: Record<
  'caption' | 'body' | 'bodyLarge' | 'title' | 'display' | 'arabicDisplay',
  TextStyle
> = {
  // v11.3.0 type scale (1.2 ratio): 13 / 16 / 18 / 22 / 28, sentence case, weights 400–700.
  caption: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
  body: {
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '400',
  },
  bodyLarge: {
    fontSize: 18,
    lineHeight: 26,
    fontWeight: '500',
  },
  title: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '600',
    letterSpacing: -0.3,
  },
  display: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700',
    letterSpacing: -0.6,
  },
  arabicDisplay: {
    fontSize: 26,
    lineHeight: 40,
    fontWeight: '700',
    // v11.4.1 (user t257u): bundled OFL Arabic display face (Amiri). Falls back to the system Arabic font
    // if the bundled family is unavailable. Licence in OPEN_SOURCE_NOTICES.md / assets/fonts/OFL.txt.
    fontFamily: Platform.select({ ios: 'Amiri', android: 'Amiri', default: 'Amiri' }),
  },
};

export interface ElevationSpec {
  card: ViewStyle;
  floating: ViewStyle;
}

export const ElevationTokens: ElevationSpec = {
  card: Platform.select({
    ios: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.22,
      shadowRadius: 6,
    },
    android: {
      elevation: 2,
    },
    default: {},
  }) ?? {},
  floating: Platform.select({
    ios: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.32,
      shadowRadius: 12,
    },
    android: {
      elevation: 6,
    },
    default: {},
  }) ?? {},
};
