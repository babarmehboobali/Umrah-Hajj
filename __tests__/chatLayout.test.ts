import {
  BASE_CHIP_HEIGHT,
  BASE_CHIP_ROW_HEIGHT,
  MAX_CHIP_HEIGHT,
  MAX_CHIP_ROW_HEIGHT,
  clampChipHeight,
  clampChipRowHeight,
  computeKeyboardBottomInset,
  resolveKeyboardAvoidance,
} from '../src/engines/chatLayout';

describe('chatLayout', () => {
  it('keeps chip height bounded across normal and 200% font scales', () => {
    expect(clampChipHeight(1)).toBe(BASE_CHIP_HEIGHT);
    expect(clampChipHeight(1.2)).toBeGreaterThanOrEqual(BASE_CHIP_HEIGHT);
    expect(clampChipHeight(2)).toBe(MAX_CHIP_HEIGHT);
    expect(clampChipHeight(3)).toBe(MAX_CHIP_HEIGHT);
  });

  it('guards against invalid font scales', () => {
    expect(clampChipHeight(0)).toBe(BASE_CHIP_HEIGHT);
    expect(clampChipHeight(-1)).toBe(BASE_CHIP_HEIGHT);
    expect(clampChipHeight(Number.NaN)).toBe(BASE_CHIP_HEIGHT);
  });

  it('caps the quick-reply chip row height even at 200% font scale', () => {
    expect(clampChipRowHeight(1)).toBe(BASE_CHIP_ROW_HEIGHT);
    expect(clampChipRowHeight(1.5)).toBe(MAX_CHIP_ROW_HEIGHT);
    expect(clampChipRowHeight(2.0)).toBe(MAX_CHIP_ROW_HEIGHT);
  });

  it('resolves non-noop padding behavior on both iOS and Android (edge-to-edge)', () => {
    expect(resolveKeyboardAvoidance('ios', 47, 'stack')).toEqual({
      behavior: 'padding',
      keyboardVerticalOffset: 47,
    });
    expect(resolveKeyboardAvoidance('ios', 47, 'modal')).toEqual({
      behavior: 'padding',
      keyboardVerticalOffset: 0,
    });
    expect(resolveKeyboardAvoidance('android', 24)).toEqual({
      behavior: 'padding',
      keyboardVerticalOffset: 0,
    });
  });

  describe('computeKeyboardBottomInset', () => {
    it('returns 0 when keyboard is hidden or height is invalid', () => {
      expect(
        computeKeyboardBottomInset({
          platformOS: 'android',
          keyboardHeight: 0,
          windowHeight: 915,
          bottomSafeAreaInset: 24,
          bottomInsetApplied: true,
        }),
      ).toBe(0);
      expect(
        computeKeyboardBottomInset({
          platformOS: 'android',
          keyboardHeight: Number.NaN,
          windowHeight: 915,
          bottomSafeAreaInset: 24,
          bottomInsetApplied: true,
        }),
      ).toBe(0);
    });

    it('handles Android 15-17 edge-to-edge ReactRootView payload (height excludes nav bar)', () => {
      // OnePlus CPH2745 style metrics: window=915, nav=24, total IME=320 -> screenY=595, height=296
      expect(
        computeKeyboardBottomInset({
          platformOS: 'android',
          keyboardHeight: 296,
          keyboardScreenY: 595,
          windowHeight: 915,
          bottomSafeAreaInset: 24,
          bottomInsetApplied: true,
          containerShrunkByPx: 0,
        }),
      ).toBe(296);

      // Without SafeArea bottom padding (e.g. transparent modal backdrop), adds nav bar height
      expect(
        computeKeyboardBottomInset({
          platformOS: 'android',
          keyboardHeight: 296,
          keyboardScreenY: 595,
          windowHeight: 915,
          bottomSafeAreaInset: 24,
          bottomInsetApplied: false,
          containerShrunkByPx: 0,
        }),
      ).toBe(320);
    });

    it('avoids double-counting nav bar when OEM/Modal includes nav bar in keyboardHeight', () => {
      expect(
        computeKeyboardBottomInset({
          platformOS: 'android',
          keyboardHeight: 320,
          keyboardScreenY: 595,
          windowHeight: 915,
          bottomSafeAreaInset: 24,
          bottomInsetApplied: true,
          containerShrunkByPx: 0,
        }),
      ).toBe(296);

      expect(
        computeKeyboardBottomInset({
          platformOS: 'android',
          keyboardHeight: 320,
          keyboardScreenY: 595,
          windowHeight: 915,
          bottomSafeAreaInset: 24,
          bottomInsetApplied: false,
          containerShrunkByPx: 0,
        }),
      ).toBe(320);
    });

    it('prevents double-padding on older Android when adjustResize already shrank the container', () => {
      expect(
        computeKeyboardBottomInset({
          platformOS: 'android',
          keyboardHeight: 296,
          keyboardScreenY: 595,
          windowHeight: 915,
          bottomSafeAreaInset: 24,
          bottomInsetApplied: true,
          containerShrunkByPx: 296,
        }),
      ).toBe(0);
    });

    it('subtracts fixed bottom chrome (e.g. tab bar) on tab screens', () => {
      expect(
        computeKeyboardBottomInset({
          platformOS: 'android',
          keyboardHeight: 296,
          keyboardScreenY: 595,
          windowHeight: 915,
          bottomSafeAreaInset: 24,
          bottomInsetApplied: false,
          bottomChromeHeight: 86,
        }),
      ).toBe(234);
    });

    it('computes iOS stack and modal insets with home indicator deduplication', () => {
      expect(
        computeKeyboardBottomInset({
          platformOS: 'ios',
          keyboardHeight: 336,
          keyboardScreenY: 516,
          windowHeight: 852,
          bottomSafeAreaInset: 34,
          bottomInsetApplied: true,
        }),
      ).toBe(302);

      expect(
        computeKeyboardBottomInset({
          platformOS: 'ios',
          keyboardHeight: 336,
          keyboardScreenY: 516,
          windowHeight: 852,
          bottomSafeAreaInset: 34,
          bottomInsetApplied: false,
        }),
      ).toBe(336);
    });

    it('handles fallback metrics when keyboardScreenY is absent', () => {
      expect(
        computeKeyboardBottomInset({
          platformOS: 'ios',
          keyboardHeight: 336,
          windowHeight: 852,
          bottomSafeAreaInset: 34,
          bottomInsetApplied: true,
        }),
      ).toBe(302);
      expect(
        computeKeyboardBottomInset({
          platformOS: 'android',
          keyboardHeight: 296,
          windowHeight: 915,
          bottomSafeAreaInset: 24,
          bottomInsetApplied: false,
        }),
      ).toBe(320);
    });
  });
});
