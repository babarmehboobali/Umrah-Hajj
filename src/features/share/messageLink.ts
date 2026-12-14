/**
 * v11.3.0 share-a-message fallback.
 * When no phone is in range, a group message can leave the mesh through the system share sheet
 * (Quick Share, SMS, WhatsApp …) as a link that opens straight into the group chat.
 * The text is sealed and MAC-signed with the GROUP key (same envelope as mesh frames), so only
 * members of that group can read it and any change to the link is rejected.
 */
import { zeroTrustSecurity } from '@/engines/ZeroTrustSecurity';
import { base64ToBytes, bytesToBase64 } from '@/engines/BeaconProtocol';
import type { MeshGroup, MeshMessage } from '@/types';
import type { SignedMeshEnvelope } from '@/engines/ZeroTrustSecurity';

export const MESSAGE_LINK_PREFIX = 'umrahoffline://msg?';
export const MESSAGE_LINK_MAX_TEXT = 500;
/** Links older than this are refused (a shared message is a fallback, not an archive). */
export const MESSAGE_LINK_MAX_AGE_MS = 7 * 24 * 3600_000;

interface LinkBody {
  i: string; // message id
  n: string; // sender display name
  x: string; // text
  t: number; // original timestamp
}

function utf8(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}
function fromUtf8(b: Uint8Array): string {
  return new TextDecoder().decode(b);
}
function b64url(b64: string): string {
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unB64url(s: string): string {
  const b = s.replace(/-/g, '+').replace(/_/g, '/');
  return b + '='.repeat((4 - (b.length % 4)) % 4);
}

export async function buildMessageLink(
  group: Pick<MeshGroup, 'groupId' | 'groupKeyBase64'>,
  msg: { id: string; senderId: number; senderName: string; text: string; timestampMs: number },
): Promise<string | null> {
  const text = (msg.text ?? '').trim();
  if (!text || text.length > MESSAGE_LINK_MAX_TEXT) return null;
  const body: LinkBody = { i: msg.id, n: msg.senderName.slice(0, 40), x: text, t: msg.timestampMs };
  const env = await zeroTrustSecurity.sealPayload(utf8(JSON.stringify(body)), group.groupKeyBase64, msg.senderId);
  const packed = b64url(bytesToBase64(utf8(JSON.stringify([env.nonceHex, env.senderId, env.timestampMs, env.ciphertextBase64, env.signatureHex]))));
  return `${MESSAGE_LINK_PREFIX}g=${encodeURIComponent(group.groupId)}&e=${packed}`;
}

export function isMessageLink(url: string | null | undefined): boolean {
  return typeof url === 'string' && url.startsWith(MESSAGE_LINK_PREFIX);
}

export type OpenLinkResult =
  | { ok: true; groupId: string; message: MeshMessage }
  | { ok: false; reason: 'malformed' | 'not_member' | 'tampered' | 'expired' };

/** Verifies and opens a shared message link against the groups stored on this phone. */
export async function openMessageLink(url: string, groups: Pick<MeshGroup, 'groupId' | 'groupKeyBase64'>[], now = Date.now()): Promise<OpenLinkResult> {
  if (!isMessageLink(url)) return { ok: false, reason: 'malformed' };
  let env: SignedMeshEnvelope;
  let groupId: string;
  try {
    const params = new URLSearchParams(url.slice(MESSAGE_LINK_PREFIX.length));
    groupId = params.get('g') ?? '';
    const e = params.get('e') ?? '';
    if (!groupId || !e || e.length > 4000) return { ok: false, reason: 'malformed' };
    const arr = JSON.parse(fromUtf8(base64ToBytes(unB64url(e)))) as unknown[];
    if (!Array.isArray(arr) || arr.length !== 5) return { ok: false, reason: 'malformed' };
    env = {
      nonceHex: String(arr[0]),
      senderId: Number(arr[1]),
      timestampMs: Number(arr[2]),
      ciphertextBase64: String(arr[3]),
      signatureHex: String(arr[4]),
    };
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  const group = groups.find((g) => g.groupId === groupId);
  if (!group) return { ok: false, reason: 'not_member' };
  if (now - env.timestampMs > MESSAGE_LINK_MAX_AGE_MS) return { ok: false, reason: 'expired' };
  // Verify the MAC without the 24 h replay window of live frames (links can be opened days later).
  // An empty signature is never valid, and macFor throws (fails closed) on a malformed v2 nonce or header.
  if (!env.signatureHex) return { ok: false, reason: 'tampered' };
  let expected: string;
  try {
    expected = await zeroTrustSecurity.macFor(env, group.groupKeyBase64);
  } catch {
    return { ok: false, reason: 'tampered' };
  }
  if (!expected || expected !== env.signatureHex) return { ok: false, reason: 'tampered' };
  let body: LinkBody;
  try {
    body = JSON.parse(fromUtf8(await zeroTrustSecurity.decryptVerified(env, group.groupKeyBase64))) as LinkBody;
  } catch {
    return { ok: false, reason: 'tampered' };
  }
  if (typeof body.i !== 'string' || typeof body.x !== 'string' || body.x.length > MESSAGE_LINK_MAX_TEXT) {
    return { ok: false, reason: 'malformed' };
  }
  return {
    ok: true,
    groupId,
    message: {
      id: body.i,
      senderId: env.senderId,
      senderName: String(body.n ?? ''),
      type: 'text',
      text: body.x,
      groupId,
      thread: `g:${groupId}`,
      timestampMs: Number(body.t) || env.timestampMs,
      receivedMs: now,
      hopCount: 0,
      verifiedSignature: true,
    } as MeshMessage,
  };
}
