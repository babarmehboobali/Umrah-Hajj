/**
 * Matrix client-server API v3 helpers (public spec: spec.matrix.org/latest/client-server-api). Run in the Worker with
 * a dedicated bot account; MATRIX_HOMESERVER and MATRIX_ACCESS_TOKEN are Worker secrets.
 */
import type { LinkInbound, LinkOutbound } from './linkProtocol';
import { renderForMirror } from './linkProtocol';

export function matrixSendText(homeserver: string, token: string, roomId: string, txnId: string, m: Pick<LinkOutbound, 'kind' | 'from' | 'text'>) {
  if (!/^https:\/\//.test(homeserver)) throw new Error('matrix: homeserver must be https');
  if (!/^![^:]+:.+$/.test(roomId)) throw new Error('matrix: bad room id');
  return {
    url: `${homeserver.replace(/\/$/, '')}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/send/m.room.message/${encodeURIComponent(txnId)}`,
    init: {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ msgtype: m.kind === 'sos' ? 'm.notice' : 'm.text', body: renderForMirror(m) }),
    },
  };
}

export function matrixSyncUrl(homeserver: string, since?: string, timeoutMs = 0): string {
  const q = new URLSearchParams({ timeout: String(timeoutMs) });
  if (since) q.set('since', since);
  return `${homeserver.replace(/\/$/, '')}/_matrix/client/v3/sync?${q.toString()}`;
}

/** Extracts m.text messages from a /sync response for rooms that map to a mirror; skips our own bot's events. */
export function parseMatrixSync(
  sync: unknown,
  botUserId: string,
  roomToMirror: (roomId: string) => string | undefined,
  mkMsgId: (ext: string) => string,
): { next: string | null; messages: LinkInbound[] } {
  const out: LinkInbound[] = [];
  if (!sync || typeof sync !== 'object') return { next: null, messages: out };
  const s = sync as { next_batch?: string; rooms?: { join?: Record<string, { timeline?: { events?: unknown[] } }> } };
  for (const [roomId, room] of Object.entries(s.rooms?.join ?? {})) {
    const mirror = roomToMirror(roomId);
    if (!mirror) continue;
    for (const ev of room.timeline?.events ?? []) {
      const e = ev as { type?: string; sender?: string; event_id?: string; origin_server_ts?: number; content?: { msgtype?: string; body?: string } };
      if (e.type !== 'm.room.message' || e.sender === botUserId || typeof e.content?.body !== 'string' || !e.event_id) continue;
      if (e.content.msgtype !== 'm.text' && e.content.msgtype !== 'm.notice') continue;
      out.push({ v: 1, net: 'matrix', extId: e.event_id, msgId: mkMsgId(e.event_id), mirror, fromName: (e.sender ?? 'matrix').slice(0, 64), text: e.content.body.slice(0, 4096), ts: e.origin_server_ts ?? Date.now() });
    }
  }
  return { next: typeof s.next_batch === 'string' ? s.next_batch : null, messages: out };
}
