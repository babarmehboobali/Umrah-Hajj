export const BASE_CHIP_HEIGHT = 48;
export const MAX_CHIP_HEIGHT = 64;
export const CHIP_ROW_VERTICAL_PADDING = 12; // 6 top + 6 bottom
export const CHIP_GAP = 8;
export const BASE_CHIP_ROW_HEIGHT = BASE_CHIP_HEIGHT + CHIP_ROW_VERTICAL_PADDING; // 60
export const MAX_CHIP_ROW_HEIGHT = MAX_CHIP_HEIGHT + CHIP_ROW_VERTICAL_PADDING; // 76

/**
 * Computes a bounded height for an individual quick-reply pill so it stays
 * at least 48 dp. The pill may grow a little with the system font scale.
 */
export function clampChipHeight(fontScale: number): number {
  const safeScale = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1;
  const scaled = Math.round(BASE_CHIP_HEIGHT * Math.min(safeScale, 1.35));
  return Math.max(BASE_CHIP_HEIGHT, Math.min(MAX_CHIP_HEIGHT, scaled));
}

/**
 * Computes a strict, fixed height for the horizontal quick-reply chip row.
 * Guarantees the ScrollView container never expands or collapses when the
 * soft keyboard opens.
 */
export function clampChipRowHeight(fontScale: number): number {
  const chipHeight = clampChipHeight(fontScale);
  return Math.min(MAX_CHIP_ROW_HEIGHT, chipHeight + CHIP_ROW_VERTICAL_PADDING);
}

export interface KeyboardAvoidanceConfig {
  behavior: 'padding' | 'height' | 'position' | undefined;
  keyboardVerticalOffset: number;
}

/**
 * Resolves KeyboardAvoidingView props per platform.
 * On Android 15+ (targetSdk 35+, edgeToEdgeEnabled=true), windowSoftInputMode="adjustResize"
 * no longer resizes the Activity window, so returning behavior=undefined leaves inputs
 * hidden behind the IME. Returning behavior='padding' ensures fallback avoidance is active.
 */
export function resolveKeyboardAvoidance(
  platformOS: string,
  topInset: number,
  presentation: 'stack' | 'modal' = 'stack',
): KeyboardAvoidanceConfig {
  if (platformOS === 'ios') {
    return {
      behavior: 'padding',
      keyboardVerticalOffset: presentation === 'modal' ? 0 : Math.max(0, Math.round(topInset)),
    };
  }
  return {
    behavior: 'padding',
    keyboardVerticalOffset: 0,
  };
}

export interface KeyboardInsetParams {
  platformOS: string;
  keyboardHeight: number;
  keyboardScreenY?: number;
  windowHeight: number;
  bottomSafeAreaInset: number;
  bottomInsetApplied: boolean;
  containerShrunkByPx?: number;
  bottomChromeHeight?: number;
}

/**
 * Computes exact bottom padding (in DIPs) needed to lift bottom-anchored controls
 * (chat input bar, chip row, modal forms) cleanly above the soft keyboard across:
 * - Android 15+ edge-to-edge (targetSdk 35+, where adjustResize no longer resizes)
 * - Older Android (API <= 34, where adjustResize shrinks the container height)
 * - iOS (stack and pageSheet modal presentations)
 *
 * Avoids double-counting bottom safe-area insets (navigation bar / home indicator)
 * when an ancestor SafeAreaView already applies bottom padding.
 */
export function computeKeyboardBottomInset({
  platformOS,
  keyboardHeight,
  keyboardScreenY,
  windowHeight,
  bottomSafeAreaInset,
  bottomInsetApplied,
  containerShrunkByPx = 0,
  bottomChromeHeight = 0,
}: KeyboardInsetParams): number {
  if (!Number.isFinite(keyboardHeight) || keyboardHeight <= 0) {
    return 0;
  }

  const safeBottom =
    Number.isFinite(bottomSafeAreaInset) && bottomSafeAreaInset > 0 ? bottomSafeAreaInset : 0;
  const shrunk =
    Number.isFinite(containerShrunkByPx) && containerShrunkByPx > 0 ? containerShrunkByPx : 0;
  const chrome =
    Number.isFinite(bottomChromeHeight) && bottomChromeHeight > 0 ? bottomChromeHeight : 0;

  let imeAboveNavBar: number;
  let imeFromPhysicalBottom: number;

  const hasValidScreenY =
    typeof keyboardScreenY === 'number' &&
    Number.isFinite(keyboardScreenY) &&
    keyboardScreenY > 0 &&
    Number.isFinite(windowHeight) &&
    windowHeight > keyboardScreenY;

  if (hasValidScreenY) {
    // On Android ReactRootView.java, endCoordinates.height = imeInsets.bottom - barInsets.bottom
    // and endCoordinates.screenY = windowHeight - imeInsets.bottom, leaving a gap equal to
    // barInsets.bottom below (screenY + height). On iOS (or OEMs including nav bar in height),
    // screenY + height equals windowHeight.
    const gapBelowEndCoords = windowHeight - (keyboardScreenY! + keyboardHeight);
    if (gapBelowEndCoords > 2) {
      imeAboveNavBar = keyboardHeight;
      imeFromPhysicalBottom = Math.max(keyboardHeight, windowHeight - keyboardScreenY!);
    } else {
      imeFromPhysicalBottom = keyboardHeight;
      imeAboveNavBar = Math.max(0, keyboardHeight - safeBottom);
    }
  } else if (platformOS === 'ios') {
    imeFromPhysicalBottom = keyboardHeight;
    imeAboveNavBar = Math.max(0, keyboardHeight - safeBottom);
  } else {
    imeAboveNavBar = keyboardHeight;
    imeFromPhysicalBottom = keyboardHeight + safeBottom;
  }

  const targetClearance = bottomInsetApplied ? imeAboveNavBar : imeFromPhysicalBottom;
  return Math.max(0, Math.round(targetClearance - shrunk - chrome));
}
