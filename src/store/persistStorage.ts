import type { StateStorage } from 'zustand/middleware';
import { secureGetItem, secureRemoveItem, secureSetItem } from './secureKv';

/**
 * v9: persisted on-device (v8 used MMKV v3 via a try/require that silently fell back to RAM when the native module was
 * missing, which lost every setting on restart).
 * 1.3.0 / 11.8.0: every persisted store now lives in the SQLCipher-encrypted database (key in Android Keystore-backed
 * secure storage). Old plain AsyncStorage values are migrated on first read (see secureKv.ts).
 *
 * Text reliability gate, owner correction M2 (2026-12-07):
 *  - A read error is passed on to the store. It used to become `null`, so a store whose encrypted read failed once at
 *    start-up was hydrated EMPTY, and its next write replaced the stored record with that empty state (friends, queued
 *    texts and owed receipts were lost for good). A name whose read failed is write-protected until a read of it
 *    succeeds again, so a store that could not load its record never overwrites it.
 *  - The stores whose contents back a delivery confirmation (the private friend chat with its outbox and owed
 *    receipts, and the group messages) are encrypted-only: they are never read from or written to the plaintext
 *    compatibility fallback (owner decision D1). Without working encrypted storage they stay in memory only, and their
 *    durable read-back fails, so no receipt or ACK is issued.
 */
const ENCRYPTED_ONLY: ReadonlySet<string> = new Set([
  'hajj-friend-chat-v1', // Hajj friend chat (useFriendChatStore)
  'roammesh-friend-chat-v1', // RoamMesh friend chat (useFriendChatStore)
  'umrah-mesh-store-v8', // group messages (useMeshStore), both apps
]);
const readFailed = new Set<string>();
/** Names whose last read succeeded in this process (P0-A / A1 write latch). */
const readOk = new Set<string>();

/** True when the store with this name never uses the plaintext fallback. */
export function isEncryptedOnlyStore(name: string): boolean {
  return ENCRYPTED_ONLY.has(name);
}

/**
 * False until a read of this name has succeeded in this process, and again while the last read failed: a store that
 * has not loaded its record (hydration in flight or failed) must not replace it. A successful empty read (no record
 * yet) opens the latch. P0-A / A1, 2026-12-07.
 */
export function persistWriteAllowed(name: string): boolean {
  return readOk.has(name) && !readFailed.has(name);
}

/** A zustand persist store, as far as the secure boot gate needs it. */
export interface RegisteredPersistedStore {
  persist: { rehydrate(): Promise<void> | void; hasHydrated(): boolean; getOptions(): { name?: string } };
}
const registered = new Map<string, RegisteredPersistedStore>();

/**
 * P0-A / A3 follow-up (review D-1, 2026-12-07): every store that persists through persistStateStorage registers here,
 * so the secure boot gate can load again each store whose record could not be read (e.g. the protected store was locked
 * at start-up and the user tapped Retry). Without this, such a store stayed empty and write-latched for the session
 * while the app ran.
 */
export function registerPersistedStore(store: RegisteredPersistedStore): void {
  const name = store.persist.getOptions().name;
  if (name) registered.set(name, store);
}

/** Registered stores whose record has not been read successfully in this process (failed or still in flight). */
export function unloadedPersistedStores(): RegisteredPersistedStore[] {
  const out: RegisteredPersistedStore[] = [];
  for (const [name, store] of registered) if (!persistWriteAllowed(name) || !store.persist.hasHydrated()) out.push(store);
  return out;
}

/**
 * Names of registered stores whose record could not be read in this process (a storage failure, not a parse or
 * migration problem). The secure boot gate stays blocked while any remains.
 */
export function unreadPersistedStoreNames(): string[] {
  return [...registered.keys()].filter((name) => !persistWriteAllowed(name));
}

const options = (name: string) => (ENCRYPTED_ONLY.has(name) ? { encryptedOnly: true } : undefined);

export const persistStateStorage: StateStorage = {
  getItem: async (name) => {
    try {
      const value = await secureGetItem(name, options(name));
      readFailed.delete(name);
      readOk.add(name);
      return value;
    } catch (e) {
      readFailed.add(name);
      readOk.delete(name);
      throw e;
    }
  },
  setItem: async (name, value) => {
    if (!persistWriteAllowed(name)) return false;
    try {
      await secureSetItem(name, value, options(name));
      return true;
    } catch {
      // Storage full / unavailable. Callers that care can retry the in-memory snapshot.
      return false;
    }
  },
  /** Resolves true only when the record was removed; never claims success on failure or before a read succeeded. */
  removeItem: async (name) => {
    if (!persistWriteAllowed(name)) return false;
    try {
      await secureRemoveItem(name);
      return true;
    } catch {
      return false;
    }
  },
};

/**
 * Stage 1 (group confirmation, 2026-12-07): true only when `pick` finds a value in the store's current state and the
 * encrypted snapshot read back from storage holds the same value (compared as JSON). A durable group operation (edit,
 * delete, reaction, voice caption, roll-call, location anchor, Hajj sync, rich control) is ACKed only once this holds
 * for its effect, as a group text waits for hasDurableMeshMessage. Writes are serialized per key, so a read issued after
 * the store update sees that update's write. Any read or parse failure is "not durable".
 */
export async function isPersistedValueCurrent<S>(
  store: { getState(): S; persist: { getOptions(): { name?: string } } },
  pick: (state: S) => unknown,
): Promise<boolean> {
  const name = store.persist.getOptions().name;
  if (!name) return false;
  try {
    const raw = await persistStateStorage.getItem(name);
    const saved: unknown = typeof raw === 'string' ? JSON.parse(raw)?.state : null;
    if (!saved || typeof saved !== 'object') return false;
    // Read the in-memory value after the read-back: a newer update is then either on disk too or the check fails and
    // the caller rewrites the snapshot.
    const want = pick(store.getState());
    if (want === undefined) return false;
    return JSON.stringify(pick(saved as S) ?? null) === JSON.stringify(want);
  } catch {
    return false;
  }
}
