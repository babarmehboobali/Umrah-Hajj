/**
 * 1.3.0 / 11.8.0 (t542u, real phone): the Chats empty state ("No chats yet") overlapped the "Requests from linked
 * networks" row. Root cause: the hero lived in a plain View with flex:1 + justifyContent:'center'; when its content
 * (icon, title, body, two buttons, hint, invite card) is taller than the space left — small phones, large text (Aa)
 * — a centred flex child overflows equally upwards and downwards, so the icon circle and title were drawn ON TOP of
 * the requests row above it.
 * Fix: the hero is a ScrollView whose content starts at the top (never negative offset), with real spacing under
 * the requests row and bottom padding for the tab bar. No absolute positioning, no negative margins.
 */
export const CHATS_EMPTY_TOP_GAP = 24;

export const chatsEmptyStyles = {
  /** The scroll viewport takes the space left under the requests row and clips nothing above it. */
  emptyScroll: { flex: 1 },
  /** Scroll content: top-aligned, so overflow can only grow downwards (scrollable), never over the row above. */
  emptyWrap: { flexGrow: 1, alignItems: 'center' as const, justifyContent: 'flex-start' as const, paddingHorizontal: 24, paddingTop: CHATS_EMPTY_TOP_GAP, gap: 12 },
};

/**
 * Pure model of where the hero's top edge lands relative to the bottom of the requests row (0 = touching).
 * `centred` = the old flex:1 + justifyContent:'center' View; otherwise the new top-aligned scroll content.
 */
export function heroTopOffset(available: number, contentHeight: number, centred: boolean): number {
  if (centred) return (available - contentHeight) / 2;
  return CHATS_EMPTY_TOP_GAP;
}
