/** 1.1.3 "Export chat" as plain text (WhatsApp format: one line per message). PURE. */
import type { MeshMessage } from '@/types';

export interface ExportLabels {
  header: string; // e.g. "Hajj & Umrah Offline Chat chat: {title}"
  photo: string;
  voice: string;
  video: string;
  document: string;
  location: string;
  liveLocation: string;
  contact: string;
  poll: string;
  sticker: string;
  viewOnce: string;
  deleted: string;
  edited: string;
  forwarded: string;
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function exportTimestamp(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function exportLine(m: MeshMessage, name: string, L: ExportLabels): string | null {
  if (m.type === 'rollcall' || m.type === 'chime') return null;
  let body: string;
  if (m.deletedForAll) body = L.deleted;
  else if (m.viewOnce) body = `<${L.viewOnce}>`;
  else if (m.poll) body = `<${L.poll}> ${m.poll.q} — ${m.poll.o.map((o, i) => `${i + 1}. ${o}`).join(' / ')}`;
  else if (m.live) body = `<${L.liveLocation}> ${m.location ? `${m.location.lat.toFixed(5)},${m.location.lng.toFixed(5)}` : ''}`.trim();
  else if (m.location) body = `<${L.location}> ${m.location.label ?? ''} ${m.location.lat.toFixed(5)},${m.location.lng.toFixed(5)}`.replace(/\s+/g, ' ').trim();
  else if (m.contact) body = `<${L.contact}> ${m.contact.name}${m.contact.userId ? ` (${m.contact.userId})` : ''}`;
  else if (m.bulk) body = `<${m.bulk.k === 'video' ? L.video : L.document}> ${m.bulk.name}`;
  else if (m.file) body = `<${L.document}> ${m.file.name}`;
  else if (m.sticker) body = `<${L.sticker}> ${m.text ?? ''}`.trim();
  else if (m.type === 'photo') body = `<${L.photo}>${m.text ? ` ${m.text}` : ''}`;
  else if (m.type === 'voice') body = `<${L.voice}>${m.text ? ` ${m.text}` : ''}`;
  else body = m.text ?? '';
  if (m.forwarded && !m.deletedForAll) body = `${L.forwarded}: ${body}`;
  if (m.editedAtMs && !m.deletedForAll) body = `${body} (${L.edited})`;
  const who = m.type === 'system' || m.type === 'anchor' ? '' : `${name}: `;
  return `[${exportTimestamp(m.timestampMs)}] ${who}${body}`;
}

/** `messages` may be newest-first (store order); output is oldest-first. */
export function buildChatExport(
  messages: readonly MeshMessage[],
  title: string,
  nameOf: (m: MeshMessage) => string,
  L: ExportLabels,
): string {
  const sorted = [...messages].sort((a, b) => a.timestampMs - b.timestampMs);
  const lines = [L.header.replace('{title}', title), ''];
  for (const m of sorted) {
    const line = exportLine(m, nameOf(m), L);
    if (line) lines.push(line);
  }
  return lines.join('\n') + '\n';
}

export function exportFileName(title: string, now: number): string {
  const safe = title.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'chat';
  return `HajjUmrahChat_${safe}_${exportTimestamp(now).replace(/[: ]/g, '-')}.txt`;
}
