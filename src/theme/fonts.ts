/**
 * Platinum typography: Plus Jakarta Sans (Latin UI), IBM Plex Sans Arabic (Arabic / Urdu / Persian / Pashto / Sindhi),
 * JetBrains Mono (telemetry: distances, hop counts, emergency numbers, countdowns). All TTFs are bundled in
 * assets/fonts (SIL OFL 1.1, see OPEN_SOURCE_NOTICES.md) so nothing is downloaded and the app stays fully offline.
 */
export const FONT_FILES = {
  PlusJakartaSans_400Regular: require('../../assets/fonts/PlusJakartaSans_400Regular.ttf'),
  PlusJakartaSans_500Medium: require('../../assets/fonts/PlusJakartaSans_500Medium.ttf'),
  PlusJakartaSans_600SemiBold: require('../../assets/fonts/PlusJakartaSans_600SemiBold.ttf'),
  PlusJakartaSans_700Bold: require('../../assets/fonts/PlusJakartaSans_700Bold.ttf'),
  IBMPlexSansArabic_400Regular: require('../../assets/fonts/IBMPlexSansArabic_400Regular.ttf'),
  IBMPlexSansArabic_500Medium: require('../../assets/fonts/IBMPlexSansArabic_500Medium.ttf'),
  IBMPlexSansArabic_600SemiBold: require('../../assets/fonts/IBMPlexSansArabic_600SemiBold.ttf'),
  IBMPlexSansArabic_700Bold: require('../../assets/fonts/IBMPlexSansArabic_700Bold.ttf'),
  JetBrainsMono_500Medium: require('../../assets/fonts/JetBrainsMono_500Medium.ttf'),
} as const;

export const FONT_FAMILIES = {
  sansRegular: 'PlusJakartaSans_400Regular',
  sansMedium: 'PlusJakartaSans_500Medium',
  sansSemiBold: 'PlusJakartaSans_600SemiBold',
  sansBold: 'PlusJakartaSans_700Bold',
  arabicRegular: 'IBMPlexSansArabic_400Regular',
  arabicMedium: 'IBMPlexSansArabic_500Medium',
  arabicSemiBold: 'IBMPlexSansArabic_600SemiBold',
  arabicBold: 'IBMPlexSansArabic_700Bold',
  mono: 'JetBrainsMono_500Medium',
} as const;

export type FontWeightKey = 'regular' | 'medium' | 'semibold' | 'bold';

/** Map a CSS-style fontWeight to the bundled static weight. */
export function weightKey(fontWeight: unknown): FontWeightKey {
  if (fontWeight === undefined || fontWeight === null || fontWeight === 'normal') return 'regular';
  if (fontWeight === 'bold') return 'bold';
  const n = typeof fontWeight === 'number' ? fontWeight : parseInt(String(fontWeight), 10);
  if (!Number.isFinite(n)) return 'regular';
  if (n >= 700) return 'bold';
  if (n >= 600) return 'semibold';
  if (n >= 500) return 'medium';
  return 'regular';
}

export function familyFor(weight: FontWeightKey, rtlScript: boolean): string {
  const f = FONT_FAMILIES;
  if (rtlScript) return { regular: f.arabicRegular, medium: f.arabicMedium, semibold: f.arabicSemiBold, bold: f.arabicBold }[weight];
  return { regular: f.sansRegular, medium: f.sansMedium, semibold: f.sansSemiBold, bold: f.sansBold }[weight];
}

export interface FontTextStyle {
  fontFamily?: string;
  fontWeight?: string | number;
  letterSpacing?: number;
  [k: string]: unknown;
}

/**
 * Pure rule used by the global Text patch (src/theme/fontPatch.ts): a Text style with no explicit family gets the
 * Platinum family for its weight (fontWeight is then dropped so Android does not fake-bold a bold file); a style with a
 * family we know is only re-weighted for RTL scripts; any other explicit family (monospace, emoji, brand) is untouched.
 * Cursive scripts never get letter spacing (it breaks joining).
 */
export function resolveFontStyle(style: FontTextStyle | undefined, rtlScript: boolean): FontTextStyle | undefined {
  const s = style ?? {};
  const fam = s.fontFamily;
  const known = typeof fam === 'string' && Object.values(FONT_FAMILIES).includes(fam as never);
  if (fam && !known) return style;
  if (known && !rtlScript) return style;
  const key = known ? keyFromFamily(fam as string) : weightKey(s.fontWeight);
  const out: FontTextStyle = { ...s, fontFamily: familyFor(key, rtlScript) };
  delete out.fontWeight;
  if (rtlScript && out.letterSpacing) out.letterSpacing = 0;
  return out;
}

function keyFromFamily(fam: string): FontWeightKey {
  if (fam.includes('Bold')) return 'bold';
  if (fam.includes('SemiBold')) return 'semibold';
  if (fam.includes('Medium')) return 'medium';
  return 'regular';
}
