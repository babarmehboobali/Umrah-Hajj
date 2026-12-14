/**
 * BitChat BinaryProtocol v1/v2 codec — clean-room TypeScript from the PUBLIC-DOMAIN iOS source
 * (permissionlesstech/bitchat @ 04995f68, localPackages/BitFoundation/Sources/BitFoundation/BinaryProtocol.swift,
 * BitchatPacket.swift, MessagePadding.swift). Pure logic; no React Native imports.
 *
 *   Header v1 (14 B): version(1) type(1) ttl(1) timestamp_ms(8, BE) flags(1) payloadLength(2, BE)
 *   Header v2 (16 B): same but payloadLength is 4 bytes
 *   then senderID(8) [recipientID(8) if flag 0x01] [v2 route: count(1) + 8*count if flag 0x08]
 *   [originalSize(2|4) if compressed 0x04] payload [signature(64) if flag 0x02]  [+ optional PKCS#7 pad]
 *   payloadLength counts payload (+ originalSize field when compressed) but NOT the route.
 */
import {
  BitchatFlags,
  FLAGS_OFFSET,
  MAX_DEFLATE_RATIO,
  PAD_BLOCK_SIZES,
  RECIPIENT_ID_SIZE,
  SENDER_ID_SIZE,
  SIGNATURE_SIZE,
  V1_HEADER_SIZE,
  V2_HEADER_SIZE,
  maxPayloadBytes,
} from './constants';
import { inflateRaw } from './inflate';

export interface BitchatPacket {
  version: 1 | 2;
  type: number;
  ttl: number;
  /** Unix milliseconds (UInt64 on the wire; JS number is exact up to 2^53). */
  timestamp: number;
  senderID: Uint8Array; // 8 bytes
  recipientID?: Uint8Array; // 8 bytes
  payload: Uint8Array;
  signature?: Uint8Array; // 64 bytes (Ed25519)
  route?: Uint8Array[]; // v2 only, 8-byte hops
  isRSR?: boolean;
}

// The signature covers the received encoding, including the DEFLATE stream and original-size field.
const receivedCompressedPayloads = new WeakMap<
  Uint8Array,
  { version: BitchatPacket['version']; wire: Uint8Array; decoded: Uint8Array }
>();

function fixed(src: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  out.set(src.subarray(0, size));
  return out;
}

/** PKCS#7-style pad to the smallest of 256/512/1024/2048 that fits size+16, only when the shortfall is 1..255. */
export function optimalBlockSize(size: number): number {
  const total = size + 16;
  for (const b of PAD_BLOCK_SIZES) if (total <= b) return b;
  return size;
}

export function pad(data: Uint8Array, target: number): Uint8Array {
  const need = target - data.length;
  if (need <= 0 || need > 255) return data;
  const out = new Uint8Array(target);
  out.set(data);
  out.fill(need, data.length);
  return out;
}

export function unpad(data: Uint8Array): Uint8Array {
  if (data.length === 0) return data;
  const last = data[data.length - 1]!;
  if (last === 0 || last > data.length) return data;
  for (let i = data.length - last; i < data.length; i++) if (data[i] !== last) return data;
  return data.subarray(0, data.length - last);
}

/** Encodes a packet. New payloads are uncompressed. Received compressed payloads retain their exact encoding. */
export function encodePacket(p: BitchatPacket, padding = false): Uint8Array {
  const v = p.version;
  if (v !== 1 && v !== 2) throw new Error('bitchat: bad version');
  const route = v === 2 ? (p.route ?? []).map((h) => fixed(h, SENDER_ID_SIZE)) : [];
  if (route.length > 255) throw new Error('bitchat: route too long');
  const received = receivedCompressedPayloads.get(p.payload);
  // Payloads are mutable. Authenticate the current content if a caller has edited the decoded bytes.
  const compressed = received?.version === v && p.payload.every((byte, i) => byte === received.decoded[i]);
  const wirePayload = compressed ? received.wire : p.payload;
  const payloadLen = wirePayload.length;
  if (v === 1 && payloadLen > 0xffff) throw new Error('bitchat: payload too large for v1');
  const headerSize = v === 2 ? V2_HEADER_SIZE : V1_HEADER_SIZE;
  const size =
    headerSize +
    SENDER_ID_SIZE +
    (p.recipientID ? RECIPIENT_ID_SIZE : 0) +
    (route.length ? 1 + route.length * SENDER_ID_SIZE : 0) +
    payloadLen +
    (p.signature ? SIGNATURE_SIZE : 0);
  const out = new Uint8Array(size);
  let o = 0;
  out[o++] = v;
  out[o++] = p.type & 0xff;
  out[o++] = p.ttl & 0xff;
  const ts = BigInt(Math.max(0, Math.floor(p.timestamp)));
  for (let s = 56n; s >= 0n; s -= 8n) out[o++] = Number((ts >> s) & 0xffn);
  let flags = 0;
  if (p.recipientID) flags |= BitchatFlags.hasRecipient;
  if (p.signature) flags |= BitchatFlags.hasSignature;
  if (compressed) flags |= BitchatFlags.isCompressed;
  if (route.length) flags |= BitchatFlags.hasRoute;
  if (p.isRSR) flags |= BitchatFlags.isRSR;
  out[o++] = flags;
  if (v === 2) {
    out[o++] = (payloadLen >>> 24) & 0xff;
    out[o++] = (payloadLen >>> 16) & 0xff;
  }
  out[o++] = (payloadLen >>> 8) & 0xff;
  out[o++] = payloadLen & 0xff;
  out.set(fixed(p.senderID, SENDER_ID_SIZE), o);
  o += SENDER_ID_SIZE;
  if (p.recipientID) {
    out.set(fixed(p.recipientID, RECIPIENT_ID_SIZE), o);
    o += RECIPIENT_ID_SIZE;
  }
  if (route.length) {
    out[o++] = route.length;
    for (const h of route) {
      out.set(h, o);
      o += SENDER_ID_SIZE;
    }
  }
  out.set(wirePayload, o);
  o += payloadLen;
  if (p.signature) out.set(fixed(p.signature, SIGNATURE_SIZE), o);
  return padding ? pad(out, optimalBlockSize(out.length)) : out;
}

/**
 * The Ed25519 signing pre-image: the packet re-encoded with ttl=0, isRSR cleared, signature omitted (so flag 0x02
 * is CLEAR), then PKCS#7-padded. Matches docs/courier-test-vectors.json "packetSigning".
 */
export function signingPreimage(p: BitchatPacket): Uint8Array {
  return encodePacket({ ...p, ttl: 0, isRSR: false, signature: undefined }, true);
}

function decodeCore(raw: Uint8Array): BitchatPacket | null {
  if (raw.length < V1_HEADER_SIZE + SENDER_ID_SIZE) return null;
  let o = 0;
  const need = (n: number) => o + n <= raw.length;
  const version = raw[o++]!;
  if (version !== 1 && version !== 2) return null;
  const headerSize = version === 2 ? V2_HEADER_SIZE : V1_HEADER_SIZE;
  if (raw.length < headerSize + SENDER_ID_SIZE) return null;
  const type = raw[o++]!;
  const ttl = raw[o++]!;
  let ts = 0n;
  for (let i = 0; i < 8; i++) ts = (ts << 8n) | BigInt(raw[o++]!);
  if (ts > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  const flags = raw[o++]!;
  const hasRecipient = (flags & BitchatFlags.hasRecipient) !== 0;
  const hasSignature = (flags & BitchatFlags.hasSignature) !== 0;
  const isCompressed = (flags & BitchatFlags.isCompressed) !== 0;
  const hasRoute = version >= 2 && (flags & BitchatFlags.hasRoute) !== 0;
  const isRSR = (flags & BitchatFlags.isRSR) !== 0;
  let payloadLength: number;
  if (version === 2) {
    payloadLength = ((raw[o]! << 24) >>> 0) + (raw[o + 1]! << 16) + (raw[o + 2]! << 8) + raw[o + 3]!;
    o += 4;
  } else {
    payloadLength = (raw[o]! << 8) | raw[o + 1]!;
    o += 2;
  }
  if (!need(SENDER_ID_SIZE)) return null;
  const senderID = raw.slice(o, o + SENDER_ID_SIZE);
  o += SENDER_ID_SIZE;
  let recipientID: Uint8Array | undefined;
  if (hasRecipient) {
    if (!need(RECIPIENT_ID_SIZE)) return null;
    recipientID = raw.slice(o, o + RECIPIENT_ID_SIZE);
    o += RECIPIENT_ID_SIZE;
  }
  let route: Uint8Array[] | undefined;
  if (hasRoute) {
    if (!need(1)) return null;
    const n = raw[o++]!;
    if (n > 0) {
      route = [];
      for (let i = 0; i < n; i++) {
        if (!need(SENDER_ID_SIZE)) return null;
        route.push(raw.slice(o, o + SENDER_ID_SIZE));
        o += SENDER_ID_SIZE;
      }
    }
  }
  const cap = maxPayloadBytes(type);
  let payload: Uint8Array;
  if (isCompressed) {
    const start = o;
    const lf = version === 2 ? 4 : 2;
    if (payloadLength < lf || !need(payloadLength)) return null;
    const originalSize =
      version === 2
        ? ((raw[o]! << 24) >>> 0) + (raw[o + 1]! << 16) + (raw[o + 2]! << 8) + raw[o + 3]!
        : (raw[o]! << 8) | raw[o + 1]!;
    o += lf;
    const compSize = payloadLength - lf;
    if (compSize <= 0 || originalSize > cap || originalSize > compSize * MAX_DEFLATE_RATIO) return null;
    try {
      payload = inflateRaw(raw.subarray(o, o + compSize), originalSize);
    } catch {
      return null;
    }
    if (payload.length !== originalSize) return null;
    o += compSize;
    receivedCompressedPayloads.set(payload, {
      version,
      wire: Uint8Array.from(raw.subarray(start, o)),
      decoded: payload.slice(),
    });
  } else {
    if (payloadLength > cap || !need(payloadLength)) return null;
    payload = raw.slice(o, o + payloadLength);
    o += payloadLength;
  }
  let signature: Uint8Array | undefined;
  if (hasSignature) {
    if (!need(SIGNATURE_SIZE)) return null;
    signature = raw.slice(o, o + SIGNATURE_SIZE);
    o += SIGNATURE_SIZE;
  }
  return {
    version: version as 1 | 2,
    type,
    ttl,
    timestamp: Number(ts),
    senderID,
    recipientID,
    payload,
    signature,
    route,
    isRSR: isRSR || undefined,
  };
}

/** Decodes as-is first; if that fails, retries after stripping PKCS#7 padding (same order as iOS). Never throws. */
export function decodePacket(raw: Uint8Array): BitchatPacket | null {
  const p = decodeCore(raw);
  if (p) return p;
  const u = unpad(raw);
  if (u === raw || u.length === raw.length) return null;
  return decodeCore(u);
}

export function flagsByte(encoded: Uint8Array): number {
  return encoded[FLAGS_OFFSET] ?? 0;
}

export const isBroadcastRecipient = (r?: Uint8Array): boolean => !r || (r.length === 8 && r.every((b) => b === 0xff));
