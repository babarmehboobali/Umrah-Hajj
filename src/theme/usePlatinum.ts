import { useAppStore } from '@/store/useAppStore';
import { uiIsRTL } from '@/i18n/rtlSync';
import { PlatinumTheme } from './platinumTheme';
import { PlatinumExtras, RADIUS, SPACE, TOUCH_TARGET } from './platinumTokens';
import { FONT_FAMILIES } from './fonts';

/** Static Platinum text styles (family set explicitly; the global Text patch swaps in IBM Plex Sans Arabic for RTL scripts). */
export const PType = {
  display: { fontFamily: FONT_FAMILIES.sansBold, fontSize: 30, lineHeight: 38, letterSpacing: -0.6 },
  h1: { fontFamily: FONT_FAMILIES.sansBold, fontSize: 24, lineHeight: 32, letterSpacing: -0.4 },
  h2: { fontFamily: FONT_FAMILIES.sansSemiBold, fontSize: 18, lineHeight: 25, letterSpacing: -0.2 },
  title: { fontFamily: FONT_FAMILIES.sansSemiBold, fontSize: 16, lineHeight: 23, letterSpacing: -0.1 },
  body: { fontFamily: FONT_FAMILIES.sansRegular, fontSize: 16, lineHeight: 24, letterSpacing: 0 },
  bodyMedium: { fontFamily: FONT_FAMILIES.sansMedium, fontSize: 16, lineHeight: 24, letterSpacing: 0 },
  caption: { fontFamily: FONT_FAMILIES.sansRegular, fontSize: 13, lineHeight: 20, letterSpacing: 0.1 },
  label: { fontFamily: FONT_FAMILIES.sansSemiBold, fontSize: 13, lineHeight: 18, letterSpacing: 0 },
  micro: { fontFamily: FONT_FAMILIES.sansMedium, fontSize: 12, lineHeight: 17, letterSpacing: 0 },
  mono: { fontFamily: FONT_FAMILIES.mono, fontSize: 12, lineHeight: 17, letterSpacing: 0 },
  monoLarge: { fontFamily: FONT_FAMILIES.mono, fontSize: 18, lineHeight: 24, letterSpacing: 0 },
} as const;

/**
 * QA 2026-12-01: the same type scale WITHOUT an explicit family, for screens that must match the rest of the app
 * (AdvisorCard, Files and the Platinum list/empty-state rows they use). Every other screen styles <Text> with only
 * fontSize/fontWeight, so it renders in whatever family the global Text rule resolves (the system Roboto in the QA
 * build); PType's explicit Plus Jakarta Sans made these two screens look different. resolveFontStyle still maps the
 * weight to the bundled family when the Text patch is active, so both paths stay identical.
 */
export const AppType = {
  display: { fontSize: 30, lineHeight: 38, fontWeight: '700' },
  h1: { fontSize: 24, lineHeight: 32, fontWeight: '700' },
  h2: { fontSize: 18, lineHeight: 25, fontWeight: '600' },
  title: { fontSize: 16, lineHeight: 23, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400' },
  bodyMedium: { fontSize: 16, lineHeight: 24, fontWeight: '500' },
  caption: { fontSize: 13, lineHeight: 20, fontWeight: '400' },
  label: { fontSize: 12, lineHeight: 17, fontWeight: '600', letterSpacing: 0.2 },
  micro: { fontSize: 11, lineHeight: 15, fontWeight: '500' },
} as const;

/** Colours, direction and sizing for the Platinum components. The layout is forced LTR at the root, so RTL is mirrored in JS (`rtl`). */
export function usePlatinum() {
  const language = useAppStore((s) => s.language);
  const elderly = useAppStore((s) => s.elderlyMode);
  const rtl = uiIsRTL(language);
  return {
    c: PlatinumTheme.colors,
    x: PlatinumExtras,
    rtl,
    elderly: !!elderly,
    minTap: elderly ? TOUCH_TARGET.elderly : TOUCH_TARGET.min,
    row: (rtl ? 'row-reverse' : 'row') as 'row' | 'row-reverse',
    align: (rtl ? 'right' : 'left') as 'left' | 'right',
    space: SPACE,
    radius: RADIUS,
  };
}

/** Soft card / floating shadows tuned per theme (dark: deeper, light: airy). */
export function platinumShadow(kind: 'card' | 'floating') {
  const light = PlatinumExtras.isLight;
  const base = kind === 'card'
    ? { y: light ? 4 : 6, o: light ? 0.06 : 0.28, r: light ? 12 : 14, e: light ? 2 : 4 }
    : { y: light ? 10 : 12, o: light ? 0.12 : 0.44, r: light ? 20 : 24, e: light ? 6 : 10 };
  return {
    shadowColor: PlatinumExtras.shadow,
    shadowOffset: { width: 0, height: base.y },
    shadowOpacity: base.o,
    shadowRadius: base.r,
    elevation: base.e,
  };
}
