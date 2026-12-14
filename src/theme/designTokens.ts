/**
 * t615u: design tokens from the UX spec (§5 bubble spec, §6 tokens). Pure numbers/colours so tests can assert them;
 * components read these instead of re-inventing sizes. The legacy PlatinumTheme palette stays the source of truth
 * for screen colours (dark identity); the light/dark pairs below are used for bubbles and new surfaces.
 */
export const BUBBLE = {
  maxWidthPct: 0.82,
  groupIncomingMaxPct: 0.78,
  minWidth: 64,
  padH: 12,
  padV: 9,
  fontSize: 16,
  lineHeight: 22,
  timeSize: 11,
  senderNameSize: 13,
  radius: 16,
  groupAvatar: 30,
  sameSenderGap: 3,
  otherSenderGap: 10,
  screenPadH: 12,
} as const;

export const SPACING = [4, 8, 12, 16, 20, 24, 32, 48] as const;

export const SIZES = {
  header: 56,
  bottomNav: 64,
  touchTarget: 48,
  chatRowMin: 72,
  settingsRowMin: 56,
  button: 48,
  fab: 56,
  cardRadius: 16,
  sheetRadius: 24,
  inputRadius: 24,
  icon: 24,
} as const;

export const TOKENS = {
  light: { primary: '#047857', background: '#F7F9F8', surface: '#FFFFFF', elevated: '#EEF2F0', text: '#0F172A', textSecondary: '#526174', outgoing: '#D7F5E7', incoming: '#FFFFFF', divider: '#DFE6E3', danger: '#DC2626', warning: '#B45309', read: '#2563EB', hajjAccent: '#92702A' },
  dark: { primary: '#34D399', background: '#101820', surface: '#18232E', elevated: '#202D3A', text: '#F1F5F9', textSecondary: '#AAB9C8', outgoing: '#075E4D', incoming: '#202D3A', divider: '#2B3946', danger: '#F87171', warning: '#FBBF24', read: '#60A5FA', hajjAccent: '#D4B76A' },
} as const;

/** Bubble max width in px for a given chat width. */
export function bubbleMaxWidth(chatWidth: number, groupIncoming: boolean): number {
  return Math.floor(chatWidth * (groupIncoming ? BUBBLE.groupIncomingMaxPct : BUBBLE.maxWidthPct));
}
