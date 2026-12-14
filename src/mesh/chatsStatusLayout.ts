/**
 * 1.4.0 / 11.9.0 defensive fix (t577u): the Status "+" circle must stay a fixed round button whatever the screen
 * (large fonts, right-to-left, small phones). Pure numbers + style objects, used by app/(tabs)/chat.tsx.
 */
export const STATUS_RING = 56;
export const STATUS_ITEM_W = 64;

/** Never let the horizontal strip grow or shrink vertically. */
export const statusScrollStyle = { flexGrow: 0, flexShrink: 0 } as const;
export const statusRingStyle = {
  width: STATUS_RING,
  height: STATUS_RING,
  minWidth: STATUS_RING,
  minHeight: STATUS_RING,
  borderRadius: STATUS_RING / 2,
  flexGrow: 0,
  flexShrink: 0,
} as const;

/** Height the strip needs for a given font scale: ring + gap + one label line + padding (label font capped at 1.3x). */
export function statusStripMinHeight(fontScale: number): number {
  const scale = Math.min(Math.max(fontScale || 1, 1), 1.3);
  return Math.ceil(STATUS_RING + 4 + 12 * 1.25 * scale + 20);
}
