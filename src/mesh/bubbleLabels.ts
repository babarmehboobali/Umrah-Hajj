/**
 * 1.4.0 / 11.9.0 chat bubble helpers. PURE (no React Native imports).
 *
 * "Me" fix: a message sent from the user's OTHER phone (same name, different member id) used to show up on the left as
 * "Me". It now shows the name with a short phone tag ("Me · 4821") so it can never be mistaken for a message of this
 * phone, and never wraps (the label is one line, ellipsized).
 */
export function senderLabel(name: string, senderId: number, ownName: string, defaultName: string): string {
  const n = (name || '').trim();
  if (!n) return `#${Math.abs(senderId) % 10000}`;
  const lc = n.toLowerCase();
  const same = [ownName, defaultName].some((o) => typeof o === 'string' && o.trim() !== '' && o.trim().toLowerCase() === lc);
  return same ? `${n} · ${Math.abs(senderId) % 10000}` : n;
}

/** Bubble geometry shared by all chat screens: wide enough for a time stamp, never wider than 80% of the line. */
export const BUBBLE_MIN_WIDTH = 72;
export const BUBBLE_MAX_WIDTH_PCT = '80%';
