import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import type { GeoCoord, PilgrimProfile, PilgrimRole } from '@/types';
import { secureGetItem, secureSetItem } from '@/store/secureKv';
import {
  beginIdentityWrite, identityRestoreBarrierState, identityRestoreGeneration, identityRestoreKnownClear, identityRestorePending,
  identityRestoreRunning,
  recoverPendingIdentityRestore, registerIdentityRestoreInvalidator,
} from '@/engines/IdentityRestoreJournal';
import { keepUnderNewRecordName } from '@/engines/historicalRecordName';

const ED25519_SLOT = 'umrah_identity_ed25519_v10_2';
/** B3.4 task A: the secure-store slot of the Ed25519 profile seed (the encrypted identity backup carries it). */
export const PROFILE_SEED_SLOT = ED25519_SLOT;

/** Crockford Base32 alphabet (no I, L, O, U). */
export const CROCKFORD_BASE32_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export const PROFILE_QR_PREFIX = 'umrah://u/';
export const PROFILE_QR_VERSION = 1;

export const VALID_PILGRIM_ROLES: readonly PilgrimRole[] = [
  'pilgrim',
  'group_leader',
  'family_head',
  'mutawwif',
  'elderly',
] as const;

export interface ProfileQrPlace {
  name?: string;
  nameAr?: string;
  room?: string;
  coord?: GeoCoord;
}

export interface ProfileQrClaims {
  v: number;
  userId: string;
  name: string;
  role: PilgrimRole;
  ed25519Pk: string;
  x25519Pk?: string;
  memberId: number;
  ts: number;
  place?: ProfileQrPlace;
}

export interface SignedProfileQrPayload extends ProfileQrClaims {
  sig: string;
}

export interface ProfileQrVerificationResult {
  valid: boolean;
  claims?: ProfileQrClaims;
  error?: string;
}

export function migrateRole(rawRole: unknown): PilgrimRole {
  if (rawRole === 'leader') return 'group_leader';
  if (rawRole === 'member') return 'pilgrim';
  if (
    rawRole === 'pilgrim' ||
    rawRole === 'group_leader' ||
    rawRole === 'family_head' ||
    rawRole === 'mutawwif' ||
    rawRole === 'elderly'
  ) {
    return rawRole;
  }
  return 'pilgrim';
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array | null {
  const clean = hex.trim().toLowerCase();
  if (clean.length === 0 || clean.length % 2 !== 0 || !/^[0-9a-f]+$/.test(clean)) {
    return null;
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let s = '';
  for (let i = 0; i < bytes.length; i++) {
    s += String.fromCharCode(bytes[i]!);
  }
  return btoa(s);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    out[i] = s.charCodeAt(i);
  }
  return out;
}

export function encodeBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function decodeBase64Url(input: string): Uint8Array | null {
  if (!input || !/^[A-Za-z0-9\-_]+$/.test(input)) return null;
  const paddedLength = Math.ceil(input.length / 4) * 4;
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(paddedLength, '=');
  try {
    return base64ToBytes(b64);
  } catch {
    return null;
  }
}

function utf8ToBytes(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

function bytesToUtf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

/**
 * Derive stable short user ID `HUR-XXXX` using 4 Crockford Base32 characters
 * from the first 20 bits of SHA-256(Ed25519 public key bytes).
 */
export function deriveUserIdFromPublicKeyHex(ed25519PublicKeyHex: string): string {
  const pkBytes = hexToBytes(ed25519PublicKeyHex);
  if (!pkBytes || pkBytes.length !== 32) {
    throw new Error('Invalid 32-byte Ed25519 public key hex');
  }
  const digest = sha256(pkBytes);
  // Take top 20 bits across digest[0], digest[1], digest[2] -> 4 x 5-bit Crockford symbols.
  const b0 = digest[0]!;
  const b1 = digest[1]!;
  const b2 = digest[2]!;
  const c0 = (b0 >> 3) & 0x1f;
  const c1 = ((b0 & 0x07) << 2) | ((b1 >> 6) & 0x03);
  const c2 = (b1 >> 1) & 0x1f;
  const c3 = ((b1 & 0x01) << 4) | ((b2 >> 4) & 0x0f);

  const code =
    CROCKFORD_BASE32_ALPHABET[c0]! +
    CROCKFORD_BASE32_ALPHABET[c1]! +
    CROCKFORD_BASE32_ALPHABET[c2]! +
    CROCKFORD_BASE32_ALPHABET[c3]!;

  return `HUR-${code}`;
}

export function isValidUserId(userId: string): boolean {
  return /^HUR-[0-9A-HJKMNP-TV-Z]{4}$/.test(userId);
}

export function generateEd25519KeyPair(seedBytes?: Uint8Array): {
  privateKey: Uint8Array;
  publicKeyHex: string;
  userId: string;
} {
  const privateKey = seedBytes ?? Crypto.getRandomBytes(32);
  if (privateKey.length !== 32) {
    throw new Error('Ed25519 private key must be 32 bytes');
  }
  const publicKeyBytes = ed25519.getPublicKey(privateKey);
  const publicKeyHex = bytesToHex(publicKeyBytes);
  const userId = deriveUserIdFromPublicKeyHex(publicKeyHex);
  return { privateKey, publicKeyHex, userId };
}

function canonicalClaimsString(claims: ProfileQrClaims): string {
  const placeCanonical = claims.place
    ? {
        name: claims.place.name ?? '',
        nameAr: claims.place.nameAr ?? '',
        room: claims.place.room ?? '',
        coord: claims.place.coord
          ? { lat: claims.place.coord.lat, lng: claims.place.coord.lng }
          : null,
      }
    : null;

  return JSON.stringify({
    v: claims.v,
    userId: claims.userId,
    name: claims.name,
    role: claims.role,
    ed25519Pk: claims.ed25519Pk.toLowerCase(),
    x25519Pk: claims.x25519Pk ?? '',
    memberId: claims.memberId,
    ts: claims.ts,
    place: placeCanonical,
  });
}

export function buildSignedProfileQr(
  profile: PilgrimProfile,
  privateKey: Uint8Array,
  options?: { x25519PublicKey?: string | null; nowMs?: number }
): string {
  const publicKeyHex = bytesToHex(ed25519.getPublicKey(privateKey));
  const userId = deriveUserIdFromPublicKeyHex(publicKeyHex);
  const role = migrateRole(profile.role);

  let place: ProfileQrPlace | undefined;
  if (profile.place) {
    const hasMeta = Boolean(profile.place.name || profile.place.nameAr || profile.place.room);
    const includeCoord = Boolean(profile.place.shareWithGroup && profile.place.coord);
    if (hasMeta || includeCoord) {
      place = {
        ...(profile.place.name ? { name: profile.place.name } : {}),
        ...(profile.place.nameAr ? { nameAr: profile.place.nameAr } : {}),
        ...(profile.place.room ? { room: profile.place.room } : {}),
        ...(includeCoord && profile.place.coord
          ? { coord: { lat: profile.place.coord.lat, lng: profile.place.coord.lng } }
          : {}),
      };
    }
  }

  const claims: ProfileQrClaims = {
    v: PROFILE_QR_VERSION,
    userId,
    name: profile.displayName.trim() || `Pilgrim #${profile.memberId}`,
    role,
    ed25519Pk: publicKeyHex,
    ...(options?.x25519PublicKey ? { x25519Pk: options.x25519PublicKey } : {}),
    memberId: profile.memberId,
    ts: options?.nowMs ?? Date.now(),
    ...(place ? { place } : {}),
  };

  const msgBytes = utf8ToBytes(canonicalClaimsString(claims));
  const sigBytes = ed25519.sign(msgBytes, privateKey);
  const signedPayload: SignedProfileQrPayload = {
    ...claims,
    sig: bytesToHex(sigBytes),
  };

  const encoded = encodeBase64Url(utf8ToBytes(JSON.stringify(signedPayload)));
  return `${PROFILE_QR_PREFIX}${encoded}`;
}

/**
 * Stage 1 H2: the umrah://u/ link inside any pasted text. The app's own share text is "<name> (<userId>)" plus a newline
 * plus the link (RoamMesh shares the same shape), and the paste field passed all of it to verifyProfileQr, which needs
 * the bare link. null when the text holds no link.
 */
export function extractProfileQrLink(text: string): string | null {
  const m = /umrah:\/\/u\/[A-Za-z0-9_-]+/.exec(typeof text === 'string' ? text : '');
  return m ? m[0] : null;
}

/** Stage 1 H2: "Share my QR" text. `userId` is the signed id (from the QR identity); no empty brackets without one. */
export function profileShareText(name: string, userId: string, link: string): string {
  return userId ? `${name} (${userId})\n${link}` : `${name}\n${link}`;
}

export function verifyProfileQr(rawUri: string): ProfileQrVerificationResult {
  const trimmed = rawUri.trim();
  if (!trimmed.startsWith(PROFILE_QR_PREFIX)) {
    return { valid: false, error: 'Not an Umrah profile QR link' };
  }
  const encoded = trimmed.slice(PROFILE_QR_PREFIX.length);
  const rawBytes = decodeBase64Url(encoded);
  if (!rawBytes) {
    return { valid: false, error: 'Malformed base64url payload' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(bytesToUtf8(rawBytes));
  } catch {
    return { valid: false, error: 'Invalid JSON payload' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { valid: false, error: 'Empty QR object' };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.v !== PROFILE_QR_VERSION) {
    return { valid: false, error: 'Unsupported profile QR version' };
  }
  if (typeof obj.userId !== 'string' || !isValidUserId(obj.userId)) {
    return { valid: false, error: 'Invalid user ID' };
  }
  if (typeof obj.name !== 'string' || obj.name.trim().length === 0 || obj.name.length > 120) {
    return { valid: false, error: 'Invalid display name' };
  }
  if (typeof obj.role !== 'string' || !VALID_PILGRIM_ROLES.includes(obj.role as PilgrimRole)) {
    return { valid: false, error: 'Invalid role' };
  }
  if (typeof obj.ed25519Pk !== 'string') {
    return { valid: false, error: 'Missing public key' };
  }
  const pkBytes = hexToBytes(obj.ed25519Pk);
  if (!pkBytes || pkBytes.length !== 32) {
    return { valid: false, error: 'Invalid Ed25519 public key' };
  }
  if (typeof obj.memberId !== 'number' || !Number.isFinite(obj.memberId) || obj.memberId <= 0) {
    return { valid: false, error: 'Invalid member ID' };
  }
  if (typeof obj.ts !== 'number' || !Number.isFinite(obj.ts) || obj.ts <= 0) {
    return { valid: false, error: 'Invalid timestamp' };
  }
  if (typeof obj.sig !== 'string') {
    return { valid: false, error: 'Missing signature' };
  }
  const sigBytes = hexToBytes(obj.sig);
  if (!sigBytes || sigBytes.length !== 64) {
    return { valid: false, error: 'Invalid Ed25519 signature length' };
  }

  // Verify userId matches SHA-256(ed25519Pk)
  let expectedId: string;
  try {
    expectedId = deriveUserIdFromPublicKeyHex(obj.ed25519Pk);
  } catch {
    return { valid: false, error: 'Public key derivation error' };
  }
  if (expectedId !== obj.userId) {
    return { valid: false, error: 'User ID does not match public key' };
  }

  let validatedPlace: ProfileQrPlace | undefined;
  if (obj.place !== undefined) {
    if (!obj.place || typeof obj.place !== 'object') {
      return { valid: false, error: 'Malformed place object' };
    }
    const p = obj.place as Record<string, unknown>;
    validatedPlace = {};
    if (p.name !== undefined) {
      if (typeof p.name !== 'string') return { valid: false, error: 'Invalid place name' };
      validatedPlace.name = p.name;
    }
    if (p.nameAr !== undefined) {
      if (typeof p.nameAr !== 'string') return { valid: false, error: 'Invalid place Arabic name' };
      validatedPlace.nameAr = p.nameAr;
    }
    if (p.room !== undefined) {
      if (typeof p.room !== 'string') return { valid: false, error: 'Invalid place room' };
      validatedPlace.room = p.room;
    }
    if (p.coord !== undefined) {
      if (!p.coord || typeof p.coord !== 'object') {
        return { valid: false, error: 'Invalid place coord' };
      }
      const c = p.coord as Record<string, unknown>;
      if (
        typeof c.lat !== 'number' ||
        typeof c.lng !== 'number' ||
        !Number.isFinite(c.lat) ||
        !Number.isFinite(c.lng) ||
        c.lat < -90 ||
        c.lat > 90 ||
        c.lng < -180 ||
        c.lng > 180
      ) {
        return { valid: false, error: 'Out of range coord in QR' };
      }
      validatedPlace.coord = { lat: c.lat, lng: c.lng };
    }
  }

  const claims: ProfileQrClaims = {
    v: PROFILE_QR_VERSION,
    userId: obj.userId,
    name: obj.name,
    role: obj.role as PilgrimRole,
    ed25519Pk: obj.ed25519Pk.toLowerCase(),
    ...(typeof obj.x25519Pk === 'string' && obj.x25519Pk.length > 0
      ? { x25519Pk: obj.x25519Pk }
      : {}),
    memberId: obj.memberId,
    ts: obj.ts,
    ...(validatedPlace ? { place: validatedPlace } : {}),
  };

  const msgBytes = utf8ToBytes(canonicalClaimsString(claims));
  let sigOk = false;
  try {
    sigOk = ed25519.verify(sigBytes, msgBytes, pkBytes);
  } catch {
    sigOk = false;
  }

  if (!sigOk) {
    return { valid: false, error: 'Signature verification failed' };
  }

  return { valid: true, claims };
}

/** B3.4 task A: attempts to read the identity seed before the store counts as unreadable (a transient keystore error). */
const IDENTITY_READ_ATTEMPTS = 3;

/**
 * P0-A / A4 (2026-12-07): an established identity is never silently replaced. Three distinct outcomes, none of them
 * swallowed by a retry loop:
 *  - RECOVERY_REQUIRED: this phone had an identity (identity marker, or the encrypted profile holds a signing key or
 *    user id) but its seed slot reads empty. Nothing is generated or written; only the user can choose a new identity
 *    (confirmNewProfileIdentity), after the recovery screen explained it.
 *  - CHANGED_RECOVERY_REQUIRED: the stored seed is not the identity this phone recorded. Not used until the user
 *    confirms it (confirmNewProfileIdentity); the stored seed is never overwritten.
 *  - UNAVAILABLE: cannot tell right now (secure store or profile not readable). A later call tries again.
 */
export const PROFILE_IDENTITY_RECOVERY_REQUIRED = 'PROFILE_IDENTITY_RECOVERY_REQUIRED';
export const PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED = 'PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED';
export const PROFILE_IDENTITY_UNAVAILABLE = 'PROFILE_IDENTITY_UNAVAILABLE';
/**
 * A5 r6 owner decision 2026-12-08 (STRICT A5-BIND-1, contract C1-C4, the same in both apps): the stored signing seed's
 * public key and the hydrated profile record's full Ed25519 public key disagree. That is the protected recovery
 * state: nothing is activated, accepted or created for it, whatever the identity marker says or the user confirmed (confirmNewProfileIdentity rejects with this code; ensure() keeps reporting
 * PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED). Only authenticated evidence of the right binding resumes activation.
 */
export const PROFILE_IDENTITY_BINDING_MISMATCH = 'PROFILE_IDENTITY_BINDING_MISMATCH';
/** Non-secret evidence in AsyncStorage: a truncated hash of the public key (never the key itself). */
export const PROFILE_IDENTITY_MARKER = 'smartpath_profile_identity_marker_v1';
/** Kept record of an identity the user replaced (the old marker value). Never removed by the app. */
export const PROFILE_IDENTITY_REPLACED_PREFIX = 'smartpath_profile_identity_replaced_';

export function identityMarkerFor(publicKeyHex: string): string {
  const pk = hexToBytes(publicKeyHex);
  if (!pk || pk.length !== 32) throw new Error('Invalid 32-byte Ed25519 public key hex');
  return bytesToHex(sha256(utf8ToBytes(`smartpath-profile-identity-v1:${bytesToHex(pk)}`)).slice(0, 16));
}

/**
 * What the encrypted profile says about an earlier identity. `hydrated` false: the profile could not be consulted (and
 * this phone is not a proven first install), so no identity may be created now. A4 fix r2: `priorUse` true when the
 * hydrated app state shows this phone was used before (onboarding complete, or an encrypted store that was established
 * before the first-install note existed, i.e. by a pre-A4 build), even if the profile never recorded the identity.
 */
export type IdentityEvidence = () => Promise<{ hydrated: boolean; profileKeyHex: string; userId: string; priorUse?: boolean }>;

/**
 * A4 fix r2: the private-message (X25519) key slot and its marker (DirectKeys). DirectKeys creates its first key only
 * after the profile identity exists, so a key or marker here with an empty seed slot means the seed was lost (or read
 * empty), never a first install.
 */
export const DM_KEY_SLOT = 'umrah_dm_x25519_v10_2';
export const DM_KEY_MARKER = 'smartpath_dm_key_marker_v1';

let registeredEvidence: IdentityEvidence | null = null;

/** The app store registers the hydrated encrypted profile (useAppStore.ts); this module does not import the store. */
export function registerIdentityEvidence(fn: IdentityEvidence | null): void {
  registeredEvidence = fn;
}

/** Review B2: nothing registered (a headless or early path) means "profile not consulted", never "no identity". */
const appProfileEvidence: IdentityEvidence = async () =>
  registeredEvidence ? registeredEvidence() : { hydrated: false, profileKeyHex: '', userId: '' };

/**
 * A4 fix r1 (review FAIL 2 / OBS-1): with no identity marker (a pre-A4 install, or a marker write that failed), the
 * encrypted profile decides whether a stored seed is this phone's identity:
 *  - 'mismatch': the profile records another key. The seed is CHANGED (never adopted, never signs, never overwritten).
 *  - 'match': the profile records this key, or (hydrated) records no key yet. The seed is adopted and its marker written.
 *  - 'unverified': the profile cannot be consulted now.
 * A4 r5 (owner authorization 2026-12-07 "final A4 security correction", corrections 1 and 2; review r4 Hajj Q1/Q2/Q3,
 * RoamMesh A1/A2/H1): 'unverified' NEVER makes an identity active any more. Before r5 it was "used as before A4", so a
 * pre-A4 seed that the Android Keystore still returned was loaded, signed with and advertised (profile QR) while the
 * encrypted store was locked, although its continuity could not be checked. Now only trustworthy encrypted evidence,
 * read now, decides:
 *  1. the encrypted profile must be hydrated (else 'unverified');
 *  2. a signing key or a well-formed user id recorded in that profile must be this seed's ('mismatch' otherwise; a
 *     mismatch never activates anything, so it is decided even while the encrypted store is locked);
 *  3. the encrypted store must read right now (the activation record), else 'unverified' (it may have locked again
 *     after hydration);
 *  4. an activation record (written by A4 r3+ builds) must be this seed's marker ('mismatch' otherwise).
 * 'match' with nothing recorded at all is a pre-A4 phone whose profile never stored the key: nothing contradicts the
 * seed and the encrypted store works now. ensure() then writes the marker and the activation record (read back) before
 * the identity is loaded. 'unverified' leaves the seed, the marker and the profile untouched; the next check (after
 * unlocking) decides. 'mismatch' opens the identity recovery screen; neither record is overwritten.
 */
async function storedSeedVersusEvidence(publicKeyHex: string, evidence: IdentityEvidence): Promise<'match' | 'mismatch' | 'unverified'> {
  let ev: Awaited<ReturnType<IdentityEvidence>>;
  try {
    ev = await evidence();
  } catch {
    return 'unverified';
  }
  if (!ev || ev.hydrated !== true) return 'unverified';
  const pk = publicKeyHex.toLowerCase();
  const recordedKey = (ev.profileKeyHex ?? '').trim().toLowerCase();
  if (recordedKey !== '' && recordedKey !== pk) return 'mismatch';
  const recordedId = (ev.userId ?? '').trim();
  if (isValidUserId(recordedId) && recordedId !== deriveUserIdFromPublicKeyHex(pk)) return 'mismatch';
  let record: string | null;
  try {
    record = await secureGetItem(PROFILE_IDENTITY_ACTIVATION_RECORD);
  } catch {
    return 'unverified';
  }
  if (record !== null && record !== identityMarkerFor(pk)) return 'mismatch';
  return 'match';
}

/**
 * A5 fix r2 (review r2 Hajj FAIL 1, startup check): the hydrated encrypted profile records this very signing key next to
 * a well-formed user id that is not this key's. Such a profile names two identities at once (a mixed identity); the seed
 * is then treated as CHANGED (recovery screen), never silently active. Nothing is written. A profile that is not loaded,
 * or records another key or no key, is decided by the marker as before. Read synchronously from the hydrated store (the
 * app store registers it), so the start-up path gains no extra round trip.
 */
export type ProfileRecordSource = () => { hydrated: boolean; profileKeyHex: string; userId: string };
let registeredProfileRecord: ProfileRecordSource | null = null;
export function registerProfileRecordSource(fn: ProfileRecordSource | null): void {
  registeredProfileRecord = fn;
}

export function profileRecordContradictsKey(publicKeyHex: string): boolean {
  let rec: ReturnType<ProfileRecordSource> | null;
  try {
    rec = registeredProfileRecord ? registeredProfileRecord() : null;
  } catch {
    return false;
  }
  if (!rec || rec.hydrated !== true) return false;
  const pk = publicKeyHex.toLowerCase();
  const recordedId = (rec.userId ?? '').trim();
  // A5 r6 deepfix (A5-BIND-1): the FULL recorded signing key is bound too. A hydrated profile that records another
  // signing key (whatever its user id says) names another identity: the marked seed is never accepted next to it
  // (the R2 mixed shape: seed and marker of B, profile of A). Only the user's confirmation on the recovery screen settles
  // it (identityRecovery keeps the recorded key and user id, then records this key's own). A profile that records no
  // key is decided by the marker as before.
  const recordedKey = (rec.profileKeyHex ?? '').trim().toLowerCase();
  if (recordedKey !== '' && recordedKey !== pk) return true;
  return isValidUserId(recordedId) && recordedId !== deriveUserIdFromPublicKeyHex(pk);
}

/**
 * A5 r6 owner decision 2026-12-08 (STRICT A5-BIND-1, C1): the hydrated profile record's FULL Ed25519 public key is
 * another key than `publicKeyHex`. Whatever the identity marker says. A stored user id alone is not a key binding (older
 * builds stored ids that are not the key's: 1.3.0 interop, friendAcceptRetry140); it keeps its A4 / A5 r2 handling
 * (marker-less seed: CHANGED by the A4 evidence check; THIS key with another id: settled after confirmation). False
 * while the record is not hydrated or records no key (cannot tell: callers keep their other checks, and live() checks
 * again on every use).
 */
export function profileRecordKeyMismatch(publicKeyHex: string): boolean {
  let rec: ReturnType<ProfileRecordSource> | null;
  try {
    rec = registeredProfileRecord ? registeredProfileRecord() : null;
  } catch {
    return false;
  }
  if (!rec || rec.hydrated !== true) return false;
  const recordedKey = (rec.profileKeyHex ?? '').trim().toLowerCase();
  return recordedKey !== '' && recordedKey !== publicKeyHex.toLowerCase();
}

/**
 * A5 r6 correction (Codex SIGN-04 / BIND-01 "unavailable evidence must not collapse to no mismatch"): the binding of a
 * seed's public key to the synchronously readable profile record, as an explicit tri-state plus 'no-key':
 *  - 'mismatch': the hydrated record names another full Ed25519 key (strict A5-BIND-1, C1);
 *  - 'match' / 'no-key': the hydrated record names this key, or no key (pre-A4 / first-install shape: the marker and the
 *    A4 checks decide, as before);
 *  - 'unavailable': no record source is registered, it throws, or the record is not hydrated. Cannot tell: never "no
 *    mismatch". Callers keep the identity protected (nothing written, nothing deleted) until readable evidence decides.
 */
export type ProfileRecordBinding = 'match' | 'mismatch' | 'no-key' | 'unavailable';
export function profileRecordBinding(publicKeyHex: string): ProfileRecordBinding {
  let rec: ReturnType<ProfileRecordSource> | null;
  try {
    rec = registeredProfileRecord ? registeredProfileRecord() : null;
  } catch {
    return 'unavailable';
  }
  if (!rec || rec.hydrated !== true) return 'unavailable';
  const recordedKey = (rec.profileKeyHex ?? '').trim().toLowerCase();
  if (recordedKey === '') return 'no-key';
  return recordedKey === publicKeyHex.toLowerCase() ? 'match' : 'mismatch';
}

/**
 * A5 r6 correction: affirmative full-key binding evidence for a MARKED seed before it is activated, read or exported.
 * The synchronous record decides when it is readable; otherwise the (awaited) encrypted-profile evidence is consulted,
 * which waits for hydration in the app. Unreadable or unhydrated evidence is 'unavailable' (PROFILE_IDENTITY_UNAVAILABLE
 * for the caller: protected, nothing written or deleted; a later call decides once the profile is readable).
 */
async function markedSeedBinding(publicKeyHex: string, evidence: IdentityEvidence): Promise<'bound' | 'mismatch' | 'unavailable'> {
  const sync = profileRecordBinding(publicKeyHex);
  if (sync === 'mismatch') return 'mismatch';
  if (sync !== 'unavailable') return 'bound';
  let ev: Awaited<ReturnType<IdentityEvidence>>;
  try {
    ev = await evidence();
  } catch {
    return 'unavailable';
  }
  if (!ev || ev.hydrated !== true) return 'unavailable';
  const recordedKey = (ev.profileKeyHex ?? '').trim().toLowerCase();
  if (recordedKey !== '' && recordedKey !== publicKeyHex.toLowerCase()) return 'mismatch';
  return 'bound';
}

/**
 * A5 r6 correction: an identity already loaded stops being usable on a definite mismatch and while the registered
 * record source fails to read (throws). Its binding was established affirmatively when it was loaded in this restore
 * generation (markedSeedBinding / the A4 evidence check), so two states keep that established binding instead of
 * blocking: no source registered at all (a headless path without the app store), and a record that is momentarily not
 * hydrated (zustand passes through it on every rehydrate, e.g. a reload by the secure boot gate; blocking there zeroed
 * the loaded DM key under live friend sessions, friendRestartRecovery). The record is checked again on every use, so a
 * mismatch is caught as soon as it is readable. A restore, recovery or orphan still makes the key stale (generation).
 */
function profileRecordReadFails(): boolean {
  if (!registeredProfileRecord) return false;
  try {
    registeredProfileRecord();
    return false;
  } catch {
    return true;
  }
}
function loadedBindingBlocked(publicKeyHex: string): boolean {
  return profileRecordBinding(publicKeyHex) === 'mismatch' || profileRecordReadFails();
}

/** A5 r6 decision: the public key of the seed this process last read from the seed slot (null: none read, or empty). */
let lastSeedPublicKeyHex: string | null = null;

/**
 * A5 r6 owner decision 2026-12-08 (C2): true while the seed stored on this phone (as last read) is contradicted by the
 * hydrated profile record (profileRecordKeyMismatch). The private-message key and the roster signer are not usable
 * meanwhile (DirectKeys.usable, RosterIdentity), and the profile key is not live. Nothing is changed on disk.
 */
export function profileIdentityBindingProtected(): boolean {
  // A5 r6 correction: also while the registered profile record cannot be read (unavailable evidence is protected).
  return lastSeedPublicKeyHex !== null && loadedBindingBlocked(lastSeedPublicKeyHex);
}

/**
 * A5 r6 decision (C1/C3) at the point of a confirmation: what the hydrated encrypted profile (evidence, read now) says
 * about `publicKeyHex` (null: a NEW identity would be created). True when it records another full signing key (for a
 * new identity: any recorded key, since the new key would contradict it at once). A profile that
 * cannot be consulted now is "cannot tell" (PROFILE_IDENTITY_UNAVAILABLE): nothing is accepted or created.
 */
async function evidenceNamesAnotherIdentity(evidence: IdentityEvidence, publicKeyHex: string | null): Promise<boolean> {
  let ev: Awaited<ReturnType<IdentityEvidence>>;
  try {
    ev = await evidence();
  } catch (e) {
    throw unavailable('profile not readable', e);
  }
  if (!ev || ev.hydrated !== true) throw unavailable('profile not loaded');
  // The full recorded key decides (C1); a stored user id alone keeps its A4 handling (see profileRecordKeyMismatch).
  const recordedKey = (ev.profileKeyHex ?? '').trim().toLowerCase();
  if (recordedKey === '') return false;
  return publicKeyHex === null || recordedKey !== publicKeyHex.toLowerCase();
}

/**
 * A4 r5 (correction 5, time-of-check/time-of-use): the encrypted store reads right now. Called again at the point of
 * persistence and of activation, so a store that locked after an earlier check never lets a key be stored or activated.
 */
export async function verifyEncryptedStoreReadable(): Promise<void> {
  try {
    await secureGetItem(PROFILE_IDENTITY_ACTIVATION_RECORD);
  } catch (e) {
    throw unavailable('encrypted storage locked', e);
  }
}

/**
 * A4 fix r1 (review FAIL 1 / OBS-2): true once this process created a fresh profile identity (a proven first install).
 * DirectKeys may then create the first private-message key in the same process even though the profile seed now exists.
 */
let freshIdentityCreatedThisProcess = false;
export function profileIdentityCreatedFreshThisProcess(): boolean {
  return freshIdentityCreatedThisProcess;
}

/**
 * A4 fix r1: non-secret note written (before the seed) when a fresh profile identity is created on a proven first
 * install, and removed by DirectKeys once the first private-message key exists. It lets a restart that happened between
 * the two still create the first key, while an upgraded established phone (which never has the note) cannot.
 */
export const FIRST_INSTALL_DM_KEY_PENDING = 'smartpath_dm_key_first_install_pending_v1';
export async function firstInstallDmKeyPending(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(FIRST_INSTALL_DM_KEY_PENDING)) !== null;
  } catch {
    return false; // cannot prove a first install
  }
}

/**
 * A4 r3 (owner decision 2026-12-07, "A4 identity creation while encrypted storage is locked"): a first-install identity
 * is created as a staged commit, and nothing uses, signs with, shows or advertises it before the last stage:
 *   1. availability: the encrypted store opens and reads (the activation record below) and the Keystore stores and
 *      reads back a probe value; otherwise nothing is generated (PROFILE_IDENTITY_UNAVAILABLE, Retry later);
 *   2. the activation-pending note and the first-install note are written and read back (else abort, nothing generated);
 *   3. the seed is generated, written to the Keystore and read back;
 *   4. activation: the identity marker (AsyncStorage) and the activation record (encrypted store) are written and read
 *      back, then the activation-pending note is removed and verified gone. Only then is the identity loaded.
 * A restart between any two stages resumes (a stored seed with the pending note is activated once storage is
 * available) or starts again (no seed yet: generated anew, nothing was ever used). An activated identity is never
 * replaced: the encrypted activation record keeps proving it existed even if the marker is lost and the seed reads
 * empty (review r2 R9).
 */
export const PROFILE_IDENTITY_ACTIVATION_PENDING = 'smartpath_profile_identity_activation_pending_v1';
/** Encrypted-store record of an activated identity (the marker value: non-secret). Written once, never removed. */
export const PROFILE_IDENTITY_ACTIVATION_RECORD = 'smartpath_profile_identity_activated_v1';
/** Keystore slot used only to prove the Keystore stores and reads back before an identity key is generated. */
export const IDENTITY_KEYSTORE_PROBE_SLOT = 'smartpath_identity_keystore_probe_v1';

function unavailable(what: string, e?: unknown): Error {
  return new Error(`${PROFILE_IDENTITY_UNAVAILABLE}: ${what}${e === undefined ? '' : `: ${String((e as Error)?.message ?? e)}`}`);
}

async function readActivationPending(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(PROFILE_IDENTITY_ACTIVATION_PENDING)) !== null;
  } catch (e) {
    throw unavailable('activation note unreadable', e);
  }
}

async function setAsyncVerified(key: string, value: string): Promise<void> {
  await AsyncStorage.setItem(key, value);
  if ((await AsyncStorage.getItem(key)) !== value) throw new Error(`${key} not persisted`);
}

/**
 * A4 r3 stage 1: the encrypted store and the Keystore both work right now. Throws PROFILE_IDENTITY_UNAVAILABLE (nothing
 * generated, nothing written except the probe slot) when either does not. Also used before a first private-message key.
 */
export async function verifySecureStorageForNewIdentity(): Promise<void> {
  try {
    await secureGetItem(PROFILE_IDENTITY_ACTIVATION_RECORD);
  } catch (e) {
    throw unavailable('encrypted storage locked', e);
  }
  const probe = bytesToHex(Crypto.getRandomBytes(16));
  try {
    await SecureStore.setItemAsync(IDENTITY_KEYSTORE_PROBE_SLOT, probe, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
    if ((await SecureStore.getItemAsync(IDENTITY_KEYSTORE_PROBE_SLOT)) !== probe) throw new Error('probe did not read back');
  } catch (e) {
    throw unavailable('keystore unavailable', e);
  }
}

/** A4 r3 stage 4: marker and encrypted activation record written and read back, then the pending note removed. */
async function activateIdentity(publicKeyHex: string): Promise<void> {
  const marker = identityMarkerFor(publicKeyHex);
  try {
    // A4 r5 (correction 5): the encrypted store is checked at the point of activation, before the marker is written.
    // Every caller has the activation-pending note in place first, so a marker written before a failed record write
    // never makes the identity active on its own (marker + pending note = finish the activation, with its checks).
    await verifyEncryptedStoreReadable();
    await setAsyncVerified(PROFILE_IDENTITY_MARKER, marker);
    // A4 r4: the record is written once (it proves that an identity was activated on this phone). A user-confirmed new
    // identity keeps an existing record, so the encrypted store is not changed; the store must still read.
    if ((await secureGetItem(PROFILE_IDENTITY_ACTIVATION_RECORD)) === null) {
      await secureSetItem(PROFILE_IDENTITY_ACTIVATION_RECORD, marker);
      if ((await secureGetItem(PROFILE_IDENTITY_ACTIVATION_RECORD)) !== marker) throw new Error('activation record not persisted');
    }
    await AsyncStorage.removeItem(PROFILE_IDENTITY_ACTIVATION_PENDING);
    if ((await AsyncStorage.getItem(PROFILE_IDENTITY_ACTIVATION_PENDING)) !== null) throw new Error('activation note not removed');
  } catch (e) {
    throw unavailable('identity not activated', e);
  }
}

function readIdentityMarker(): Promise<string | null> {
  return AsyncStorage.getItem(PROFILE_IDENTITY_MARKER).catch((e: unknown) => {
    throw new Error(`${PROFILE_IDENTITY_UNAVAILABLE}: marker unreadable: ${String((e as Error)?.message ?? e)}`);
  });
}

/** The seed slot, read up to IDENTITY_READ_ATTEMPTS times (a transient keystore error), else an error. */
function readSeedSlot(attempt = 1): Promise<string | null> {
  return SecureStore.getItemAsync(ED25519_SLOT).catch((e: unknown) => {
    if (attempt >= IDENTITY_READ_ATTEMPTS) throw new Error(`profile identity unreadable: ${String(e)}`);
    return readSeedSlot(attempt + 1);
  });
}

/** Writes the seed slot and reads it back: a key that was not stored is never used. */
async function writeSeedVerified(hex: string): Promise<void> {
  await SecureStore.setItemAsync(ED25519_SLOT, hex, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
  if ((await SecureStore.getItemAsync(ED25519_SLOT)) !== hex) throw new Error('profile identity not persisted');
}

export type ProfileIdentityAssessment =
  | { state: 'ok'; publicKeyHex: string; markerMissing: boolean }
  | { state: 'fresh' }
  | { state: 'recovery-required' }
  | { state: 'changed'; storedPublicKeyHex: string; bindingMismatch?: true };

type InternalAssessment = ProfileIdentityAssessment & { seed?: Uint8Array; pendingActivation?: boolean };

const RESTORE_PENDING = 'identity restore pending';

/**
 * A5 fix r4 (owner authorization 2026-12-07, defect 2): the identity write lease for the restore generation `gen` (see
 * IdentityRestoreJournal.beginIdentityWrite), or PROFILE_IDENTITY_UNAVAILABLE when a restore is reserved or running or
 * ran since `gen` was read: a write prepared before a restore never lands after it.
 */
function identityWriteLease(gen: number): () => void {
  const release = beginIdentityWrite(gen);
  if (!release) throw unavailable(RESTORE_PENDING);
  return release;
}

/** A5 fix r4: true while the restore generation is still `gen` and no restore is reserved or running. */
function restoreUnchangedSince(gen: number): boolean {
  // A5 r6 deepfix (A5-CACHE-1/D20-1): and only while the restore barrier is known clear (both the note and the
  // encrypted journal were read and found absent; an orphan found later makes the key unusable at once).
  return identityRestoreKnownClear() && !identityRestoreRunning() && identityRestoreGeneration() === gen;
}

async function assessInternal(evidence: IdentityEvidence): Promise<InternalAssessment> {
  // A5: while an identity restore is in progress or must be recovered, no identity is assessed, loaded or created (the
  // slots may hold a half-written restore). ensure() recovers it first (IdentityRestoreJournal). Read together with the
  // slots (no extra round trip on the start-up path).
  // A5 r6 decision round: the barrier is read AFTER the slots (not in parallel): its encrypted-journal read opens the
  // encrypted store, and opening it in parallel with the seed read let a transient Keystore error be cached as a
  // failed open for the whole process (B3.4 fail-closed suite); this is the order the A4 checks read in.
  const [stored, marker, pending] = await Promise.all([readSeedSlot(), readIdentityMarker(), readActivationPending()]);
  const barrier = await identityRestoreBarrierState();
  if (barrier === 'pending') throw unavailable(RESTORE_PENDING);
  // A5 r6 decision round (A4 r5 M1/L1 kept): with the encrypted journal unreadable (store locked) a verdict that
  // activates nothing (changed, recovery-required) is still decided as in A4; 'ok' and 'fresh' are never returned until
  // the barrier is proven clear (the r6 rule: a locked journal read is never "no restore").
  const activating = <T>(v: T): T => {
    if (barrier !== 'clear') {
      if (v && typeof v === 'object' && 'seed' in v) (v as { seed?: Uint8Array }).seed?.fill(0);
      throw unavailable(RESTORE_PENDING);
    }
    return v;
  };
  if (stored === null) lastSeedPublicKeyHex = null;
  if (stored !== null) {
    const seed = hexToBytes(stored);
    if (!seed || seed.length !== 32) throw new Error('profile identity stored value is malformed');
    const publicKeyHex = bytesToHex(ed25519.getPublicKey(seed));
    lastSeedPublicKeyHex = publicKeyHex;
    // A5 r6 owner decision 2026-12-08 (STRICT A5-BIND-1, C1/C2): a hydrated profile that records another full signing
    // key blocks this seed whatever the marker says or the user confirmed before (an older build
    // accepted such a seed by confirmation). Protected recovery: CHANGED, flagged so no confirmation accepts it.
    if (profileRecordKeyMismatch(publicKeyHex)) {
      seed.fill(0);
      return { state: 'changed', storedPublicKeyHex: publicKeyHex, bindingMismatch: true };
    }
    // A4 (d): the stored seed must be the identity this phone recorded.
    if (marker !== null && marker !== identityMarkerFor(publicKeyHex)) {
      seed.fill(0);
      return { state: 'changed', storedPublicKeyHex: publicKeyHex };
    }
    // A5 fix r2: a profile that records this key with another identity's user id is never accepted by the marker.
    if (marker !== null && profileRecordContradictsKey(publicKeyHex)) {
      seed.fill(0);
      return { state: 'changed', storedPublicKeyHex: publicKeyHex };
    }
    if (marker !== null) {
      // A5 r6 correction (SIGN-04 / BIND-01): a marked seed needs affirmative binding evidence too. Absent, unhydrated
      // or throwing profile evidence is UNAVAILABLE (never "no mismatch"); a definite full-key mismatch is protected
      // recovery (strict A5-BIND-1). Nothing is written or removed either way.
      const binding = await markedSeedBinding(publicKeyHex, evidence);
      if (binding === 'mismatch') {
        seed.fill(0);
        return { state: 'changed', storedPublicKeyHex: publicKeyHex, bindingMismatch: true };
      }
      if (binding === 'unavailable') {
        seed.fill(0);
        // With the restore barrier not proven clear the earlier verdict is kept (RESTORE_PENDING: ensure() recovers first).
        if (barrier !== 'clear') throw unavailable(RESTORE_PENDING);
        throw unavailable('profile binding evidence unavailable (profile record not readable or not loaded)');
      }
    }
    if (marker === null) {
      const verdict = await storedSeedVersusEvidence(publicKeyHex, evidence);
      if (verdict === 'mismatch') {
        seed.fill(0);
        return { state: 'changed', storedPublicKeyHex: publicKeyHex };
      }
      if (verdict === 'unverified') {
        // A4 r5 (correction 1): a stored seed whose continuity cannot be verified now (encrypted profile or encrypted
        // store not readable) never becomes active, even though the Keystore returned it. Nothing is written or changed.
        seed.fill(0);
        throw unavailable(pending ? 'identity activation pending, profile not loaded' : 'identity continuity unverified, encrypted profile not readable');
      }
    }
    return activating<InternalAssessment>({
      state: 'ok', publicKeyHex, markerMissing: marker === null, seed,
      ...(pending ? { pendingActivation: true } : {}),
    });
  }
  if (marker !== null) return { state: 'recovery-required' };
  let ev: Awaited<ReturnType<IdentityEvidence>>;
  try {
    ev = await evidence();
  } catch (e) {
    throw new Error(`${PROFILE_IDENTITY_UNAVAILABLE}: ${String((e as Error)?.message ?? e)}`);
  }
  if ((ev.profileKeyHex ?? '').trim() !== '' || (ev.userId ?? '').trim() !== '') return { state: 'recovery-required' };
  if (!ev.hydrated) throw new Error(`${PROFILE_IDENTITY_UNAVAILABLE}: profile not loaded`);
  // A4 fix r2 (review r2 R10/R9): phones onboarded before 9a4708a never recorded the identity in the profile. An empty
  // seed slot is a first install only when nothing else shows that an identity existed.
  if (ev.priorUse === true) return { state: 'recovery-required' };
  let dmSlot: string | null;
  let dmMarker: string | null;
  try {
    [dmSlot, dmMarker] = await Promise.all([SecureStore.getItemAsync(DM_KEY_SLOT), AsyncStorage.getItem(DM_KEY_MARKER)]);
  } catch (e) {
    throw new Error(`${PROFILE_IDENTITY_UNAVAILABLE}: private-message key evidence unreadable: ${String((e as Error)?.message ?? e)}`);
  }
  if (dmSlot !== null || dmMarker !== null) return { state: 'recovery-required' };
  // A4 r3 (settles review r2 R9): an identity activated by this build is also recorded in the encrypted store, so a
  // lost marker next to an empty seed slot is never a first install. An encrypted store that cannot be read is
  // "cannot tell right now" (no identity is created while it is locked).
  let record: string | null;
  try {
    record = await secureGetItem(PROFILE_IDENTITY_ACTIVATION_RECORD);
  } catch (e) {
    throw unavailable('encrypted storage locked', e);
  }
  if (record !== null) return { state: 'recovery-required' };
  return activating<InternalAssessment>({ state: 'fresh' });
}

/** Read-only: what ensure() would do. Never generates or writes anything. Throws when it cannot tell right now. */
export async function assessProfileIdentity(evidence: IdentityEvidence = appProfileEvidence): Promise<ProfileIdentityAssessment> {
  const a = await assessInternal(evidence);
  if (a.seed) a.seed.fill(0);
  // The public assessment keeps its A4 shape (the binding flag is internal; profileIdentityBindingProtected() reports it).
  const { seed: _seed, pendingActivation: _pending, ...rest } = a;
  if (rest.state === 'changed') delete (rest as { bindingMismatch?: true }).bindingMismatch;
  return rest as ProfileIdentityAssessment;
}

export class ProfileIdentityManager {
  private priv: Uint8Array | null = null;
  private pubHex: string | null = null;
  private uid: string | null = null;
  private loading: Promise<{ publicKeyHex: string; userId: string }> | null = null;
  /** A5 fix r4: the restore generation the active key was loaded in (a restore since then makes it unusable). */
  private loadedGeneration = -1;
  /** A4: the recovery code of the last failed ensure() (RECOVERY_REQUIRED / CHANGED_RECOVERY_REQUIRED), else null. */
  private recovery: string | null = null;

  /** Tests inject the evidence source; the app reads the hydrated encrypted profile. */
  constructor(private readonly evidence: IdentityEvidence = appProfileEvidence) {}

  /**
   * A5 fix r4: the loaded key is usable only while no restore is reserved or running and no restore ran since it was
   * loaded (identity generation). Otherwise it is stale: never returned, signed with, shown or advertised.
   */
  private live(): boolean {
    // A5 r6 owner decision 2026-12-08 (C1/C2): and only while the hydrated profile record does not name another signing
    // identity (a record hydrated or changed after the key was loaded stops it at once: no signing, no QR, no id).
    // A5 r6 correction: and not while the registered profile record is unreadable / unhydrated (loadedBindingBlocked).
    return this.priv !== null && this.pubHex !== null && this.uid !== null && restoreUnchangedSince(this.loadedGeneration)
      && !loadedBindingBlocked(this.pubHex);
  }

  async ensure(): Promise<{ publicKeyHex: string; userId: string }> {
    if (this.live()) {
      return { publicKeyHex: this.pubHex!, userId: this.uid! };
    }
    if (this.priv) {
      // A5 fix r4: a key loaded before a restore is dropped; the identity is read again from the committed records.
      this.priv.fill(0);
      this.priv = null;
      this.pubHex = null;
      this.uid = null;
      this.loading = null;
      if (identityRestoreRunning()) throw unavailable(RESTORE_PENDING);
    }
    if (!this.loading) {
      // B3.4 task A (STEP3 [IDENTITY medium]): fail closed. A store that cannot be read, a malformed stored value or a
      // new key that cannot be saved never yields a made-up identity (another user id for the session) and never
      // overwrites what is stored; ensure rejects and a later call tries again.
      // P0-A / A4: an empty seed slot is a first run only when nothing shows an earlier identity (see above).
      // A5 fix r4: assigned before the attempt's first await completes; checked right before the key becomes active.
      let attempt: Promise<{ publicKeyHex: string; userId: string }> | null = null;
      attempt = (async () => {
        // A5: an interrupted identity restore is finished or rolled back first (identity A or B whole, never mixed). A
        // recovery that cannot run now (encrypted store locked, stores not loaded) keeps every identity inactive.
        // (assessInternal reports a pending restore together with its slot reads; only then is it recovered here.)
        // A5 fix r4 (defect 2): the restore generation this attempt reads in. A restore reserved, running or completed
        // (or rolled back) after this point invalidates the attempt: it never writes (write lease) and never makes its
        // key active (checked immediately before the assignment below).
        let a: InternalAssessment;
        let gen = identityRestoreGeneration();
        try {
          if (identityRestoreRunning()) throw unavailable(RESTORE_PENDING);
          a = await assessInternal(this.evidence);
        } catch (e) {
          if (!String((e as Error)?.message ?? e).includes(RESTORE_PENDING)) throw e;
          try {
            await recoverPendingIdentityRestore();
          } catch (r) {
            throw unavailable(RESTORE_PENDING, r);
          }
          gen = identityRestoreGeneration();
          a = await assessInternal(this.evidence);
        }
        if ((a.state === 'fresh' || a.state === 'recovery-required') && (await readSeedSlot()) !== null) {
          // A4 fix r2: read the slot again right before the first write (as DirectKeys does). It is not proven empty (the
          // earlier empty read was transient), so the stored seed is assessed instead; it is never written over.
          // A4 r3: an empty read that would show the recovery screen is read once more too (the stored seed then goes
          // through every identity check again).
          a = await assessInternal(this.evidence);
          if (a.state === 'fresh') throw new Error(`${PROFILE_IDENTITY_UNAVAILABLE}: seed slot reads inconsistently`);
        }
        if (a.state === 'recovery-required') {
          this.recovery = PROFILE_IDENTITY_RECOVERY_REQUIRED;
          throw new Error(PROFILE_IDENTITY_RECOVERY_REQUIRED);
        }
        if (a.state === 'changed') {
          this.recovery = PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED;
          throw new Error(PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED);
        }
        let seed: Uint8Array;
        // A5 fix r4 (defect 2, map H-R3-1d): every write below (first-install notes, seed, activation) runs under the
        // identity write lease taken for this attempt's generation. A restore reserved before the lease refuses it (no
        // write, nothing generated); a restore that starts while the lease is held waits until the writes finished.
        let release: (() => void) | null = null;
        try {
          if (a.state === 'fresh') {
            // A4 r3 (owner decision 2026-12-07): staged first-install commit. Stage 1: storage available, else abort.
            await verifySecureStorageForNewIdentity();
            release = identityWriteLease(gen);
            // Stage 2: the notes that let a restart resume or start again (read back; a failure aborts before generating).
            try {
              await setAsyncVerified(PROFILE_IDENTITY_ACTIVATION_PENDING, '1');
              await setAsyncVerified(FIRST_INSTALL_DM_KEY_PENDING, '1');
            } catch (e) {
              throw unavailable('first-install note not persisted', e);
            }
            // Stage 3: generate, persist, read back. A4 r5 (correction 5): the encrypted store is checked again at the point
            // of persistence (it may have locked since stage 1); a locked store aborts before any seed exists.
            await verifyEncryptedStoreReadable();
            // A5 fix r4: the seed slot must still be empty right before the first write (a restore may have written it
            // before this lease; the generation check makes that impossible, this keeps it so).
            if ((await readSeedSlot()) !== null) throw unavailable('seed slot changed');
            seed = Crypto.getRandomBytes(32);
            try {
              await writeSeedVerified(bytesToHex(seed));
            } catch (e) {
              seed.fill(0);
              throw e;
            }
          } else {
            seed = a.seed!;
          }
        } catch (e) {
          release?.();
          throw e;
        }
        // Stage 4 (also a resumed first install): activation. Until it completes nothing is loaded, used or advertised.
        // A4 r5 (corrections 1 and 2): a marker-less stored seed whose continuity was just verified against the encrypted
        // evidence (a pre-A4 phone, or a lost marker) is activated the same way: the encrypted store is checked again,
        // the marker and the encrypted activation record are written and read back, and only then is it loaded. A failed
        // step leaves it inactive and untouched (the next start checks again).
        const pair = generateEd25519KeyPair(seed);
        try {
          if (a.state === 'fresh' || a.pendingActivation || a.markerMissing) {
            try {
              if (!release) release = identityWriteLease(gen);
              if (a.state !== 'fresh' && !a.pendingActivation) {
                // A verified pre-A4 seed: the same staged commit as a first install. The pending note (read back) comes
                // first, so a failed or interrupted activation is resumed with its checks and never accepted by marker.
                try {
                  await setAsyncVerified(PROFILE_IDENTITY_ACTIVATION_PENDING, '1');
                } catch (e) {
                  throw unavailable('activation note not persisted', e);
                }
              }
              await activateIdentity(pair.publicKeyHex);
            } catch (e) {
              seed.fill(0);
              pair.privateKey.fill(0);
              throw e;
            }
            if (a.state === 'fresh') freshIdentityCreatedThisProcess = true;
          }
        } finally {
          release?.();
        }
        // A5: a restore that started meanwhile wins; this key is not loaded (the next ensure() loads the result).
        if (!identityRestoreKnownClear() && (await identityRestorePending())) {
          pair.privateKey.fill(0);
          throw unavailable(RESTORE_PENDING);
        }
        // A5 fix r4 (defect 2, review r3 RoamMesh R3-1 / map H-R3-1): immediately before the key becomes active (no await
        // in between): no restore reserved or running, none ran since this attempt read the slots, and this attempt was
        // not cut off by a restore's reset(). A key read before a restore committed (or rolled back) is never active.
        if (!restoreUnchangedSince(gen) || this.loading !== attempt) {
          pair.privateKey.fill(0);
          throw unavailable(RESTORE_PENDING);
        }
        this.priv = pair.privateKey;
        this.pubHex = pair.publicKeyHex;
        this.uid = pair.userId;
        this.loadedGeneration = gen;
        this.recovery = null;
        return { publicKeyHex: pair.publicKeyHex, userId: pair.userId };
      })();
      const started = attempt;
      this.loading = started;
      started.catch(() => {
        if (this.loading === started) this.loading = null;
      });
    }
    return this.loading;
  }

  /** After the user confirmed a new identity: forget the cached result so the next ensure() loads it. */
  reset(): void {
    this.priv?.fill(0);
    this.priv = null;
    this.pubHex = null;
    this.uid = null;
    this.loading = null;
    this.recovery = null;
    this.loadedGeneration = -1;
  }

  /**
   * A5 r6 deepfix (A5-CACHE-1): run synchronously when a restore reserves the identity, starts its transaction or a
   * recovery starts. A loaded seed is zeroed and dropped; a load in progress is left to its own generation checks (it
   * may be the ensure() that runs the recovery).
   */
  dropForRestore(): void {
    if (this.priv !== null) this.reset();
  }

  /** A4: set while the last ensure() found an identity that needs the user's recovery decision. */
  recoveryState(): string | null {
    return this.live() ? null : this.recovery;
  }

  // A5 fix r4 (defect 2, point 5): the synchronous accessors serve the key only while it is live (see live()): after a
  // restore they return null until ensure() has read and verified the committed identity again.
  publicKeyHex(): string | null {
    return this.live() ? this.pubHex : null;
  }

  userId(): string | null {
    return this.live() ? this.uid : null;
  }

  signDetached(payload: string): string | null {
    if (!this.live()) return null;
    const sig = ed25519.sign(utf8ToBytes(payload), this.priv!);
    return bytesToHex(sig);
  }

  verifyDetached(payload: string, sigHex: string, publicKeyHex: string): boolean {
    const pk = hexToBytes(publicKeyHex);
    const sig = hexToBytes(sigHex);
    if (!pk || pk.length !== 32 || !sig || sig.length !== 64) return false;
    try {
      return ed25519.verify(sig, utf8ToBytes(payload), pk);
    } catch {
      return false;
    }
  }

  buildMyProfileQr(profile: PilgrimProfile, x25519PublicKey?: string | null): string | null {
    if (!this.live()) return null;
    return buildSignedProfileQr(profile, this.priv!, { x25519PublicKey });
  }
}

export const profileIdentity = new ProfileIdentityManager();
// A5 r6 deepfix (A5-CACHE-1): a restore reservation, transaction or recovery synchronously zeroes and drops the seed.
registerIdentityRestoreInvalidator(() => profileIdentity.dropForRestore());

/** Read-only durable profile binding. A missing or unreadable seed never creates an identity here. */
async function readPersistedProfileSeed(): Promise<Uint8Array | null> {
  // A5 fix r4: the generation is checked again after the last read (readPersistedProfileSeedChecked).
  if (!identityRestoreKnownClear() && (await identityRestorePending())) throw unavailable(RESTORE_PENDING);
  const stored = await SecureStore.getItemAsync(ED25519_SLOT);
  if (stored === null) return null;
  // A4 r3: a seed whose first activation has not finished is not an identity yet: it never signs or leaves the phone.
  if ((await AsyncStorage.getItem(PROFILE_IDENTITY_ACTIVATION_PENDING)) !== null) throw unavailable('identity activation pending');
  const seed = hexToBytes(stored);
  if (!seed || seed.length !== 32) throw new Error('Profile identity unavailable');
  // A4: a seed that is not the identity this phone recorded never signs (SPIN, reports) until the user confirmed it.
  const marker = await AsyncStorage.getItem(PROFILE_IDENTITY_MARKER);
  const publicKeyHex = bytesToHex(ed25519.getPublicKey(seed));
  lastSeedPublicKeyHex = publicKeyHex;
  // A5 r6 owner decision (C1/C2): a seed the hydrated profile record contradicts never signs, marker or not.
  if (profileRecordKeyMismatch(publicKeyHex)) {
    seed.fill(0);
    throw new Error(PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED);
  }
  if (marker !== null && (marker !== identityMarkerFor(publicKeyHex) || profileRecordContradictsKey(publicKeyHex))) {
    seed.fill(0);
    throw new Error(PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED);
  }
  // A5 r6 correction (SIGN-04): a marked seed signs only with affirmative binding evidence read now.
  if (marker !== null) {
    const binding = await markedSeedBinding(publicKeyHex, appProfileEvidence);
    if (binding !== 'bound') {
      seed.fill(0);
      throw binding === 'mismatch' ? new Error(PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED) : unavailable('profile binding evidence unavailable');
    }
  }
  // A4 fix r1: without the marker, the encrypted profile decides (a different recorded key never signs).
  // A4 r5 (correction 1): and a seed whose continuity cannot be verified now never signs either (read-only: nothing is
  // written here; ensure() records a verified seed).
  if (marker === null) {
    const verdict = await storedSeedVersusEvidence(publicKeyHex, appProfileEvidence);
    if (verdict !== 'match') {
      seed.fill(0);
      throw verdict === 'mismatch' ? new Error(PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED) : unavailable('identity continuity unverified');
    }
  }
  return seed;
}

/**
 * A5 fix r4 (defect 2): the persisted seed, read entirely within one restore generation: a restore that was reserved,
 * ran or rolled back while it was read makes the result stale, so it is discarded (never signed with or returned).
 */
async function readPersistedProfileSeedChecked(): Promise<Uint8Array | null> {
  const gen = identityRestoreGeneration();
  if (identityRestoreRunning()) throw unavailable(RESTORE_PENDING);
  const seed = await readPersistedProfileSeed();
  if (!restoreUnchangedSince(gen)) {
    seed?.fill(0);
    throw unavailable(RESTORE_PENDING);
  }
  return seed;
}

export async function readPersistedProfilePublicKey(): Promise<string | null> {
  const seed = await readPersistedProfileSeedChecked();
  if (!seed) return null;
  try {
    return bytesToHex(ed25519.getPublicKey(seed));
  } finally {
    seed.fill(0);
  }
}

/** Signs SPIN profile certificates without exporting the existing profile seed. */
export async function signWithPersistedProfile(expected: string, bytes: Uint8Array): Promise<string> {
  const seed = await readPersistedProfileSeedChecked();
  if (!seed) throw new Error('Profile identity unavailable');
  try {
    if (bytesToHex(ed25519.getPublicKey(seed)) !== expected) throw new Error('Profile changed');
    return bytesToHex(ed25519.sign(bytes,seed));
  } finally {
    seed.fill(0);
  }
}

/**
 * B3.4 task A (STEP3 [IDENTITY high]): the Ed25519 profile seed for the encrypted identity backup, straight from the
 * secure store (hex), or null. Never logged.
 */
export async function exportProfileSeedHex(): Promise<string | null> {
  // A5: never while an identity restore is in progress or must be recovered (the slot may hold a half-written restore).
  // A5 fix r4: and never a seed read across a restore (generation checked again after the last read, below).
  const gen = identityRestoreGeneration();
  if (identityRestoreRunning()) throw unavailable(RESTORE_PENDING);
  if (!identityRestoreKnownClear() && (await identityRestorePending())) throw unavailable(RESTORE_PENDING);
  // A4 (c): a seed slot that cannot be read is an error, never a silent "no seed" (a backup would omit the key).
  const v = await SecureStore.getItemAsync(ED25519_SLOT);
  // A4 r3: an identity that was never activated is never exported (an error, never a silent "no seed").
  if (v !== null && (await AsyncStorage.getItem(PROFILE_IDENTITY_ACTIVATION_PENDING)) !== null) throw unavailable('identity activation pending');
  const seed = v ? hexToBytes(v) : null;
  if (!seed || seed.length !== 32) return null;
  // A4 r5 (correction 1): a seed that is not this phone's verified identity never leaves the phone (an error, never a
  // silent "no seed"): a marker that records another key, or no marker while the continuity cannot be verified now.
  try {
    const publicKeyHex = bytesToHex(ed25519.getPublicKey(seed));
    const marker = await AsyncStorage.getItem(PROFILE_IDENTITY_MARKER);
    // A5 r6 owner decision (C1/C2): a seed the hydrated profile record contradicts never leaves the phone in a backup.
    if (profileRecordKeyMismatch(publicKeyHex)) throw new Error(PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED);
    if (marker !== null && marker !== identityMarkerFor(publicKeyHex)) throw new Error(PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED);
    // A5 r6 correction (SIGN-04): a marked seed leaves the phone in a backup only with affirmative binding evidence.
    if (marker !== null) {
      const binding = await markedSeedBinding(publicKeyHex, appProfileEvidence);
      if (binding === 'mismatch') throw new Error(PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED);
      if (binding === 'unavailable') throw unavailable('profile binding evidence unavailable');
    }
    if (marker === null) {
      const verdict = await storedSeedVersusEvidence(publicKeyHex, appProfileEvidence);
      if (verdict === 'mismatch') throw new Error(PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED);
      if (verdict === 'unverified') throw unavailable('identity continuity unverified');
    }
  } finally {
    seed.fill(0);
  }
  if (!restoreUnchangedSince(gen)) throw unavailable(RESTORE_PENDING);
  return v!.trim().toLowerCase();
}

/** B3.4 task A restore: replaces the stored profile seed (32 bytes hex only). The app must restart afterwards. */
export async function importProfileSeedHex(hex: unknown): Promise<boolean> {
  if (typeof hex !== 'string') return false;
  const seed = hexToBytes(hex);
  if (!seed || seed.length !== 32) return false;
  // A5 fix r4: an unjournaled legacy writer (no production caller) never runs during or across a restore.
  const gen = identityRestoreGeneration();
  if (!identityRestoreKnownClear() && (await identityRestorePending())) return false;
  const release = beginIdentityWrite(gen);
  if (!release) return false;
  try {
    const value = bytesToHex(seed);
    const marker = identityMarkerFor(bytesToHex(ed25519.getPublicKey(seed)));
    const previous = await AsyncStorage.getItem(PROFILE_IDENTITY_MARKER);
    // A4 (e): only a seed that reads back is restored.
    await writeSeedVerified(value);
    // The user restored this identity: the marker follows it (the replaced one is kept), so the next start accepts it.
    if (previous !== null && previous !== marker) {
      // A5 r6 deepfix (architectural risk 6): a collision-resistant name, never written over an existing record.
      await keepUnderNewRecordName(PROFILE_IDENTITY_REPLACED_PREFIX, previous, (n) => AsyncStorage.getItem(n), (n, v) => AsyncStorage.setItem(n, v));
    }
    await AsyncStorage.setItem(PROFILE_IDENTITY_MARKER, marker);
    if ((await AsyncStorage.getItem(PROFILE_IDENTITY_MARKER)) !== marker) return false;
    profileIdentity.reset();
    return true;
  } catch {
    return false;
  } finally {
    release();
  }
}

/**
 * A5: after a restore transaction committed (or rolled back), forget everything loaded in this process, including the
 * "fresh identity created in this process" flag: a restored identity is never treated as a first install (no private-
 * message key is generated for it automatically).
 */
export function resetProfileIdentityAfterRestore(): void {
  freshIdentityCreatedThisProcess = false;
  profileIdentity.reset();
}

/**
 * P0-A / A4: the user confirmed, on the identity recovery screen, that this phone starts a new identity. Allowed only
 * while ensure() reports RECOVERY_REQUIRED or CHANGED_RECOVERY_REQUIRED.
 *  - RECOVERY_REQUIRED: a new seed is created and used only after it reads back.
 *  - CHANGED_RECOVERY_REQUIRED: the seed already stored on this phone is accepted (it is never overwritten).
 * The old marker is kept under PROFILE_IDENTITY_REPLACED_PREFIX. The protected store, messages, friends and backups are
 * not touched. Friends must verify the new identity again (the recovery screen says so).
 * A4 r4 (owner decision 2026-12-07; review r3 P6): the same staged commit as a first install. Nothing is written,
 * generated or accepted unless the encrypted store and the Keystore work right now; the activation-pending note is
 * written first (so nothing signs with, exports or loads the identity before activation, and a restart resumes the
 * activation); the new seed is persisted and read back; then the marker and the encrypted activation record are written
 * and read back. Only then is the identity loaded. Any failed step throws and leaves no active identity.
 */
export async function confirmNewProfileIdentity(
  confirmed: boolean,
  evidence: IdentityEvidence = appProfileEvidence,
): Promise<{ publicKeyHex: string; userId: string }> {
  if (confirmed !== true) throw new Error('PROFILE_IDENTITY_CONFIRMATION_REQUIRED');
  // A5 fix r4 (defect 2): the assessment and every write below belong to one restore generation (write lease); a
  // restore reserved, running or completed meanwhile refuses the confirmation (nothing written).
  const gen = identityRestoreGeneration();
  if (identityRestoreRunning()) throw unavailable(RESTORE_PENDING);
  const a = await assessInternal(evidence);
  if (a.seed) a.seed.fill(0);
  if (a.state !== 'recovery-required' && a.state !== 'changed') throw new Error('PROFILE_IDENTITY_NEW_NOT_ALLOWED');
  // A4 fix r2 (narrows OBS-3): a seed slot that now reads non-empty is never written over (nothing is recorded either);
  // the next check assesses the stored seed.
  if (a.state === 'recovery-required' && (await readSeedSlot()) !== null) throw new Error('PROFILE_IDENTITY_NEW_NOT_ALLOWED');
  // A5 r6 owner decision 2026-12-08 (STRICT A5-BIND-1, C3/C4): the user's confirmation alone never settles a binding
  // mismatch. A stored seed that the hydrated profile contradicts is never accepted, and no new identity is created
  // while the profile records another identity (its key would contradict it at once). Nothing is written; the phone
  // stays in protected recovery until authenticated evidence (e.g. the matching encrypted backup) establishes it.
  if (a.state === 'changed' && (a.bindingMismatch === true || (await evidenceNamesAnotherIdentity(evidence, a.storedPublicKeyHex)))) {
    throw new Error(PROFILE_IDENTITY_BINDING_MISMATCH);
  }
  if (a.state === 'recovery-required' && (await evidenceNamesAnotherIdentity(evidence, null))) {
    throw new Error(PROFILE_IDENTITY_BINDING_MISMATCH);
  }
  // A4 r4 stage 1: secure storage available, else nothing is written, generated or accepted (Retry later).
  await verifySecureStorageForNewIdentity();
  // A5 r6 decision round: the verdict may have been decided while the journal was unreadable; nothing is written before
  // the restore barrier is proven clear (the encrypted store reads now).
  if (await identityRestorePending()) throw unavailable(RESTORE_PENDING);
  const release = identityWriteLease(gen);
  try {
    await confirmNewProfileIdentityWrites(a);
  } finally {
    release();
  }
  profileIdentity.reset();
  return profileIdentity.ensure();
}

async function confirmNewProfileIdentityWrites(a: InternalAssessment): Promise<void> {
  if (a.state !== 'recovery-required' && a.state !== 'changed') throw new Error('PROFILE_IDENTITY_NEW_NOT_ALLOWED');
  const previous = await readIdentityMarker();
  if (previous !== null) {
    // A5 r6 deepfix (architectural risk 6): a collision-resistant name, never written over an existing record.
    try {
      await keepUnderNewRecordName(PROFILE_IDENTITY_REPLACED_PREFIX, previous, (n) => AsyncStorage.getItem(n), (n, v) => AsyncStorage.setItem(n, v));
    } catch {
      throw new Error('PROFILE_IDENTITY_OLD_MARKER_NOT_KEPT');
    }
  }
  // A4 r4 stage 2: the activation-pending note (read back) before any new seed or marker exists.
  try {
    await setAsyncVerified(PROFILE_IDENTITY_ACTIVATION_PENDING, '1');
  } catch (e) {
    throw unavailable('activation note not persisted', e);
  }
  let publicKeyHex: string;
  if (a.state === 'recovery-required') {
    // Stage 3: generate, persist, read back. A4 r5 (correction 5): the encrypted store is checked again at the point of
    // persistence; activateIdentity checks it once more before the marker (time-of-check/time-of-use).
    await verifyEncryptedStoreReadable();
    const seed = Crypto.getRandomBytes(32);
    try {
      await writeSeedVerified(bytesToHex(seed));
      publicKeyHex = bytesToHex(ed25519.getPublicKey(seed));
    } finally {
      seed.fill(0);
    }
  } else {
    publicKeyHex = a.storedPublicKeyHex;
  }
  // A5 r6 owner decision (C1): checked again at the point of activation (the record may have hydrated or changed).
  if (profileRecordKeyMismatch(publicKeyHex)) throw new Error(PROFILE_IDENTITY_BINDING_MISMATCH);
  // Stage 4: activation (marker and encrypted activation record read back, pending note removed).
  await activateIdentity(publicKeyHex);
}
