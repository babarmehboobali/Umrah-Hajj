/**
 * A5 (owner directive 2026-12-07, Stage 3; decisions D4/D5): the durable journal that makes an identity restore
 * transactional. A restore is validated completely in memory first (IdentityBackup.ts), then committed through this
 * journal, so a failure, a crash or a restart at any step leaves identity A or identity B whole, never a mix:
 *
 *   1. the in-progress note (AsyncStorage, non-secret) is written and read back. While it exists no identity is active:
 *      ProfileIdentity and DirectKeys refuse to load, sign with, export or advertise any key (A4 acceptance rule);
 *   2. the journal (every slot the restore changes, with its value before and after) is written to the ENCRYPTED store
 *      and read back, phase 'prepared'. Nothing has been changed yet;
 *   3. every slot is written and read back (Keystore, AsyncStorage, encrypted store);
 *   4. the journal phase becomes 'committed' (read back) after the encrypted store was checked again (A4 r5 TOCTOU);
 *   5. the app-store parts (groups, profile; RoamMesh friends and chats) are applied and their encrypted snapshots read
 *      back (registered by IdentityBackup: the store modules are not imported here);
 *   6. the journal is removed, then the note.
 *
 * Recovery (the next ensure() of the profile identity, i.e. every start-up and background resume): a 'prepared' journal
 * is rolled back (every slot gets its value from before; slots the restore created are removed), a 'committed' journal
 * is rolled forward (the slots written again, the store parts applied again; both idempotent). A recovery that cannot
 * run (the encrypted store is locked, the stores are not loaded) leaves everything as it is and the identity inactive;
 * the next start tries again. The journal holds key material only inside the encrypted store and only until the restore
 * finished or was rolled back; it is never logged.
 *
 * A5 fix r5 (owner authorization 2026-12-08, restore-journal security correction, section 2): a transactional restore
 * coordinator. Review r4 (RoamMesh X1/X1d/X1r) showed that a second restore attempted while an interrupted one still had
 * to be recovered removed the first restore's note (step 1's catch), so its journal was orphaned and the next start
 * loaded half-applied slots (keys of two identities active together). Now:
 *  - every restore has a durable, unique transaction id (16 random bytes) recorded in the note and in the journal;
 *  - at most one identity-affecting restore is active or unresolved: a new restore is refused ('recovery_pending',
 *    nothing read or written) while a note OR a journal is on disk (assertNoUnresolvedRestore, under the reservation),
 *    while a recovery runs, and again in step 1 of the transaction; a restore never removes a note it did not write;
 *  - the note records how far the transaction got: `<id>` (begun), `<id>#journal` (the journal is durable), `<id>#done`
 *    (the outcome, commit or rollback, was verified; only the cleanup remains). A note that says the journal is durable
 *    next to a missing journal, a note and a journal of different restores, a journal without a note (orphaned by the r4
 *    defect), and a journal that cannot be read or parsed are never taken as success: the recovery throws, nothing is
 *    changed, no identity is active (protected recovery state) until the evidence is consistent again;
 *  - the journal and the note are cleared only after a verified commit or a verified rollback: every slot is read back
 *    again as a whole (a concurrent stale writer is caught), the committed restore generation record agrees with the
 *    journal, and the registered cross-identity consistency check passes (section 3);
 *  - a recovery runs once at a time (single flight) and counts as a running restore: no key is loaded, no identity is
 *    written and no restore starts while it runs; a recovery that cannot run (storage locked) keeps the obligation.
 */
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { secureGetEncryptedItem, secureGetItem, secureRemoveItem, secureSetItem } from '@/store/secureKv';
import { keepUnderNewRecordName } from '@/engines/historicalRecordName';

/** Non-secret note: an identity restore is in progress (or must be recovered). */
export const IDENTITY_RESTORE_PENDING_NOTE = 'smartpath_identity_restore_pending_v1';
/** Encrypted-store record of the restore journal. */
export const IDENTITY_RESTORE_JOURNAL = 'smartpath_identity_restore_journal_v1';
/**
 * A5 fix r5: encrypted-store record of the committed restore generation `{ v: 1, n, id }`: written by every restore
 * transaction as one of its slots (so a rollback puts the previous value back), `id` is the transaction that committed.
 */
export const IDENTITY_RESTORE_GENERATION_RECORD = 'smartpath_identity_restore_generation_v1';

export type RestoreSlotStore = 'keystore' | 'async' | 'encrypted';

/**
 * One slot of the restore. `set`: the value becomes `after` (null removes it); a rollback puts `before` back (null
 * removes it). `created`: a value written before the commit point that did not exist before (RoamMesh media); a
 * rollback removes it, a roll-forward leaves it (it was written before the journal could be committed). Its value is
 * not kept in the journal (`after` null there): runRestoreTransaction gets it in `createdValues`.
 */
export interface RestoreSlot {
  kind: 'set' | 'created';
  store: RestoreSlotStore;
  key: string;
  before: string | null;
  after: string | null;
  /**
   * A5 fix r4 (group keys, map J1): compare-and-set. The slot is written only while it still holds `before` (or
   * already `after`). A value that changed since the restore read it (a key rotated, a group joined between a crash and
   * the recovery) is never overwritten or removed: a live restore rolls back instead, a recovery keeps the current
   * value and keeps the restore's value aside in an encrypted, inactive quarantine record (never activated).
   */
  cas?: boolean;
}

/** A5 fix r4: encrypted-store prefix of a group-key quarantine record (inactive key material, never deleted by the app). */
export const GROUP_KEY_QUARANTINE_PREFIX = 'smartpath_group_key_quarantine_v1_';

export interface RestoreJournal {
  v: 1;
  id: string;
  phase: 'prepared' | 'committed';
  startedAtMs: number;
  slots: RestoreSlot[];
  /** App-store parts, applied by the registered applier after the commit point (roll-forward only). */
  post: unknown;
}

export type IdentityRestoreErrorCode =
  /** The backup belongs to another identity than this phone's: nothing changed; needs the user's explicit confirmation. */
  | 'different_identity'
  /** The backup is internally inconsistent (seed, profile key, user id, checksum): refused, nothing changed. */
  | 'ownership'
  /** Secure storage or the app stores are not available right now: nothing changed, try again later. */
  | 'unavailable'
  /** A step failed and everything was rolled back: this phone's identity and data are as before. */
  | 'rolled_back'
  /** A step failed and could not be rolled back now: no identity is active; the next start finishes or rolls back. */
  | 'incomplete'
  /**
   * A5 fix r5: an earlier restore was interrupted and still has to be finished or undone (or its evidence is not
   * consistent): this restore was refused before anything was read or written.
   */
  | 'recovery_pending';

export class IdentityRestoreError extends Error {
  constructor(public code: IdentityRestoreErrorCode, detail?: string, public info?: Record<string, string>) {
    super(detail ? `IDENTITY_RESTORE_${code.toUpperCase()}: ${detail}` : `IDENTITY_RESTORE_${code.toUpperCase()}`);
  }
}

export type RestorePostApplier = (post: unknown) => Promise<void>;
let postApplier: RestorePostApplier | null = null;

/** IdentityBackup registers how the app-store parts of a committed restore are (re)applied and verified. */
export function registerRestorePostApplier(fn: RestorePostApplier | null): void {
  postApplier = fn;
}

/**
 * A5 fix r5 (section 3): the cross-identity consistency check of a committed restore, registered by IdentityBackup (the
 * identity modules are not imported here). Throws when the active identity records disagree; the journal is then kept.
 */
export type RestoreConsistencyCheck = (j: Pick<RestoreJournal, 'slots' | 'post'>) => Promise<void>;
let consistencyCheck: RestoreConsistencyCheck | null = null;
export function registerRestoreConsistencyCheck(fn: RestoreConsistencyCheck | null): void {
  consistencyCheck = fn;
}

/**
 * Set once this process read "no note" (or finished / recovered its own restore): only a restore run by this process
 * writes the note, and it clears this first, so later checks need no storage read (no extra latency on hot paths).
 */
let knownClear = false;

/**
 * A5 r6 deepfix (A5-CACHE-1/2): identity modules register how their in-memory key material is dropped. Run
 * synchronously when a restore reserves the identity, when its transaction starts and when a recovery starts, so no
 * key loaded before (private bytes, derived keys, the default group signer) stays reachable in this process. An
 * invalidator never writes or removes anything on disk. Native signers outside this process are not covered here.
 */
const restoreInvalidators = new Set<() => void>();
export function registerIdentityRestoreInvalidator(fn: () => void): () => void {
  restoreInvalidators.add(fn);
  return () => {
    restoreInvalidators.delete(fn);
  };
}
function invalidateIdentityCaches(): void {
  // Every invalidator runs; the first failure is re-thrown afterwards (the caller then refuses to go on).
  let failure: unknown = null;
  for (const invalidate of restoreInvalidators) {
    try {
      invalidate();
    } catch (e) {
      if (failure === null) failure = e;
    }
  }
  if (failure !== null) throw failure;
}

/**
 * Bumped whenever this process changed identity slots through a restore (a transaction ran, or a recovery rolled back or
 * completed one). A key read before a bump is stale and is never loaded (DirectKeys).
 */
let generation = 0;
export function identityRestoreGeneration(): number {
  return generation;
}

/**
 * A5 r6 correction (Codex SIGN-01 / SIGN-03 / SIGN-06, owner instruction 2026-12-08 "operations suspended before restore
 * that resume afterward"): an authority epoch, bumped at every point that withdraws the authority under which an
 * identity-signed operation started: a restore reservation (even one released without a change), the start and end of
 * a restore transaction, the start and end of a recovery, and an orphaned journal found. Unlike `generation` it also
 * moves for a reservation, so an operation that awaited across a canceled restore is refused too (the caller starts it
 * again under the current authority).
 */
let authorityEpoch = 0;
function withdrawAuthority(): void {
  authorityEpoch += 1;
}

/**
 * A5 r6 correction: a fence taken when an identity-signed operation obtains its signer. It stays open only while no
 * restore was reserved, ran or was recovered since, none is running now, and no orphaned journal was found. Callers
 * check it after every await before a durable mutation (roster log, group record, group key, leave cleanup), before an
 * outgoing queue insertion and right before the native transport handoff. A closed fence never reopens.
 */
export function identityAuthorityFence(): () => boolean {
  if (transactionRunning || restoreReserved || recoveryRunning || orphanDetected) return () => false;
  const at = authorityEpoch;
  return () => authorityEpoch === at && !transactionRunning && !restoreReserved && !recoveryRunning && !orphanDetected;
}

/** A5 r6 final correction: the in-process authority epoch (AuthorizationTag caches the durable generation per epoch). */
export function identityAuthorityEpoch(): number {
  return authorityEpoch;
}

/**
 * A5 r6 final correction (owner decision 2026-12-08, item 1; directive section 4 concept B): the durable, installation-local
 * authorization generation. It is the committed restore generation record (encrypted store, written by every restore
 * transaction as one of its slots, so a rollback puts the previous value back): `g<n>:<transaction id>`, or `g0` when no
 * restore ever committed on this installation. null when it cannot be established now (the encrypted store is locked or
 * failing, or the record is malformed): callers then refuse protected work (never treated as `g0`). Nothing is written.
 * It does not rotate the cryptographic identity, and a local generation proves nothing about a peer's newer state or a
 * whole-device rollback.
 */
export async function readAuthorizationGeneration(): Promise<string | null> {
  let raw: string | null;
  try {
    // Strict encrypted read (no plaintext fallback or migration path): the record is only ever written encrypted.
    raw = await secureGetEncryptedItem(IDENTITY_RESTORE_GENERATION_RECORD);
  } catch {
    return null;
  }
  if (raw === null) return 'g0';
  try {
    const g = JSON.parse(raw) as { v?: unknown; n?: unknown; id?: unknown };
    if (g && g.v === 1 && typeof g.n === 'number' && Number.isSafeInteger(g.n) && g.n >= 0 && typeof g.id === 'string' && g.id !== '') return `g${g.n}:${g.id}`;
  } catch {
    // malformed: not established
  }
  return null;
}
/**
 * Synchronous: a restore is running in this process right now (staging under its reservation, or its transaction, or
 * A5 fix r5: the recovery of an interrupted one).
 */
export function identityRestoreRunning(): boolean {
  return transactionRunning || restoreReserved || recoveryRunning;
}

/** Synchronous fast path: true once this process knows no restore is pending (see knownClear). */
export function identityRestoreKnownClear(): boolean {
  return knownClear && !transactionRunning && !restoreReserved && !recoveryRunning && !orphanDetected;
}

/** A5 fix r5: a recovery of an interrupted restore is running in this process (single flight). */
let recoveryRunning = false;
let recovering: Promise<RestoreRecovery> | null = null;

/**
 * A5 fix r4 (owner authorization 2026-12-07, defect 2: identity race during restore). One synchronization contract
 * shared by every identity writer and the restore:
 *  - an identity writer (first install, activation, a user-confirmed new key, a first or adopted roster signer, a
 *    private-message key marker) takes a write lease for the generation it read its state in. The lease is refused
 *    while a restore is reserved or running, or when a restore ran since that read (the generation moved on), so a
 *    write prepared before a restore never lands after it;
 *  - a restore reserves the identity before it reads anything for its journal (its `before` values) and waits until no
 *    write lease is held (bounded; then it is refused, nothing changed). From then on no identity writer starts;
 *  - a load (ProfileIdentity, DirectKeys, RosterIdentity) checks, immediately before it makes a key active, that no
 *    restore is reserved or running and the generation is the one it read in.
 */
let restoreReserved = false;
let identityWriters = 0;
// A restore is exclusive. Retire its callback on timeout, even if a writer never drains.
let onIdentityWritersDrained: (() => void) | null = null;

/** A write lease for identity slots, or null (a restore is reserved/running, or one ran since `generationAtRead`). */
export function beginIdentityWrite(generationAtRead: number): (() => void) | null {
  if (transactionRunning || restoreReserved || recoveryRunning || generation !== generationAtRead) return null;
  identityWriters += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    identityWriters -= 1;
    if (identityWriters === 0) {
      const notify = onIdentityWritersDrained;
      onIdentityWritersDrained = null;
      notify?.();
    }
  };
}

/** How long a restore waits for an identity write in progress (e.g. a first install) before it is refused. */
const RESERVE_WAIT_MS = 8000;

/**
 * A5 fix r4: reserves the identity for one restore (before the restore reads anything). Throws IdentityRestoreError
 * 'unavailable' (nothing changed) when another restore holds it or an identity write does not finish in time. The
 * returned function releases the reservation (idempotent).
 */
export async function reserveIdentityRestore(waitMs = RESERVE_WAIT_MS): Promise<() => void> {
  if (transactionRunning || restoreReserved) throw new IdentityRestoreError('unavailable', 'another restore is running');
  // A5 fix r5: never while an interrupted restore is being recovered (its slots are being written).
  if (recoveryRunning) throw new IdentityRestoreError('recovery_pending', 'an interrupted restore is being recovered');
  restoreReserved = true;
  knownClear = false;
  withdrawAuthority();
  // A5 r6 deepfix (A5-CACHE-1/2): no key loaded before this reservation stays usable or in memory.
  try {
    invalidateIdentityCaches();
  } catch (e) {
    restoreReserved = false;
    throw new IdentityRestoreError('unavailable', `cached identity not dropped: ${String((e as Error)?.message ?? e)}`);
  }
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    restoreReserved = false;
  };
  if (identityWriters > 0) {
    const drained = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        onIdentityWritersDrained = null;
        resolve(false);
      }, waitMs);
      onIdentityWritersDrained = () => {
        clearTimeout(timer);
        resolve(true);
      };
    });
    if (!drained) {
      release();
      throw new IdentityRestoreError('unavailable', 'an identity is being created or confirmed right now');
    }
  }
  return release;
}

/**
 * A5 fix r5: set (for the life of the process) once a journal without its note was found: every identity stays inactive.
 * A5 r6 deepfix: never cleared by this build (the protected recovery state; nothing is deleted or chosen automatically).
 */
let orphanDetected = false;

/**
 * A5 r6 deepfix (A5-D20-1/2, owner authorization 2026-12-08): the restore barrier, read strictly. "Clear" is established
 * only by a successful read of BOTH the note (AsyncStorage) and the journal (encrypted store) that finds neither, while
 * no restore or recovery ran meanwhile in this process. A missing note is not evidence that the journal is absent (the
 * r4 orphan), and a locked or failing read is never "clear": it throws (callers treat that as pending). A journal found
 * without its note is an orphan (sticky, protected recovery state) unless a restore of this process started meanwhile
 * (its note and journal are written while it runs). Nothing is written or removed here.
 */
async function inspectRestoreBarrier(): Promise<'clear' | 'pending' | 'orphan'> {
  const genAtStart = generation;
  const busy = () => transactionRunning || restoreReserved || recoveryRunning || generation !== genAtStart;
  if (busy() || orphanDetected) return orphanDetected ? 'orphan' : 'pending';
  const note = await AsyncStorage.getItem(IDENTITY_RESTORE_PENDING_NOTE);
  const journal = await secureGetItem(IDENTITY_RESTORE_JOURNAL);
  if (busy()) {
    knownClear = false;
    return orphanDetected ? 'orphan' : 'pending';
  }
  if (journal !== null && note === null) {
    orphanDetected = true;
    withdrawAuthority();
    knownClear = false;
    return 'orphan';
  }
  if (note !== null || journal !== null || orphanDetected) {
    knownClear = false;
    return orphanDetected ? 'orphan' : 'pending';
  }
  knownClear = true;
  return 'clear';
}

/**
 * True while a restore is in progress or must be recovered. A note that cannot be read counts as pending.
 * A5 fix r5: also once this process found a journal without its note (identityRestoreOrphanedJournal).
 * A5 r6 deepfix (A5-D20-1): true unless the note AND the encrypted journal were both read and found absent (a locked
 * encrypted store, or any read error, is pending: never "clear").
 */
export async function identityRestorePending(): Promise<boolean> {
  if (transactionRunning || restoreReserved || recoveryRunning || orphanDetected) return true;
  if (knownClear) return false;
  try {
    return (await inspectRestoreBarrier()) !== 'clear';
  } catch {
    knownClear = false;
    return true;
  }
}

/**
 * A5 r6 decision round (A4 checkpoint regression fix, A4 r5 M1/L2): the barrier as three states. 'pending': a restore is
 * reserved, running or being recovered, an orphan was found, or the note is present or cannot be read. 'unreadable':
 * the note was read and is absent, but the encrypted journal could not be read (encrypted store locked or failing).
 * 'clear': both read and absent (identityRestorePending() false). 'unreadable' is never clear: callers may still decide
 * a verdict that activates, exports or writes nothing (a mismatch, a lost key, an unverified key), exactly as before
 * r6, but anything that would activate or hand out key material must prove the barrier clear first. Nothing is
 * written.
 */
export async function identityRestoreBarrierState(): Promise<'clear' | 'pending' | 'unreadable'> {
  if (transactionRunning || restoreReserved || recoveryRunning || orphanDetected) return 'pending';
  if (knownClear) return 'clear';
  let note: string | null;
  try {
    note = await AsyncStorage.getItem(IDENTITY_RESTORE_PENDING_NOTE);
  } catch {
    return 'pending';
  }
  if (note !== null) return 'pending';
  try {
    return (await inspectRestoreBarrier()) === 'clear' ? 'clear' : 'pending';
  } catch {
    knownClear = false;
    return 'unreadable';
  }
}

/**
 * A5 fix r5: a journal on disk WITHOUT its note (orphaned by the r4 defect: a second restore removed the first one's
 * note, so its half-applied slots looked like a finished state). Looked for by the start-up identity check
 * (identityRecovery.checkIdentityStartup) before anything is loaded. Once found, every later identityRestorePending() is
 * true in this process: the recovery keeps it in a protected state (nothing loaded, applied, rolled back or removed).
 * A5 r6 deepfix (A5-D20-2): a locked encrypted store or a failed read REJECTS (never "no orphan"); the start-up check
 * then reports 'unavailable' and the next check reads again. No "no orphan" result is cached across calls.
 */
export async function identityRestoreOrphanedJournal(): Promise<boolean> {
  if (orphanDetected) return true;
  return (await inspectRestoreBarrier()) === 'orphan';
}

/**
 * A5 fix r5 (section 2): the coordinator's admission check, run by a restore under its reservation before it reads
 * anything. Reads the note and the journal on disk itself (ignores the knownClear fast path): a note, a journal, or a
 * note that cannot be read refuses the restore with 'recovery_pending' (the earlier restore is finished or undone by the
 * start-up recovery first); a journal that cannot be read refuses it with 'unavailable'. Nothing is written.
 */
export async function assertNoUnresolvedRestore(): Promise<void> {
  if (recoveryRunning) throw new IdentityRestoreError('recovery_pending', 'an interrupted restore is being recovered');
  let note: string | null;
  try {
    note = await AsyncStorage.getItem(IDENTITY_RESTORE_PENDING_NOTE);
  } catch (e) {
    throw new IdentityRestoreError('recovery_pending', `restore note unreadable: ${String((e as Error)?.message ?? e)}`);
  }
  if (note !== null) throw new IdentityRestoreError('recovery_pending', 'an earlier interrupted restore is still pending');
  let journal: string | null;
  try {
    journal = await secureGetItem(IDENTITY_RESTORE_JOURNAL);
  } catch (e) {
    throw new IdentityRestoreError('unavailable', `restore journal unreadable: ${String((e as Error)?.message ?? e)}`);
  }
  if (journal !== null) throw new IdentityRestoreError('recovery_pending', 'a restore journal without its note is on this phone');
}

/** A5 fix r5: a durable, unique transaction id (16 random bytes, hex). */
function newTransactionId(): string {
  return Array.from(Crypto.getRandomBytes(16), (b) => b.toString(16).padStart(2, '0')).join('');
}

type NoteStage = 'begun' | 'journal' | 'done';
/** A5 fix r5: `<id>`, `<id>#journal` or `<id>#done`. A note written by an earlier build (no `#`) is 'begun'. */
function parseNote(raw: string): { id: string; stage: NoteStage } {
  const i = raw.lastIndexOf('#');
  if (i < 0) return { id: raw, stage: 'begun' };
  const stage = raw.slice(i + 1);
  if (stage !== 'journal' && stage !== 'done') throw new Error('restore note malformed');
  return { id: raw.slice(0, i), stage };
}

async function setNoteVerified(value: string): Promise<void> {
  await AsyncStorage.setItem(IDENTITY_RESTORE_PENDING_NOTE, value);
  if ((await AsyncStorage.getItem(IDENTITY_RESTORE_PENDING_NOTE)) !== value) throw new Error('restore note not persisted');
}

async function readSlot(store: RestoreSlotStore, key: string): Promise<string | null> {
  if (store === 'keystore') return SecureStore.getItemAsync(key);
  if (store === 'async') return AsyncStorage.getItem(key);
  return secureGetItem(key);
}

/** Writes (or removes) one slot and reads it back. Throws when the value did not land. */
async function writeSlotVerified(store: RestoreSlotStore, key: string, value: string | null): Promise<void> {
  if (store === 'keystore') {
    if (value === null) await SecureStore.deleteItemAsync(key);
    else await SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
  } else if (store === 'async') {
    if (value === null) await AsyncStorage.removeItem(key);
    else await AsyncStorage.setItem(key, value);
  } else if (value === null) {
    await secureRemoveItem(key);
  } else {
    await secureSetItem(key, value);
  }
  if ((await readSlot(store, key)) !== value) throw new Error(`restore slot ${store}:${key} not persisted`);
}

/** Reads the current value of a slot for the journal's `before` (strict: a read error aborts the restore). */
export function readRestoreSlot(store: RestoreSlotStore, key: string): Promise<string | null> {
  return readSlot(store, key);
}

async function writeJournalVerified(j: RestoreJournal): Promise<void> {
  const text = JSON.stringify(j);
  await secureSetItem(IDENTITY_RESTORE_JOURNAL, text);
  if ((await secureGetItem(IDENTITY_RESTORE_JOURNAL)) !== text) throw new Error('restore journal not persisted');
}

const SLOT_STORES: readonly string[] = ['keystore', 'async', 'encrypted'];
const nullableString = (v: unknown) => v === null || typeof v === 'string';

async function readJournal(): Promise<RestoreJournal | null> {
  const raw = await secureGetItem(IDENTITY_RESTORE_JOURNAL);
  if (raw === null) return null;
  const j = JSON.parse(raw) as RestoreJournal;
  if (!j || j.v !== 1 || (j.phase !== 'prepared' && j.phase !== 'committed') || !Array.isArray(j.slots)) {
    throw new Error('restore journal malformed');
  }
  // A5 fix r5: every slot is checked before any is used (a malformed slot is never written, removed or skipped).
  if (typeof j.id !== 'string' || j.id === '') throw new Error('restore journal malformed');
  for (const s of j.slots) {
    if (!s || (s.kind !== 'set' && s.kind !== 'created') || !SLOT_STORES.includes(s.store) || typeof s.key !== 'string' || s.key === ''
      || !nullableString(s.before) || !nullableString(s.after) || (s.cas !== undefined && typeof s.cas !== 'boolean')) {
      throw new Error('restore journal malformed');
    }
  }
  return j;
}

/**
 * A5 fix r5: every slot is read again as a whole after all were written (a write that landed and was then changed by a
 * stale concurrent writer is caught before the commit point or before the journal is cleared). Committed (`applied`):
 * each slot holds its value after (a compare-and-set slot in a recovery may instead keep a newer value that is not the
 * one from before: kept, the restore's value is in quarantine). Rolled back: each slot holds its value from before (a
 * compare-and-set slot may keep a newer value that is not the restore's).
 */
async function verifySlots(slots: readonly RestoreSlot[], state: 'applied' | 'rolled_back', live: boolean): Promise<void> {
  for (const s of slots) {
    const current = await readSlot(s.store, s.key);
    if (state === 'applied') {
      if (s.kind === 'created') continue; // written before the commit point (verified then); a roll-forward leaves it
      if (current === s.after) continue;
      if (s.cas && !live && current !== s.before) continue;
    } else {
      const target = s.kind === 'created' ? null : s.before;
      if (current === target) continue;
      if (s.cas && current !== s.after) continue;
    }
    throw new Error(`restore slot ${s.store}:${s.key} does not hold its ${state === 'applied' ? 'restored' : 'previous'} value`);
  }
}

/** A5 fix r5: the evidence of a commit agrees before the journal is cleared (journal on disk, generation, identity). */
async function verifyCommitted(j: RestoreJournal, live: boolean): Promise<void> {
  await verifySlots(j.slots, 'applied', live);
  const onDisk = await readJournal();
  if (!onDisk || onDisk.id !== j.id || onDisk.phase !== 'committed') throw new Error('restore journal is not the committed one');
  const gen = await secureGetItem(IDENTITY_RESTORE_GENERATION_RECORD);
  const genSlot = j.slots.find((s) => s.key === IDENTITY_RESTORE_GENERATION_RECORD && s.store === 'encrypted');
  // Journals written before r5 have no generation slot (nothing to compare); r5 journals always have one.
  if (genSlot && gen !== genSlot.after) throw new Error('committed restore generation disagrees with the journal');
  // A5 r6 deepfix (architectural risk 7): the cross-identity consistency check is mandatory. Every real path registers
  // it (IdentityBackup registers it at module load next to the post applier; the live transaction is only started by
  // IdentityBackup.restoreReserved, and a recovery roll-forward needs that post applier first). Without it a commit is
  // never verified: a live restore rolls back, a recovery keeps the journal (protected recovery state).
  if (!consistencyCheck) throw new Error('restore consistency check not registered');
  await consistencyCheck(j);
}

/** Puts every slot back to its value from before (in reverse order). Throws on the first slot that does not land. */
async function rollbackSlots(slots: readonly RestoreSlot[]): Promise<void> {
  for (const s of [...slots].reverse()) {
    const target = s.kind === 'created' ? null : s.before;
    // A slot whose write never landed already holds its value from before: it is not written again.
    const current = await readSlot(s.store, s.key);
    if (current === target) continue;
    // A5 fix r4: a compare-and-set slot that holds neither value was changed by someone else since the restore read it
    // (a newer key): it is left exactly as it is.
    if (s.cas && current !== s.after) continue;
    await writeSlotVerified(s.store, s.key, target);
  }
}

/**
 * Writes every slot's value after (idempotent). `created` slots are written only before the commit point. A
 * compare-and-set slot that changed since the restore read it: `live` throws (the restore rolls back), a recovery
 * keeps the current value and keeps the restore's value aside, encrypted and inactive.
 */
async function applySlots(slots: readonly RestoreSlot[], created: ReadonlyMap<string, string> | null, live = created !== null): Promise<void> {
  for (const s of slots) {
    if (s.kind === 'created') {
      if (!created) continue;
      const value = created.get(s.key);
      if (value === undefined) throw new Error(`restore value missing for ${s.key}`);
      await writeSlotVerified(s.store, s.key, value);
    } else if (s.cas) {
      const current = await readSlot(s.store, s.key);
      if (current === s.after) continue;
      if (current !== s.before) {
        if (live) throw new Error(`restore slot ${s.store}:${s.key} changed during the restore`);
        if (s.after !== null) {
          // A5 r6 deepfix (architectural risk 6): a collision-resistant name, never written over an existing record.
          await keepUnderNewRecordName(`${GROUP_KEY_QUARANTINE_PREFIX}cas_`, JSON.stringify({ v: 1, reason: 'changed_before_recovery', slot: s.key, key: s.after }),
            (name) => secureGetItem(name), (name, value) => secureSetItem(name, value));
        }
        continue;
      }
      await writeSlotVerified(s.store, s.key, s.after);
    } else {
      await writeSlotVerified(s.store, s.key, s.after);
    }
  }
}

/**
 * Clears a restore whose outcome was verified. A5 fix r5: the note first records that (`<id>#done`, read back), so a
 * crash after the journal was removed is never mistaken for a journal that went missing; then the journal, then the note.
 */
async function finish(id: string): Promise<void> {
  await setNoteVerified(`${id}#done`);
  await secureRemoveItem(IDENTITY_RESTORE_JOURNAL);
  if ((await secureGetItem(IDENTITY_RESTORE_JOURNAL)) !== null) throw new Error('restore journal not removed');
  await AsyncStorage.removeItem(IDENTITY_RESTORE_PENDING_NOTE);
  if ((await AsyncStorage.getItem(IDENTITY_RESTORE_PENDING_NOTE)) !== null) throw new Error('restore note not removed');
}


export interface RestoreHooks {
  /** Checked again right before the commit point (A4 r5 time-of-check/time-of-use): throws when storage locked. */
  beforeCommit(): Promise<void>;
  /** Applies the app-store parts and verifies them on disk; throws when they are not durable. */
  applyPost(post: unknown): Promise<void>;
  /** Reverts the app-store parts in memory and verifies the reverted snapshots on disk; throws when not durable. */
  revertPost(): Promise<void>;
}

/**
 * Runs one restore transaction. Resolves only when every slot and every store part is durable. Rejects with
 * IdentityRestoreError: 'rolled_back' (this phone is as before), 'unavailable' (nothing was changed) or 'incomplete'
 * (no identity is active; recovery finishes or rolls back at the next start).
 */
export async function runRestoreTransaction(
  slots: RestoreSlot[],
  post: unknown,
  hooks: RestoreHooks,
  createdValues: ReadonlyMap<string, string> = new Map(),
): Promise<void> {
  if (transactionRunning) throw new IdentityRestoreError('unavailable', 'another restore is running');
  if (recoveryRunning) throw new IdentityRestoreError('recovery_pending', 'an interrupted restore is being recovered');
  // A5 fix r4: never while an identity write holds its lease (restoreBackupText reserves and drains first).
  if (identityWriters > 0) throw new IdentityRestoreError('unavailable', 'an identity is being created or confirmed right now');
  transactionRunning = true;
  knownClear = false;
  generation += 1;
  withdrawAuthority();
  try {
    // A5 r6 deepfix (A5-CACHE-1/2): synchronously, before any slot is read or written (IdentityBackup also resets).
    invalidateIdentityCaches();
    await runTransaction(slots.map((s) => (s.kind === 'created' ? { ...s, after: null } : s)), post, hooks, createdValues);
  } finally {
    generation += 1;
    withdrawAuthority();
    transactionRunning = false;
  }
}

/** A restore running in this process is never "recovered" (rolled back) underneath itself by a concurrent ensure(). */
let transactionRunning = false;

async function runTransaction(
  restoreSlots: RestoreSlot[],
  post: unknown,
  hooks: RestoreHooks,
  createdValues: ReadonlyMap<string, string>,
): Promise<void> {
  const id = newTransactionId();
  // A5 fix r5: the committed restore generation is one more slot of the transaction (read strictly; nothing changed yet).
  let genBefore: string | null;
  try {
    genBefore = await secureGetItem(IDENTITY_RESTORE_GENERATION_RECORD);
  } catch (e) {
    throw new IdentityRestoreError('unavailable', String((e as Error)?.message ?? e));
  }
  let prevN = 0;
  try {
    const g = genBefore === null ? null : (JSON.parse(genBefore) as { n?: unknown });
    if (g && typeof g.n === 'number' && Number.isSafeInteger(g.n) && g.n >= 0) prevN = g.n;
  } catch {
    prevN = 0; // an unreadable earlier record is kept as it is (`before`): a rollback puts it back
  }
  const slots: RestoreSlot[] = [
    ...restoreSlots,
    { kind: 'set', store: 'encrypted', key: IDENTITY_RESTORE_GENERATION_RECORD, before: genBefore, after: JSON.stringify({ v: 1, n: prevN + 1, id }) },
  ];
  const j: RestoreJournal = {
    v: 1,
    id,
    phase: 'prepared',
    startedAtMs: Date.now(),
    slots,
    post,
  };
  // Step 1: the note (nothing else changed yet; a failure leaves nothing behind).
  // A5 fix r5 (review r4 X1/X1d/X1r): a note or a journal of another restore refuses this one, and only this
  // transaction's own note is ever removed (removing another restore's note orphaned its journal).
  let unresolved = false;
  try {
    if ((await AsyncStorage.getItem(IDENTITY_RESTORE_PENDING_NOTE)) !== null) {
      unresolved = true;
      throw new Error('another restore is pending');
    }
    if ((await secureGetItem(IDENTITY_RESTORE_JOURNAL)) !== null) {
      unresolved = true;
      throw new Error('a restore journal is still on this phone');
    }
    await setNoteVerified(id);
  } catch (e) {
    try {
      if ((await AsyncStorage.getItem(IDENTITY_RESTORE_PENDING_NOTE)) === id) await AsyncStorage.removeItem(IDENTITY_RESTORE_PENDING_NOTE);
    } catch {
      // left as `<id>` without a journal: the start-up recovery finds nothing was changed and clears it
    }
    throw new IdentityRestoreError(unresolved ? 'recovery_pending' : 'unavailable', String((e as Error)?.message ?? e));
  }
  // Step 2: the journal, then the note records that it is durable.
  try {
    await writeJournalVerified(j);
  } catch (e) {
    try {
      await secureRemoveItem(IDENTITY_RESTORE_JOURNAL).catch(() => undefined);
      if ((await secureGetItem(IDENTITY_RESTORE_JOURNAL).catch(() => 'unknown')) !== null) throw new Error('journal state unknown');
      await AsyncStorage.removeItem(IDENTITY_RESTORE_PENDING_NOTE);
    } catch {
      throw new IdentityRestoreError('incomplete', String((e as Error)?.message ?? e));
    }
    throw new IdentityRestoreError('unavailable', String((e as Error)?.message ?? e));
  }
  try {
    await setNoteVerified(`${id}#journal`);
  } catch (e) {
    // Nothing was changed yet: the journal and the note are cleared (verified), else the next start does it.
    try {
      await finish(id);
    } catch {
      throw new IdentityRestoreError('incomplete', String((e as Error)?.message ?? e));
    }
    throw new IdentityRestoreError('unavailable', String((e as Error)?.message ?? e));
  }
  const rollBack = async (cause: unknown): Promise<never> => {
    try {
      await rollbackSlots(slots);
      await verifySlots(slots, 'rolled_back', true);
      await finish(id);
    } catch {
      throw new IdentityRestoreError('incomplete', String((cause as Error)?.message ?? cause));
    }
    throw new IdentityRestoreError('rolled_back', String((cause as Error)?.message ?? cause));
  };
  // Step 3: every slot, read back, then all of them again (A5 fix r5). Step 4: the commit point.
  try {
    await applySlots(slots, createdValues);
    await verifySlots(slots, 'applied', true);
    await hooks.beforeCommit();
    await writeJournalVerified({ ...j, phase: 'committed' });
  } catch (e) {
    // The journal may or may not read 'committed' now; it is written 'prepared' again before anything is rolled back,
    // so a crash during the rollback rolls back again (never forward from a half-rolled-back state).
    try {
      await writeJournalVerified(j);
    } catch {
      throw new IdentityRestoreError('incomplete', String((e as Error)?.message ?? e));
    }
    return rollBack(e);
  }
  // Step 5: the app-store parts, then (A5 fix r5) the whole commit verified: slots, journal, generation, identity.
  try {
    await hooks.applyPost(post);
    await verifyCommitted({ ...j, phase: 'committed' }, true);
  } catch (e) {
    try {
      await hooks.revertPost();
      await writeJournalVerified(j);
    } catch {
      // The store parts could not be reverted durably: keep 'committed' (the next start rolls forward to identity B and
      // verifies it again; while it disagrees the identity stays inactive).
      throw new IdentityRestoreError('incomplete', String((e as Error)?.message ?? e));
    }
    return rollBack(e);
  }
  // Step 6.
  try {
    await finish(id);
  } catch (e) {
    throw new IdentityRestoreError('incomplete', String((e as Error)?.message ?? e));
  }
}

export type RestoreRecovery = 'none' | 'rolled_back' | 'completed';

/**
 * Finishes or rolls back an interrupted restore. 'none' when no restore was pending (or only its verified cleanup was
 * left). Throws (nothing changed beyond what a recovery step verified) when it cannot run now or when the evidence is not
 * consistent (A5 fix r5: protected recovery state); the identity then stays inactive and a later call tries again.
 * A5 fix r5: one recovery at a time (concurrent callers share it); while it runs no restore starts and no key is loaded.
 */
export async function recoverPendingIdentityRestore(): Promise<RestoreRecovery> {
  if (transactionRunning || restoreReserved) throw new Error('identity restore running');
  if (recovering) return recovering;
  recoveryRunning = true;
  knownClear = false;
  generation += 1;
  withdrawAuthority();
  // A5 r6 deepfix (A5-CACHE-1/2): no key loaded before this recovery stays usable or in memory while it runs. An
  // invalidator that throws does not stop the recovery from being refused safely (nothing written yet).
  try {
    invalidateIdentityCaches();
  } catch (e) {
    generation += 1;
    recoveryRunning = false;
    throw e;
  }
  const run = (async () => {
    try {
      return await recoverInternal();
    } finally {
      generation += 1;
      withdrawAuthority();
      recoveryRunning = false;
      recovering = null;
    }
  })();
  recovering = run;
  return run;
}

async function recoverInternal(): Promise<RestoreRecovery> {
  const raw = await AsyncStorage.getItem(IDENTITY_RESTORE_PENDING_NOTE);
  if (raw === null) {
    // A journal without its note (orphaned by the r4 defect): which slots were applied since is unknown. Never applied,
    // rolled back or removed automatically (protected recovery state: no identity is active).
    // A5 r6 deepfix (A5-D20-4): a missing note proves nothing on its own; the encrypted journal is read here too (a
    // read error or a malformed journal throws: nothing changed, a later call tries again). The start-up check is not
    // relied on to have found it (a locked start, a transient read error or a direct ensure() bypass it).
    if (orphanDetected) throw new Error('restore journal without its note (protected recovery state)');
    const leftover = await secureGetItem(IDENTITY_RESTORE_JOURNAL);
    if (leftover !== null) {
      orphanDetected = true;
      withdrawAuthority();
      knownClear = false;
      throw new Error('restore journal without its note (protected recovery state)');
    }
    return 'none';
  }
  const j = await readJournal();
  const note = parseNote(raw);
  if (j !== null && j.id !== note.id) throw new Error('restore note and journal disagree (protected recovery state)');
  const clearNote = async () => {
    await AsyncStorage.removeItem(IDENTITY_RESTORE_PENDING_NOTE);
    if ((await AsyncStorage.getItem(IDENTITY_RESTORE_PENDING_NOTE)) !== null) throw new Error('restore note not removed');
  };
  if (note.stage === 'done') {
    // The outcome was verified before the note said so: only the cleanup is left.
    if (j !== null) {
      await secureRemoveItem(IDENTITY_RESTORE_JOURNAL);
      if ((await secureGetItem(IDENTITY_RESTORE_JOURNAL)) !== null) throw new Error('restore journal not removed');
    }
    await clearNote();
    return 'none';
  }
  if (j === null) {
    // The note says the journal was written, but it is gone: never taken as "nothing was changed".
    if (note.stage === 'journal') throw new Error('restore journal missing (protected recovery state)');
    // Interrupted before the journal existed: nothing was changed.
    await clearNote();
    return 'none';
  }
  if (j.phase === 'prepared') {
    await rollbackSlots(j.slots);
    await verifySlots(j.slots, 'rolled_back', false);
    await finish(j.id);
    return 'rolled_back';
  }
  if (!postApplier) throw new Error('restore recovery not available yet');
  await applySlots(j.slots, null, false);
  await postApplier(j.post);
  await verifyCommitted(j, false);
  await finish(j.id);
  return 'completed';
}
