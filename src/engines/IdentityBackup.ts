/**
 * 11.6.0: optional encrypted identity + group backup (export / restore). Keys are read straight from the secure store,
 * sealed with BackupCrypto, and never written anywhere unencrypted. Restore needs an app restart to pick the keys up.
 *
 * A5 (owner directive 2026-12-07, Stage 3; decisions D4/D5):
 *  - Backup: password-encrypted only (BackupCrypto, AEAD). It carries the profile signing seed, the X25519 private-message
 *    key, the roster signer, the groups with their keys and the profile, plus the identity it belongs to (public key,
 *    user id) and a SHA-256 checksum. It is refused (an error, never a backup that silently lacks a key) when any
 *    protected credential cannot be read, when the stores are not loaded, or when the seed and the profile disagree.
 *  - Restore: the backup is decrypted and validated completely in memory (authenticated encryption, version, checksum,
 *    every key well-formed, ownership: the seed derives the recorded public key and user id, and the profile records
 *    the same). A backup of another identity than this phone's is refused without any change unless the user explicitly
 *    confirmed the replacement (`replaceIdentity`). Then it is committed through the durable restore journal
 *    (IdentityRestoreJournal): every secure write is read back, any failure rolls everything back with an error, and a
 *    crash or restart at any step completes or rolls back, so identity A or B is whole, never mixed. Secure storage is
 *    checked first and again at the commit point; while the restore is pending no identity is active (A4).
 *  - D5: an older backup without a seed restores as before without one, but its identity parts (roster signer,
 *    private-message key, profile) are applied only when the backup's profile records this phone's own identity;
 *    otherwise only the groups are restored (a private-message key of another identity next to this phone's signing
 *    seed would be a mixed identity).
 *  - A5 fix r4 (owner authorization 2026-12-07, defect 1 and the owner's A5 decisions): no restore rolls back a group key,
 *    resurrects a group this phone left, or replaces this phone's group keys, memberships or messages. Nothing on the
 *    phone can order two keys of one group (no signed key epoch exists), so a backup group is applied only when this
 *    phone has no key and no record for it, never left it, and has room for it (no eviction); otherwise its record and
 *    key are kept aside in an encrypted, inactive quarantine record (GROUP_KEY_QUARANTINE_PREFIX; never activated, never
 *    deleted by the app). A seedless backup is restored into this account ('legacy-same') only when its private-message
 *    key or roster signer is one this phone recorded (ownership evidence; the public profile key alone is not proof);
 *    otherwise nothing of it becomes active (its groups are quarantined: an isolated, non-active import).
 */
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { sealBackup, openBackup, BackupError } from '@/mesh/BackupCrypto';
import { publicKeyFromPrivate } from '@/mesh/DirectCrypto';
import { DM_KEY_REPLACED_PREFIX, directKeys, dmKeyMarkerFor, exportDirectPrivateKeyB64 } from '@/engines/DirectKeys';
import {
  ROSTER_SIGNER_MARKER, ROSTER_SIGNER_SECURE_KEY, reloadRosterSignerFromDisk, resetRosterIdentityCache, rosterSignerMarkerFor,
} from '@/engines/RosterIdentity';
import {
  DM_KEY_MARKER, DM_KEY_SLOT, FIRST_INSTALL_DM_KEY_PENDING, PROFILE_IDENTITY_ACTIVATION_PENDING,
  PROFILE_IDENTITY_ACTIVATION_RECORD, PROFILE_IDENTITY_MARKER, PROFILE_IDENTITY_REPLACED_PREFIX, PROFILE_SEED_SLOT,
  bytesToHex, deriveUserIdFromPublicKeyHex, exportProfileSeedHex, hexToBytes, identityMarkerFor, isValidUserId,
  resetProfileIdentityAfterRestore, verifyEncryptedStoreReadable, verifySecureStorageForNewIdentity,
} from '@/engines/ProfileIdentity';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { groupKeySlot, secureKeyVault } from '@/engines/SecureKeyVault';
import { uniqueRecordStamp } from '@/engines/historicalRecordName';
import {
  GROUP_KEY_QUARANTINE_PREFIX, IdentityRestoreError, assertNoUnresolvedRestore, identityRestoreGeneration, identityRestoreRunning,
  readRestoreSlot, registerRestoreConsistencyCheck, registerRestorePostApplier, reserveIdentityRestore, runRestoreTransaction,
  type RestoreSlot, type RestoreSlotStore,
} from '@/engines/IdentityRestoreJournal';
import { isPersistedValueCurrent, persistStateStorage, persistWriteAllowed } from '@/store/persistStorage';
import { MAX_GROUPS, useMeshStore } from '@/store/useMeshStore';
import { useAppStore } from '@/store/useAppStore';
import type { MeshGroup } from '@/types';

export { IdentityRestoreError, GROUP_KEY_QUARANTINE_PREFIX };

export interface BackupPayloadV1 {
  v: 1;
  createdAtMs: number;
  signer: string | null; // the roster Ed25519 signer JSON as stored
  dmPrivB64: string | null; // X25519 private key
  /**
   * B3.4 task A (STEP3 [IDENTITY high]): the Ed25519 profile seed (hex). Optional in the same v1 payload: older builds
   * ignore it and older backups (without it) still restore.
   */
  profileSeedHex?: string | null;
  groups: { group: MeshGroup; key: string | null }[];
  profile: unknown;
  /** A5: the identity this backup belongs to (ownership check on restore). Absent in older backups. */
  identity?: { publicKeyHex: string; userId: string } | null;
  /** A5: SHA-256 (hex) over the identity material, groups and profile (integrity check besides the AEAD tag). */
  digest?: string;
}

/** A5: in a backup at most this many groups (the app keeps 20). */
const MAX_BACKUP_GROUPS = 64;
/** A5: a Keystore slot keeping the replaced identity's key material after a user-confirmed restore of another one. */
export const IDENTITY_REPLACED_KEYS_PREFIX = 'smartpath_identity_replaced_keys_v1_';
/**
 * A5 fix r5 (owner decision 2026-12-08, section 4): an encrypted-store record keeping a backup's private-message key or
 * roster signer that was NOT activated because this phone already uses a newer one of the same identity (or a lost newer
 * one is recorded). Historical, inactive recovery material: never loaded, never used for new messages or signatures,
 * never deleted by the app.
 */
export const IDENTITY_HISTORICAL_KEYS_PREFIX = 'smartpath_identity_historical_keys_v1_';

const HEX64 = /^[0-9a-f]{64}$/;

function digestOf(p: BackupPayloadV1): string {
  const material = [
    p.v, p.signer ?? null, p.dmPrivB64 ?? null, p.profileSeedHex ?? null, p.identity ?? null, p.groups, p.profile ?? null,
  ];
  return bytesToHex(sha256(new TextEncoder().encode(JSON.stringify(material))));
}

function publicKeyOfSeed(seedHex: string): string {
  const seed = hexToBytes(seedHex);
  if (!seed || seed.length !== 32) throw new BackupError('bad_format');
  try {
    return bytesToHex(ed25519.getPublicKey(seed));
  } finally {
    seed.fill(0);
  }
}

function signerValid(raw: string): boolean {
  try {
    const s = JSON.parse(raw) as { publicKeyHex?: unknown; privateKeyHex?: unknown };
    if (typeof s.publicKeyHex !== 'string' || typeof s.privateKeyHex !== 'string') return false;
    const pub = s.publicKeyHex.toLowerCase();
    const priv = s.privateKeyHex.toLowerCase();
    if (!HEX64.test(pub) || !HEX64.test(priv)) return false;
    return bytesToHex(ed25519.getPublicKey(hexToBytes(priv)!)) === pub;
  } catch {
    return false;
  }
}

function dmPublicKey(b64: string): string | null {
  try {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    if (bytes.length !== 32) return null;
    const pub = publicKeyFromPrivate(bytes);
    bytes.fill(0);
    return pub;
  } catch {
    return null;
  }
}

function profileRecord(profile: unknown): { key: string; userId: string } {
  const p = (profile && typeof profile === 'object' ? profile : {}) as { ed25519PublicKeyHex?: unknown; userId?: unknown };
  return {
    key: typeof p.ed25519PublicKeyHex === 'string' ? p.ed25519PublicKeyHex.trim().toLowerCase() : '',
    userId: typeof p.userId === 'string' ? p.userId.trim() : '',
  };
}

/** A5: a store that has not loaded its encrypted record (or cannot write it) is never backed up or restored into. */
function requireLoaded(store: unknown, what: string): void {
  const persist = (store as { persist?: { hasHydrated?: () => boolean; getOptions?: () => { name?: string } } }).persist;
  if (!persist || typeof persist.hasHydrated !== 'function') return;
  const name = persist.getOptions?.().name;
  if (!persist.hasHydrated() || (name !== undefined && !persistWriteAllowed(name))) {
    throw new IdentityRestoreError('unavailable', `${what} not loaded`);
  }
}

/**
 * A5 revert check: the store's encrypted snapshot agrees with memory for `pick`. Unlike isPersistedValueCurrent, a store
 * that has no record on disk yet counts as empty (a reverted part that never reached the disk agrees with it).
 */
async function persistedAgrees<S>(
  store: { getState(): S; persist: { getOptions(): { name?: string } } },
  pick: (s: Partial<S>) => unknown,
): Promise<boolean> {
  const name = store.persist.getOptions().name;
  if (!name) return false;
  try {
    const raw = await persistStateStorage.getItem(name);
    const saved = (typeof raw === 'string' ? JSON.parse(raw)?.state : null) ?? {};
    return JSON.stringify(pick(saved as Partial<S>) ?? null) === JSON.stringify(pick(store.getState() as Partial<S>) ?? null);
  } catch {
    return false;
  }
}

export async function gatherBackupPayload(): Promise<BackupPayloadV1> {
  // A5 fix r4: a backup is read within one restore generation (never parts of identity A and B).
  const gen = identityRestoreGeneration();
  if (identityRestoreRunning()) throw new IdentityRestoreError('unavailable', 'identity restore running');
  requireLoaded(useMeshStore, 'groups');
  requireLoaded(useAppStore, 'profile');
  // A5: every protected credential is read strictly: a read error is an error, never a backup without that key.
  const signer = await SecureStore.getItemAsync(ROSTER_SIGNER_SECURE_KEY);
  if (signer !== null && !signerValid(signer)) throw new Error('BACKUP_SIGNER_MALFORMED');
  const dmPrivB64 = await exportDirectPrivateKeyB64();
  if (dmPrivB64 !== null && dmPublicKey(dmPrivB64) === null) throw new Error('BACKUP_DM_KEY_MALFORMED');
  const profileSeedHex = await exportProfileSeedHex();
  const profile = useAppStore.getState().profile;
  const recorded = profileRecord(profile);
  let identity: BackupPayloadV1['identity'] = null;
  if (profileSeedHex !== null) {
    const publicKeyHex = publicKeyOfSeed(profileSeedHex);
    const userId = deriveUserIdFromPublicKeyHex(publicKeyHex);
    // The profile and the seed must be the same identity (a backup never carries a mixed identity).
    if (recorded.key !== '' && recorded.key !== publicKeyHex) throw new Error('BACKUP_IDENTITY_MISMATCH');
    if (isValidUserId(recorded.userId) && recorded.userId !== userId) throw new Error('BACKUP_IDENTITY_MISMATCH');
    identity = { publicKeyHex, userId };
  } else if (recorded.key !== '') {
    // The profile records a signing identity whose seed is not on this phone: such a backup could not restore it.
    throw new Error('BACKUP_IDENTITY_SEED_MISSING');
  }
  const groups = useMeshStore.getState().groups ?? [];
  const withKeys: BackupPayloadV1['groups'] = [];
  for (const g of groups) withKeys.push({ group: g, key: await secureKeyVault.loadGroupKeyStrict(g.groupId) });
  if (identityRestoreRunning() || identityRestoreGeneration() !== gen) {
    throw new IdentityRestoreError('unavailable', 'identity restore ran while the backup was read');
  }
  const payload: BackupPayloadV1 = {
    v: 1,
    createdAtMs: Date.now(),
    signer,
    dmPrivB64,
    profileSeedHex,
    groups: withKeys,
    profile,
    identity,
  };
  payload.digest = digestOf(payload);
  return payload;
}

export async function createBackupText(password: string): Promise<string> {
  const payload = await gatherBackupPayload();
  return sealBackup(payload, password, (n) => Crypto.getRandomBytes(n));
}

/** A backup validated completely in memory (isolated: nothing on the phone has been read or written yet). */
interface StagedBackup {
  seedHex: string | null;
  publicKeyHex: string | null;
  userId: string | null;
  signer: string | null;
  dmPrivB64: string | null;
  dmPublicKey: string | null;
  groups: { group: MeshGroup; key: string | null }[];
  profile: Record<string, unknown> | null;
}

function validatePayload(x: unknown): StagedBackup {
  const o = x as BackupPayloadV1;
  if (!o || typeof o !== 'object' || o.v !== 1 || !Array.isArray(o.groups)) throw new BackupError('bad_format');
  if (o.digest !== undefined && (typeof o.digest !== 'string' || o.digest !== digestOf(o))) {
    throw new IdentityRestoreError('ownership', 'checksum mismatch');
  }
  // Seed: absent (older backup) or exactly 32 bytes of hex. A malformed seed is refused before any change.
  let seedHex: string | null = null;
  if (o.profileSeedHex !== undefined && o.profileSeedHex !== null) {
    if (typeof o.profileSeedHex !== 'string' || !HEX64.test(o.profileSeedHex.trim().toLowerCase())) throw new BackupError('bad_format');
    seedHex = o.profileSeedHex.trim().toLowerCase();
  }
  if (o.signer !== null && o.signer !== undefined && (typeof o.signer !== 'string' || !signerValid(o.signer))) throw new BackupError('bad_format');
  let dmPub: string | null = null;
  if (o.dmPrivB64 !== null && o.dmPrivB64 !== undefined) {
    dmPub = typeof o.dmPrivB64 === 'string' ? dmPublicKey(o.dmPrivB64) : null;
    if (dmPub === null) throw new BackupError('bad_format');
  }
  if (o.groups.length > MAX_BACKUP_GROUPS) throw new BackupError('bad_format');
  const ids = new Set<string>();
  for (const item of o.groups) {
    const g = item?.group as MeshGroup | undefined;
    if (!g || typeof g !== 'object' || typeof g.groupId !== 'string' || g.groupId.length === 0 || g.groupId.length > 256 || ids.has(g.groupId)) {
      throw new BackupError('bad_format');
    }
    if (item.key !== null && item.key !== undefined && (typeof item.key !== 'string' || item.key.length === 0 || item.key.length > 4096)) {
      throw new BackupError('bad_format');
    }
    ids.add(g.groupId);
  }
  if (o.profile !== null && o.profile !== undefined && (typeof o.profile !== 'object' || Array.isArray(o.profile))) throw new BackupError('bad_format');
  const profile = (o.profile ?? null) as Record<string, unknown> | null;
  // Ownership: the seed derives the identity the backup and its profile record.
  let publicKeyHex: string | null = null;
  let userId: string | null = null;
  if (seedHex !== null) {
    publicKeyHex = publicKeyOfSeed(seedHex);
    userId = deriveUserIdFromPublicKeyHex(publicKeyHex);
    const rec = profileRecord(profile);
    if (rec.key !== '' && rec.key !== publicKeyHex) throw new IdentityRestoreError('ownership', 'profile key is not the seed\'s');
    if (rec.userId !== '' && rec.userId !== userId) throw new IdentityRestoreError('ownership', 'profile user id is not the seed\'s');
    if (o.identity) {
      if (String(o.identity.publicKeyHex ?? '').toLowerCase() !== publicKeyHex || o.identity.userId !== userId) {
        throw new IdentityRestoreError('ownership', 'recorded identity is not the seed\'s');
      }
    }
  } else if (o.identity) {
    throw new IdentityRestoreError('ownership', 'identity recorded without its seed');
  }
  return {
    seedHex, publicKeyHex, userId,
    signer: typeof o.signer === 'string' ? o.signer : null,
    dmPrivB64: typeof o.dmPrivB64 === 'string' ? o.dmPrivB64 : null,
    dmPublicKey: dmPub,
    groups: o.groups.map((i) => ({ group: i.group, key: typeof i.key === 'string' ? i.key : null })),
    profile,
  };
}

/** This phone's identity evidence, read strictly (a read error aborts the restore before any change). */
interface PhoneIdentity {
  seed: string | null;
  seedPublicKeyHex: string | null;
  marker: string | null;
  record: string | null;
  dm: string | null;
  dmMarker: string | null;
  signer: string | null;
  profileKey: string;
  profileUserId: string;
  /** A5 fix r4: the roster signer marker and the private-message key markers this phone recorded (current and replaced). */
  signerMarker: string | null;
  dmMarkersRecorded: string[];
}

/** A5 fix r4: the markers of private-message keys this phone replaced earlier (kept under DM_KEY_REPLACED_PREFIX). */
async function readReplacedDmMarkers(): Promise<string[]> {
  const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(DM_KEY_REPLACED_PREFIX));
  const out: string[] = [];
  for (const k of keys) {
    const v = await AsyncStorage.getItem(k);
    if (v !== null) out.push(v);
  }
  return out;
}

async function readPhoneIdentity(): Promise<PhoneIdentity> {
  const [seed, marker, record, dm, dmMarker, signer, signerMarker, replacedDm] = await Promise.all([
    readRestoreSlot('keystore', PROFILE_SEED_SLOT),
    readRestoreSlot('async', PROFILE_IDENTITY_MARKER),
    readRestoreSlot('encrypted', PROFILE_IDENTITY_ACTIVATION_RECORD),
    readRestoreSlot('keystore', DM_KEY_SLOT),
    readRestoreSlot('async', DM_KEY_MARKER),
    readRestoreSlot('keystore', ROSTER_SIGNER_SECURE_KEY),
    readRestoreSlot('async', ROSTER_SIGNER_MARKER),
    readReplacedDmMarkers(),
  ]);
  let seedPublicKeyHex: string | null = null;
  if (seed !== null) {
    try {
      seedPublicKeyHex = publicKeyOfSeed(seed.trim().toLowerCase());
    } catch {
      seedPublicKeyHex = null; // malformed: kept as it is (journal `before`), counts as another identity
    }
  }
  const rec = profileRecord(useAppStore.getState().profile);
  return {
    seed, seedPublicKeyHex, marker, record, dm, dmMarker, signer, profileKey: rec.key, profileUserId: rec.userId,
    signerMarker, dmMarkersRecorded: [...(dmMarker !== null ? [dmMarker] : []), ...replacedDm],
  };
}

/**
 * A5 fix r4 (owner A5 decision: a seedless backup is restored into the active account only when ownership and
 * compatibility with the current identity are verified). The backup's profile naming this phone's PUBLIC key is not
 * proof of ownership; its private-message key (one whose marker this phone recorded, now or before a confirmed
 * replacement) or its roster signer (the one this phone's signer marker records) is.
 */
function seedlessOwnershipVerified(staged: StagedBackup, phone: PhoneIdentity): boolean {
  if (staged.dmPublicKey !== null && phone.dmMarkersRecorded.includes(dmKeyMarkerFor(staged.dmPublicKey))) return true;
  if (staged.signer !== null && phone.signerMarker !== null) {
    const pub = String(JSON.parse(staged.signer).publicKeyHex);
    if (phone.signerMarker === rosterSignerMarkerFor(pub)) return true;
  }
  return false;
}

/** 'none': nothing on this phone records an identity. 'same' / 'other': everything recorded agrees with `pk` or not. */
function compareIdentity(phone: PhoneIdentity, pk: string): 'none' | 'same' | 'other' {
  const checks: boolean[] = [];
  if (phone.seed !== null) checks.push(phone.seedPublicKeyHex === pk);
  if (phone.marker !== null) checks.push(phone.marker === identityMarkerFor(pk));
  else if (phone.record !== null) checks.push(phone.record === identityMarkerFor(pk));
  if (phone.profileKey !== '') checks.push(phone.profileKey === pk);
  if (isValidUserId(phone.profileUserId)) checks.push(phone.profileUserId === deriveUserIdFromPublicKeyHex(pk));
  if (checks.length === 0) return 'none';
  return checks.every(Boolean) ? 'same' : 'other';
}

export type RestoreMode = 'same' | 'new' | 'replace' | 'legacy-same' | 'groups-only';

export interface RestoreOptions {
  /** The user explicitly confirmed that this phone's identity is replaced by the backup's (a different identity). */
  replaceIdentity?: boolean;
}

/**
 * A5 fix r5 (section 5): what a successful restore committed, for an honest message.
 *  - 'restored_unchanged': into this phone's own identity; the identity and keys in use were not changed (keys of it
 *    that were missing may have been put back: keysRestored);
 *  - 'historical_imported': the identity and keys in use were kept; backup keys and/or groups that are older than or
 *    cannot be ordered against this phone's were kept aside, encrypted and inactive (or the backup could not be verified
 *    as this phone's: nothing of it became active);
 *  - 'identity_changed': the user explicitly confirmed it (a phone without an identity, or a confirmed replacement):
 *    this phone now uses the backup's identity (replacedKeysKept: the previous keys are kept, encrypted and inactive).
 */
export type RestoreOutcome = 'restored_unchanged' | 'historical_imported' | 'identity_changed';

export interface RestoreResult {
  /** Groups added to this phone. */
  groups: number;
  identity: boolean;
  mode: RestoreMode;
  /** A5 fix r4: backup groups kept aside (encrypted, inactive): never activated and never replacing this phone's. */
  quarantinedGroups: number;
  /** A5 fix r5. */
  outcome: RestoreOutcome;
  /** A5 fix r5: backup keys of this identity kept aside, encrypted and inactive, because this phone's are newer. */
  keysKeptInactive: ('dm' | 'signer')[];
  /** A5 fix r5: keys of this identity that were missing on this phone and were put back from the backup. */
  keysRestored: ('seed' | 'dm' | 'signer')[];
  /** A5 fix r5: this phone's previous keys were replaced (confirmed) and are kept, encrypted and inactive. */
  replacedKeysKept: boolean;
}

/** A5 fix r5: what buildSlots decided for the identity keys (reported in the RestoreResult). */
interface KeyPlan {
  keysKeptInactive: ('dm' | 'signer')[];
  keysRestored: ('seed' | 'dm' | 'signer')[];
  replacedKeysKept: boolean;
}

interface RestorePost {
  groups: MeshGroup[];
  profilePatch: Record<string, unknown> | null;
  /**
   * A5 r6 final correction (owner decision 2026-12-08, strict group-membership verification): when this restore was
   * staged. Every group it adds is applied INACTIVE (restoreVerification pending since this time) until authenticated
   * roster evidence signed at or after it arrives. A journal written by an earlier build has none: its recovery uses the
   * time of the roll-forward (later = stricter).
   */
  restoredAtMs?: number;
}

/** A5 fix r4: why a backup group was not applied (kept aside in the quarantine record instead). */
export type GroupQuarantineReason =
  | 'ownership_unverified'
  | 'left_on_this_phone'
  | 'different_key_on_this_phone'
  | 'key_record_mismatch'
  | 'no_room';

interface GroupPlan {
  apply: { group: MeshGroup; key: string | null }[];
  quarantine: { group: MeshGroup; key: string | null; reason: GroupQuarantineReason }[];
  /** Slot values read for the journal (strict: a read error aborts the restore before any change). */
  slotBefore: Map<string, string | null>;
}

/**
 * A5 fix r4 (defect 1). Nothing on this phone can order two keys of one group (the signed roster 'rotate' event does
 * not bind the key, there is no group ratchet and messages carry no key reference), and timestamps are not evidence.
 * So a restore never replaces a group key or record: a backup group is applied only when this phone holds neither a
 * key nor a record for it, never left it, the restore is into this account (ownership verified), its key agrees with
 * its record, and there is room (no group is evicted). Everything else is quarantined. A backup group whose key equals
 * this phone's is already here (nothing to do).
 */
async function planGroups(staged: StagedBackup, mode: RestoreMode): Promise<GroupPlan> {
  const mesh = useMeshStore.getState();
  const have = new Map((mesh.groups ?? []).map((g) => [g.groupId, g]));
  const left = mesh.leftGroups ?? {};
  let room = MAX_GROUPS - have.size;
  const intoAccount = mode !== 'groups-only';
  const plan: GroupPlan = { apply: [], quarantine: [], slotBefore: new Map() };
  for (const { group, key } of staged.groups) {
    const recordKey = typeof group.groupKeyBase64 === 'string' && group.groupKeyBase64 !== '' ? group.groupKeyBase64 : null;
    const backupKey = key ?? recordKey;
    const slot = await readRestoreSlot('keystore', groupKeySlot(group.groupId));
    plan.slotBefore.set(group.groupId, slot);
    const existing = have.get(group.groupId);
    const q = (reason: GroupQuarantineReason) => plan.quarantine.push({ group, key, reason });
    if (!intoAccount) { q('ownership_unverified'); continue; }
    if (Object.prototype.hasOwnProperty.call(left, group.groupId)) { q('left_on_this_phone'); continue; }
    if (key !== null && recordKey !== null && key !== recordKey) { q('key_record_mismatch'); continue; }
    if (existing) {
      const phoneKey = slot ?? (existing.groupKeyBase64 || null);
      if (backupKey !== null && phoneKey !== null && backupKey === phoneKey) continue; // the same group key: already here
      if (backupKey === null && phoneKey === null) continue;
      q('different_key_on_this_phone');
      continue;
    }
    if (slot !== null && slot !== backupKey) { q('different_key_on_this_phone'); continue; }
    if (room <= 0) { q('no_room'); continue; }
    room -= 1;
    plan.apply.push({ group, key: slot === null ? key : null });
  }
  return plan;
}

function isRestorePost(x: unknown): x is RestorePost {
  const p = x as RestorePost;
  return !!p && Array.isArray(p.groups) && (p.profilePatch === null || typeof p.profilePatch === 'object');
}

/** Applies the store parts of a committed restore (also on recovery) and verifies them on disk. Idempotent. */
async function applyRestorePost(post: unknown): Promise<void> {
  if (!isRestorePost(post)) throw new Error('restore post malformed');
  requireLoaded(useMeshStore, 'groups');
  requireLoaded(useAppStore, 'profile');
  // A5 fix r4: a group record is only ever added, never replaced, never one this phone left, never by evicting another
  // (also on a recovery roll-forward: a group joined or left since the restore was staged keeps its current state).
  const ids: string[] = [];
  for (const g of post.groups) {
    const s = useMeshStore.getState();
    if ((s.groups ?? []).some((x) => x.groupId === g.groupId)) {
      ids.push(g.groupId);
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(s.leftGroups ?? {}, g.groupId)) continue;
    if ((s.groups ?? []).length >= MAX_GROUPS) continue;
    // A record is never added next to another key of the group (a key written since the restore was staged wins).
    const slot = await readRestoreSlot('keystore', groupKeySlot(g.groupId));
    if (slot !== null && typeof g.groupKeyBase64 === 'string' && g.groupKeyBase64 !== '' && slot !== g.groupKeyBase64) continue;
    // A5 r6 final correction (strict group-membership verification): a group this restore adds comes from a backup of
    // unknown age; it is kept (record, key, history) but inactive until authenticated evidence (RestoredGroupVerification).
    const restoredAtMs = typeof post.restoredAtMs === 'number' && Number.isFinite(post.restoredAtMs) ? post.restoredAtMs : Date.now();
    useMeshStore.getState().upsertGroup({ ...g, restoreVerification: { state: 'pending', restoredAtMs } }, false);
    ids.push(g.groupId);
  }
  if (post.profilePatch) useAppStore.getState().updateProfile(post.profilePatch as never);
  if (ids.length > 0) {
    const ok = await isPersistedValueCurrent(useMeshStore, (s) => {
      const got = ids.map((id) => (s.groups ?? []).find((g) => g.groupId === id));
      return got.every(Boolean) ? got : undefined;
    });
    if (!ok) throw new Error('restored groups not durable');
  }
  if (post.profilePatch) {
    const patch = post.profilePatch;
    const ok = await isPersistedValueCurrent(useAppStore, (s) => {
      const p = s.profile as unknown as Record<string, unknown> | undefined;
      if (!p) return undefined;
      return Object.keys(patch).map((k) => p[k] ?? null);
    });
    if (!ok) throw new Error('restored profile not durable');
  }
}

registerRestorePostApplier(applyRestorePost);

/** Builds the journal slots: each slot's value before (read now, strictly) and after. Unchanged slots are left out. */
async function buildSlots(staged: StagedBackup, phone: PhoneIdentity, mode: RestoreMode, plan: GroupPlan, keys: KeyPlan): Promise<RestoreSlot[]> {
  const slots: RestoreSlot[] = [];
  const set = async (store: RestoreSlotStore, key: string, after: string | null) => {
    const before = await readRestoreSlot(store, key);
    if (before !== after) slots.push({ kind: 'set', store, key, before, after });
  };
  // A5 r6 deepfix (architectural risk 6): a record that keeps replaced or historical evidence gets a collision-resistant
  // name (timestamp + 64 random bits) and is never written over an existing record (the restore is refused instead).
  const keep = async (store: RestoreSlotStore, key: string, value: string) => {
    const before = await readRestoreSlot(store, key);
    if (before !== null) throw new Error(`historical record ${key} already exists`);
    slots.push({ kind: 'set', store, key, before: null, after: value });
  };
  const stamp = uniqueRecordStamp();
  const restoresIdentity = mode === 'same' || mode === 'new' || mode === 'replace';
  const writesKeys = restoresIdentity || mode === 'legacy-same';
  // A5 fix r5 (owner decision 2026-12-08, section 4; reverses the r1/r4 behaviour): a backup of THIS identity ('same',
  // 'legacy-same') never replaces the private-message key or the roster (group-admin) signer this phone uses: nothing on
  // the phone orders two keys of one identity (no key epoch or rotation history is signed), so the phone's key is kept
  // active and the backup's is kept aside in an encrypted, inactive historical record (never loaded, never used for new
  // messages or signatures). A backup key is written only into an empty slot, and only when this phone recorded no other
  // key there (a lost newer key, recorded by its marker, is never stood in for by an older one: the A4 recovery decides).
  const sameIdentity = mode === 'same' || mode === 'legacy-same';
  let writeDm = staged.dmPrivB64 !== null;
  let writeSigner = staged.signer !== null;
  const historical: { dmPrivB64?: string; dmPublicKeyHex?: string; signer?: string } = {};
  if (sameIdentity && staged.dmPrivB64 !== null && staged.dmPrivB64 !== phone.dm) {
    if (phone.dm !== null || (phone.dmMarker !== null && phone.dmMarker !== dmKeyMarkerFor(staged.dmPublicKey!))) {
      writeDm = false;
      historical.dmPrivB64 = staged.dmPrivB64;
      historical.dmPublicKeyHex = staged.dmPublicKey!;
      keys.keysKeptInactive.push('dm');
    } else {
      keys.keysRestored.push('dm');
    }
  }
  if (sameIdentity && staged.signer !== null && staged.signer !== phone.signer) {
    const backupMarker = rosterSignerMarkerFor(String(JSON.parse(staged.signer).publicKeyHex));
    if (phone.signer !== null || (phone.signerMarker !== null && phone.signerMarker !== backupMarker)) {
      writeSigner = false;
      historical.signer = staged.signer;
      keys.keysKeptInactive.push('signer');
    } else {
      keys.keysRestored.push('signer');
    }
  }
  if (mode === 'same' && phone.seed === null && staged.seedHex !== null) keys.keysRestored.push('seed');
  // A5 fix r1 (review r1 Hajj FAIL 1 / RoamMesh FAIL 2): key material on this phone that the restore overwrites is kept
  // (never deleted by the app), as A4 keeps a replaced marker. A5 fix r5: only a confirmed replacement or a restore onto a
  // phone without a profile identity ('new') still overwrites a key; a same-identity restore never does (above).
  const dmReplaced = writesKeys && phone.dm !== null && (writeDm ? phone.dm !== staged.dmPrivB64 : mode === 'replace');
  const signerReplaced = writesKeys && phone.signer !== null && (writeSigner ? phone.signer !== staged.signer : mode === 'replace');
  if (mode === 'replace' || dmReplaced || signerReplaced) {
    const kept = { seed: phone.seed, dm: phone.dm, signer: phone.signer, marker: phone.marker, dmMarker: phone.dmMarker, record: phone.record };
    if (Object.values(kept).some((v) => v !== null)) {
      await keep('keystore', `${IDENTITY_REPLACED_KEYS_PREFIX}${stamp}`, JSON.stringify(kept));
      keys.replacedKeysKept = true;
    }
  }
  if (Object.keys(historical).length > 0) {
    await keep('encrypted', `${IDENTITY_HISTORICAL_KEYS_PREFIX}${stamp}`, JSON.stringify({
      v: 1, atMs: Date.now(), mode, reason: 'phone_key_newer_or_unordered', identityPublicKeyHex: staged.publicKeyHex, ...historical,
    }));
  }
  if (restoresIdentity) {
    const marker = identityMarkerFor(staged.publicKeyHex!);
    if (mode === 'replace') {
      // The replaced identity's key material is kept above (never deleted by the app), as A4 keeps a replaced marker.
      if (phone.marker !== null && phone.marker !== marker) await keep('async', `${PROFILE_IDENTITY_REPLACED_PREFIX}${stamp}`, phone.marker);
    }
    if (mode !== 'same') await set('async', FIRST_INSTALL_DM_KEY_PENDING, null);
    await set('keystore', PROFILE_SEED_SLOT, staged.seedHex);
    await set('async', PROFILE_IDENTITY_MARKER, marker);
    await set('encrypted', PROFILE_IDENTITY_ACTIVATION_RECORD, marker);
    await set('async', PROFILE_IDENTITY_ACTIVATION_PENDING, null);
  }
  if (writesKeys) {
    // A5 fix r2 (review r2 Hajj FAIL 2): the roster signer's marker follows the restored signer in the same transaction
    // (RosterIdentity never loads a signer that is not the recorded one, and never creates one over a recorded one).
    if (staged.signer !== null && writeSigner) {
      await set('keystore', ROSTER_SIGNER_SECURE_KEY, staged.signer);
      await set('async', ROSTER_SIGNER_MARKER, rosterSignerMarkerFor(String(JSON.parse(staged.signer).publicKeyHex)));
    } else if (mode === 'replace') {
      await set('keystore', ROSTER_SIGNER_SECURE_KEY, null);
      await set('async', ROSTER_SIGNER_MARKER, null);
    }
    if (staged.dmPrivB64 !== null && writeDm) {
      const dmMarker = dmKeyMarkerFor(staged.dmPublicKey!);
      if (phone.dmMarker !== null && phone.dmMarker !== dmMarker) await keep('async', `${DM_KEY_REPLACED_PREFIX}${stamp}`, phone.dmMarker);
      await set('keystore', DM_KEY_SLOT, staged.dmPrivB64);
      await set('async', DM_KEY_MARKER, dmMarker);
    } else if (mode === 'replace') {
      // Another identity's private-message key is never kept next to the restored seed (mixed identity): it is kept
      // above with the replaced key material, and the recovery screen asks before a new key is created.
      if (phone.dmMarker !== null) await keep('async', `${DM_KEY_REPLACED_PREFIX}${stamp}`, phone.dmMarker);
      await set('keystore', DM_KEY_SLOT, null);
      await set('async', DM_KEY_MARKER, null);
    }
  }
  // A5 fix r4 (defect 1): only groups this phone does not have get a key (compare-and-set: never over a key written
  // since it was read); the rest is kept aside, encrypted and inactive (never activated, never deleted by the app).
  for (const { group, key } of plan.apply) {
    if (key === null) continue;
    slots.push({ kind: 'set', store: 'keystore', key: groupKeySlot(group.groupId), before: plan.slotBefore.get(group.groupId) ?? null, after: key, cas: true });
  }
  if (plan.quarantine.length > 0) {
    const record = {
      v: 1,
      atMs: Date.now(),
      mode,
      backup: { publicKeyHex: staged.publicKeyHex ?? (profileRecord(staged.profile).key || null), userId: staged.userId ?? (profileRecord(staged.profile).userId || null) },
      groups: plan.quarantine.map((x) => ({ groupId: x.group.groupId, reason: x.reason, key: x.key, group: x.group })),
    };
    await keep('encrypted', `${GROUP_KEY_QUARANTINE_PREFIX}${stamp}`, JSON.stringify(record));
  }
  return slots;
}

/** Decrypts, validates and applies a backup transactionally. Throws BackupError / IdentityRestoreError (see above). */
export async function restoreBackupText(text: string, password: string, opts: RestoreOptions = {}): Promise<RestoreResult> {
  // 1. Isolated staging: decrypt (AEAD) and validate everything in memory. Nothing on this phone is read or written.
  const staged = validatePayload(await openBackup(text, password));
  // A5 fix r4 (defect 2): the identity is reserved for this restore BEFORE anything is read for the journal: no identity
  // writer starts from now on, one in progress is waited for (bounded), and no load makes a key active until the
  // reservation is released (after the transaction committed or rolled back and the caches were reset).
  // A refused restore (nothing changed, no transaction) leaves the loaded identity as it was: while reserved it is not
  // usable (ProfileIdentity's live() check), afterwards it is again (the generation did not move).
  const release = await reserveIdentityRestore();
  const tx = { started: false };
  try {
    // A5 fix r5 (review r4 X1/X1d/X1r; owner authorization 2026-12-08 section 2): under the reservation and before
    // anything is read for the journal, a restore never starts while an earlier one is unresolved (its note or journal is
    // on disk, e.g. its start-up recovery could not run: storage was locked and the user chose "Later"). Its evidence is
    // left exactly as it is; the start-up recovery finishes or undoes it first ('recovery_pending', nothing changed).
    await assertNoUnresolvedRestore();
    return await restoreReserved(staged, opts, tx);
  } finally {
    if (tx.started) {
      directKeys.reset();
      resetProfileIdentityAfterRestore();
      resetRosterIdentityCache();
    }
    release();
    // The running mesh signs with the roster signer that is on disk now (identity B after a restore, A after a rollback),
    // once the profile identity on disk is verified; while the restore is still pending (incomplete) none is loaded;
    // none is ever generated here.
    if (tx.started) await reloadRosterSignerFromDisk().catch(() => undefined);
  }
}

async function restoreReserved(staged: StagedBackup, opts: RestoreOptions, tx: { started: boolean }): Promise<RestoreResult> {
  // 2. This phone: stores loaded, secure storage working (A4: no identity is restored while it is locked).
  requireLoaded(useMeshStore, 'groups');
  requireLoaded(useAppStore, 'profile');
  try {
    await verifySecureStorageForNewIdentity();
  } catch (e) {
    throw new IdentityRestoreError('unavailable', String((e as Error)?.message ?? e));
  }
  let phone: PhoneIdentity;
  try {
    phone = await readPhoneIdentity();
  } catch (e) {
    throw new IdentityRestoreError('unavailable', String((e as Error)?.message ?? e));
  }
  // 3. Ownership against this phone: another identity is replaced only after the user's explicit confirmation.
  let mode: RestoreMode;
  if (staged.publicKeyHex !== null) {
    const cmp = compareIdentity(phone, staged.publicKeyHex);
    if (cmp === 'other' && opts.replaceIdentity !== true) {
      throw new IdentityRestoreError('different_identity', 'the backup belongs to another identity', {
        backupUserId: staged.userId!,
        phoneUserId: phone.seedPublicKeyHex ? deriveUserIdFromPublicKeyHex(phone.seedPublicKeyHex) : phone.profileUserId,
      });
    }
    mode = cmp === 'none' ? 'new' : cmp === 'same' ? 'same' : 'replace';
  } else {
    const rec = profileRecord(staged.profile);
    const ownKey = rec.key !== '' && HEX64.test(rec.key) && compareIdentity(phone, rec.key) === 'same';
    // A5 fix r2 (review r2 Hajj FAIL 1 / Q1): a seedless backup whose profile records THIS phone's key next to a user id
    // that is not that key's is refused before any change (restoring it left this phone's key next to another
    // identity's user id: a mixed identity). A profile of another key is not applied at all ('groups-only').
    if (ownKey && rec.userId !== '' && rec.userId !== deriveUserIdFromPublicKeyHex(rec.key)) {
      throw new IdentityRestoreError('ownership', 'profile user id is not the profile key\'s');
    }
    // A5 fix r4: and only with ownership evidence beyond the public key (seedlessOwnershipVerified); otherwise nothing
    // of the backup becomes active (isolated import: its groups are quarantined).
    mode = ownKey && seedlessOwnershipVerified(staged, phone) ? 'legacy-same' : 'groups-only';
  }
  let slots: RestoreSlot[];
  let plan: GroupPlan;
  const keyPlan: KeyPlan = { keysKeptInactive: [], keysRestored: [], replacedKeysKept: false };
  try {
    plan = await planGroups(staged, mode);
    slots = await buildSlots(staged, phone, mode, plan, keyPlan);
  } catch (e) {
    throw new IdentityRestoreError('unavailable', String((e as Error)?.message ?? e));
  }
  let profilePatch: Record<string, unknown> | null = null;
  if (mode === 'same' || mode === 'new' || mode === 'replace') {
    profilePatch = { ...(staged.profile ?? {}), ed25519PublicKeyHex: staged.publicKeyHex, userId: staged.userId };
  } else if (mode === 'legacy-same') {
    // A5 fix r2 (review r2 Hajj FAIL 1): a seedless backup never changes which identity the profile records: its signing
    // key and user id stay this phone's own (only the other profile fields are restored).
    if (staged.profile) {
      const { ed25519PublicKeyHex: _key, userId: _uid, ...rest } = staged.profile;
      profilePatch = Object.keys(rest).length > 0 ? rest : null;
    }
  }
  const post: RestorePost = { groups: plan.apply.map((g) => g.group), profilePatch, restoredAtMs: Date.now() };
  // In-memory snapshot of the store parts, to revert them if their persistence fails.
  const ids = post.groups.map((g) => g.groupId);
  const meshBefore = useMeshStore.getState();
  const groupsBefore = new Map(ids.map((id) => [id, (meshBefore.groups ?? []).find((g) => g.groupId === id) ?? null]));
  const activeBefore = meshBefore.activeGroupId;
  const profileBefore = useAppStore.getState().profile;
  const revertPost = async () => {
    useMeshStore.setState((s) => {
      // Restored groups are put back as they were (or removed when they were new); every other group is untouched.
      const groups = (s.groups ?? [])
        .map((g) => (groupsBefore.has(g.groupId) ? groupsBefore.get(g.groupId)! : g))
        .filter((g): g is MeshGroup => g !== null);
      for (const g of groupsBefore.values()) if (g !== null && !groups.some((x) => x.groupId === g.groupId)) groups.push(g);
      const activeGroupId = groups.some((g) => g.groupId === activeBefore) ? activeBefore : (groups[0]?.groupId ?? null);
      return { groups, activeGroupId, group: groups.find((g) => g.groupId === activeGroupId) ?? null } as never;
    });
    useAppStore.setState({ profile: profileBefore } as never);
    const meshOk = await persistedAgrees(useMeshStore, (s) => ids.map((id) => (s.groups ?? []).find((g) => g.groupId === id) ?? null));
    const appOk = await persistedAgrees(useAppStore, (s) => s.profile ?? null);
    if (!meshOk || !appOk) throw new Error('reverted store parts not durable');
  };
  // 4. Commit through the journal. Nothing loaded in this process signs with or uses a key meanwhile.
  // A5 fix r1: the roster signer cache too (review r1 Hajj FAIL 2 / RoamMesh FAIL 1: identity B active next to A's signer).
  tx.started = true;
  directKeys.reset();
  resetProfileIdentityAfterRestore();
  resetRosterIdentityCache();
  await runRestoreTransaction(slots, post, {
    beforeCommit: verifyEncryptedStoreReadable,
    applyPost: applyRestorePost,
    revertPost,
  });
  // A5 fix r5 (section 5): the result describes what was committed.
  const outcome: RestoreOutcome = mode === 'new' || mode === 'replace'
    ? 'identity_changed'
    : mode === 'groups-only' || keyPlan.keysKeptInactive.length > 0 || plan.quarantine.length > 0
      ? 'historical_imported'
      : 'restored_unchanged';
  return {
    groups: post.groups.length, identity: mode !== 'groups-only', mode, quarantinedGroups: plan.quarantine.length,
    outcome, keysKeptInactive: keyPlan.keysKeptInactive, keysRestored: keyPlan.keysRestored, replacedKeysKept: keyPlan.replacedKeysKept,
  };
}

/**
 * A5 fix r5 (owner authorization 2026-12-08, section 3): the cross-identity consistency check of a committed restore
 * (live, and again after every recovery roll-forward), run before the journal is cleared. Every identity part the
 * restore wrote must agree with the others, read from disk: the profile signing seed, the identity marker, the
 * encrypted activation record and the profile binding (key and user id, memory and disk); the private-message key and
 * its marker; the roster (group-admin) signer and its marker; each restored group's key slot and its record. A
 * disagreement throws: a live restore rolls back, a recovery keeps the journal (protected recovery state: no identity is
 * active, nothing is chosen automatically).
 */
async function verifyRestoredIdentity(j: { slots: RestoreSlot[]; post: unknown }): Promise<void> {
  const touched = new Set(j.slots.map((s) => s.key));
  const post = isRestorePost(j.post) ? j.post : null;
  if (!post) throw new Error('restore post malformed');
  const patch = (post.profilePatch ?? {}) as Record<string, unknown>;
  if (touched.has(PROFILE_SEED_SLOT) || touched.has(PROFILE_IDENTITY_MARKER) || touched.has(PROFILE_IDENTITY_ACTIVATION_RECORD)
    || 'ed25519PublicKeyHex' in patch || 'userId' in patch) {
    const [seed, marker, record] = await Promise.all([
      readRestoreSlot('keystore', PROFILE_SEED_SLOT), readRestoreSlot('async', PROFILE_IDENTITY_MARKER),
      readRestoreSlot('encrypted', PROFILE_IDENTITY_ACTIVATION_RECORD),
    ]);
    if (seed === null || !HEX64.test(seed.trim().toLowerCase())) throw new Error('restored identity: no signing seed');
    const pk = publicKeyOfSeed(seed.trim().toLowerCase());
    const want = identityMarkerFor(pk);
    if (marker !== want || record !== want) throw new Error('restored identity: marker or record disagrees with the seed');
    const uid = deriveUserIdFromPublicKeyHex(pk);
    const rec = profileRecord(useAppStore.getState().profile);
    if (rec.key !== pk || rec.userId !== uid) throw new Error('restored identity: profile binding disagrees with the seed');
    const durable = await isPersistedValueCurrent(useAppStore, (s) => {
      const r = profileRecord(s.profile);
      return r.key === pk && r.userId === uid ? [pk, uid] : undefined;
    });
    if (!durable) throw new Error('restored identity: profile binding not durable');
  }
  if (touched.has(DM_KEY_SLOT) || touched.has(DM_KEY_MARKER)) {
    const [dm, dmMarker] = await Promise.all([readRestoreSlot('keystore', DM_KEY_SLOT), readRestoreSlot('async', DM_KEY_MARKER)]);
    const pub = dm === null ? null : dmPublicKey(dm);
    if (dm !== null && pub === null) throw new Error('restored private-message key malformed');
    if ((pub === null ? null : dmKeyMarkerFor(pub)) !== dmMarker) throw new Error('restored private-message key disagrees with its marker');
  }
  if (touched.has(ROSTER_SIGNER_SECURE_KEY) || touched.has(ROSTER_SIGNER_MARKER)) {
    const [signer, signerMarker] = await Promise.all([readRestoreSlot('keystore', ROSTER_SIGNER_SECURE_KEY), readRestoreSlot('async', ROSTER_SIGNER_MARKER)]);
    if (signer !== null && !signerValid(signer)) throw new Error('restored roster signer malformed');
    const want = signer === null ? null : rosterSignerMarkerFor(String(JSON.parse(signer).publicKeyHex));
    if (want !== signerMarker) throw new Error('restored roster signer disagrees with its marker');
  }
  const groups = useMeshStore.getState().groups ?? [];
  for (const g of post.groups) {
    const rec = groups.find((x) => x.groupId === g.groupId);
    if (!rec) continue; // not added (left, full or keyed differently since it was staged): its key slot was not written either
    const slot = await readRestoreSlot('keystore', groupKeySlot(g.groupId));
    if (slot !== null && typeof rec.groupKeyBase64 === 'string' && rec.groupKeyBase64 !== '' && slot !== rec.groupKeyBase64) {
      throw new Error('restored group key disagrees with its record');
    }
  }
}

registerRestoreConsistencyCheck(verifyRestoredIdentity);
