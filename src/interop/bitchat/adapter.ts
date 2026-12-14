/**
 * BitChat adapter — translates BitChat PUBLIC traffic (announce 0x01, public message 0x02, fragments 0x20 of those)
 * to/from our interop model. Everything else (Noise handshakes/encrypted DMs, courier envelopes, files, voice, sync,
 * group messages, board posts…) is ignored: we never decrypt, and never relay types we do not understand.
 */
import { sha256 } from '@noble/hashes/sha256';
import * as Crypto from 'expo-crypto';
import { base64ToBytes, bytesToBase64 } from '@/engines/BeaconProtocol';
import type { AdapterEvent, ForeignMeshAdapter, ForeignTunnelBody } from '../types';
import { TUNNEL_MAX_RAW_BYTES } from '../types';
import { decodeAnnouncement, encodeAnnouncement } from './announce';
import { BITCHAT_DEFAULT_FRAGMENT_SIZE, BITCHAT_MAX_TTL, BitchatType } from './constants';
import { FragmentReassembler, fragmentPacket } from './fragment';
import { BitchatIdentity, peerIdFromNoiseKey, signPacket, verifyPacket } from './identity';
import { BitchatPacket, decodePacket, encodePacket, isBroadcastRecipient } from './packet';

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const utf8 = new TextDecoder('utf-8', { fatal: true });
const enc = new TextEncoder();

/** BitChat accepts public broadcasts up to 6 h old; we tunnel only fresh traffic to bound replay. */
export const TUNNEL_MAX_AGE_MS = 15 * 60_000;
export const MAX_FUTURE_SKEW_MS = 5 * 60_000;
/** Our own originated public posts: BitChat originates at 7; we start lower to stay polite in dense crowds. */
export const GATEWAY_ORIGIN_TTL = 5;
export const MAX_PUBLIC_TEXT_CHARS = 500;
export const PEER_KEY_CACHE_MAX = 1000;

/** Packet id identical to iOS PacketIdUtil.computeId: SHA-256(type ‖ senderID ‖ BE64 timestamp ‖ payload)[0..16]. */
export function bitchatPacketId(p: BitchatPacket): string {
  const ts = new Uint8Array(8);
  let t = BigInt(p.timestamp);
  for (let i = 7; i >= 0; i--) {
    ts[i] = Number(t & 0xffn);
    t >>= 8n;
  }
  const buf = new Uint8Array(1 + p.senderID.length + 8 + p.payload.length);
  buf[0] = p.type;
  buf.set(p.senderID, 1);
  buf.set(ts, 1 + p.senderID.length);
  buf.set(p.payload, 9 + p.senderID.length);
  return hex(sha256(buf).slice(0, 16));
}

/**
 * Strip control chars (keep newline/tab), bidi overrides and invisible format chars; clamp length.
 * Keep ZWJ (U+200D) and ZWNJ (U+200C) so Urdu/Persian joining and emoji sequences stay intact.
 */
// eslint-disable-next-line no-control-regex
const INVISIBLE_FOREIGN = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u061C\u115F\u1160\u180E\u200B\u200E\u200F\u2028\u2029\u202A-\u202E\u2060-\u2064\u2066-\u206F\u3164\uFEFF\uFFA0\uFFF9-\uFFFB]|\uDB40[\uDC00-\uDC7F]/g;

export function sanitizeForeignText(s: string, max = MAX_PUBLIC_TEXT_CHARS): string {
  let nfc = s;
  try {
    nfc = s.normalize('NFC');
  } catch {
    /* ignore */
  }
  const cleaned = nfc.replace(INVISIBLE_FOREIGN, '').trim();
  return Array.from(cleaned).slice(0, max).join('');
}

interface PeerKey {
  signingKey: Uint8Array;
  nick: string;
  seenMs: number;
}

export class BitchatAdapter implements ForeignMeshAdapter {
  readonly network = 'bitchat' as const;
  readonly label = 'via BitChat';
  private reassembler = new FragmentReassembler();
  private peers = new Map<string, PeerKey>();

  constructor(
    private readonly id: BitchatIdentity,
    private readonly chunkSize = BITCHAT_DEFAULT_FRAGMENT_SIZE,
    private readonly randomBytes: (n: number) => Uint8Array = (n) => Crypto.getRandomBytes(n),
  ) {}

  get selfPeerIdHex(): string {
    return hex(this.id.peerID);
  }

  knownPeer(peerIdHex: string): { nick: string } | undefined {
    const p = this.peers.get(peerIdHex);
    return p ? { nick: p.nick } : undefined;
  }

  private frames(p: BitchatPacket): Uint8Array[] {
    const whole = encodePacket(p);
    if (whole.length <= this.chunkSize) return [whole];
    return fragmentPacket(p, this.randomBytes(8), this.chunkSize).map((f) => encodePacket(f));
  }

  private tunnelFor(p: BitchatPacket, fid: string, nowMs: number): ForeignTunnelBody | null {
    // TTL: the hop that reached us counts; ttl<=1 means "last hop", so it must not travel further.
    if (p.ttl <= 1) return null;
    if (nowMs - p.timestamp > TUNNEL_MAX_AGE_MS || p.timestamp - nowMs > MAX_FUTURE_SKEW_MS) return null;
    // A source route is covered by the signature and names hops we cannot honour, so routed packets stay local.
    if (p.route && p.route.length) return null;
    const raw = encodePacket({ ...p, isRSR: false });
    if (raw.length > TUNNEL_MAX_RAW_BYTES) return null;
    return { k: 'ftun', net: 'bitchat', fid, raw: bytesToBase64(raw), hl: Math.min(p.ttl - 1, BITCHAT_MAX_TTL), gw: [] };
  }

  private learnAnnounce(p: BitchatPacket, nowMs: number): { senderId: string; nick: string } | null {
    const a = decodeAnnouncement(p.payload);
    if (!a) return null;
    // The sender id must be derived from the announced Noise key, and the packet signed by the announced Ed25519 key.
    if (hex(peerIdFromNoiseKey(a.noisePublicKey)) !== hex(p.senderID)) return null;
    if (!verifyPacket(p, a.signingPublicKey)) return null;
    const senderId = hex(p.senderID);
    const nick = sanitizeForeignText(a.nickname, 32) || 'anon';
    if (!this.peers.has(senderId) && this.peers.size >= PEER_KEY_CACHE_MAX) {
      const oldest = this.peers.keys().next().value;
      if (oldest !== undefined) this.peers.delete(oldest);
    }
    this.peers.delete(senderId);
    this.peers.set(senderId, { signingKey: a.signingPublicKey, nick, seenMs: nowMs });
    return { senderId, nick };
  }

  private handlePacket(p: BitchatPacket, nowMs: number, fromTunnel: boolean): AdapterEvent[] {
    if (!isBroadcastRecipient(p.recipientID)) return [{ kind: 'ignored', reason: 'directed' }];
    if (hex(p.senderID) === this.selfPeerIdHex) return [{ kind: 'ignored', reason: 'self' }];
    const fid = bitchatPacketId(p);
    if (p.type === BitchatType.announce) {
      const r = this.learnAnnounce(p, nowMs);
      if (!r) return [{ kind: 'ignored', reason: 'bad-announce' }];
      return [{ kind: 'peer', network: 'bitchat', senderId: r.senderId, nick: r.nick, tunnel: fromTunnel ? null : this.tunnelFor(p, fid, nowMs) }];
    }
    if (p.type === BitchatType.message) {
      let text: string;
      try {
        text = sanitizeForeignText(utf8.decode(p.payload));
      } catch {
        return [{ kind: 'ignored', reason: 'bad-utf8' }];
      }
      if (!text) return [{ kind: 'ignored', reason: 'empty' }];
      const senderId = hex(p.senderID);
      const peer = this.peers.get(senderId);
      const verified = !!peer && verifyPacket(p, peer.signingKey);
      // Same rule as BitChat itself: public messages must carry a signature; if we know the key it must verify.
      if (!p.signature || (peer && !verified)) return [{ kind: 'ignored', reason: 'bad-signature' }];
      return [
        {
          kind: 'message',
          msg: { network: 'bitchat', foreignId: fid, senderId, senderNick: peer?.nick ?? `anon${senderId.slice(0, 4)}`, text, timestampMs: p.timestamp, verified },
          tunnel: fromTunnel ? null : this.tunnelFor(p, fid, nowMs),
        },
      ];
    }
    return [{ kind: 'ignored', reason: `type-0x${p.type.toString(16)}` }];
  }

  ingest(raw: Uint8Array, nowMs: number): AdapterEvent[] {
    const p = decodePacket(raw);
    if (!p) return [{ kind: 'ignored', reason: 'decode' }];
    if (p.type === BitchatType.fragment) {
      if (!isBroadcastRecipient(p.recipientID)) return [{ kind: 'ignored', reason: 'directed' }];
      const orig = p.payload[12];
      if (orig !== BitchatType.message && orig !== BitchatType.announce) return [{ kind: 'ignored', reason: 'fragment-type' }];
      const whole = this.reassembler.add(p, nowMs);
      return whole ? this.handlePacket(whole, nowMs, false) : [];
    }
    return this.handlePacket(p, nowMs, false);
  }

  /** Used by the gateway for UI display of tunnelled traffic (no re-tunnelling). */
  ingestTunnel(body: ForeignTunnelBody, nowMs: number): AdapterEvent[] {
    const p = decodePacket(base64ToBytes(body.raw));
    if (!p || bitchatPacketId(p) !== body.fid) return [{ kind: 'ignored', reason: 'tunnel-mismatch' }];
    return this.handlePacket(p, nowMs, true);
  }

  reemit(body: ForeignTunnelBody, nowMs: number): Uint8Array[] | null {
    if (body.hl < 1) return null;
    const p = decodePacket(base64ToBytes(body.raw));
    if (!p || bitchatPacketId(p) !== body.fid) return null;
    if (p.type !== BitchatType.message && p.type !== BitchatType.announce) return null;
    if (!p.signature || !isBroadcastRecipient(p.recipientID)) return null;
    if (nowMs - p.timestamp > TUNNEL_MAX_AGE_MS || p.timestamp - nowMs > MAX_FUTURE_SKEW_MS) return null;
    // TTL is outside the signature, so the original stays valid with the remaining hop budget.
    return this.frames({ ...p, ttl: Math.min(body.hl, BITCHAT_MAX_TTL) });
  }

  buildAnnounce(nickname: string, nowMs: number): Uint8Array[] {
    const payload = encodeAnnouncement({
      nickname: sanitizeForeignText(nickname, 32) || 'pilgrim',
      noisePublicKey: this.id.noisePublicKey,
      signingPublicKey: this.id.signingPublicKey,
    });
    const p = signPacket({ version: 1, type: BitchatType.announce, ttl: GATEWAY_ORIGIN_TTL, timestamp: nowMs, senderID: this.id.peerID, payload }, this.id);
    return this.frames(p);
  }

  buildPublicMessage(text: string, nowMs: number): { frames: Uint8Array[]; tunnel: ForeignTunnelBody } | null {
    const clean = sanitizeForeignText(text);
    if (!clean) return null;
    const p = signPacket(
      { version: 1, type: BitchatType.message, ttl: GATEWAY_ORIGIN_TTL, timestamp: nowMs, senderID: this.id.peerID, payload: enc.encode(clean) },
      this.id,
    );
    const fid = bitchatPacketId(p);
    const raw = encodePacket(p);
    return { frames: this.frames(p), tunnel: { k: 'ftun', net: 'bitchat', fid, raw: bytesToBase64(raw), hl: GATEWAY_ORIGIN_TTL - 1, gw: [] } };
  }
}
