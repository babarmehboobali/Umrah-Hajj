/**
 * Briar link via a user-operated `briar-headless` gateway (public REST/WebSocket API documented in
 * code.briarproject.org/briar/briar/-/blob/master/briar-headless/README.md). We only talk HTTP to that separate
 * GPL-3.0 program; no Briar code is linked into our app or Worker. The gateway runs on a machine the user controls
 * (e.g. a small Linux box behind a Cloudflare Tunnel); its bearer token is a Worker secret (BRIAR_TOKEN).
 * Briar contacts are added in person (QR/link), so the gateway is ONE Briar contact per mirrored group.
 */
import type { LinkInbound, LinkOutbound } from './linkProtocol';
import { renderForMirror } from './linkProtocol';

export function briarSendMessage(baseUrl: string, token: string, contactId: number, m: Pick<LinkOutbound, 'kind' | 'from' | 'text'>) {
  if (!/^https:\/\//.test(baseUrl)) throw new Error('briar: gateway must be reached over https (tunnel)');
  if (!Number.isInteger(contactId) || contactId <= 0) throw new Error('briar: bad contact id');
  return {
    url: `${baseUrl.replace(/\/$/, '')}/v1/messages/${contactId}`,
    init: { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ text: renderForMirror(m) }) },
  };
}

/** Parses one WebSocket event from /v1/ws (only ConversationMessageReceivedEvent with a text PrivateMessage). */
export function parseBriarEvent(raw: string, contactToMirror: (contactId: number) => string | undefined, mkMsgId: (ext: string) => string): LinkInbound | null {
  let e: unknown;
  try {
    e = JSON.parse(raw);
  } catch {
    return null;
  }
  const ev = e as { type?: string; name?: string; data?: { contactId?: number; id?: string; local?: boolean; text?: string; timestamp?: number; type?: string } };
  if (ev?.type !== 'event' || ev.name !== 'ConversationMessageReceivedEvent') return null;
  const d = ev.data;
  if (!d || d.local || d.type !== 'PrivateMessage' || typeof d.text !== 'string' || typeof d.contactId !== 'number' || typeof d.id !== 'string') return null;
  const mirror = contactToMirror(d.contactId);
  if (!mirror) return null;
  return { v: 1, net: 'briar', extId: d.id, msgId: mkMsgId(d.id), mirror, fromName: `Briar #${d.contactId}`, text: d.text.slice(0, 4096), ts: d.timestamp ?? Date.now() };
}
