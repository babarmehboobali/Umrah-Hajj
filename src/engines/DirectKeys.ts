import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { sha256 } from '@noble/hashes/sha256';
import * as Crypto from 'expo-crypto';
import { deriveFriendBridgeKey } from '@/mesh/FriendBridge';
import { deriveDmKey, dmOpen, dmSeal, isPublicKey, publicKeyFromPrivate, type DmSealed } from '@/mesh/DirectCrypto';
import {
  DM_KEY_MARKER, DM_KEY_SLOT, FIRST_INSTALL_DM_KEY_PENDING, assessProfileIdentity, firstInstallDmKeyPending, profileIdentity,
  profileIdentityBindingProtected, profileIdentityCreatedFreshThisProcess, verifyEncryptedStoreReadable, verifySecureStorageForNewIdentity,
} from '@/engines/ProfileIdentity';
import {
  beginIdentityWrite, identityRestoreBarrierState, identityRestoreGeneration, identityRestoreKnownClear, identityRestorePending,
  identityRestoreRunning, registerIdentityRestoreInvalidator,
} from '@/engines/IdentityRestoreJournal';
import { keepUnderNewRecordName } from '@/engines/historicalRecordName';

/** v10.2: this phone's X25519 key pair for end-to-end private messages (private key never leaves the secure store). */
const SLOT = DM_KEY_SLOT;

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!);
  return btoa(s);
}
function fromB64(str: string): Uint8Array {
  const s = atob(str);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Review D-2: attempts to read the stored key before the store counts as unreadable (a transient keystore error). */
const DM_KEY_READ_ATTEMPTS = 3;

/**
 * P0-A / A4 (2026-12-07): non-secret evidence that this phone established an X25519 key (a truncated hash of the public
 * key, never the key). With it, an empty slot is a lost key (recovery required), never a first run.
 */
export { DM_KEY_MARKER };
export const DM_KEY_REPLACED_PREFIX = 'smartpath_dm_key_replaced_';
export const DM_KEY_RECOVERY_REQUIRED = 'DM_KEY_RECOVERY_REQUIRED';
export const DM_KEY_CHANGED_RECOVERY_REQUIRED = 'DM_KEY_CHANGED_RECOVERY_REQUIRED';
export type DmKeyRecovery = typeof DM_KEY_RECOVERY_REQUIRED | typeof DM_KEY_CHANGED_RECOVERY_REQUIRED | null;

export function dmKeyMarkerFor(publicKeyB64: string): string {
  const enc = new TextEncoder().encode(`smartpath-dm-key-v1:${publicKeyB64}`);
  return Array.from(sha256(enc).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

function readDmSlot(attempt = 1): Promise<string | null> {
  return SecureStore.getItemAsync(SLOT).catch((e: unknown) => {
    if (attempt >= DM_KEY_READ_ATTEMPTS) throw e;
    return readDmSlot(attempt + 1);
  });
}

/**
 * A4 fix r1 (review FAIL 1 / OBS-2): an empty slot with no DM marker is a first install only when that is proven. The
 * DM marker alone is not enough: phones upgraded from a pre-A4 build have none yet, and its write can fail. So a first
 * key is created only when this process created a fresh profile identity (proven first install), the first-install
 * note that fresh identity left is still present (a restart before the first key), or the profile identity check
 * finds no earlier identity at all (no seed, no identity marker, and the hydrated encrypted profile records none; A4 r3:
 * never while the encrypted store is locked). An established profile identity means the key was lost or the read was
 * empty: recovery required, nothing written. "Cannot tell right now" makes up nothing (a later ensure() tries again).
 */
async function dmFirstInstall(): Promise<'fresh' | 'established' | 'unavailable'> {
  const firstInstallNoted = async () => profileIdentityCreatedFreshThisProcess() || (await firstInstallDmKeyPending());
  if (!(await firstInstallNoted())) {
    let state: string;
    try {
      state = (await assessProfileIdentity()).state;
    } catch {
      return 'unavailable';
    }
    // A fresh identity created concurrently in this process (its note is written before its seed) is still a first install.
    if (state !== 'fresh' && !(await firstInstallNoted())) return 'established';
  }
  // A4 fix r2: the profile identity comes first, so a private-message key never exists without it (ProfileIdentity
  // counts a key or its marker next to an empty seed slot as a lost seed, never as a first install).
  try {
    await profileIdentity.ensure();
  } catch {
    return 'unavailable';
  }
  return 'fresh';
}

/** Writes the slot and reads it back: a key that was not stored is never used. */
async function writeDmSlotVerified(b64: string): Promise<void> {
  await SecureStore.setItemAsync(SLOT, b64, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
  if ((await SecureStore.getItemAsync(SLOT)) !== b64) throw new Error('dm key not persisted');
}

/** The stored DM key and its marker are both present and belong together. */
function dmSlotsAgree(stored: string | null, marker: string | null): boolean {
  if (stored === null || marker === null) return false;
  try {
    const priv = fromB64(stored);
    if (priv.length !== 32) return false;
    const ok = marker === dmKeyMarkerFor(publicKeyFromPrivate(priv));
    priv.fill(0);
    return ok;
  } catch {
    return false;
  }
}

class DirectKeyManager {
  private priv: Uint8Array | null = null;
  private durable = false;
  private pub: string | null = null;
  private cache = new Map<string, Uint8Array>();
  private bridgeKeys = new Map<string, string>();
  private loading: Promise<void> | null = null;
  /** A5 r6 deepfix (A5-CACHE-1): the restore generation the key was verified and loaded in. */
  private loadedGeneration = -1;

  /**
   * A5 r6 deepfix (A5-CACHE-1): the loaded key is usable only in the restore generation it was verified in, while no
   * restore is reserved, running or being recovered and the restore barrier is known clear. Every use (ensure's fast
   * path, the public key, the raw private key, derived and cached keys, seal/open, the friend bridge) checks it.
   */
  private usable(): boolean {
    // A5 r6 owner decision 2026-12-08 (C2): and never while the stored signing seed is in the protected binding state
    // (the hydrated profile record names another signing identity): nothing seals, opens or is published meanwhile.
    return this.priv !== null && this.loadedGeneration === identityRestoreGeneration() && !identityRestoreRunning()
      && identityRestoreKnownClear() && !profileIdentityBindingProtected();
  }

  /** A4: why no key is loaded although the store was readable (null when none of the recovery states applies). */
  private recovery: DmKeyRecovery = null;

  /**
   * Review D-2 (2026-12-07): never a silent replacement key. A secure-store read error used to give a session-only
   * random key (another X25519 identity for the whole session, never retried). Now the read is retried; if the store
   * cannot be read, holds a malformed value, or a new key cannot be saved, no key is made up (publicKey() stays null,
   * private messages are not sealed) and a later ensure() tries again. ensure() never rejects (the radio still starts).
   * P0-A / A4: an empty slot on a phone that recorded a key (DM_KEY_MARKER) is a lost key: nothing is generated
   * (recoveryState() = DM_KEY_RECOVERY_REQUIRED) until the user confirms a new one (confirmNewDirectKey). A stored key
   * that is not the recorded one is not used (DM_KEY_CHANGED_RECOVERY_REQUIRED). A new key is used only after it reads
   * back.
   */
  async ensure(): Promise<void> {
    if (this.usable()) return;
    // A5 r6 deepfix (A5-CACHE-1): a key loaded before the restore generation moved is zeroed and read again.
    if (this.priv) this.reset();
    if (!this.loading) {
      const attempt = (async () => {
        // A5: an interrupted identity restore is finished or rolled back by profileIdentity.ensure() (below, before this
        // key is ever loaded); a key read before a restore changed the slots (generation bumped) is never loaded.
        if (identityRestoreRunning()) return;
        let generationAtRead = identityRestoreGeneration();
        let stored: string | null;
        let marker: string | null;
        try {
          [stored, marker] = await Promise.all([readDmSlot(), AsyncStorage.getItem(DM_KEY_MARKER)]);
        } catch {
          return; // transient keystore / storage error: nothing made up, a later ensure() tries again
        }
        // A5: a marker without its key (or with another key) may be a restore interrupted half-way: when one is pending
        // it is finished or rolled back first (profileIdentity.ensure()) and the slots are read again, so the state is
        // not taken for a lost or changed key. Every other case is settled by profileIdentity.ensure() below, before
        // the key is ever loaded, and the generation check keeps a key read before that from being loaded; a first
        // install checks right before its first write.
        // A5 fix r1 (review r1 Hajj FAIL 3 / Q5): a key with no marker (a pre-A4 key, or a restore interrupted after
        // writing the backup's key and before its marker) is settled below: profileIdentity.ensure() finishes or rolls
        // back a pending restore first, and the marker is written only for the key the slot holds after that.
        if (marker !== null && !identityRestoreKnownClear() && !dmSlotsAgree(stored, marker) && (await identityRestorePending())) {
          try {
            await profileIdentity.ensure();
          } catch {
            return;
          }
          if (await identityRestorePending()) return;
          generationAtRead = identityRestoreGeneration();
          try {
            [stored, marker] = await Promise.all([readDmSlot(), AsyncStorage.getItem(DM_KEY_MARKER)]);
          } catch {
            return;
          }
        }
        let priv: Uint8Array;
        let pub: string;
        let created = false;
        try {
          if (stored === null) {
            if (marker !== null) {
              this.recovery = DM_KEY_RECOVERY_REQUIRED;
              return;
            }
            const first = await dmFirstInstall();
            if (first === 'unavailable') return;
            if (first === 'established') {
              this.recovery = DM_KEY_RECOVERY_REQUIRED;
              return;
            }
            // Read once more right before the first write: an established key is never overwritten by a stale read.
            const again = await readDmSlot();
            if (again !== null) {
              stored = again;
            } else {
              // A5: never a first key while an interrupted identity restore is pending (its journal owns this slot):
              // profileIdentity.ensure() finishes or rolls it back, and a later ensure() reads the result.
              if (!identityRestoreKnownClear() && (await identityRestorePending())) {
                await profileIdentity.ensure().catch(() => undefined);
                return;
              }
              // A4 r3 (owner decision 2026-12-07): no first private-message key while the encrypted store or the
              // Keystore is unavailable (a later ensure() tries again).
              await verifySecureStorageForNewIdentity();
              // A5 fix r4 (defect 2): the first key is written under the identity write lease of the generation the
              // slot was read in: never after a restore that was reserved, ran or rolled back since (it owns the slot).
              const release = beginIdentityWrite(generationAtRead);
              if (!release) return;
              try {
                if ((await readDmSlot()) !== null) return; // written meanwhile: never overwritten
                const fresh = toB64(Crypto.getRandomBytes(32));
                await writeDmSlotVerified(fresh);
                stored = fresh;
                created = true;
              } finally {
                release();
              }
            }
          }
          priv = fromB64(stored);
          if (priv.length !== 32) return; // malformed: never overwritten, never replaced
          pub = publicKeyFromPrivate(priv);
        } catch {
          return;
        }
        if (marker !== null && marker !== dmKeyMarkerFor(pub)) {
          priv.fill(0);
          this.recovery = DM_KEY_CHANGED_RECOVERY_REQUIRED;
          return;
        }
        // A4 r5 (owner authorization 2026-12-07, correction 3; review r4 Hajj Q3 / RoamMesh A2): a private-message key is
        // never loaded, published or marked before the profile identity is validated (ensure() verifies its continuity
        // and secure persistence). A profile identity that is locked, unverified, lost or changed keeps this key unloaded
        // and unmarked; a later ensure() tries again. Nothing is written here.
        try {
          await profileIdentity.ensure();
        } catch {
          priv.fill(0);
          return;
        }
        if (created || marker === null) {
          // A4 r3: a key created on a first install (in this process, or before a restart: the first-install note is
          // still there) is activated only once its marker reads back; until then it is not loaded, used or published,
          // and the next ensure() resumes.
          // A4 r5 (corrections 3 and 5): the same holds for a pre-A4 key with no marker (before r5 it was loaded and its
          // marker adopted even while the encrypted store was locked). At the point of activation the encrypted store is
          // checked again (it may have locked after the earlier checks), then the marker is written and read back; any
          // failure leaves the key unloaded, unpublished and unmarked (the stored key is never touched).
          try {
            await verifyEncryptedStoreReadable();
          } catch {
            priv.fill(0);
            return;
          }
          // A5 fix r1 (review r1 Hajj FAIL 3 / Q5d): the profile identity check above may have rolled back or finished an
          // interrupted restore (generation bumped), which changes this slot. A marker is written only for the key the
          // slot holds right now, read after any restore; otherwise nothing is written and the next ensure() reads again.
          if (identityRestoreRunning() || identityRestoreGeneration() !== generationAtRead) {
            priv.fill(0);
            return;
          }
          let current: string | null;
          try {
            current = await readDmSlot();
          } catch {
            priv.fill(0);
            return;
          }
          if (current !== stored || identityRestoreRunning() || identityRestoreGeneration() !== generationAtRead) {
            priv.fill(0);
            return;
          }
          const want = dmKeyMarkerFor(pub);
          // A5 fix r4 (defect 2): the marker is written under the identity write lease of this generation.
          const release = beginIdentityWrite(generationAtRead);
          if (!release) {
            priv.fill(0);
            return;
          }
          const markerOk = await AsyncStorage.setItem(DM_KEY_MARKER, want)
            .then(() => AsyncStorage.getItem(DM_KEY_MARKER))
            .then((v) => v === want, () => false)
            .finally(release);
          if (!markerOk) {
            priv.fill(0);
            return;
          }
          // The key is active now: the first-install note no longer applies.
          await Promise.resolve().then(() => AsyncStorage.removeItem(FIRST_INSTALL_DM_KEY_PENDING)).catch(() => undefined);
        }
        // A5: a restore that started meanwhile wins; this key is not loaded (the next ensure() loads the result).
        if (identityRestoreRunning() || identityRestoreGeneration() !== generationAtRead) {
          priv.fill(0);
          return;
        }
        this.recovery = null;
        this.priv = priv;
        this.pub = pub;
        this.durable = true;
        this.loadedGeneration = generationAtRead;
      })();
      this.loading = attempt;
      void attempt.then(() => {
        if (!this.priv && this.loading === attempt) this.loading = null;
      });
    }
    await this.loading;
  }

  /** A4: DM_KEY_RECOVERY_REQUIRED / DM_KEY_CHANGED_RECOVERY_REQUIRED after the last ensure(), else null. */
  recoveryState(): DmKeyRecovery {
    return this.priv ? null : this.recovery;
  }

  /** After the user confirmed a new key: forget everything cached so the next ensure() loads it. */
  reset(): void {
    // A5 r6 deepfix (A5-CACHE-1): the private bytes and every derived key are zeroed, not only dropped (a caller that
    // kept the array from identityPrivate() never holds a usable key afterwards).
    this.priv?.fill(0);
    for (const k of this.cache.values()) k.fill(0);
    this.priv = null;
    this.pub = null;
    this.durable = false;
    this.loading = null;
    this.recovery = null;
    this.loadedGeneration = -1;
    this.cache.clear();
    this.bridgeKeys.clear();
  }

  /**
   * A5 r6 deepfix (A5-CACHE-1): run synchronously when a restore reserves the identity, starts its transaction or a
   * recovery starts. A loaded key is zeroed and dropped; a load in progress is left to its own generation checks.
   */
  dropForRestore(): void {
    if (this.priv !== null || this.cache.size > 0 || this.bridgeKeys.size > 0) this.reset();
  }

  hasDurableIdentity(): boolean {
    return this.durable && this.usable();
  }

  publicKey(): string | null {
    return this.usable() ? this.pub : null;
  }

  /**
   * 1.3.0: identity private key for the fdm3 X3DH handshake (in-process only; never logged, exported or sent).
   * A5 r6 deepfix: null unless usable(); the array is zeroed when a restore takes the identity (never keep it).
   */
  identityPrivate(): Uint8Array | null {
    return this.usablePriv();
  }

  /**
   * A5 r6 correction (exact-commit tsc TS2345 at c8eee29): the private key, narrowed to a local reference, only while
   * usable() holds (restore generation, barrier, binding). Derivation uses this reference, never a non-null assertion
   * on the field, so the type system and the runtime guard agree.
   */
  private usablePriv(): Uint8Array | null {
    const priv = this.priv;
    return priv !== null && this.usable() ? priv : null;
  }

  private key(myId: number, theirId: number, theirPk: string | undefined): Uint8Array | null {
    const priv = this.usablePriv();
    if (!priv || !isPublicKey(theirPk)) return null;
    const k = `${myId}:${theirId}:${theirPk}`;
    let key = this.cache.get(k);
    if (!key) {
      try {
        key = deriveDmKey(priv, theirPk, myId, theirId);
      } catch {
        return null;
      }
      this.cache.set(k, key);
    }
    return key;
  }

  /** 1.4.0 / 11.9.0: private rendezvous key shared with one friend (internet bridge route). null until the key is loaded. */
  friendBridgeKey(theirPk: string | undefined): string | null {
    const priv = this.usablePriv();
    if (!priv || !isPublicKey(theirPk)) return null;
    const k = `fb:${theirPk}`;
    let v = this.bridgeKeys.get(k);
    if (!v) {
      v = deriveFriendBridgeKey(priv, theirPk) ?? undefined;
      if (v) this.bridgeKeys.set(k, v);
    }
    return v ?? null;
  }

  seal(plaintext: string, myId: number, theirId: number, theirPk: string | undefined): DmSealed | null {
    const key = this.key(myId, theirId, theirPk);
    return key ? dmSeal(plaintext, key, Crypto.getRandomBytes(12)) : null;
  }

  open(sealed: DmSealed, myId: number, theirId: number, theirPk: string | undefined): string | null {
    const key = this.key(myId, theirId, theirPk);
    return key ? dmOpen(sealed, key) : null;
  }
}

export const directKeys = new DirectKeyManager();
// A5 r6 deepfix (A5-CACHE-1): a restore reservation, transaction or recovery synchronously zeroes and drops the key.
registerIdentityRestoreInvalidator(() => directKeys.dropForRestore());

/** 11.6.0 backup: raw X25519 private key (base64) straight from the secure store, or null. Never logged. */
export async function exportDirectPrivateKeyB64(): Promise<string | null> {
  // A5: never while an identity restore is in progress or must be recovered.
  // A5 r6 decision round (A4 r5 L2 kept): a note, a running restore or an orphan refuses first; a journal that cannot be
  // read now (encrypted store locked) still lets the A4 checks below report their codes, but no key is returned before
  // the barrier is proven clear.
  const barrier = identityRestoreKnownClear() ? 'clear' : await identityRestoreBarrierState();
  if (barrier === 'pending') throw new Error('DM_KEY_UNAVAILABLE: identity restore pending');
  const proveClear = async (): Promise<void> => {
    if (barrier !== 'clear' && (await identityRestorePending())) throw new Error('DM_KEY_UNAVAILABLE: identity restore pending');
  };
  // A4: a slot that cannot be read is an error, never a silent "no key" (a backup would omit the key).
  const stored = await SecureStore.getItemAsync(SLOT);
  if (stored === null) return null;
  // A4 r5 (correction 3): only this phone's verified key leaves the phone. A key with no marker yet (not validated:
  // ensure() marks it once the profile identity and the encrypted store were verified) or with another key's marker is
  // an error, never a silent "no key".
  const marker = await AsyncStorage.getItem(DM_KEY_MARKER);
  let pub: string;
  try {
    const priv = fromB64(stored);
    if (priv.length !== 32) {
      await proveClear();
      return stored; // malformed: exported as stored (never repaired or replaced here)
    }
    pub = publicKeyFromPrivate(priv);
    priv.fill(0);
  } catch (e) {
    if (String((e as Error)?.message ?? e).startsWith('DM_KEY_UNAVAILABLE')) throw e;
    await proveClear();
    return stored;
  }
  if (marker === null) throw new Error('DM_KEY_UNVERIFIED');
  if (marker !== dmKeyMarkerFor(pub)) throw new Error(DM_KEY_CHANGED_RECOVERY_REQUIRED);
  await proveClear();
  return stored;
}
/** 11.6.0 restore: replaces the stored X25519 key. The app must restart afterwards (the old key may be cached). */
export async function importDirectPrivateKeyB64(b64: string): Promise<boolean> {
  // A5 fix r4: an unjournaled legacy writer (no production caller) never runs during or across a restore.
  const gen = identityRestoreGeneration();
  if (!identityRestoreKnownClear() && (await identityRestorePending())) return false;
  const release = beginIdentityWrite(gen);
  if (!release) return false;
  try {
    const priv = fromB64(b64);
    if (priv.length !== 32) return false;
    const marker = dmKeyMarkerFor(publicKeyFromPrivate(priv));
    const previous = await AsyncStorage.getItem(DM_KEY_MARKER);
    // A4: only a key that reads back is restored; the marker follows it (the replaced one is kept).
    await writeDmSlotVerified(b64);
    // A5 r6 deepfix (architectural risk 6): a collision-resistant name, never written over an existing record.
    if (previous !== null && previous !== marker) {
      await keepUnderNewRecordName(DM_KEY_REPLACED_PREFIX, previous, (n) => AsyncStorage.getItem(n), (n, v) => AsyncStorage.setItem(n, v));
    }
    await AsyncStorage.setItem(DM_KEY_MARKER, marker);
    return (await AsyncStorage.getItem(DM_KEY_MARKER)) === marker;
  } catch {
    return false;
  } finally {
    release();
  }
}

/**
 * P0-A / A4: the user confirmed, on the identity recovery screen, a new private-message key. Allowed only in a recovery
 * state. RECOVERY_REQUIRED: a new key is created and used only after it reads back. CHANGED: the key stored on this
 * phone is accepted (never overwritten). The old marker is kept under DM_KEY_REPLACED_PREFIX.
 * A4 r4 (owner decision 2026-12-07; review r3 P7): nothing is written, generated or accepted unless the encrypted store
 * and the Keystore work right now (as for a first key); the key is loaded only after the key and its marker read back.
 */
export async function confirmNewDirectKey(confirmed: boolean): Promise<string> {
  if (confirmed !== true) throw new Error('DM_KEY_CONFIRMATION_REQUIRED');
  directKeys.reset();
  await directKeys.ensure();
  const state = directKeys.recoveryState();
  if (state === null) throw new Error('DM_KEY_NEW_NOT_ALLOWED');
  // A5 fix r4 (defect 2): the recovery state above and every write below belong to one restore generation.
  const gen = identityRestoreGeneration();
  if (identityRestoreRunning() || (!identityRestoreKnownClear() && (await identityRestorePending()))) {
    throw new Error('DM_KEY_UNAVAILABLE: identity restore pending');
  }
  await verifySecureStorageForNewIdentity();
  const release = beginIdentityWrite(gen);
  if (!release) throw new Error('DM_KEY_UNAVAILABLE: identity restore pending');
  try {
    await confirmNewDirectKeyWrites(state);
  } finally {
    release();
  }
  directKeys.reset();
  await directKeys.ensure();
  const pub = directKeys.publicKey();
  if (!pub) throw new Error('DM_KEY_NOT_LOADED');
  return pub;
}

async function confirmNewDirectKeyWrites(state: DmKeyRecovery): Promise<void> {
  const previous = await AsyncStorage.getItem(DM_KEY_MARKER);
  if (previous !== null) {
    // A5 r6 deepfix (architectural risk 6): a collision-resistant name, never written over an existing record.
    try {
      await keepUnderNewRecordName(DM_KEY_REPLACED_PREFIX, previous, (n) => AsyncStorage.getItem(n), (n, v) => AsyncStorage.setItem(n, v));
    } catch {
      throw new Error('DM_KEY_OLD_MARKER_NOT_KEPT');
    }
  }
  let stored = await readDmSlot();
  if (state === DM_KEY_RECOVERY_REQUIRED) {
    if (stored !== null) throw new Error('DM_KEY_NEW_NOT_ALLOWED');
    // A4 r5 (correction 5): the encrypted store is checked again at the point of persistence.
    await verifyEncryptedStoreReadable();
    stored = toB64(Crypto.getRandomBytes(32));
    await writeDmSlotVerified(stored);
  } else if (stored === null) {
    throw new Error('DM_KEY_NEW_NOT_ALLOWED');
  }
  const priv = fromB64(stored);
  const marker = dmKeyMarkerFor(publicKeyFromPrivate(priv));
  priv.fill(0);
  // A4 r5 (correction 5; review r4 RoamMesh B3): and once more at the point of activation (the marker). A store that
  // locked after the key was written leaves the old marker in place: the new key is not loaded or published, and the
  // next check shows it as a changed key that the user can accept after unlocking (it is never overwritten).
  await verifyEncryptedStoreReadable();
  await AsyncStorage.setItem(DM_KEY_MARKER, marker);
  if ((await AsyncStorage.getItem(DM_KEY_MARKER)) !== marker) throw new Error('DM_KEY_MARKER_NOT_PERSISTED');
}
