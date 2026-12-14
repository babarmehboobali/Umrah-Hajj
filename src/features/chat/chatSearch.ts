/** 1.1.3 global message search + starred / media / links / docs galleries over messages stored on this phone. PURE. */
import type { MeshMessage } from '@/types';
import { extractOfflineUrls } from '@/mesh/ChatControl';

export type SearchFilter = 'all' | 'starred' | 'media' | 'links' | 'docs';
export const SEARCH_LIMIT = 200;

export function messageSearchText(m: MeshMessage): string {
  const parts: string[] = [];
  if (m.text) parts.push(m.text);
  if (m.poll) parts.push(m.poll.q, ...m.poll.o);
  if (m.file) parts.push(m.file.name);
  if (m.bulk) parts.push(m.bulk.name);
  if (m.contact) parts.push(m.contact.name);
  if (m.location?.label) parts.push(m.location.label);
  return parts.join(' \n ');
}

function normalise(s: string): string {
  // Case- and diacritic-insensitive (Latin), keeps Arabic/Urdu/CJK as-is.
  return s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function matchesFilter(m: MeshMessage, filter: SearchFilter): boolean {
  if (m.deletedForAll || m.type === 'system') return false;
  switch (filter) {
    case 'starred':
      return !!m.starred;
    case 'media':
      return m.type === 'photo' || m.bulk?.k === 'video' || !!m.sticker;
    case 'links':
      return !!m.text && extractOfflineUrls(m.text).length > 0;
    case 'docs':
      return !!m.file || m.bulk?.k === 'doc';
    default:
      return true;
  }
}

export function searchMessages(
  messages: readonly MeshMessage[],
  query: string,
  filter: SearchFilter,
  inThread?: (m: MeshMessage) => boolean,
): MeshMessage[] {
  const q = normalise(query.trim());
  const out: MeshMessage[] = [];
  for (const m of messages) {
    if (inThread && !inThread(m)) continue;
    if (!matchesFilter(m, filter)) continue;
    if (q) {
      const hay = normalise(`${messageSearchText(m)} ${m.senderName ?? ''}`);
      if (!hay.includes(q)) continue;
    } else if (filter === 'all') {
      continue; // empty query on "All" shows nothing (WhatsApp shows recent searches)
    }
    out.push(m);
    if (out.length >= SEARCH_LIMIT) break;
  }
  return out;
}

/** Highlight ranges for the query inside text (case-insensitive, simple). */
export function highlightRanges(text: string, query: string): Array<[number, number]> {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const lower = text.toLowerCase();
  const out: Array<[number, number]> = [];
  let i = lower.indexOf(q);
  while (i >= 0 && out.length < 20) {
    out.push([i, i + q.length]);
    i = lower.indexOf(q, i + q.length);
  }
  return out;
}
