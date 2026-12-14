/**
 * Stage 1 round 2 (device): Group info (the roster, a modal) must never push a thread above itself. A screen without its
 * own presentation that is pushed above a modal is rendered as a modal too, and "Message" stacked a second instance of
 * the thread that was still open below; Send in that copy did nothing. "Message" for the thread that opened the roster
 * goes back to it; any other thread replaces the roster.
 */
import { GROUP_THREAD, groupThreadId } from '@/mesh/ChatModel';

export interface ThreadHref {
  pathname: '/(modals)/thread';
  params: { id: string; groupId?: string };
}

export type RosterThreadNav = { kind: 'back' } | { kind: 'replace'; href: ThreadHref };

export function rosterThreadNav(targetThread: string, groupId: string | undefined, openedFromThread: string | undefined): RosterThreadNav {
  const from = openedFromThread === GROUP_THREAD && groupId ? groupThreadId(groupId) : openedFromThread;
  if (from && from === targetThread) return { kind: 'back' };
  return { kind: 'replace', href: { pathname: '/(modals)/thread', params: groupId ? { id: targetThread, groupId } : { id: targetThread } } };
}

export function openThreadFromRoster(
  r: { back: () => void; replace: (href: ThreadHref) => void },
  targetThread: string,
  groupId: string | undefined,
  openedFromThread: string | undefined,
): void {
  const nav = rosterThreadNav(targetThread, groupId, openedFromThread);
  if (nav.kind === 'back') r.back();
  else r.replace(nav.href);
}
