/**
 * 1.3.0 / 11.8.0 — forward-secret friend DMs ("fdm v3"): X3DH-style handshake + Double Ratchet (Signal spec,
 * clean-room from the public specification at signal.org/docs; no third-party protocol code).
 *
 * Rewritten from the Gemini batch-2 draft, fixing its bugs:
 *  - a forged/garbled message must not change the session: every operation works on a copy and the caller only
 *    commits the returned state when the AEAD tag verified (the draft mutated state before decrypting);
 *  - `pn` is the length of the previous SENDING chain and the receiver stores the skipped keys of the old receiving
 *    chain before a DH step (the draft sent `nr` and lost those messages);
 *  - skipped message keys are bounded in total, not only per step;
 *  - the header (ratchet key, n, pn and the X3DH fields) is authenticated as AEAD associated data;
 *  - the session is bound to BOTH users' stable identities (userId + Ed25519 + X25519 identity keys), never to the
 *    mutable memberId.
 *
 * Pure functions, JSON-serialisable state (persisted in the encrypted on-device database). Randomness is injected.
 */
import { chacha20poly1305 } from '@noble/ciphers/chacha';
import { x25519 } from '@noble/curves/ed25519';
import { hkdf } from '@noble/hashes/hkdf';
import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToUtf8, concatBytes, fromBase64, toBase64, utf8ToBytes } from './bytes';

export type RandomBytes = (n: number) => Uint8Array;

export const FDM3_VERSION = 3 as const;
/** Max message keys skipped in one chain (lost/out-of-order radio frames). */
export const MAX_SKIP = 200;
/** Max skipped keys kept for a session in total (oldest dropped). */
export const MAX_SKIPPED_TOTAL = 300;
export const MAX_FDM3_PLAINTEXT = 8 * 1024;

export interface PartyIdentity {
  userId: string;
  ed25519Hex: string;
  /** X25519 identity public key (base64) — the one already exchanged in the signed profile QR. */
  x25519B64: string;
}

export interface SkippedKey {
  dh: string;
  n: number;
  mk: string;
}

export interface RatchetState {
  v: 1;
  /** Canonical binding of the two identities (associated data for every message). */
  ad: string;
  role: 'i' | 'r';
  rk: string;
  dhsPriv: string;
  dhsPub: string;
  dhr: string | null;
  cks: string | null;
  ckr: string | null;
  ns: number;
  nr: number;
  pn: number;
  skipped: SkippedKey[];
  /** Initiator only: X3DH header repeated on every message until the first reply arrives. */
  x3dh?: { ek: string; sid: number };
  /** Responder only: the X3DH ephemeral key that created this session (a different one = the peer re-initiated). */
  ek?: string;
  createdAt: number;
}

export interface Fdm3Envelope {
  v: 3;
  /** Sender's current ratchet public key. */
  dh: string;
  n: number;
  pn: number;
  nonce: string;
  ct: string;
  /** X3DH header (first messages of a new session only). */
  x?: { ek: string; sid: number };
}

export function canonicalBindingAd(a: PartyIdentity, b: PartyIdentity): string {
  const pair = [`${a.userId}:${a.ed25519Hex.toLowerCase()}:${a.x25519B64}`, `${b.userId}:${b.ed25519Hex.toLowerCase()}:${b.x25519B64}`].sort();
  return `smartpath-fdm3|${pair[0]}|${pair[1]}`;
}

function kdfRk(rk: Uint8Array, dhOut: Uint8Array, ad: string): [Uint8Array, Uint8Array] {
  const out = hkdf(sha256, dhOut, rk, utf8ToBytes(`fdm3-rk|${ad}`), 64);
  return [out.slice(0, 32), out.slice(32, 64)];
}

function kdfCk(ck: Uint8Array): [Uint8Array, Uint8Array] {
  const mk = hmac(sha256, ck, new Uint8Array([0x01]));
  const next = hmac(sha256, ck, new Uint8Array([0x02]));
  return [next, mk];
}

function x3dhSecret(dh1: Uint8Array, dh2: Uint8Array, dh3: Uint8Array, ad: string): Uint8Array {
  const f = new Uint8Array(32).fill(0xff);
  return hkdf(sha256, concatBytes(f, dh1, dh2, dh3), new Uint8Array(32), utf8ToBytes(`fdm3-x3dh|${ad}`), 32);
}

function headerAd(ad: string, h: { dh: string; n: number; pn: number; x?: { ek: string; sid: number } }): Uint8Array {
  const x = h.x ? `|x:${h.x.ek}:${h.x.sid}` : '';
  return utf8ToBytes(`${ad}|${h.dh}|${h.n}|${h.pn}${x}`);
}

const b = (s: string) => fromBase64(s);
const s64 = (u: Uint8Array) => toBase64(u);

function cloneState(st: RatchetState): RatchetState {
  return { ...st, skipped: st.skipped.map((k) => ({ ...k })), x3dh: st.x3dh ? { ...st.x3dh } : undefined };
}

/**
 * Initiator (the friend whose userId sorts lower). `peerSpk` is the friend's current signed-prekey (X25519 public),
 * received sealed inside a friend DM/receipt, `sid` its id.
 */
export function initInitiator(
  self: PartyIdentity,
  selfIdentityPriv: Uint8Array,
  peer: PartyIdentity,
  peerSpkB64: string,
  sid: number,
  rand: RandomBytes,
  now: number,
): RatchetState {
  const ad = canonicalBindingAd(self, peer);
  const spk = b(peerSpkB64);
  const ik = b(peer.x25519B64);
  const ekPriv = rand(32);
  const ekPub = x25519.getPublicKey(ekPriv);
  const sk = x3dhSecret(
    x25519.getSharedSecret(selfIdentityPriv, spk),
    x25519.getSharedSecret(ekPriv, ik),
    x25519.getSharedSecret(ekPriv, spk),
    ad,
  );
  ekPriv.fill(0);
  const dhsPriv = rand(32);
  const dhsPub = x25519.getPublicKey(dhsPriv);
  const [rk, cks] = kdfRk(sk, x25519.getSharedSecret(dhsPriv, spk), ad);
  return {
    v: 1,
    ad,
    role: 'i',
    rk: s64(rk),
    dhsPriv: s64(dhsPriv),
    dhsPub: s64(dhsPub),
    dhr: peerSpkB64,
    cks: s64(cks),
    ckr: null,
    ns: 0,
    nr: 0,
    pn: 0,
    skipped: [],
    x3dh: { ek: s64(ekPub), sid },
    createdAt: now,
  };
}

/** Responder side, built from the first message's X3DH header. */
export function initResponder(
  self: PartyIdentity,
  selfIdentityPriv: Uint8Array,
  selfSpkPriv: Uint8Array,
  peer: PartyIdentity,
  ekB64: string,
  now: number,
): RatchetState {
  const ad = canonicalBindingAd(self, peer);
  const ek = b(ekB64);
  const sk = x3dhSecret(
    x25519.getSharedSecret(selfSpkPriv, b(peer.x25519B64)),
    x25519.getSharedSecret(selfIdentityPriv, ek),
    x25519.getSharedSecret(selfSpkPriv, ek),
    ad,
  );
  return {
    v: 1,
    ad,
    role: 'r',
    rk: s64(sk),
    dhsPriv: s64(selfSpkPriv),
    dhsPub: s64(x25519.getPublicKey(selfSpkPriv)),
    dhr: null,
    cks: null,
    ckr: null,
    ns: 0,
    nr: 0,
    pn: 0,
    skipped: [],
    ek: ekB64,
    createdAt: now,
  };
}

/** True when this session can send (initiator always; responder after the first message arrived). */
export function canSend(st: RatchetState): boolean {
  return st.cks !== null;
}

export function ratchetEncrypt(state: RatchetState, plaintext: string, rand: RandomBytes): { state: RatchetState; env: Fdm3Envelope } {
  if (!state.cks) throw new Error('session cannot send yet');
  const pt = utf8ToBytes(plaintext);
  if (pt.length > MAX_FDM3_PLAINTEXT) throw new Error('too long');
  const st = cloneState(state);
  const [ck, mk] = kdfCk(b(st.cks!));
  const h = { dh: st.dhsPub, n: st.ns, pn: st.pn, ...(st.x3dh ? { x: st.x3dh } : {}) };
  const nonce = rand(12);
  const ct = chacha20poly1305(mk, nonce, headerAd(st.ad, h)).encrypt(pt);
  mk.fill(0);
  st.cks = s64(ck);
  st.ns += 1;
  return { state: st, env: { v: 3, dh: h.dh, n: h.n, pn: h.pn, nonce: s64(nonce), ct: s64(ct), ...(h.x ? { x: h.x } : {}) } };
}

function pushSkipped(st: RatchetState, k: SkippedKey) {
  st.skipped.push(k);
  if (st.skipped.length > MAX_SKIPPED_TOTAL) st.skipped.splice(0, st.skipped.length - MAX_SKIPPED_TOTAL);
}

function skipUntil(st: RatchetState, until: number) {
  if (!st.ckr) return;
  if (until - st.nr > MAX_SKIP) throw new Error('too many skipped');
  let ck = b(st.ckr);
  while (st.nr < until) {
    const [next, mk] = kdfCk(ck);
    pushSkipped(st, { dh: st.dhr!, n: st.nr, mk: s64(mk) });
    ck = next;
    st.nr += 1;
  }
  st.ckr = s64(ck);
}

function dhRatchet(st: RatchetState, peerDh: string, rand: RandomBytes) {
  st.pn = st.ns;
  st.ns = 0;
  st.nr = 0;
  st.dhr = peerDh;
  const [rk1, ckr] = kdfRk(b(st.rk), x25519.getSharedSecret(b(st.dhsPriv), b(peerDh)), st.ad);
  st.ckr = s64(ckr);
  const nextPriv = rand(32);
  st.dhsPriv = s64(nextPriv);
  st.dhsPub = s64(x25519.getPublicKey(nextPriv));
  const [rk2, cks] = kdfRk(rk1, x25519.getSharedSecret(nextPriv, b(peerDh)), st.ad);
  st.rk = s64(rk2);
  st.cks = s64(cks);
}

/** Returns the new state + plaintext, or null (wrong key, forged, replayed or too far out of order). Never throws. */
export function ratchetDecrypt(state: RatchetState, env: Fdm3Envelope, rand: RandomBytes): { state: RatchetState; text: string } | null {
  try {
    const st = cloneState(state);
    const ad = headerAd(st.ad, env);
    const nonce = b(env.nonce);
    const ct = b(env.ct);
    if (nonce.length !== 12 || ct.length < 16 || ct.length > MAX_FDM3_PLAINTEXT + 16) return null;
    const idx = st.skipped.findIndex((k) => k.dh === env.dh && k.n === env.n);
    if (idx >= 0) {
      const pt = chacha20poly1305(b(st.skipped[idx]!.mk), nonce, ad).decrypt(ct);
      st.skipped.splice(idx, 1);
      return { state: st, text: bytesToUtf8(pt) };
    }
    if (env.dh !== st.dhr) {
      skipUntil(st, env.pn);
      dhRatchet(st, env.dh, rand);
    }
    skipUntil(st, env.n);
    if (!st.ckr) return null;
    const [ck, mk] = kdfCk(b(st.ckr));
    const pt = chacha20poly1305(mk, nonce, ad).decrypt(ct);
    st.ckr = s64(ck);
    st.nr += 1;
    // Any genuine message from the peer proves they have the session: stop repeating the X3DH header.
    if (st.role === 'i') delete st.x3dh;
    return { state: st, text: bytesToUtf8(pt) };
  } catch {
    return null;
  }
}

export function isFdm3Envelope(x: unknown): x is Fdm3Envelope {
  const e = x as Fdm3Envelope;
  if (!e || typeof e !== 'object' || e.v !== 3) return false;
  if (typeof e.dh !== 'string' || e.dh.length !== 44 || typeof e.nonce !== 'string' || e.nonce.length !== 16) return false;
  if (typeof e.ct !== 'string' || e.ct.length > 12_000 || e.ct.length < 24) return false;
  if (!Number.isInteger(e.n) || e.n < 0 || e.n > 1e9 || !Number.isInteger(e.pn) || e.pn < 0 || e.pn > 1e9) return false;
  if (e.x !== undefined) {
    if (!e.x || typeof e.x.ek !== 'string' || e.x.ek.length !== 44 || !Number.isInteger(e.x.sid) || e.x.sid < 0) return false;
  }
  return true;
}

export function isRatchetState(x: unknown): x is RatchetState {
  const s = x as RatchetState;
  return Boolean(s && s.v === 1 && typeof s.ad === 'string' && typeof s.rk === 'string' && typeof s.dhsPriv === 'string' && Array.isArray(s.skipped));
}

/** Short fingerprint of a ciphertext (dedup of verbatim re-sends after the message key was used). */
export function envelopeDigest(env: Fdm3Envelope): string {
  return s64(sha256(utf8ToBytes(`${env.dh}|${env.n}|${env.ct}`))).slice(0, 22);
}
