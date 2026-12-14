/**
 * Nostr NIP-01 events and relay messages, from the public spec (github.com/nostr-protocol/nips/blob/master/01.md).
 * id = sha256(JSON [0,pubkey,created_at,kind,tags,content]); sig = BIP-340 Schnorr over id.
 * The gateway uses a SEPARATE Nostr key (never our group or profile key).
 */
import { schnorr } from '@noble/curves/secp256k1';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { getConversationKey, encrypt as nip44Encrypt, decrypt as nip44Decrypt } from './nip44';

export interface NostrEvent {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  sig: string;
}

export type UnsignedEvent = Omit<NostrEvent, 'id' | 'sig' | 'pubkey'>;

export const KIND_TEXT_NOTE = 1;
/** NIP-17 private DMs: kind-14 rumor → kind-13 seal → kind-1059 gift wrap, all NIP-44 encrypted. */
export const KIND_DM_RUMOR = 14;
export const KIND_SEAL = 13;
export const KIND_GIFT_WRAP = 1059;

export function getPublicKey(secHex: string): string {
  return bytesToHex(schnorr.getPublicKey(secHex));
}

export function serializeForId(e: Omit<NostrEvent, 'id' | 'sig'>): string {
  return JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content]);
}

export function eventId(e: Omit<NostrEvent, 'id' | 'sig'>): string {
  return bytesToHex(sha256(new TextEncoder().encode(serializeForId(e))));
}

export function finalizeEvent(t: UnsignedEvent, secHex: string, auxRand?: Uint8Array): NostrEvent {
  const pubkey = getPublicKey(secHex);
  const base = { ...t, pubkey };
  const id = eventId(base);
  const sig = bytesToHex(schnorr.sign(hexToBytes(id), secHex, auxRand));
  return { ...base, id, sig };
}

export function verifyEvent(e: unknown): e is NostrEvent {
  if (!e || typeof e !== 'object') return false;
  const x = e as NostrEvent;
  const hex64 = /^[0-9a-f]{64}$/;
  if (!hex64.test(x.id) || !hex64.test(x.pubkey) || !/^[0-9a-f]{128}$/.test(x.sig)) return false;
  if (!Number.isInteger(x.created_at) || !Number.isInteger(x.kind) || typeof x.content !== 'string') return false;
  if (!Array.isArray(x.tags) || !x.tags.every((t) => Array.isArray(t) && t.every((s) => typeof s === 'string'))) return false;
  if (eventId(x) !== x.id) return false;
  try {
    return schnorr.verify(x.sig, x.id, x.pubkey);
  } catch {
    return false;
  }
}

export function textNote(content: string, createdAt: number, tags: string[][] = []): UnsignedEvent {
  return { kind: KIND_TEXT_NOTE, created_at: createdAt, tags, content };
}

export interface Rumor {
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  id: string;
}

export interface WrapRandomness {
  /** 32-byte secret for the one-time gift-wrap key */
  ephemeralSecret: Uint8Array;
  sealNonce: Uint8Array;
  wrapNonce: Uint8Array;
  /** seconds to subtract from created_at for seal/wrap (NIP-59 recommends up to 2 days of jitter) */
  sealJitter: number;
  wrapJitter: number;
}

/** NIP-17 / NIP-59: build a gift-wrapped private DM to `recipientPubHex`. */
export function giftWrapDm(senderSecHex: string, recipientPubHex: string, text: string, now: number, r: WrapRandomness): NostrEvent {
  const senderPub = getPublicKey(senderSecHex);
  const rumorBase = { pubkey: senderPub, created_at: now, kind: KIND_DM_RUMOR, tags: [['p', recipientPubHex]], content: text };
  const rumor: Rumor = { ...rumorBase, id: eventId(rumorBase) };
  const seal = finalizeEvent(
    { kind: KIND_SEAL, created_at: now - r.sealJitter, tags: [], content: nip44Encrypt(JSON.stringify(rumor), getConversationKey(senderSecHex, recipientPubHex), r.sealNonce) },
    senderSecHex,
  );
  const eph = bytesToHex(r.ephemeralSecret);
  return finalizeEvent(
    { kind: KIND_GIFT_WRAP, created_at: now - r.wrapJitter, tags: [['p', recipientPubHex]], content: nip44Encrypt(JSON.stringify(seal), getConversationKey(eph, recipientPubHex), r.wrapNonce) },
    eph,
  );
}

/** Unwraps a gift wrap addressed to us. Verifies the seal signature and that the rumor author equals the seal signer. */
export function unwrapDm(recipientSecHex: string, wrap: NostrEvent): { from: string; text: string; createdAt: number } | null {
  try {
    if (wrap.kind !== KIND_GIFT_WRAP || !verifyEvent(wrap)) return null;
    const seal = JSON.parse(nip44Decrypt(wrap.content, getConversationKey(recipientSecHex, wrap.pubkey))) as unknown;
    if (!verifyEvent(seal) || seal.kind !== KIND_SEAL) return null;
    const rumor = JSON.parse(nip44Decrypt(seal.content, getConversationKey(recipientSecHex, seal.pubkey))) as Rumor;
    if (!rumor || rumor.kind !== KIND_DM_RUMOR || rumor.pubkey !== seal.pubkey || typeof rumor.content !== 'string') return null;
    if (eventId(rumor) !== rumor.id) return null;
    return { from: seal.pubkey, text: rumor.content, createdAt: rumor.created_at };
  } catch {
    return null;
  }
}

// ------------------------------------------------------------ relay protocol (client side)
export type ClientMsg = ['EVENT', NostrEvent] | ['REQ', string, ...Record<string, unknown>[]] | ['CLOSE', string];
export type RelayMsg =
  | { type: 'EVENT'; sub: string; event: NostrEvent }
  | { type: 'OK'; id: string; ok: boolean; message: string }
  | { type: 'EOSE'; sub: string }
  | { type: 'CLOSED'; sub: string; message: string }
  | { type: 'NOTICE'; message: string }
  | { type: 'invalid' };

export function parseRelayMessage(raw: string): RelayMsg {
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return { type: 'invalid' };
  }
  if (!Array.isArray(m) || typeof m[0] !== 'string') return { type: 'invalid' };
  switch (m[0]) {
    case 'EVENT':
      return typeof m[1] === 'string' && verifyEvent(m[2]) ? { type: 'EVENT', sub: m[1], event: m[2] } : { type: 'invalid' };
    case 'OK':
      return typeof m[1] === 'string' && typeof m[2] === 'boolean' ? { type: 'OK', id: m[1], ok: m[2], message: String(m[3] ?? '') } : { type: 'invalid' };
    case 'EOSE':
      return typeof m[1] === 'string' ? { type: 'EOSE', sub: m[1] } : { type: 'invalid' };
    case 'CLOSED':
      return typeof m[1] === 'string' ? { type: 'CLOSED', sub: m[1], message: String(m[2] ?? '') } : { type: 'invalid' };
    case 'NOTICE':
      return { type: 'NOTICE', message: String(m[1] ?? '') };
    default:
      return { type: 'invalid' };
  }
}

/** Minimal WebSocket shape so the client is testable and works with RN's global WebSocket. */
export interface WsLike {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: ((e: unknown) => void) | null;
}

export class NostrRelayClient {
  private ws: WsLike | null = null;
  private pending = new Map<string, (ok: boolean, msg: string) => void>();

  constructor(
    private readonly url: string,
    private readonly connect: (url: string) => WsLike,
    private readonly onEvent: (sub: string, e: NostrEvent) => void,
    private readonly onClosed?: () => void,
  ) {
    if (!/^wss:\/\//.test(url)) throw new Error('nostr: relays must use wss://');
  }

  open(): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = this.connect(this.url);
      this.ws = ws;
      ws.onopen = () => resolve();
      ws.onerror = (e) => reject(e);
      ws.onclose = () => {
        for (const [, cb] of this.pending) cb(false, 'closed');
        this.pending.clear();
        this.ws = null;
        this.onClosed?.();
      };
      ws.onmessage = (ev) => {
        if (typeof ev.data !== 'string' || ev.data.length > 256_000) return;
        const m = parseRelayMessage(ev.data);
        if (m.type === 'EVENT') this.onEvent(m.sub, m.event);
        else if (m.type === 'OK') {
          this.pending.get(m.id)?.(m.ok, m.message);
          this.pending.delete(m.id);
        }
      };
    });
  }

  publish(e: NostrEvent, timeoutMs = 8000): Promise<{ ok: boolean; message: string }> {
    const ws = this.ws;
    if (!ws) return Promise.resolve({ ok: false, message: 'not connected' });
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        this.pending.delete(e.id);
        resolve({ ok: false, message: 'timeout' });
      }, timeoutMs);
      this.pending.set(e.id, (ok, message) => {
        clearTimeout(t);
        resolve({ ok, message });
      });
      ws.send(JSON.stringify(['EVENT', e]));
    });
  }

  subscribe(sub: string, filter: Record<string, unknown>): void {
    this.ws?.send(JSON.stringify(['REQ', sub, filter]));
  }

  close(): void {
    this.ws?.close();
  }
}
