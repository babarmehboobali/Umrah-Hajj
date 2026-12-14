import { sha256 } from '@noble/hashes/sha256';
import type { P05ReceiveTrace } from '@/features/nearby/communicationQa';
import * as Crypto from 'expo-crypto';
import type { HotelAnchor, MeshGroup } from '@/types';
import { base64ToBytes, bytesToBase64 } from './BeaconProtocol';
import { isReservedGroupKey } from '@/mesh/reservedGroupKey';
import { GROUP_NAME_MAX, HOTEL_FIELD_MAX, clampText } from './hotelFieldLimits';
import { OUTER_V2_NONCE_BYTES, deriveOuterKeysV2, isOuterV2, openOuterV2, outerCommitmentV2, type OuterKeysV2 } from '@/mesh/OuterSealV2';

export interface QrProvisioningPayload {
  v: 1;
  gid: string;
  k: string;
  gName: string;
  refHpa: number;
  hotel: {
    n: string;
    c: 'Makkah' | 'Madinah' | 'Travel';
    ar: string;
    rm: string;
    mad?: string;
    bus?: string;
    lat: number;
    lng: number;
  };
  ldrPh: string;
}

/**
 * §99 step 3, A24 (U069): bounds for invite decoding (join links and UMRAH1 QR codes).
 * Round 2 (review): the text caps ARE the app's own input limits (hotelFieldLimits), the encoders clamp to them, and
 * the decoders cut an over-long text field (an older build never clamped) instead of refusing the whole invite. Only
 * the group key and the group id (room / gid) are hard rejects. The group-name cap stays above GROUP_NAME_MAX for
 * names made by older builds or RoamMesh (80, its own cap).
 */
export const INVITE_LIMITS = {
  room: 64,
  name: Math.max(80, GROUP_NAME_MAX),
  hotel: HOTEL_FIELD_MAX.name,
  rm: HOTEL_FIELD_MAX.room,
  ph: HOTEL_FIELD_MAX.phone,
  text: HOTEL_FIELD_MAX.text,
} as const;

/** A24: every Hajj / RoamMesh group key is base64 of exactly 32 random bytes (44 characters, one '=' pad). */
export function isGroupKeyB64(k: unknown): k is string {
  return typeof k === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(k);
}

/**
 * A24: optional string field ('' when absent), cut to `max` characters; null only when it is not a string at all.
 * Round 2: an over-long text is cut, never a reason to refuse an invite the app (or an older build) created.
 */
function boundedText(v: unknown, max: number): string | null {
  if (v === undefined || v === null) return '';
  return typeof v === 'string' ? clampText(v, max) : null;
}

/** Round 2: what an invite carries is clamped to the caps, so every joiner (any build, either app) accepts it. */
const capped = (v: string | undefined, max: number): string => clampText(v ?? '', max);

function validCoord(lat: unknown, lng: unknown): { lat: number; lng: number } | null {
  return typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

export interface SignedMeshEnvelope {
  nonceHex: string;
  senderId: number;
  timestampMs: number;
  ciphertextBase64: string;
  signatureHex: string;
}

// Keep synchronous receive work bounded. Larger v1 envelopes keep the existing yielding path.
const INLINE_V1_RECEIVE_MAX_BYTES = 1024;

const CANONICAL_B64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** 11.6.0 hardening: constant-time string compare (equal-length hex MACs), so a MAC check leaks no timing. */
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export class ZeroTrustSecurityEngine {
  /** nonce -> the time (ms) after which its frame can no longer pass the clock window (see rememberNonce). */
  private seenNonces = new Map<string, number>();
  private lastNoncePruneMs = Number.NEGATIVE_INFINITY;
  /**
   * Outer seal v2 RECEIVE (port of RoamMesh 5.1): derived v2 keys per shared key string (two HKDF runs each; a phone
   * holds a handful of keys). Hajj never SENDS v2: sealPayload below always produces v1.
   */
  private v2Keys = new Map<string, OuterKeysV2>();
  /**
   * v10.1: phones in a group often have clocks minutes or hours apart (manual time, no SIM, travel time zones),
   * and v10 silently dropped every message from a phone more than 15 min off. Replay protection now comes
   * from the nonce cache; the timestamp only rejects frames older/newer than a day.
   */
  readonly MAX_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;
  /**
   * Replay fix (RoamMesh 5.1 F8): a nonce is remembered for the WHOLE window in which its frame is still accepted.
   * Before, the cache dropped nonces after 6 h (and beyond 2,000 entries) while frames stayed acceptable for 24 h, so a
   * captured frame could be replayed between hour 6 and hour 24, or sooner on a busy mesh.
   */
  private readonly MAX_NONCE_CACHE = 20_000;
  private readonly NONCE_KEEP_MARGIN_MS = 10 * 60 * 1000;
  /**
   * Expiries are not in insertion order (a frame dated ahead of our clock stays acceptable longer), so pruning is a
   * full scan; it runs at most once a minute. Keeping an expired entry a little longer is harmless: its frame already
   * fails the clock window.
   */
  private readonly NONCE_PRUNE_EVERY_MS = 60 * 1000;

  private keysV2(keyBase64: string): OuterKeysV2 {
    let k = this.v2Keys.get(keyBase64);
    if (!k) {
      k = deriveOuterKeysV2(keyBase64);
      this.v2Keys.set(keyBase64, k);
      if (this.v2Keys.size > 16) this.v2Keys.delete(this.v2Keys.keys().next().value as string);
    }
    return k;
  }

  async generateNewGroup(
    groupName: string,
    hotel: HotelAnchor,
    referencePressureHpa = 1008.5
  ): Promise<MeshGroup> {
    for (let attempt = 0; attempt < 8; attempt++) {
      const keyBytes = await Crypto.getRandomBytesAsync(32);
      const groupKeyBase64 = bytesToBase64(keyBytes);
      if (isReservedGroupKey(groupKeyBase64)) continue;
      const fullHash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, groupKeyBase64);
      return {
        groupId: fullHash.slice(8, 16),
        groupName,
        groupKeyBase64,
        groupHashHex: fullHash.slice(0, 8),
        referencePressureHpa,
        createdAtMs: Date.now(),
        hotel,
      };
    }
    throw new Error('Could not allocate a private group key');
  }

  encodeQrPayload(group: MeshGroup): string {
    const payload: QrProvisioningPayload = {
      v: 1,
      gid: group.groupId,
      k: group.groupKeyBase64,
      gName: capped(group.groupName, INVITE_LIMITS.name),
      refHpa: Math.round(group.referencePressureHpa * 100),
      hotel: {
        n: capped(group.hotel.name, INVITE_LIMITS.hotel),
        c: group.hotel.city,
        ar: capped(group.hotel.addressArabic, INVITE_LIMITS.text),
        rm: capped(group.hotel.roomNumber, INVITE_LIMITS.rm),
        mad: group.hotel.madinahHotelName === undefined ? undefined : capped(group.hotel.madinahHotelName, INVITE_LIMITS.text),
        bus: group.hotel.busMeetingPoint === undefined ? undefined : capped(group.hotel.busMeetingPoint, INVITE_LIMITS.text),
        lat: group.hotel.coord.lat,
        lng: group.hotel.coord.lng,
      },
      ldrPh: capped(group.hotel.leaderPhone, INVITE_LIMITS.ph),
    };
    return `UMRAH1:${JSON.stringify(payload)}`;
  }

  /**
   * Generates a 1-tap WhatsApp / Share deep-link invite (`umrahoffline://join?room=...`)
   * that auto-populates the encrypted group room on first launch.
   */
  encodeDeepLinkInvite(group: MeshGroup): string {
    const params = new URLSearchParams({
      room: group.groupId,
      k: group.groupKeyBase64,
      name: capped(group.groupName, INVITE_LIMITS.name),
      hotel: capped(group.hotel.name, INVITE_LIMITS.hotel),
      rm: capped(group.hotel.roomNumber, INVITE_LIMITS.rm),
      ph: capped(group.hotel.leaderPhone, INVITE_LIMITS.ph),
    });
    return `umrahoffline://join?${params.toString()}`;
  }

  async decodeDeepLinkInvite(url: string): Promise<MeshGroup | null> {
    try {
      const qIndex = url.indexOf('?');
      if (qIndex < 0) return null;
      const params = new URLSearchParams(url.slice(qIndex + 1));
      const room = params.get('room');
      // A24: a '+' a share target left unescaped reads back as a space; base64 never contains spaces.
      const k = (params.get('k') ?? '').replace(/ /g, '+');
      if (!room || !k) return null;
      // A24 (U069): only a real 32-byte group key and bounded fields; anything else is a malformed invite.
      if (room.length > INVITE_LIMITS.room || !isGroupKeyB64(k)) return null;
      const name = boundedText(params.get('name'), INVITE_LIMITS.name);
      const hotelName = boundedText(params.get('hotel'), INVITE_LIMITS.hotel);
      const rm = boundedText(params.get('rm'), INVITE_LIMITS.rm);
      const ph = boundedText(params.get('ph'), INVITE_LIMITS.ph);
      if (name === null || hotelName === null || rm === null || ph === null) return null;
      if (isReservedGroupKey(k)) return null;
      const fullHash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, k);
      return {
        groupId: room,
        groupName: name || 'Family Offline Group',
        groupKeyBase64: k,
        groupHashHex: fullHash.slice(0, 8),
        referencePressureHpa: 1008.5,
        createdAtMs: Date.now(),
        hotel: {
          name: hotelName || 'Makkah Hotel',
          city: 'Makkah',
          addressArabic: 'مكة المكرمة - المنطقة المركزية',
          roomNumber: rm || '--',
          leaderPhone: ph,
          coord: { lat: 21.4189, lng: 39.8257 },
        },
      };
    } catch {
      return null;
    }
  }

  async decodeQrPayload(rawQr: string): Promise<MeshGroup | null> {
    if (rawQr.startsWith('umrahoffline://join')) {
      return this.decodeDeepLinkInvite(rawQr);
    }
    try {
      const jsonStr = rawQr.startsWith('UMRAH1:') ? rawQr.slice(7) : rawQr;
      const parsed = JSON.parse(jsonStr) as QrProvisioningPayload;
      if (!parsed || typeof parsed !== 'object' || parsed.v !== 1 || !parsed.k || !parsed.gid) return null;
      // A24 (U069): a real 32-byte key, a bounded group id and bounded text fields only.
      if (!isGroupKeyB64(parsed.k) || typeof parsed.gid !== 'string' || parsed.gid.length > INVITE_LIMITS.room) return null;
      const h = (parsed.hotel && typeof parsed.hotel === 'object' ? parsed.hotel : {}) as Partial<QrProvisioningPayload['hotel']>;
      const gName = boundedText(parsed.gName, INVITE_LIMITS.name);
      const hn = boundedText(h.n, INVITE_LIMITS.hotel);
      const rm = boundedText(h.rm, INVITE_LIMITS.rm);
      const ph = boundedText(parsed.ldrPh, INVITE_LIMITS.ph);
      const ar = boundedText(h.ar, INVITE_LIMITS.text);
      const mad = boundedText(h.mad, INVITE_LIMITS.text);
      const bus = boundedText(h.bus, INVITE_LIMITS.text);
      if (gName === null || hn === null || rm === null || ph === null || ar === null || mad === null || bus === null) return null;
      if (isReservedGroupKey(parsed.k)) return null;
      const fullHash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, parsed.k);
      const refHpa = typeof parsed.refHpa === 'number' && Number.isFinite(parsed.refHpa) && parsed.refHpa > 0 ? parsed.refHpa : 100850;
      const city = h.c === 'Madinah' || h.c === 'Travel' ? h.c : 'Makkah';
      return {
        groupId: parsed.gid,
        groupName: gName || 'Umrah Family Group',
        groupKeyBase64: parsed.k,
        groupHashHex: fullHash.slice(0, 8),
        referencePressureHpa: refHpa / 100,
        createdAtMs: Date.now(),
        hotel: {
          name: hn,
          city,
          addressArabic: ar,
          roomNumber: rm,
          madinahHotelName: mad || undefined,
          busMeetingPoint: bus || undefined,
          leaderPhone: ph,
          coord: validCoord(h.lat, h.lng) ?? { lat: 21.4189, lng: 39.8257 },
        },
      };
    } catch {
      return null;
    }
  }

  /** Always outer seal v1 (what every deployed Hajj and RoamMesh phone reads). There is no v2 send path in Hajj. */
  async sealPayload(plaintextBytes: Uint8Array, groupKeyBase64: string, senderId: number): Promise<SignedMeshEnvelope> {
    const nonceBytes = await Crypto.getRandomBytesAsync(12);
    const nonceHex = Array.from(nonceBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
    const timestampMs = Date.now();
    const keystream = await this.deriveKeystream(groupKeyBase64, nonceHex, plaintextBytes.length);
    const cipher = new Uint8Array(plaintextBytes.length);
    for (let i = 0; i < plaintextBytes.length; i++) cipher[i] = (plaintextBytes[i]! ^ keystream[i]!) & 0xff;
    const ciphertextBase64 = bytesToBase64(cipher);
    const signatureHex = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      `${groupKeyBase64}|${nonceHex}|${senderId}|${timestampMs}|${ciphertextBase64}`
    );
    return { nonceHex, senderId, timestampMs, ciphertextBase64, signatureHex };
  }

  /** v11.3.0: the group MAC alone (used by shared message links, which have no live replay window). */
  async macFor(envelope: Pick<SignedMeshEnvelope, 'nonceHex' | 'senderId' | 'timestampMs' | 'ciphertextBase64'>, groupKeyBase64: string): Promise<string> {
    // v2 (RoamMesh 5.1 sender): this is its key commitment; the AEAD tag is then checked by decryptVerified (it throws).
    if (typeof envelope.nonceHex === 'string' && envelope.nonceHex.length === OUTER_V2_NONCE_BYTES * 2) {
      // Fail closed: a 48-character nonce that is not lowercase hex, or a bad header, has no commitment. Returning ''
      // here once let a link with an empty signature pass the MAC check (finding: macFor fail-open).
      const commitment = outerCommitmentV2(envelope, this.keysV2(groupKeyBase64));
      if (commitment === null) throw new Error('outer seal v2: malformed nonce or header');
      return commitment;
    }
    return Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      `${groupKeyBase64}|${envelope.nonceHex}|${envelope.senderId}|${envelope.timestampMs}|${envelope.ciphertextBase64}`
    );
  }

  /** Checks shape, replay (nonce), clock window and group signature WITHOUT decrypting (used before relaying). */
  async verifyEnvelope(envelope: SignedMeshEnvelope, groupKeyBase64: string): Promise<boolean> {
    if (!envelope || typeof envelope.nonceHex !== 'string' || typeof envelope.ciphertextBase64 !== 'string' || typeof envelope.signatureHex !== 'string') return false;
    if (typeof envelope.senderId !== 'number' || typeof envelope.timestampMs !== 'number') return false;
    if (!CANONICAL_B64.test(envelope.ciphertextBase64)) return false;
    const now = Date.now();
    this.pruneOldNonces(now);
    if (this.seenNonces.has(envelope.nonceHex)) return false;
    if (!this.insideClockWindow(envelope.timestampMs, now)) return false;
    if (isOuterV2(envelope)) {
      if (openOuterV2(envelope, this.keysV2(groupKeyBase64)) === null) return false;
    } else {
      const expectedSig = await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        `${groupKeyBase64}|${envelope.nonceHex}|${envelope.senderId}|${envelope.timestampMs}|${envelope.ciphertextBase64}`
      );
      if (!constantTimeEqual(expectedSig, envelope.signatureHex)) return false;
    }
    this.rememberNonce(envelope.nonceHex, envelope.timestampMs, now);
    return true;
  }

  /**
   * Review C02: signature-only check with NO side effects (no nonce marking). Used to authenticate a frame before
   * it may touch duplicate/replay state, and to authenticate duplicate copies before they can cancel a pending relay.
   */
  async verifySignatureOnly(envelope: SignedMeshEnvelope, groupKeyBase64: string): Promise<boolean> {
    if (!envelope || typeof envelope.nonceHex !== 'string' || typeof envelope.ciphertextBase64 !== 'string' || typeof envelope.signatureHex !== 'string') return false;
    if (typeof envelope.senderId !== 'number' || typeof envelope.timestampMs !== 'number') return false;
    if (!CANONICAL_B64.test(envelope.ciphertextBase64)) return false;
    // v2: authentic only if the AEAD tag verifies over the whole ciphertext. (The commitment alone covers the header:
    // accepting on it would let a corrupted copy be relayed and shadow the genuine frame.)
    if (isOuterV2(envelope)) return openOuterV2(envelope, this.keysV2(groupKeyBase64)) !== null;
    const expectedSig = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      `${groupKeyBase64}|${envelope.nonceHex}|${envelope.senderId}|${envelope.timestampMs}|${envelope.ciphertextBase64}`
    );
    return constantTimeEqual(expectedSig, envelope.signatureHex);
  }

  /** Review C02: replay + clock window, marked only AFTER the frame was authenticated and its body/binding validated. */
  acceptFresh(envelope: Pick<SignedMeshEnvelope, 'nonceHex' | 'timestampMs'>): boolean {
    const now = Date.now();
    this.pruneOldNonces(now);
    if (this.seenNonces.has(envelope.nonceHex)) return false;
    if (!this.insideClockWindow(envelope.timestampMs, now)) return false;
    this.rememberNonce(envelope.nonceHex, envelope.timestampMs, now);
    return true;
  }

  /** Decrypts an envelope that verifyEnvelope already accepted. A v2 envelope is authenticated again here (AEAD); it throws when that fails. */
  async decryptVerified(envelope: SignedMeshEnvelope, groupKeyBase64: string, trace?: P05ReceiveTrace): Promise<Uint8Array> {
    if (isOuterV2(envelope)) {
      trace?.('rx-v2');
      const pt = openOuterV2(envelope, this.keysV2(groupKeyBase64));
      if (!pt) throw new Error('outer seal v2: not authentic');
      return pt;
    }
    const cipher = base64ToBytes(envelope.ciphertextBase64);
    const keystream = cipher.length <= INLINE_V1_RECEIVE_MAX_BYTES
      ? this.deriveInlineReceiveKeystream(groupKeyBase64, envelope.nonceHex, cipher.length, trace)
      : await this.deriveKeystream(groupKeyBase64, envelope.nonceHex, cipher.length, trace);
    const plaintext = new Uint8Array(cipher.length);
    for (let i = 0; i < cipher.length; i++) plaintext[i] = (cipher[i]! ^ keystream[i]!) & 0xff;
    return plaintext;
  }

  async openPayload(envelope: SignedMeshEnvelope, groupKeyBase64: string): Promise<{ plaintext: Uint8Array; verified: boolean } | null> {
    if (!(await this.verifyEnvelope(envelope, groupKeyBase64))) return null;
    if (isOuterV2(envelope)) {
      const pt = openOuterV2(envelope, this.keysV2(groupKeyBase64));
      return pt ? { plaintext: pt, verified: true } : null;
    }
    const cipher = base64ToBytes(envelope.ciphertextBase64);
    const keystream = await this.deriveKeystream(groupKeyBase64, envelope.nonceHex, cipher.length);
    const plaintext = new Uint8Array(cipher.length);
    for (let i = 0; i < cipher.length; i++) plaintext[i] = (cipher[i]! ^ keystream[i]!) & 0xff;
    return { plaintext, verified: true };
  }

  private deriveInlineReceiveKeystream(keyBase64: string, nonceHex: string, length: number, trace?: P05ReceiveTrace): Uint8Array {
    // Same UTF-8 input, SHA-256 blocks and decimal counters as v1, without awaiting a bridge result per block.
    trace?.('rx-v1-start');
    const stream = new Uint8Array(length);
    const encoder = new TextEncoder();
    const prefix = `${keyBase64}:${nonceHex}:`;
    for (let offset = 0, counter = 0; offset < length; offset += 32, counter++) {
      const digest = sha256(encoder.encode(prefix + counter));
      if (counter === 0) trace?.('rx-v1-first');
      stream.set(digest.subarray(0, length - offset), offset);
    }
    trace?.('rx-v1-done');
    return stream;
  }

  private async deriveKeystream(keyBase64: string, nonceHex: string, length: number, trace?: P05ReceiveTrace): Promise<Uint8Array> {
    trace?.('rx-v1-start');
    const out = new Uint8Array(length);
    let offset = 0;
    let counter = 0;
    while (offset < length) {
      const blockHex = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${keyBase64}:${nonceHex}:${counter}`);
      if (counter === 0) trace?.('rx-v1-first');
      for (let i = 0; i < 32 && offset < length; i++) out[offset++] = parseInt(blockHex.slice(i * 2, i * 2 + 2), 16);
      counter++;
    }
    trace?.('rx-v1-done');
    return out;
  }

  /** B3.4 task A: the clock-window check alone, with no side effects (a frame only carried on, never shown). */
  withinClockWindow(timestampMs: number, nowMs: number = Date.now()): boolean {
    return this.insideClockWindow(timestampMs, nowMs);
  }

  private insideClockWindow(timestampMs: number, nowMs: number): boolean {
    return Number.isFinite(timestampMs) && Math.abs(nowMs - timestampMs) <= this.MAX_CLOCK_SKEW_MS;
  }

  /**
   * F8 follow-up: a frame stays acceptable until timestampMs + MAX_CLOCK_SKEW_MS, which for a sender whose clock runs
   * ahead is LATER than receive time + 24 h. The nonce is therefore kept until max(now, timestampMs) + window (+ a small
   * margin), not for a fixed time after it was received; otherwise a frame stamped hours in the future could be
   * replayed once its nonce was pruned while its timestamp was still inside the window.
   * Known residual (unchanged): above MAX_NONCE_CACHE entries the oldest-inserted nonce is evicted early.
   */
  private rememberNonce(nonceHex: string, timestampMs: number, nowMs: number): void {
    this.seenNonces.set(nonceHex, Math.max(nowMs, timestampMs) + this.MAX_CLOCK_SKEW_MS + this.NONCE_KEEP_MARGIN_MS);
    while (this.seenNonces.size > this.MAX_NONCE_CACHE) {
      const oldestKey = this.seenNonces.keys().next().value;
      if (!oldestKey) break;
      this.seenNonces.delete(oldestKey);
    }
  }

  private pruneOldNonces(nowMs: number) {
    // Throttled (expiries are not in insertion order, so this is a full scan). A clock set backwards re-arms it.
    if (nowMs >= this.lastNoncePruneMs && nowMs - this.lastNoncePruneMs < this.NONCE_PRUNE_EVERY_MS) return;
    this.lastNoncePruneMs = nowMs;
    for (const [nonce, expiresAt] of this.seenNonces) {
      if (expiresAt < nowMs) this.seenNonces.delete(nonce);
    }
  }
}

export const zeroTrustSecurity = new ZeroTrustSecurityEngine();
