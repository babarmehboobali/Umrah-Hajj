/**
 * UMH1 — the neighbour link handshake (a SIGMA-I style signed Diffie-Hellman, the pattern behind IKE and TLS 1.3).
 *
 *   H1  I → R   ver, minVer, app, caps, ephI, nonceI                               (clear)
 *   H2  R → I   ver, minVer, app, caps, ephR, nonceR, box_R{ pnPkR, sigR, hintsR }
 *   H3  I → R   box_I{ pnPkI, sigI, hintsI }
 *
 * Both sides sign the transcript with their pseudonym key of the day, so versions and capabilities cannot be
 * downgraded by someone in the middle, and neither key is visible to a passive listener. Paired devices recognise
 * each other through MAC hints bound to this handshake (see identity.friendHint); a stranger learns nothing from them.
 *
 * After the handshake every message is sealed with XChaCha20-Poly1305 under a per-direction key and a counter, and
 * a counter is accepted once (ReplayWindow).
 */
import { Reader, UmeshFormatError, Writer, concat, ctEqual, toHex, utf8 } from './bytes';
import { aeadOpen, aeadSeal, counterNonce, dh, dhPublicKey, hkdf, randomBytes, sha256, verify } from './crypto';
import { type Contact, type DeviceIdentity, FRIEND_HINT_BYTES, friendHint, isKnownApp, matchFriendHint, utcDay } from './identity';
import { ReplayWindow } from './seen';

export const PROTOCOL_VERSION = 1;
export const MIN_PROTOCOL_VERSION = 1;

/** Capability bits. A feature is used on a link only when both sides advertise it. */
export const CAP_RECEIPTS = 1 << 0;
export const CAP_INVENTORY = 1 << 1;
export const CAP_RELAY = 1 << 2; // understands carrying for others (whether it is willing is in its advert)
export const CAP_GATEWAY = 1 << 3; // understands internet bridging
export const CAP_DELEGATED_FETCH = 1 << 4;
export const CAP_DIRECT_SESSION = 1 << 5; // direct internet sessions (signalling payloads)
export const CAP_FILE_TRANSFER = 1 << 6;
export const ALL_CAPS = CAP_RECEIPTS | CAP_INVENTORY | CAP_RELAY | CAP_GATEWAY | CAP_DELEGATED_FETCH | CAP_DIRECT_SESSION | CAP_FILE_TRANSFER;

const T_H1 = 0x01;
const T_H2 = 0x02;
const T_H3 = 0x03;
export const T_RECORD = 0x10;

const H1_BYTES = 1 + 1 + 1 + 1 + 4 + 32 + 16;
const H2_CLEAR_BYTES = H1_BYTES;
const MAX_HINTS = 96;
const HINT_BUCKET = 8;
const ZERO_NONCE = new Uint8Array(24);

export interface HandshakeContext {
  identity: DeviceIdentity;
  app: number;
  caps: number;
  nowMs: number;
  /** Contacts whose devices should be recognised on this link (paired devices). */
  contacts: readonly Contact[];
}

export type HandshakeError = { ok: false; reason: string };

export interface LinkSessionInfo {
  role: 'I' | 'R';
  version: number;
  caps: number;
  peerApp: number;
  /** Peer's pseudonym key of the day; `peerId` is its short form used for budgets and logs. */
  peerPnPk: Uint8Array;
  peerId: string;
  /** The paired contact this neighbour proved to be, or null for a stranger. */
  friend: Contact | null;
  /** Value unique to this link, known to both ends (salts availability filters). */
  linkSalt: Uint8Array;
}

export class LinkSession implements LinkSessionInfo {
  readonly role: 'I' | 'R';
  readonly version: number;
  readonly caps: number;
  readonly peerApp: number;
  readonly peerPnPk: Uint8Array;
  readonly peerId: string;
  readonly friend: Contact | null;
  readonly linkSalt: Uint8Array;
  private readonly sendKey: Uint8Array;
  private readonly recvKey: Uint8Array;
  private sendCounter = 0;
  private readonly window = new ReplayWindow(128);

  constructor(info: LinkSessionInfo, sendKey: Uint8Array, recvKey: Uint8Array) {
    this.role = info.role;
    this.version = info.version;
    this.caps = info.caps;
    this.peerApp = info.peerApp;
    this.peerPnPk = info.peerPnPk;
    this.peerId = info.peerId;
    this.friend = info.friend;
    this.linkSalt = info.linkSalt;
    this.sendKey = sendKey;
    this.recvKey = recvKey;
  }

  has(cap: number): boolean {
    return (this.caps & cap) === cap;
  }

  /** Seals one link message into a record: 0x10 ‖ counter[6] ‖ ciphertext. */
  seal(plaintext: Uint8Array): Uint8Array {
    const counter = this.sendCounter++;
    const head = new Writer().u8(T_RECORD).u48(counter).done();
    return concat(head, aeadSeal(this.sendKey, counterNonce(counter), plaintext, head));
  }

  /** Opens a record; null when it is not authentic or its counter was already used. */
  open(record: Uint8Array): Uint8Array | null {
    if (record.length < 7 + 16 || record[0] !== T_RECORD) return null;
    const head = record.subarray(0, 7);
    const counter = new Reader(head.subarray(1)).u48();
    if (!this.window.check(counter)) return null;
    const pt = aeadOpen(this.recvKey, counterNonce(counter), record.subarray(7), head);
    if (!pt) return null;
    return this.window.accept(counter) ? pt : null;
  }
}

function writeHello(type: number, ctx: HandshakeContext, eph: Uint8Array, nonce: Uint8Array): Uint8Array {
  return new Writer().u8(type).u8(PROTOCOL_VERSION).u8(MIN_PROTOCOL_VERSION).u8(ctx.app).u32(ctx.caps >>> 0).fixed(eph, 32).fixed(nonce, 16).done();
}

interface Hello {
  ver: number;
  minVer: number;
  app: number;
  caps: number;
  eph: Uint8Array;
  nonce: Uint8Array;
}

function readHello(type: number, bytes: Uint8Array): Hello {
  const r = new Reader(bytes);
  if (r.u8() !== type) throw new UmeshFormatError('unexpected handshake message');
  const ver = r.u8();
  const minVer = r.u8();
  const app = r.u8();
  const caps = r.u32();
  const eph = r.bytes(32);
  const nonce = r.bytes(16);
  r.end();
  return { ver, minVer, app, caps, eph, nonce };
}

/** Highest version both sides speak, or 0 when there is none. */
export function negotiateVersion(aVer: number, aMin: number, bVer: number, bMin: number): number {
  const v = Math.min(aVer, bVer);
  return v >= Math.max(aMin, bMin) && v >= 1 ? v : 0;
}

function hintsFor(ctx: HandshakeContext, transcript: Uint8Array, role: 'I' | 'R'): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (const c of ctx.contacts) {
    if (out.length >= MAX_HINTS) break;
    try {
      out.push(friendHint(ctx.identity.pairKey(c.dhPk), transcript, role));
    } catch {
      // a contact with an unusable key is simply not recognisable
    }
  }
  // Pad with random values to a multiple of the bucket size so the list length does not reveal how many
  // contacts a device has; the order is shuffled.
  const target = Math.min(MAX_HINTS, Math.max(HINT_BUCKET, Math.ceil(out.length / HINT_BUCKET) * HINT_BUCKET));
  while (out.length < target) out.push(randomBytes(FRIEND_HINT_BYTES));
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomBytes(1)[0]! % (i + 1);
    const t = out[i]!;
    out[i] = out[j]!;
    out[j] = t;
  }
  return out;
}

function writeAuth(pnPk: Uint8Array, sig: Uint8Array, hints: Uint8Array[]): Uint8Array {
  const w = new Writer().fixed(pnPk, 32).fixed(sig, 64).u8(hints.length);
  for (const h of hints) w.fixed(h, FRIEND_HINT_BYTES);
  return w.done();
}

function readAuth(bytes: Uint8Array): { pnPk: Uint8Array; sig: Uint8Array; hints: Uint8Array[] } {
  const r = new Reader(bytes);
  const pnPk = r.bytes(32);
  const sig = r.bytes(64);
  const n = r.u8();
  if (n > MAX_HINTS) throw new UmeshFormatError('too many hints');
  const hints: Uint8Array[] = [];
  for (let i = 0; i < n; i++) hints.push(r.bytes(FRIEND_HINT_BYTES));
  r.end();
  return { pnPk, sig, hints };
}

const SIG_R = utf8('umesh-h-R');
const SIG_I = utf8('umesh-h-I');

interface Keys {
  hsR: Uint8Array;
  hsI: Uint8Array;
}

function handshakeKeys(shared: Uint8Array, t2: Uint8Array): Keys {
  const okm = hkdf(shared, t2, 'umesh-link-hs-v1', 64);
  return { hsR: okm.subarray(0, 32), hsI: okm.subarray(32, 64) };
}

function sessionKeys(shared: Uint8Array, t3: Uint8Array): { i2r: Uint8Array; r2i: Uint8Array; salt: Uint8Array } {
  const okm = hkdf(shared, t3, 'umesh-link-keys-v1', 96);
  return { i2r: okm.subarray(0, 32), r2i: okm.subarray(32, 64), salt: okm.subarray(64, 96) };
}

// ------------------------------------------------------------------ initiator
export interface InitiatorState {
  ctx: HandshakeContext;
  ephPriv: Uint8Array;
  ephPk: Uint8Array;
  h1: Uint8Array;
}

export function initiate(ctx: HandshakeContext): InitiatorState {
  const ephPriv = randomBytes(32);
  const ephPk = dhPublicKey(ephPriv);
  return { ctx, ephPriv, ephPk, h1: writeHello(T_H1, ctx, ephPk, randomBytes(16)) };
}

export function initiatorFinish(st: InitiatorState, h2: Uint8Array): { ok: true; h3: Uint8Array; session: LinkSession } | HandshakeError {
  try {
    if (h2.length < H2_CLEAR_BYTES + 2) return { ok: false, reason: 'malformed' };
    const clear = h2.subarray(0, H2_CLEAR_BYTES);
    const hello = readHello(T_H2, clear);
    const tail = new Reader(h2.subarray(H2_CLEAR_BYTES));
    const boxR = tail.var16();
    tail.end();
    if (!isKnownApp(hello.app)) return { ok: false, reason: 'unknown_app' };
    const version = negotiateVersion(PROTOCOL_VERSION, MIN_PROTOCOL_VERSION, hello.ver, hello.minVer);
    if (!version) return { ok: false, reason: 'no_common_version' };
    if (ctEqual(hello.eph, st.ephPk)) return { ok: false, reason: 'reflected' };

    const t2 = sha256(utf8('umesh-h-v1'), st.h1, clear);
    const shared = dh(st.ephPriv, hello.eph);
    const hk = handshakeKeys(shared, t2);
    const authR = aeadOpen(hk.hsR, ZERO_NONCE, boxR, t2);
    if (!authR) return { ok: false, reason: 'bad_responder_box' };
    const r = readAuth(authR);
    if (!verify(r.pnPk, concat(SIG_R, t2), r.sig)) return { ok: false, reason: 'bad_responder_signature' };

    const boxHash = sha256(boxR);
    const pn = st.ctx.identity.pseudonym(utcDay(st.ctx.nowMs));
    const sigI = pn.sign(concat(SIG_I, t2, boxHash));
    const boxI = aeadSeal(hk.hsI, ZERO_NONCE, writeAuth(pn.pk, sigI, hintsFor(st.ctx, t2, 'I')), concat(t2, boxHash));
    const h3 = new Writer().u8(T_H3).var16(boxI).done();

    const sk = sessionKeys(shared, sha256(t2, boxR, boxI));
    const session = new LinkSession(
      {
        role: 'I', version, caps: (st.ctx.caps & hello.caps) >>> 0, peerApp: hello.app, peerPnPk: r.pnPk, peerId: toHex(r.pnPk).slice(0, 16),
        friend: matchFriendHint(st.ctx.identity, st.ctx.contacts, r.hints, t2, 'R'), linkSalt: sk.salt,
      },
      sk.i2r,
      sk.r2i,
    );
    return { ok: true, h3, session };
  } catch (e) {
    if (e instanceof UmeshFormatError) return { ok: false, reason: 'malformed' };
    if (e instanceof Error && e.name === 'UmeshCryptoError') return { ok: false, reason: 'bad_key' };
    throw e;
  }
}

// ------------------------------------------------------------------ responder
export interface ResponderState {
  ctx: HandshakeContext;
  shared: Uint8Array;
  t2: Uint8Array;
  boxR: Uint8Array;
  hk: Keys;
  version: number;
  caps: number;
  peerApp: number;
  h2: Uint8Array;
}

export function respond(ctx: HandshakeContext, h1: Uint8Array): { ok: true; state: ResponderState } | HandshakeError {
  try {
    if (h1.length !== H1_BYTES) return { ok: false, reason: 'malformed' };
    const hello = readHello(T_H1, h1);
    if (!isKnownApp(hello.app)) return { ok: false, reason: 'unknown_app' };
    const version = negotiateVersion(PROTOCOL_VERSION, MIN_PROTOCOL_VERSION, hello.ver, hello.minVer);
    if (!version) return { ok: false, reason: 'no_common_version' };

    const ephPriv = randomBytes(32);
    const ephPk = dhPublicKey(ephPriv);
    const clear = writeHello(T_H2, ctx, ephPk, randomBytes(16));
    const t2 = sha256(utf8('umesh-h-v1'), h1, clear);
    const shared = dh(ephPriv, hello.eph);
    const hk = handshakeKeys(shared, t2);
    const pn = ctx.identity.pseudonym(utcDay(ctx.nowMs));
    const boxR = aeadSeal(hk.hsR, ZERO_NONCE, writeAuth(pn.pk, pn.sign(concat(SIG_R, t2)), hintsFor(ctx, t2, 'R')), t2);
    const h2 = concat(clear, new Writer().var16(boxR).done());
    return { ok: true, state: { ctx, shared, t2, boxR, hk, version, caps: (ctx.caps & hello.caps) >>> 0, peerApp: hello.app, h2 } };
  } catch (e) {
    if (e instanceof UmeshFormatError) return { ok: false, reason: 'malformed' };
    if (e instanceof Error && e.name === 'UmeshCryptoError') return { ok: false, reason: 'bad_key' };
    throw e;
  }
}

export function responderFinish(st: ResponderState, h3: Uint8Array): { ok: true; session: LinkSession } | HandshakeError {
  try {
    const r3 = new Reader(h3);
    if (r3.u8() !== T_H3) return { ok: false, reason: 'malformed' };
    const boxI = r3.var16();
    r3.end();
    const boxHash = sha256(st.boxR);
    const authI = aeadOpen(st.hk.hsI, ZERO_NONCE, boxI, concat(st.t2, boxHash));
    if (!authI) return { ok: false, reason: 'bad_initiator_box' };
    const a = readAuth(authI);
    if (!verify(a.pnPk, concat(SIG_I, st.t2, boxHash), a.sig)) return { ok: false, reason: 'bad_initiator_signature' };
    const sk = sessionKeys(st.shared, sha256(st.t2, st.boxR, boxI));
    const session = new LinkSession(
      {
        role: 'R', version: st.version, caps: st.caps, peerApp: st.peerApp, peerPnPk: a.pnPk, peerId: toHex(a.pnPk).slice(0, 16),
        friend: matchFriendHint(st.ctx.identity, st.ctx.contacts, a.hints, st.t2, 'I'), linkSalt: sk.salt,
      },
      sk.r2i,
      sk.i2r,
    );
    return { ok: true, session };
  } catch (e) {
    if (e instanceof UmeshFormatError) return { ok: false, reason: 'malformed' };
    throw e;
  }
}

export function handshakeMessageType(bytes: Uint8Array): 'h1' | 'h2' | 'h3' | 'record' | 'unknown' {
  switch (bytes[0]) {
    case T_H1:
      return 'h1';
    case T_H2:
      return 'h2';
    case T_H3:
      return 'h3';
    case T_RECORD:
      return 'record';
    default:
      return 'unknown';
  }
}
