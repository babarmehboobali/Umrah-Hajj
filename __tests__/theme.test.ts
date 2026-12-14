import { buildTheme, LightPlatinumTheme, PlatinumTheme } from '../src/theme/platinumTheme';
import { ELDERLY_MIN_TAP_DP, MIN_TAP_DP, SpaceScale } from '../src/theme/tokens';
import { AppIcons } from '../src/theme/icons';
import { MotionDuration, shouldAnimate } from '../src/theme/motion';
import { contrastRatio, meetsWcagAA, relativeLuminance } from '../src/theme/contrast';

describe('theme tokens, motion, icons, and contrast', () => {
  it('enforces minimum tap targets and elderly targets', () => {
    expect(MIN_TAP_DP).toBeGreaterThanOrEqual(48);
    expect(ELDERLY_MIN_TAP_DP).toBeGreaterThanOrEqual(56);
    expect(PlatinumTheme.minTap).toBe(MIN_TAP_DP);
    expect(PlatinumTheme.elderlyMinTap).toBe(ELDERLY_MIN_TAP_DP);
  });

  it('exposes required color keys and semantic aliases in dark and light themes', () => {
    const requiredKeys = [
      'bg',
      'surface',
      'surfaceElevated',
      'border',
      'gold',
      'goldDim',
      'emerald',
      'cyan',
      'amber',
      'danger',
      'textPrimary',
      'textSecondary',
      'textMuted',
      'primary',
      'success',
      'warning',
      'text',
      'overlay',
    ] as const;

    for (const key of requiredKeys) {
      expect(PlatinumTheme.colors[key]).toBeTruthy();
      expect(LightPlatinumTheme.colors[key]).toBeTruthy();
    }
    expect(PlatinumTheme.colors.bg).toBe('#0F1A16');
    expect(buildTheme('dark').mode).toBe('dark');
  });

  it('uses a clean 4-pt spacing scale and expected durations', () => {
    for (const val of Object.values(SpaceScale)) {
      expect(val % 4).toBe(0);
    }
    expect(MotionDuration.fast).toBe(150);
    expect(MotionDuration.normal).toBe(220);
    expect(MotionDuration.slow).toBe(320);
  });

  it('disables motion when reduce-motion is enabled', () => {
    expect(shouldAnimate(false)).toBe(true);
    expect(shouldAnimate(true)).toBe(false);
  });

  it('defines distinct icons for walkie vs chat', () => {
    expect(AppIcons.walkie).not.toBe(AppIcons.chat);
    expect(AppIcons.sos).toBe('warning');
    expect(AppIcons.qibla).toBe('compass');
  });

  it('computes contrast ratio and checks WCAG AA on gold and emerald over night bg', () => {
    expect(relativeLuminance('#061116')).toBeLessThan(relativeLuminance('#F8FAFC'));
    expect(contrastRatio('#E5B95C', '#061116')).toBeGreaterThan(4.5);
    expect(contrastRatio('#10B981', '#061116')).toBeGreaterThan(4.5);
    expect(meetsWcagAA('#E5B95C', '#061116')).toBe(true);
    expect(meetsWcagAA('#10B981', '#061116')).toBe(true);
  });

  it('v11.2 calm palette (deep green + sand) keeps WCAG AA for text, accent, success and SOS', () => {
    const c = PlatinumTheme.colors;
    for (const fg of [c.textPrimary, c.textSecondary, c.textMuted, c.gold, c.emerald, c.cyan, c.amber]) {
      expect(contrastRatio(fg, c.bg)).toBeGreaterThan(4.5);
      expect(contrastRatio(fg, c.surface)).toBeGreaterThan(4.5);
    }
    expect(contrastRatio(c.inkOnGold, c.gold)).toBeGreaterThan(4.5);
    expect(contrastRatio(c.inkOnDanger, c.danger)).toBeGreaterThan(4.5);
  });
});
