import {
  DarkColors,
  ElevationTokens,
  ELDERLY_MIN_TAP_DP,
  HIT_SLOP_48,
  LightColors,
  MIN_TAP_DP,
  RadiusTokens,
  ShapeTokens,
  SpacingTokens,
  SpaceScale,
  TypographyTokens,
  type ThemeColors,
} from './tokens';

export type ThemeMode = 'dark' | 'light';

export function buildTheme(mode: ThemeMode = 'dark') {
  const colors: ThemeColors = mode === 'light' ? LightColors : DarkColors;
  return {
    mode,
    colors,
    radius: RadiusTokens,
    shape: ShapeTokens,
    spacing: SpacingTokens,
    space: SpaceScale,
    typography: TypographyTokens,
    elevation: ElevationTokens,
    minTap: MIN_TAP_DP,
    elderlyMinTap: ELDERLY_MIN_TAP_DP,
    hitSlop: HIT_SLOP_48,
  } as const;
}

export const PlatinumTheme = buildTheme('dark');
export const LightPlatinumTheme = buildTheme('light');
export type AppTheme = ReturnType<typeof buildTheme>;
