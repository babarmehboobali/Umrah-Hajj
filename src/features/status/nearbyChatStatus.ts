/**
 * v11.4.2 look pass: honest connection-status copy. Pure, so the three states are unit-tested.
 * "radioOn" means the mesh radio is running (group or relay-only). "connectedCount" is reachable
 * group/link members heard recently — not crowd peers of other groups.
 */
export type NearbyChatState = 'off' | 'on_none' | 'on_count';

export function nearbyChatState(radioOn: boolean, connectedCount: number): NearbyChatState {
  if (!radioOn) return 'off';
  return connectedCount > 0 ? 'on_count' : 'on_none';
}

export type ConnectionBadge = 'connected' | 'no_connection' | 'last_seen';

export function connectionBadge(opts: {
  radioOn: boolean;
  connected: boolean;
  lastSeenMs?: number | null;
}): ConnectionBadge {
  if (opts.connected) return 'connected';
  if (opts.lastSeenMs && opts.lastSeenMs > 0) return 'last_seen';
  return 'no_connection';
}

/**
 * QA 2026-12-01 follow-up ("1 members"): the member word for the counts where the 26-locale template's plural is
 * wrong. Small table (en, ar, ur); every other language keeps its template. Arabic follows its plural classes: one
 * and two have their own words, 3-10 keep the template's "أعضاء", 11-99 take the singular accusative.
 */
const MEMBER_WORD: Record<string, (n: number) => string | null> = {
  en: (n) => (n === 1 ? '1 member' : null),
  ur: (n) => (n === 1 ? '1 رکن' : null),
  ar: (n) => {
    const r = n % 100;
    if (n === 1) return 'عضو واحد';
    if (n === 2) return 'عضوان';
    if (r >= 11 && r <= 99) return `${n} عضوًا`;
    if (n >= 100 && (r === 0 || r === 1 || r === 2)) return `${n} عضو`;
    return null;
  },
};

/** Thread header: "{nearby} nearby · {members} members" — never truncates; two lines are the UI's job. */
export function threadNearbyMembersLine(
  template: string,
  nearby: number,
  members: number,
  language?: string,
): string {
  const line = template.replace('{nearby}', String(nearby));
  const word = language ? MEMBER_WORD[language.split('-')[0] ?? '']?.(members) : null;
  if (word) {
    const swapped = line.replace(/\{members\}\s*\S+/u, word);
    if (swapped !== line) return swapped;
  }
  return line.replace('{members}', String(members));
}

export function formatLastSeenTime(ms: number, now = Date.now(), locale?: string): string {
  const d = new Date(ms);
  try {
    return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  } catch {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
}
