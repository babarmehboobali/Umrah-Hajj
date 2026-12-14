/**
 * Shared metrics for the v11.4.2 two-line bottom tab bar
 * (app/(tabs)/_layout.tsx). Keep this file and the tab layout in lockstep.
 *
 * The "Hajj & Umrah" label is allowed to wrap to two 16-dp lines and the bar
 * grows with the system font scale. Screens must pad their scroll/list content
 * by tabBarOccupiedHeight() so footers are not hidden behind the bar.
 */

export const TAB_BAR_ICON_PILL_HEIGHT = 32;
export const TAB_BAR_ICON_TO_LABEL_GAP = 8;
export const TAB_BAR_LABEL_LINE_HEIGHT = 16;
export const TAB_BAR_LABEL_LINES = 2;
export const TAB_BAR_BELOW_LABEL_GAP = 8;
export const TAB_BAR_PADDING_TOP = 6;
export const TAB_BAR_MIN_BOTTOM_INSET = 8;
/** Extra space so the last line of content is not flush against the bar. */
export const TAB_BAR_CONTENT_GAP = 24;

function safeFontScale(fontScale: number): number {
  return Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1;
}

function safeInset(bottomInset: number): number {
  const inset = Number.isFinite(bottomInset) ? bottomInset : 0;
  return Math.max(inset, TAB_BAR_MIN_BOTTOM_INSET);
}

/** Height reserved for up to two wrapped tab labels at the current font scale. */
export function tabBarLabelBlockHeight(fontScale: number): number {
  return Math.ceil(TAB_BAR_LABEL_LINE_HEIGHT * safeFontScale(fontScale) * TAB_BAR_LABEL_LINES);
}

/** Inner content height of the tab bar, excluding padding and the safe-area inset. */
export function tabBarContentHeight(fontScale: number): number {
  return (
    TAB_BAR_ICON_PILL_HEIGHT +
    TAB_BAR_ICON_TO_LABEL_GAP +
    tabBarLabelBlockHeight(fontScale) +
    TAB_BAR_BELOW_LABEL_GAP
  );
}

/**
 * Total on-screen height of the tab bar, including paddingTop and the
 * bottom safe-area / minimum inset. Use this as list/scroll paddingBottom
 * (plus TAB_BAR_CONTENT_GAP if you want breathing room).
 */
export function tabBarOccupiedHeight(bottomInset: number, fontScale = 1): number {
  return tabBarContentHeight(fontScale) + TAB_BAR_PADDING_TOP + safeInset(bottomInset);
}

/** minHeight for Tabs.tabBarStyle — must match tabBarOccupiedHeight. */
export function tabBarMinHeight(bottomInset: number, fontScale = 1): number {
  return tabBarOccupiedHeight(bottomInset, fontScale);
}

/** paddingBottom for ScrollView / FlatList content so nothing hides behind the tabs. */
export function tabBarScrollPadding(bottomInset: number, fontScale = 1): number {
  return tabBarOccupiedHeight(bottomInset, fontScale) + TAB_BAR_CONTENT_GAP;
}

/**
 * QA 2026-12-01 (font scale 2.0: "Setting/s"): a one-word label has nowhere to wrap, so Android broke it mid-word.
 * One-word labels stay on one line and shrink just enough to fit (never below 70 %); labels with spaces
 * ("Hajj & Umrah") keep the two-line rule and are never shrunk.
 */
export const TAB_LABEL_MIN_SHRINK = 0.7;

export function tabLabelFit(label: string): { lines: 1 | 2; shrinkToFit: boolean } {
  const oneWord = !/\s/.test(String(label ?? '').trim());
  return oneWord ? { lines: 1, shrinkToFit: true } : { lines: 2, shrinkToFit: false };
}
