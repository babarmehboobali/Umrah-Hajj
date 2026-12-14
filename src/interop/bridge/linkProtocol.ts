/**
 * App ⇄ Worker protocol for INTERNET-BRIDGE links (Telegram, Matrix, Delta Chat/email, Briar-headless; Nostr can also
 * go direct over wss). Authenticated with the SAME HMAC request signing as /v1/frames (signBridgeRequest), so no new
 * secret ships in the app. Third-party tokens (Telegram bot token, Matrix access token, Briar token, e-mail routing)
 * live ONLY as Worker secrets — never in the app, never in git.
 *
 * PRIVACY: a group's messages leave our end-to-end encryption when mirrored to a third-party service. Mirroring is
 * therefore opt-in per group (and per network) and the UI must say so; SOS fan-out only goes to links the user enabled.
 */
import { signBridgeRequest } from '@/mesh/InternetBridge';
import type { LinkedNetwork } from '../flags';

export type BridgeNetwork = Extract<LinkedNetwork, 'telegram' | 'matrix' | 'deltachat' | 'briar' | 'nostr'>;
export const BRIDGE_NETWORKS: readonly BridgeNetwork[] = ['telegram', 'matrix', 'deltachat', 'briar', 'nostr'];

export const LINK_TEXT_MAX = 1000;

export interface LinkOutbound {
  v: 1;
  net: BridgeNetwork;
  /** stable message id — identical on every route, used for cross-route dedup */
  msgId: string;
  kind: 'text' | 'sos';
  /** display name of the sender (shown in the mirror) */
  from: string;
  text: string;
  /** opaque per-group mirror id configured in the Worker (maps to a chat/room/address/contact there) */
  mirror: string;
  ts: number;
}

export interface LinkInbound {
  v: 1;
  net: BridgeNetwork;
  /** network-native id (Telegram message id, Matrix event id, Message-ID, Briar id) */
  extId: string;
  msgId: string;
  mirror: string;
  fromName: string;
  text: string;
  ts: number;
}

const MSG_ID = /^[A-Za-z0-9_-]{8,64}$/;
const MIRROR = /^[A-Za-z0-9_-]{4,64}$/;

export function isLinkOutbound(x: unknown): x is LinkOutbound {
  if (!x || typeof x !== 'object') return false;
  const o = x as Record<string, unknown>;
  return (
    o.v === 1 &&
    typeof o.net === 'string' &&
    (BRIDGE_NETWORKS as readonly string[]).includes(o.net) &&
    typeof o.msgId === 'string' &&
    MSG_ID.test(o.msgId) &&
    (o.kind === 'text' || o.kind === 'sos') &&
    typeof o.from === 'string' &&
    o.from.length <= 64 &&
    typeof o.text === 'string' &&
    o.text.length > 0 &&
    o.text.length <= LINK_TEXT_MAX &&
    typeof o.mirror === 'string' &&
    MIRROR.test(o.mirror) &&
    typeof o.ts === 'number' &&
    Number.isFinite(o.ts)
  );
}

export function isLinkInbound(x: unknown): x is LinkInbound {
  if (!x || typeof x !== 'object') return false;
  const o = x as Record<string, unknown>;
  return (
    o.v === 1 &&
    typeof o.net === 'string' &&
    (BRIDGE_NETWORKS as readonly string[]).includes(o.net) &&
    typeof o.extId === 'string' &&
    o.extId.length > 0 &&
    o.extId.length <= 256 &&
    typeof o.msgId === 'string' &&
    typeof o.mirror === 'string' &&
    typeof o.fromName === 'string' &&
    typeof o.text === 'string' &&
    o.text.length <= 4096 &&
    typeof o.ts === 'number'
  );
}

/** The SOS prefix every bridge uses so people on the far side can't miss it. */
export function renderForMirror(m: Pick<LinkOutbound, 'kind' | 'from' | 'text'>): string {
  const head = m.kind === 'sos' ? '🆘 SOS — ' : '';
  return `${head}${m.from}: ${m.text}`.slice(0, LINK_TEXT_MAX + 80);
}

export interface SignedRequest {
  method: 'POST' | 'GET';
  path: string;
  headers: Record<string, string>;
  body?: string;
}

/** Builds the signed POST /v1/links/{net}/send request (same header names as /v1/frames). */
export function buildLinkSend(m: LinkOutbound, appKey: string, installId: string, tsMs: number): SignedRequest {
  if (!isLinkOutbound(m)) throw new Error('link: invalid outbound message');
  const path = `/v1/links/${m.net}/send`;
  const body = JSON.stringify(m);
  const sig = signBridgeRequest(appKey, 'POST', path, {}, tsMs, installId, body);
  return { method: 'POST', path, body, headers: { 'content-type': 'application/json', 'x-umb-ts': String(tsMs), 'x-umb-install': installId, 'x-umb-sig': sig } };
}
