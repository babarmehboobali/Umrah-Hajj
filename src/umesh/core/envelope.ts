/**
 * UME1 — the unified mesh envelope. One format for device-addressed traffic of both applications, whichever way it
 * travels (Bluetooth, Wi-Fi, a stranger's phone, the hub's mailbox).
 *
 * A relay can check everything it needs — integrity, age, hop and copy budgets, size — and nothing else:
 *   - the body is sealed to the recipient's X25519 key (ephemeral-static ECDH → HKDF → XChaCha20-Poly1305);
 *   - the origin is a key that differs per sender–recipient pair and per UTC day (identity.pairOrigin); the real
 *     sender is named only inside the seal, by a certificate of its long-term key that names the recipient;
 *   - the destination is the recipient's inbox address of that day, not a device id;
 *   - where the receipt should go (the sender's own inbox address) is inside the seal too. In clear, a packet
 *     therefore carries nothing that is the same in two packets one device sends to two different people.
 * The application's own end-to-end ciphertext goes in as an opaque payload. Holding a packet of the other
 * application therefore gives a relay no plaintext and no long-term identifier.
 *
 * Delivery receipts are hash pre-images: the sender puts H(r) in the signed header and r inside the seal. Only a
 * device that opened the seal can publish r, any relay holding the packet can check it and drop its copy, and the
 * sender marks a message "delivered" only when it sees its own r come back.
 *
 * Two names for a packet, on purpose. The message id (`id`) is what sender and recipient talk about: receipts and
 * delivery status refer to it. The packet key (`key`) is what everyone who merely handles packets uses to tell
 * them apart — seen-lists, relay storage, inventories, acknowledgements, the hub's mailbox. It is a digest of the
 * packet's signed content, so a different packet that carries the same message id (which anyone who saw the id can
 * make) is a different packet to all of them and cannot stand in the real one's place.
 *
 * Data packet (big-endian):
 *   0  "UM"  2 ver  3 kind=1 | 4 hopsLeft  5 copiesLeft            ← mutable per hop, not signed
 *   6 flags  7 app  8 prio  9 hopLimit  10 copyLimit  11 msgId[16]  27 createdMs[6]  33 lifetimeS[4]
 *   37 dstTag[16]  53 rcptCommit[16]  69 srcPk[32]  101 bodyLen[2]  103 body  … sig[64]
 * Sealed inside the body: 1 ver | senderId[16] | senderSignPk[32] | cert[64] | r[16] | retTag[16] | payloadType | payload
 * Receipt (66 bytes, self-authenticating):
 *   0 "UM" 2 ver 3 kind=2 | 4 hopsLeft 5 copiesLeft | 6 hopLimit 7 copyLimit 8 msgId[16] 24 r[16] 40 dstTag[16]
 *   56 createdMs[6] 62 lifetimeS[4]
 */
import { Reader, UmeshFormatError, Writer, concat, ctEqual, fromHex, isZero, toHex, utf8 } from './bytes';
import { aeadOpen, aeadSeal, dh, dhPublicKey, hkdf, randomBytes, sha256, verify } from './crypto';
import { type Contact, type DeviceIdentity, contactInboxId, deviceIdFromSignPk, isKnownApp, utcDay } from './identity';

export const UME_VERSION = 1;
export const KIND_DATA = 1;
export const KIND_RECEIPT = 2;

export const FLAG_BRIDGE = 0x01; // the sender allows relays to pass this packet through the internet hub
export const FLAG_EMERGENCY = 0x04; // SOS class: relays serve it from their reserved share
const KNOWN_FLAGS = FLAG_BRIDGE | FLAG_EMERGENCY;

export const PRIO_EMERGENCY = 0;
export const PRIO_SIGNAL = 1;
export const PRIO_MESSAGE = 2;
export const PRIO_BULK = 3;

/** Hard protocol bounds. A packet outside them is malformed, whatever a relay's own (tighter) policy says. */
export const LIMITS = {
  maxHops: 8,
  maxCopies: 16,
  maxLifetimeS: 7 * 24 * 3600,
  maxBodyBytes: 48 * 1024,
  futureSkewMs: 10 * 60_000,
  receiptMaxHops: 6,
  receiptMaxCopies: 4,
} as const;

export const DATA_HEADER_BYTES = 103;
export const DATA_MIN_BYTES = DATA_HEADER_BYTES + 32 + 16 + 64;
export const RECEIPT_BYTES = 66;
const SIGNED_FROM = 6;
const PKT_LABEL = utf8('umesh-pkt-v1');
const KEY_LABEL = utf8('umesh-key-v1');
const RKEY_LABEL = utf8('umesh-rkey-v1');
const CERT_LABEL = utf8('umesh-pn-cert-v1');
const RCPT_LABEL = utf8('umesh-rcpt-v1');
const SEAL_SALT = 'umesh-seal-v1';
const INNER_FIXED = 1 + 16 + 32 + 64 + 16 + 16 + 1;

export const PAYLOAD_APP = 1; // opaque application ciphertext
export const PAYLOAD_SIGNAL = 2; // connection signalling (offer / answer / candidates)
export const PAYLOAD_CONTROL = 3; // umesh control (card refresh, inbox seed rotation)

export interface DataPacket {
  kind: typeof KIND_DATA;
  /** Packet key: 16-byte digest of the signed bytes, hex. See the header comment. */
  key: string;
  hopsLeft: number;
  copiesLeft: number;
  flags: number;
  app: number;
  prio: number;
  hopLimit: number;
  copyLimit: number;
  /** msgId as hex — the de-duplication key. */
  id: string;
  createdMs: number;
  lifetimeS: number;
  dstTag: string;
  rcptCommit: Uint8Array;
  srcPk: Uint8Array;
  body: Uint8Array;
  raw: Uint8Array;
}

export interface ReceiptPacket {
  kind: typeof KIND_RECEIPT;
  /** Packet key: "r:" + 16-byte digest of message id and secret, hex. Every copy of one receipt has the same key. */
  key: string;
  hopsLeft: number;
  copiesLeft: number;
  hopLimit: number;
  copyLimit: number;
  id: string;
  r: Uint8Array;
  dstTag: string;
  createdMs: number;
  lifetimeS: number;
  raw: Uint8Array;
}

export type Packet = DataPacket | ReceiptPacket;
export type ParseResult = { ok: true; packet: Packet } | { ok: false; reason: string };

export function expiresMs(p: Pick<Packet, 'createdMs' | 'lifetimeS'>): number {
  return p.createdMs + p.lifetimeS * 1000;
}

export function receiptCommitment(r: Uint8Array): Uint8Array {
  return sha256(RCPT_LABEL, r).subarray(0, 16);
}

/** Key of a data packet from its signed bytes (everything between the two mutable counters and the signature). */
function dataKey(signedBytes: Uint8Array): string {
  return toHex(sha256(KEY_LABEL, signedBytes).subarray(0, 16));
}

/**
 * Key of a receipt. Only message id and secret go in: the other fields of a receipt are not authenticated, and
 * variations of them must not look like new receipts.
 */
function receiptKey(msgId: Uint8Array, r: Uint8Array): string {
  return 'r:' + toHex(sha256(RKEY_LABEL, msgId, r).subarray(0, 16));
}

/** The 16 bytes that stand for a packet key on a link (inventory, acknowledgement); `kind` travels next to them. */
export function keyToWire(key: string): Uint8Array {
  return fromHex(key.startsWith('r:') ? key.slice(2) : key);
}

export function keyFromWire(kind: number, bytes: Uint8Array): string {
  return kind === KIND_RECEIPT ? `r:${toHex(bytes)}` : toHex(bytes);
}

/**
 * Parses and fully validates a packet as a relay must: structure, bounds, age, and (for data) the origin signature.
 * `verifySignature: false` exists only for callers that verified the same bytes a moment ago.
 */
export function parsePacket(raw: Uint8Array, nowMs: number, opts: { verifySignature?: boolean } = {}): ParseResult {
  try {
    if (raw.length < RECEIPT_BYTES) return { ok: false, reason: 'too_short' };
    const r = new Reader(raw);
    const magic = r.bytes(2);
    if (magic[0] !== 0x55 || magic[1] !== 0x4d) return { ok: false, reason: 'bad_magic' };
    if (r.u8() !== UME_VERSION) return { ok: false, reason: 'unsupported_version' };
    const kind = r.u8();
    const hopsLeft = r.u8();
    const copiesLeft = r.u8();

    if (kind === KIND_RECEIPT) {
      if (raw.length !== RECEIPT_BYTES) return { ok: false, reason: 'bad_length' };
      const hopLimit = r.u8();
      const copyLimit = r.u8();
      const msgId = r.bytes(16);
      const rr = r.bytes(16);
      const dstTag = r.bytes(16);
      const createdMs = r.u48();
      const lifetimeS = r.u32();
      r.end();
      if (hopLimit > LIMITS.receiptMaxHops || copyLimit < 1 || copyLimit > LIMITS.receiptMaxCopies) return { ok: false, reason: 'budget_out_of_bounds' };
      if (hopsLeft > hopLimit || copiesLeft < 1 || copiesLeft > copyLimit) return { ok: false, reason: 'budget_inflated' };
      const age = checkAge(createdMs, lifetimeS, nowMs);
      if (age) return { ok: false, reason: age };
      if (isZero(dstTag)) return { ok: false, reason: 'no_destination' };
      return { ok: true, packet: { kind: KIND_RECEIPT, key: receiptKey(msgId, rr), hopsLeft, copiesLeft, hopLimit, copyLimit, id: toHex(msgId), r: rr, dstTag: toHex(dstTag), createdMs, lifetimeS, raw } };
    }

    if (kind !== KIND_DATA) return { ok: false, reason: 'unknown_kind' };
    if (raw.length < DATA_MIN_BYTES) return { ok: false, reason: 'too_short' };
    const flags = r.u8();
    const app = r.u8();
    const prio = r.u8();
    const hopLimit = r.u8();
    const copyLimit = r.u8();
    const msgId = r.bytes(16);
    const createdMs = r.u48();
    const lifetimeS = r.u32();
    const dstTag = r.bytes(16);
    const rcptCommit = r.bytes(16);
    const srcPk = r.bytes(32);
    const bodyLen = r.u16();
    if (bodyLen > LIMITS.maxBodyBytes || bodyLen < 32 + 16) return { ok: false, reason: 'body_out_of_bounds' };
    if (raw.length !== DATA_HEADER_BYTES + bodyLen + 64) return { ok: false, reason: 'bad_length' };
    const body = r.bytes(bodyLen);
    const sig = r.bytes(64);
    r.end();

    if ((flags & ~KNOWN_FLAGS) !== 0) return { ok: false, reason: 'unknown_flags' };
    if (!isKnownApp(app)) return { ok: false, reason: 'unknown_app' };
    if (prio > PRIO_BULK) return { ok: false, reason: 'bad_priority' };
    if (hopLimit > LIMITS.maxHops || copyLimit < 1 || copyLimit > LIMITS.maxCopies) return { ok: false, reason: 'budget_out_of_bounds' };
    if (hopsLeft > hopLimit || copiesLeft < 1 || copiesLeft > copyLimit) return { ok: false, reason: 'budget_inflated' };
    if (isZero(dstTag)) return { ok: false, reason: 'no_destination' };
    const age = checkAge(createdMs, lifetimeS, nowMs);
    if (age) return { ok: false, reason: age };
    if (opts.verifySignature !== false) {
      const signed = concat(PKT_LABEL, raw.subarray(SIGNED_FROM, DATA_HEADER_BYTES + bodyLen));
      if (!verify(srcPk, signed, sig)) return { ok: false, reason: 'bad_signature' };
    }
    return {
      ok: true,
      packet: {
        kind: KIND_DATA, key: dataKey(raw.subarray(SIGNED_FROM, DATA_HEADER_BYTES + bodyLen)), hopsLeft, copiesLeft, flags, app, prio, hopLimit, copyLimit, id: toHex(msgId), createdMs, lifetimeS,
        dstTag: toHex(dstTag), rcptCommit, srcPk, body, raw,
      },
    };
  } catch (e) {
    if (e instanceof UmeshFormatError) return { ok: false, reason: 'malformed' };
    throw e;
  }
}

function checkAge(createdMs: number, lifetimeS: number, nowMs: number): string | null {
  if (lifetimeS < 1 || lifetimeS > LIMITS.maxLifetimeS) return 'lifetime_out_of_bounds';
  if (createdMs > nowMs + LIMITS.futureSkewMs) return 'from_the_future';
  if (nowMs >= createdMs + lifetimeS * 1000) return 'expired';
  return null;
}

/** A copy of the packet with new per-hop counters (the only bytes a relay may change). */
export function withBudgets<P extends Packet>(p: P, hopsLeft: number, copiesLeft: number): P {
  if (hopsLeft < 0 || hopsLeft > p.hopLimit || copiesLeft < 1 || copiesLeft > p.copyLimit) throw new UmeshFormatError('budget out of range');
  const raw = p.raw.slice();
  raw[4] = hopsLeft;
  raw[5] = copiesLeft;
  return { ...p, hopsLeft, copiesLeft, raw };
}

// ------------------------------------------------------------------ building (origin)
export interface BuildPacketOptions {
  identity: DeviceIdentity;
  app: number;
  to: Pick<Contact, 'signPk' | 'dhPk' | 'inboxSeed'>;
  payload: Uint8Array;
  payloadType?: number;
  nowMs: number;
  lifetimeS: number;
  prio?: number;
  hopLimit?: number;
  copyLimit?: number;
  /** The user allowed this message to cross the internet through a relay's connection. */
  bridge?: boolean;
  emergency?: boolean;
  /** Ask for a delivery receipt (default true). */
  receipt?: boolean;
}

export interface BuiltPacket {
  packet: DataPacket;
  /** Keep until the receipt arrives: a receipt is genuine only if it carries exactly this value. */
  receiptSecret: Uint8Array | null;
}

export function buildDataPacket(o: BuildPacketOptions): BuiltPacket {
  const day = utcDay(o.nowMs);
  const pn = o.identity.pairOrigin(o.to, day, 'out');
  const wantReceipt = o.receipt !== false;
  const msgId = randomBytes(16);
  const r = wantReceipt ? randomBytes(16) : new Uint8Array(16);
  const hopLimit = clampInt(o.hopLimit ?? 4, 0, LIMITS.maxHops);
  const copyLimit = clampInt(o.copyLimit ?? 6, 1, LIMITS.maxCopies);
  const lifetimeS = clampInt(o.lifetimeS, 1, LIMITS.maxLifetimeS);
  const flags = (o.bridge ? FLAG_BRIDGE : 0) | (o.emergency ? FLAG_EMERGENCY : 0);
  const prio = clampInt(o.prio ?? (o.emergency ? PRIO_EMERGENCY : PRIO_MESSAGE), 0, PRIO_BULK);

  // The certificate names the recipient: the origin key is shared by the two ends of a pair, so without the name
  // a recipient could re-address what it received to a third device under the sender's name.
  const cert = o.identity.sign(concat(CERT_LABEL, pn.pk, msgId, o.to.signPk));
  const inner = new Writer()
    .u8(1)
    .fixed(fromHex(o.identity.deviceId), 16)
    .fixed(o.identity.signPk, 32)
    .fixed(cert, 64)
    .fixed(r, 16)
    .fixed(wantReceipt ? fromHex(o.identity.inboxId(day)) : new Uint8Array(16), 16)
    .u8(o.payloadType ?? PAYLOAD_APP)
    .raw(o.payload)
    .done();
  const bodyLen = 32 + inner.length + 16;
  if (bodyLen > LIMITS.maxBodyBytes) throw new UmeshFormatError('payload too large');

  const header = new Writer()
    .raw(utf8('UM'))
    .u8(UME_VERSION)
    .u8(KIND_DATA)
    .u8(hopLimit)
    .u8(copyLimit)
    .u8(flags)
    .u8(o.app)
    .u8(prio)
    .u8(hopLimit)
    .u8(copyLimit)
    .fixed(msgId, 16)
    .u48(o.nowMs)
    .u32(lifetimeS)
    .fixed(fromHex(contactInboxId(o.to, day)), 16)
    .fixed(wantReceipt ? receiptCommitment(r) : new Uint8Array(16), 16)
    .fixed(pn.pk, 32)
    .u16(bodyLen)
    .done();

  const eph = randomBytes(32);
  const ephPk = dhPublicKey(eph);
  const okm = hkdf(dh(eph, o.to.dhPk), SEAL_SALT, concat(ephPk, o.to.dhPk), 56);
  const ct = aeadSeal(okm.subarray(0, 32), okm.subarray(32, 56), inner, header.subarray(SIGNED_FROM));
  const body = concat(ephPk, ct);
  const sig = pn.sign(concat(PKT_LABEL, header.subarray(SIGNED_FROM), body));
  const raw = concat(header, body, sig);
  const parsed = parsePacket(raw, o.nowMs, { verifySignature: false });
  if (!parsed.ok || parsed.packet.kind !== KIND_DATA) throw new UmeshFormatError(`internal: built packet does not parse (${parsed.ok ? 'kind' : parsed.reason})`);
  return { packet: parsed.packet, receiptSecret: wantReceipt ? r : null };
}

function clampInt(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.floor(Number.isFinite(v) ? v : lo)));
}

// ------------------------------------------------------------------ opening (recipient)
export interface OpenedPacket {
  senderDeviceId: string;
  senderSignPk: Uint8Array;
  payloadType: number;
  payload: Uint8Array;
  /** Value to publish in the receipt; null when the sender did not ask for one. */
  receiptSecret: Uint8Array | null;
  /** Where the receipt goes (the sender's inbox address of the day); null when no receipt was asked for. */
  returnTag: string | null;
}

/**
 * Opens a packet addressed to this device. null = not for us or not authentic. The caller should have parsed the
 * packet (signature checked) first; this additionally proves which long-term device stands behind the pseudonym.
 */
export function openDataPacket(p: DataPacket, identity: DeviceIdentity): OpenedPacket | null {
  if (p.body.length < 32 + INNER_FIXED + 16) return null;
  const ephPk = p.body.subarray(0, 32);
  let shared: Uint8Array;
  try {
    shared = identity.dh(ephPk);
  } catch {
    return null;
  }
  const okm = hkdf(shared, SEAL_SALT, concat(ephPk, identity.dhPk), 56);
  const aad = p.raw.subarray(SIGNED_FROM, DATA_HEADER_BYTES);
  const inner = aeadOpen(okm.subarray(0, 32), okm.subarray(32, 56), p.body.subarray(32), aad);
  if (!inner || inner.length < INNER_FIXED) return null;
  try {
    const r = new Reader(inner);
    if (r.u8() !== 1) return null;
    const senderId = toHex(r.bytes(16));
    const senderSignPk = r.bytes(32);
    const cert = r.bytes(64);
    const secret = r.bytes(16);
    const ret = r.bytes(16);
    const payloadType = r.u8();
    const payload = r.rest();
    if (deviceIdFromSignPk(senderSignPk) !== senderId) return null;
    if (!verify(senderSignPk, concat(CERT_LABEL, p.srcPk, fromHex(p.id), identity.signPk), cert)) return null;
    const wantsReceipt = !isZero(p.rcptCommit);
    if (wantsReceipt && !ctEqual(receiptCommitment(secret), p.rcptCommit)) return null;
    const canAnswer = wantsReceipt && !isZero(ret);
    return { senderDeviceId: senderId, senderSignPk, payloadType, payload, receiptSecret: canAnswer ? secret : null, returnTag: canAnswer ? toHex(ret) : null };
  } catch (e) {
    if (e instanceof UmeshFormatError) return null;
    throw e;
  }
}

// ------------------------------------------------------------------ receipts
export function buildReceipt(p: DataPacket, receiptSecret: Uint8Array, nowMs: number, returnTag: string): ReceiptPacket {
  if (receiptSecret.length !== 16) throw new UmeshFormatError('bad receipt secret');
  const ret = fromHex(returnTag);
  if (ret.length !== 16 || isZero(ret)) throw new UmeshFormatError('bad return address');
  const remainingS = Math.max(60, Math.min(LIMITS.maxLifetimeS, Math.ceil((expiresMs(p) - nowMs) / 1000)));
  const hop = Math.min(LIMITS.receiptMaxHops, Math.max(1, p.hopLimit));
  const copies = Math.min(LIMITS.receiptMaxCopies, Math.max(1, p.copyLimit));
  const raw = new Writer()
    .raw(utf8('UM'))
    .u8(UME_VERSION)
    .u8(KIND_RECEIPT)
    .u8(hop)
    .u8(copies)
    .u8(hop)
    .u8(copies)
    .fixed(fromHex(p.id), 16)
    .fixed(receiptSecret, 16)
    .fixed(ret, 16)
    .u48(nowMs)
    .u32(remainingS)
    .done();
  return { kind: KIND_RECEIPT, key: receiptKey(fromHex(p.id), receiptSecret), hopsLeft: hop, copiesLeft: copies, hopLimit: hop, copyLimit: copies, id: p.id, r: receiptSecret, dstTag: returnTag, createdMs: nowMs, lifetimeS: remainingS, raw };
}

/** True when the receipt proves that the recipient of `p` opened it. Any relay holding `p` can run this. */
export function receiptProves(p: Pick<DataPacket, 'id' | 'rcptCommit'>, receipt: Pick<ReceiptPacket, 'id' | 'r'>): boolean {
  return p.id === receipt.id && !isZero(p.rcptCommit) && ctEqual(receiptCommitment(receipt.r), p.rcptCommit);
}
