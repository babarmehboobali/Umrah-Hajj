import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { secureGetItem, secureRemoveItem, secureSetItem } from '@/store/secureKv';
import { keepUnderNewRecordName } from './historicalRecordName';
import {
  beginIdentityWrite, identityRestoreGeneration, identityRestoreKnownClear, identityRestorePending, identityRestoreRunning,
  registerIdentityRestoreInvalidator,
} from './IdentityRestoreJournal';
import {
  assessProfileIdentity, profileIdentity, profileIdentityBindingProtected, verifyEncryptedStoreReadable,
  verifySecureStorageForNewIdentity,
} from './ProfileIdentity';
import { generateRosterKeyPair, type RosterEvent } from './RosterLog';
import {
  isRosterEventArray,
  rosterSyncBridge,
  setDefaultRosterSigner,
  type RosterSigner,
} from './RosterSyncBridge';

export const ROSTER_SIGNER_SECURE_KEY = 'umrah_roster_ed25519_v11_2';
export const ROSTER_LOG_STORAGE_PREFIX = 'umrah_roster_log_v11_2:';

const HEX_64_RE = /^[0-9a-f]{64}$/i;

let cachedSigner: RosterSigner | null = null;
/** A5 fix r1: the restore generation the cached signer was read in; a restore or recovery since then invalidates it. */
let cachedGeneration = -1;

function dropStaleCache(): void {
  if (cachedSigner && cachedGeneration !== identityRestoreGeneration()) resetRosterIdentityCache();
}
const memoryLogs = new Map<string, RosterEvent[]>();

export function isRosterPublicKeyHex(raw: unknown): raw is string {
  return typeof raw === 'string' && HEX_64_RE.test(raw);
}

/**
 * A5 r6 correction (Codex SIGN-02 / A5-ROSTER-PAIR): the stored seed must derive the declared public key. The marker
 * authenticates only the declared public key, so a pair whose seed belongs to another key (a contradictory or tampered
 * record) would otherwise be published under the recorded key and sign with the other seed. Checked with the same
 * Ed25519 implementation the roster log signs with; the derived bytes are not kept.
 */
function signerPairConsistent(publicKeyHex: string, privateKeyHex: string): boolean {
  let seed: Uint8Array | null = null;
  try {
    seed = hexToBytes(privateKeyHex);
    return seed.length === 32 && bytesToHex(ed25519.getPublicKey(seed)) === publicKeyHex;
  } catch {
    return false;
  } finally {
    seed?.fill(0);
  }
}

/**
 * 'malformed': not a well-formed signer record. 'inconsistent' (A5 r6 correction, SIGN-02): well-formed, but the seed
 * does not derive the declared public key. Neither is ever activated, and neither record is changed or removed.
 */
function parseSignerJson(raw: string | null): RosterSigner | 'malformed' | 'inconsistent' | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<RosterSigner>;
    if (
      typeof parsed.publicKeyHex === 'string' &&
      HEX_64_RE.test(parsed.publicKeyHex) &&
      typeof parsed.privateKeyHex === 'string' &&
      HEX_64_RE.test(parsed.privateKeyHex)
    ) {
      const signer = {
        publicKeyHex: parsed.publicKeyHex.toLowerCase(),
        privateKeyHex: parsed.privateKeyHex.toLowerCase(),
      };
      return signerPairConsistent(signer.publicKeyHex, signer.privateKeyHex) ? signer : 'inconsistent';
    }
  } catch {
    /* ignore malformed entry */
  }
  return 'malformed';
}

/**
 * A5 fix r2 (review r2 Hajj FAIL 2; owner decision 2026-12-07 "A4 locked first install" points 2-5 and the primary rule:
 * an identity is never active or usable unless its continuity and secure persistence are verified). Non-secret
 * evidence in AsyncStorage that this phone established a roster signer: a truncated hash of its public key (never the
 * key). An empty signer slot next to this marker is a lost signer, never a first one: nothing is generated over it.
 */
export const ROSTER_SIGNER_MARKER = 'smartpath_roster_signer_marker_v1';

export function rosterSignerMarkerFor(publicKeyHex: string): string {
  const enc = new TextEncoder().encode(`smartpath-roster-signer-v1:${publicKeyHex.toLowerCase()}`);
  return Array.from(sha256(enc).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

function unavailable(why: string): Error {
  return new Error(`ROSTER_SIGNER_UNAVAILABLE: ${why}`);
}

function restoreMovedOn(generationAtRead: number): boolean {
  return identityRestoreRunning() || identityRestoreGeneration() !== generationAtRead;
}

/** The slot, read strictly: a read error is an error (never "no signer", which would let a new one be written over it). */
async function readSignerSlot(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(ROSTER_SIGNER_SECURE_KEY);
  } catch {
    throw unavailable('signer slot unreadable');
  }
}

async function readSignerMarker(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(ROSTER_SIGNER_MARKER);
  } catch {
    throw unavailable('signer marker unreadable');
  }
}

/** Marker written and read back, with the encrypted store checked at that point (time-of-check/time-of-use). */
async function recordSignerMarker(publicKeyHex: string, generationAtRead: number): Promise<void> {
  // A5 fix r4 (defect 2): under the identity write lease of the generation the signer was read in.
  const release = beginIdentityWrite(generationAtRead);
  if (!release) throw unavailable('identity restore in progress');
  try {
    await verifyEncryptedStoreReadable();
    const want = rosterSignerMarkerFor(publicKeyHex);
    await AsyncStorage.setItem(ROSTER_SIGNER_MARKER, want);
    if ((await AsyncStorage.getItem(ROSTER_SIGNER_MARKER)) !== want) throw new Error('marker did not read back');
  } catch {
    throw unavailable('signer marker not persisted');
  } finally {
    release();
  }
}

/** A5 r6 owner decision 2026-12-08 (ROSTER SIGNER): the error a disabled (stale) roster signer throws on use. */
export const ROSTER_SIGNER_STALE = 'ROSTER_SIGNER_STALE';

/**
 * A5 r6 owner decision 2026-12-08 (ROSTER SIGNER SECURITY): the signer object handed to other components (default
 * signer of RosterSyncBridge, GroupAdminActions, MeshSession, group-edit, P2PMeshBridge admin delete / guardian / hello,
 * GuardianProtocol, groupContact) never carries the private key as a plain field. `privateKeyHex` is read through a
 * check at every use: it is served only while this very object is the active cached signer of the restore generation
 * it was loaded in, no restore is reserved, running or being recovered, the restore barrier is known clear and the
 * profile identity is not in the protected binding state. A restore (reservation, transaction, recovery), a generation
 * change or a reset disables the object for good (the reference to the key is dropped; a later ensureRosterIdentity()
 * hands out a new object): a component that kept the old signer can no longer sign a roster event, an admin action, a
 * guardian message or a contact proof with it. Nothing on disk changes.
 */
function signerLive(signer: RosterSigner, generation: number): boolean {
  return cachedSigner === signer && cachedGeneration === generation && identityRestoreGeneration() === generation
    && !identityRestoreRunning() && identityRestoreKnownClear() && !profileIdentityBindingProtected();
}

function guardedSigner(plain: RosterSigner, generation: number): RosterSigner {
  let secret: string | null = plain.privateKeyHex;
  const signer = { publicKeyHex: plain.publicKeyHex } as RosterSigner;
  const read = (): string => {
    if (secret === null) throw new Error(`${ROSTER_SIGNER_STALE}: roster signer disabled`);
    if (!signerLive(signer, generation)) {
      // Disabled for good once it is no longer the active signer of its generation; a binding problem only blocks use.
      if (cachedSigner !== signer || cachedGeneration !== generation || identityRestoreGeneration() !== generation) secret = null;
      throw new Error(`${ROSTER_SIGNER_STALE}: identity restore or identity change since this signer was loaded`);
    }
    return secret;
  };
  // A5 r6 correction (Codex review: "live enumerable getter"): the signing material is NOT enumerable, so a spread,
  // Object.assign, Object.keys or a structured copy of a live signer carries the public key only. JSON serialisation
  // goes through toJSON: the public key only while the signer is live; a disabled signer still refuses (throws
  // ROSTER_SIGNER_STALE) as before. The wrapper is frozen, so neither accessor can be redefined or replaced.
  Object.defineProperty(signer, 'privateKeyHex', { enumerable: false, configurable: false, get: read });
  Object.defineProperty(signer, 'toJSON', {
    enumerable: false,
    configurable: false,
    writable: false,
    value: () => {
      if (secret === null || !signerLive(signer, generation)) read();
      return { publicKeyHex: signer.publicKeyHex };
    },
  });
  return Object.freeze(signer);
}

function activate(plain: RosterSigner, generation: number): RosterSigner {
  const signer = guardedSigner(plain, generation);
  cachedSigner = signer;
  cachedGeneration = generation;
  setDefaultRosterSigner(signer);
  return signer;
}

/**
 * Loads (or, only when this phone never established one, creates) this device's persistent Ed25519 roster signing
 * keypair and registers it as the default signer on `RosterSyncBridge`.
 * A5 fix r2 (review r2 Hajj FAIL 2 / Q2-Q4): fail closed, never a silent replacement.
 *  - The profile identity must be active, i.e. its continuity and secure persistence verified (profileIdentity.ensure);
 *    otherwise no signer is loaded, created, cached or set as the default.
 *  - A read error, a malformed stored value or a stored signer that is not the one this phone recorded (marker) throws
 *    ROSTER_SIGNER_UNAVAILABLE; the stored value is never overwritten.
 *  - An empty slot next to the marker is a lost signer: ROSTER_SIGNER_UNAVAILABLE, nothing generated (no automatic
 *    replacement of an established signer).
 *  - A new signer is created only for a slot that is empty on two reads and has no marker, after secure storage was
 *    checked (verifySecureStorageForNewIdentity); it is cached and set as the default only after it was written and read
 *    back and its marker was written and read back. Any failed step throws and leaves no signer in use.
 *  - A stored signer without a marker (written by a build before this fix) is adopted only after the same checks: the
 *    encrypted store reads at that point and the marker reads back.
 */
export async function ensureRosterIdentity(): Promise<RosterSigner> {
  // A5 fix r1 (review r1 Hajj FAIL 2 / RoamMesh FAIL 1): while an identity restore runs or must be recovered, no roster
  // signer is loaded, cached or created (the journal owns its slot); callers treat this like an unavailable signer.
  if (identityRestoreRunning() || (!identityRestoreKnownClear() && (await identityRestorePending()))) {
    throw unavailable('identity restore pending');
  }
  dropStaleCache();
  if (cachedSigner) {
    // A5 r6 decision: a cached signer is handed out only while it is usable (see signerLive).
    if (!signerLive(cachedSigner, cachedGeneration)) throw unavailable('roster signer not usable now');
    setDefaultRosterSigner(cachedSigner);
    return cachedSigner;
  }
  try {
    await profileIdentity.ensure();
  } catch {
    throw unavailable('profile identity not verified');
  }
  const generationAtRead = identityRestoreGeneration();
  const [stored, marker] = await Promise.all([readSignerSlot(), readSignerMarker()]);
  // A restore that started or was recovered meanwhile changed this slot: the value read before it is never cached.
  if (restoreMovedOn(generationAtRead)) throw unavailable('identity restore in progress');

  if (stored !== null) {
    const parsed = parseSignerJson(stored);
    if (parsed === 'inconsistent') throw unavailable('stored signer pair inconsistent (seed does not derive its public key)'); // never overwritten
    if (parsed === null || parsed === 'malformed') throw unavailable('stored signer malformed'); // never overwritten
    if (marker !== null) {
      if (marker !== rosterSignerMarkerFor(parsed.publicKeyHex)) throw unavailable('stored signer is not the recorded one');
    } else {
      await recordSignerMarker(parsed.publicKeyHex, generationAtRead);
      if (restoreMovedOn(generationAtRead) || (await readSignerSlot()) !== stored) throw unavailable('signer slot changed');
    }
    if (restoreMovedOn(generationAtRead)) throw unavailable('identity restore in progress');
    return activate(parsed, generationAtRead);
  }

  // Empty slot. With a marker this phone had a signer: lost (or read empty), never replaced automatically.
  if (marker !== null) throw unavailable('established signer not readable');
  // First signer: storage must work right now, and the slot must read empty again right before the write.
  try {
    await verifySecureStorageForNewIdentity();
  } catch {
    throw unavailable('secure storage unavailable');
  }
  if ((await readSignerSlot()) !== null || (await readSignerMarker()) !== null) throw unavailable('signer slot reads inconsistently');
  if (restoreMovedOn(generationAtRead) || (!identityRestoreKnownClear() && (await identityRestorePending()))) {
    throw unavailable('identity restore in progress');
  }
  const fresh = generateRosterKeyPair();
  const signer: RosterSigner = {
    publicKeyHex: fresh.publicKeyHex.toLowerCase(),
    privateKeyHex: fresh.privateKeyHex.toLowerCase(),
  };
  const json = JSON.stringify(signer);
  // A5 fix r4 (defect 2, map 2.2): the first signer is written under the identity write lease of the generation the
  // empty slot was read in (a restore reserved or run since then owns the slot: nothing is written).
  const release = beginIdentityWrite(generationAtRead);
  if (!release) throw unavailable('identity restore in progress');
  try {
    if ((await readSignerSlot()) !== null) throw new Error('signer slot written meanwhile');
    await verifyEncryptedStoreReadable();
    await SecureStore.setItemAsync(ROSTER_SIGNER_SECURE_KEY, json);
    if ((await SecureStore.getItemAsync(ROSTER_SIGNER_SECURE_KEY)) !== json) throw new Error('signer did not read back');
  } catch {
    throw unavailable('signer not persisted');
  } finally {
    release();
  }
  await recordSignerMarker(signer.publicKeyHex, generationAtRead);
  if (restoreMovedOn(generationAtRead)) throw unavailable('identity restore in progress');
  return activate(signer, generationAtRead);
}

/**
 * A5 fix r1: loads the roster signer stored on disk into the cache (after a restore), never generating or writing one.
 * Nothing is loaded while a restore is pending or when the slot is empty, unreadable or malformed.
 * A5 fix r2: nor when the stored signer is not the one recorded by the marker (the restore journal writes both); a
 * stored signer without a marker is left to ensureRosterIdentity(), which verifies it first.
 */
export async function reloadRosterSignerFromDisk(): Promise<RosterSigner | null> {
  resetRosterIdentityCache();
  if (identityRestoreRunning() || (!identityRestoreKnownClear() && (await identityRestorePending()))) return null;
  const generationAtRead = identityRestoreGeneration();
  // A5 fix r4 (defect 2, point 5; RoamMesh map 2.3 d): the authoritative profile identity on disk is verified first
  // (read-only: marked, activated, continuity checked); otherwise no signer is enabled here (ensureRosterIdentity, which
  // requires an active profile identity, loads it later).
  try {
    const a = await assessProfileIdentity();
    if (a.state !== 'ok' || a.markerMissing) return null;
  } catch {
    return null;
  }
  let stored: string | null;
  let marker: string | null;
  try {
    [stored, marker] = await Promise.all([SecureStore.getItemAsync(ROSTER_SIGNER_SECURE_KEY), AsyncStorage.getItem(ROSTER_SIGNER_MARKER)]);
  } catch {
    return null;
  }
  const parsed = parseSignerJson(stored);
  if (parsed === null || typeof parsed === 'string') return null; // missing, malformed or inconsistent (SIGN-02): not loaded
  if (marker !== rosterSignerMarkerFor(parsed.publicKeyHex) || restoreMovedOn(generationAtRead)) return null;
  return activate(parsed, generationAtRead);
}

export function getCachedRosterSigner(): RosterSigner | null {
  // A5 fix r1: never the signer cached before a restore that is running in this process.
  if (identityRestoreRunning()) return null;
  dropStaleCache();
  // A5 r6 decision: never a signer that cannot be used now (it is not advertised either: hello rpk, guardian context).
  return cachedSigner && signerLive(cachedSigner, cachedGeneration) ? cachedSigner : null;
}

/**
 * A5 fix r1 (review r1 Hajj FAIL 2 / RoamMesh FAIL 1): forgets the cached roster signer and the default signer, so a
 * restore that replaced the identity's key material never leaves the replaced identity's signer in use in this process
 * (the next ensureRosterIdentity() loads the restored one). Called by the restore before and after its transaction.
 */
export function resetRosterIdentityCache(): void {
  cachedSigner = null;
  cachedGeneration = -1;
  setDefaultRosterSigner(null);
}

/** Persists the current signed `RosterEvent[]` log for `gid` to `AsyncStorage`. */
export async function persistRosterLog(gid: string, events?: RosterEvent[]): Promise<void> {
  if (!gid) return;
  // A5 r6 final correction (owner decision 2026-12-08, item 2): an own event signed in an earlier restore generation that
  // never became durable (withheld until the active signer is known, or quarantined: another identity) is never written
  // into the roster log.
  const list = (events ?? rosterSyncBridge.exportEvents(gid)).filter((e) => !rosterSyncBridge.isSuperseded(gid, e));
  memoryLogs.set(gid, list);
  try {
    await secureSetItem(`${ROSTER_LOG_STORAGE_PREFIX}${gid}`, JSON.stringify(list));
  } catch {
    /* ignore storage quota / mock errors */
  }
  if (!rosterSyncBridge.containsSuperseded(gid, list)) {
    rosterSyncBridge.confirmPersisted(gid, list);
    await persistRosterQuarantine();
    return;
  }
  // A restore transaction or recovery started while this write ran: an own event of the earlier generation was just
  // written. A quarantined one (another identity) is first kept in an encrypted quarantine record; then the log is written
  // again without it (a withheld one stays in memory and is written again once re-admitted). If the quarantine record
  // cannot be written, the log is left as it is: nothing is ever only dropped.
  rosterSyncBridge.invalidateSupersededOwnEvents();
  if (!(await persistRosterQuarantine())) return;
  const kept = rosterSyncBridge.exportEvents(gid).filter((e) => !rosterSyncBridge.isSuperseded(gid, e));
  memoryLogs.set(gid, kept);
  try {
    await secureSetItem(`${ROSTER_LOG_STORAGE_PREFIX}${gid}`, JSON.stringify(kept));
  } catch {
    /* the in-memory log already excludes it; the next persist writes it again */
  }
}

/** A5 r6 final correction (item 2): encrypted-store prefix of quarantined superseded own roster events (never deleted). */
export const ROSTER_QUARANTINE_PREFIX = 'smartpath_roster_quarantine_v1_';

/**
 * Writes quarantined own roster events (RosterSyncBridge) to encrypted, inactive records under collision-resistant new
 * names (never over an existing record). True when nothing is left to write. On failure the entries stay queued in memory.
 */
export async function persistRosterQuarantine(): Promise<boolean> {
  const entries = rosterSyncBridge.takeUndurableQuarantine();
  if (entries.length === 0) return true;
  const byGid = new Map<string, typeof entries>();
  for (const q of entries) byGid.set(q.gid, [...(byGid.get(q.gid) ?? []), q]);
  try {
    for (const [gid, list] of byGid) {
      await keepUnderNewRecordName(ROSTER_QUARANTINE_PREFIX, JSON.stringify({
        v: 1, reason: 'superseded_authority', gid, atMs: list[0]!.atMs, events: list.map((q) => q.event),
      }), (name) => secureGetItem(name), (name, value) => secureSetItem(name, value));
    }
    return true;
  } catch {
    rosterSyncBridge.returnUndurableQuarantine(entries);
    return false;
  }
}

/** Loads persisted `RosterEvent[]` for `gid` and hydrates `rosterSyncBridge`. */
export async function hydrateRosterLog(gid: string): Promise<RosterEvent[]> {
  if (!gid) return [];
  let loaded: unknown = null;
  try {
    const raw = await secureGetItem(`${ROSTER_LOG_STORAGE_PREFIX}${gid}`);
    if (raw) loaded = JSON.parse(raw);
  } catch {
    loaded = null;
  }

  const events = isRosterEventArray(loaded) ? loaded : (memoryLogs.get(gid) ?? []);
  if (events.length > 0) {
    rosterSyncBridge.hydrateEvents(gid, events);
  }
  return rosterSyncBridge.getEventLog(gid);
}

/** Removes persisted roster log entries when a group is deleted locally. */
export async function clearPersistedRosterLog(gid: string): Promise<void> {
  if (!gid) return;
  memoryLogs.delete(gid);
  try {
    await secureRemoveItem(`${ROSTER_LOG_STORAGE_PREFIX}${gid}`);
  } catch {
    /* ignore */
  }
}

// A5 r6 deepfix (A5-CACHE-2): a restore reservation, transaction or recovery synchronously clears the cached roster
// signer and the default group signer (RosterSyncBridge), not only at the next roster read. Nothing on disk changes.
registerIdentityRestoreInvalidator(() => resetRosterIdentityCache());
