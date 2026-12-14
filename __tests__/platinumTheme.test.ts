/** 1.1.3 Platinum design system: contrast, fonts, icon map, linked-network colour consistency. */
import * as fs from 'fs';
import * as path from 'path';
import {
  HAJJ_PLATINUM_DARK_THEME,
  HAJJ_PLATINUM_DAYLIGHT_THEME,
  HAJJ_PLATINUM_EXTRAS_DARK,
  HAJJ_PLATINUM_EXTRAS_DAYLIGHT,
  PLATINUM_DARK_THEME,
  PLATINUM_DAYLIGHT_THEME,
  PLATINUM_EXTRAS_DARK,
  PLATINUM_EXTRAS_DAYLIGHT,
  TOUCH_TARGET,
} from '../src/theme/platinumTokens';
import { contrastRatio } from '../src/theme/contrast';
import { FONT_FAMILIES, familyFor, resolveFontStyle, weightKey } from '../src/theme/fonts';
import { IONICON_TO_LUCIDE } from '../src/theme/ioniconMap';
import { DEFAULT_THEME_ID, THEMES } from '../src/theme/themes';

const SETS = [
  ['dark', PLATINUM_DARK_THEME, PLATINUM_EXTRAS_DARK],
  ['daylight', PLATINUM_DAYLIGHT_THEME, PLATINUM_EXTRAS_DAYLIGHT],
  // Hajj & Umrah 11.7.0: Platinum surfaces with the Hajj sand-gold / teal accents.
  ['hajj platinum', HAJJ_PLATINUM_DARK_THEME, HAJJ_PLATINUM_EXTRAS_DARK],
  ['hajj daylight', HAJJ_PLATINUM_DAYLIGHT_THEME, HAJJ_PLATINUM_EXTRAS_DAYLIGHT],
] as const;

describe('Platinum palettes', () => {
  it.each(SETS)('%s: text and accents are >= 4.5:1 on every surface', (_n, c) => {
    for (const bg of [c.bg, c.surface, c.surfaceElevated]) {
      for (const fg of [c.textPrimary, c.textSecondary, c.textMuted, c.gold, c.emerald, c.cyan, c.amber]) {
        expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrastRatio(c.inkOnGold, c.gold)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.inkOnDanger, c.danger)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(SETS)('%s: danger text, linked colour and own/other bubbles stay readable', (_n, c, x) => {
    expect(contrastRatio(x.dangerText, c.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(x.presenceLinked, c.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(x.bubbleInText, x.bubbleInBg)).toBeGreaterThanOrEqual(7);
    // The out bubble is a solid accent-dark (dark) / accent (daylight) fill.
    expect(contrastRatio(x.bubbleOutText, x.bubbleOutBg)).toBeGreaterThanOrEqual(4.5);
  });
  it('platinum (new default) and daylight carry the Hajj Platinum palettes', () => {
    expect(THEMES.platinum.colors).toBe(HAJJ_PLATINUM_DARK_THEME);
    expect(THEMES.daylight.colors).toBe(HAJJ_PLATINUM_DAYLIGHT_THEME);
    expect(DEFAULT_THEME_ID).toBe('platinum');
  });
  it('uses the Hajj green accents (t615u design boards)', () => {
    expect(HAJJ_PLATINUM_DARK_THEME.gold).toBe('#2FBF71');
    expect(HAJJ_PLATINUM_DAYLIGHT_THEME.gold).toBe('#0F6B3A');
    expect(HAJJ_PLATINUM_DARK_THEME.bg).toBe(PLATINUM_DARK_THEME.bg);
  });
  it('keeps every legacy ThemeColors slot', () => {
    for (const k of ['gold', 'goldDim', 'emerald', 'cyan', 'amber', 'danger', 'textStrong', 'inkOnGold', 'elderlyBg', 'background', 'accent']) {
      expect((PLATINUM_DARK_THEME as unknown as Record<string, string>)[k]).toBeTruthy();
      expect((PLATINUM_DAYLIGHT_THEME as unknown as Record<string, string>)[k]).toBeTruthy();
    }
  });
  it('touch targets honour 48 / 56 dp', () => {
    expect(TOUCH_TARGET.min).toBeGreaterThanOrEqual(48);
    expect(TOUCH_TARGET.elderly).toBeGreaterThanOrEqual(56);
  });
});

describe('Platinum fonts', () => {
  it('maps CSS weights to bundled files', () => {
    expect(weightKey(undefined)).toBe('regular');
    expect(weightKey('500')).toBe('medium');
    expect(weightKey('600')).toBe('semibold');
    expect(weightKey('700')).toBe('bold');
    expect(weightKey('bold')).toBe('bold');
    expect(weightKey(900)).toBe('bold');
  });
  it('every family has a bundled TTF', () => {
    for (const fam of Object.values(FONT_FAMILIES)) {
      expect(fs.existsSync(path.join(__dirname, '..', 'assets', 'fonts', `${fam}.ttf`))).toBe(true);
    }
  });
  it('plain Text gets Jakarta by weight and drops fontWeight', () => {
    expect(resolveFontStyle({ fontSize: 15, fontWeight: '700' }, false)).toEqual({ fontSize: 15, fontFamily: FONT_FAMILIES.sansBold });
    expect(resolveFontStyle(undefined, false)).toEqual({ fontFamily: FONT_FAMILIES.sansRegular });
  });
  it('RTL scripts get IBM Plex Sans Arabic and no letter spacing', () => {
    const r = resolveFontStyle({ fontWeight: '600', letterSpacing: 0.4 }, true)!;
    expect(r.fontFamily).toBe(FONT_FAMILIES.arabicSemiBold);
    expect(r.letterSpacing).toBe(0);
    expect(resolveFontStyle({ fontFamily: FONT_FAMILIES.sansBold }, true)!.fontFamily).toBe(familyFor('bold', true));
  });
  it('leaves explicit foreign families (monospace, brand, emoji) untouched', () => {
    const st = { fontFamily: 'monospace', fontWeight: '700' };
    expect(resolveFontStyle(st, true)).toBe(st);
    const mono = { fontFamily: FONT_FAMILIES.mono };
    expect(resolveFontStyle(mono, false)).toBe(mono);
  });
});

describe('Lucide icon layer', () => {
  const glyphs = JSON.parse(
    fs.readFileSync(path.join(__dirname, '..', 'node_modules', '@expo', 'vector-icons', 'build', 'vendor', 'react-native-vector-icons', 'glyphmaps', 'Ionicons.json'), 'utf8'),
  ) as Record<string, number>;
  const iconSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'ui', 'Icon.tsx'), 'utf8');
  it('only maps real Ionicons names', () => {
    for (const k of Object.keys(IONICON_TO_LUCIDE)) expect(glyphs[k]).toBeDefined();
  });
  it('every mapped Lucide icon is imported (per-icon, no barrel) and exists on disk', () => {
    for (const file of new Set(Object.values(IONICON_TO_LUCIDE))) {
      expect(iconSrc).toContain(`lucide-react-native/icons/${file}'`);
      expect(fs.existsSync(path.join(__dirname, '..', 'node_modules', 'lucide-react-native', 'dist', 'esm', 'icons', `${file}.mjs`))).toBe(true);
    }
    expect(iconSrc).not.toMatch(/^import (?!type).*from 'lucide-react-native';/m);
  });
});
