/**
 * 1.3.0 / 11.8.0 — encrypted on-device storage for ALL persisted app state (chats, friends, outbox, vault, linked
 * contacts, ratchet sessions…). Goal: someone who copies the app's files or decompiles the APK cannot read messages.
 *
 *  - Database: SQLCipher (expo-sqlite built with `useSQLCipher`), AES-256 page encryption.
 *  - Key: 32 random bytes generated on the phone, kept in expo-secure-store (encrypted with an Android Keystore key
 *    that never leaves the secure hardware). Nothing secret is in the APK, so decompiling it reveals nothing.
 *  - Migration hook (first 1.3.0 / 11.8.0 start): a value still in the old plain AsyncStorage is copied into the
 *    encrypted DB, read back and compared, and only then removed from AsyncStorage. Nothing is lost if the copy fails.
 *  - Fail closed (P0-A / A2, owner decisions D1+D3, 2026-12-07): when the encrypted DB cannot be opened, storage is
 *    LOCKED. Nothing is read from or written to plain AsyncStorage, no replacement key or database is created
 *    automatically, and the existing files and Keystore slots are left untouched. SecureBootstrapGate keeps chat
 *    closed and explains why; offline SOS stays available in a degraded mode that stores nothing.
 *  - Recovery (owner decision D2): only when the user explicitly chooses "Start a new protected store" does
 *    startNewProtectedStore() open a NEW database under a new name. The old file is never opened, changed or
 *    deleted, and an old key value is kept in its own slot. retrySecureStorage() retries with the same key and name.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import { bytesToHex } from '@/crypto/bytes';

export const SECURE_DB_KEY_SLOT = 'smartpath_secure_db_key_v1';
export const SECURE_DB_NAME_SLOT = 'smartpath_secure_db_name_v1';
export const SECURE_DB_DEFAULT_NAME = 'smartpath-secure-v1.db';

export interface SqlDb {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, ...params: (string | number | null)[]): Promise<unknown>;
  getFirstAsync<T>(sql: string, ...params: (string | number | null)[]): Promise<T | null>;
}
export type OpenDb = (name: string) => Promise<SqlDb>;

export const SECURE_DB_KEY_PREV_SLOT = 'smartpath_secure_db_key_prev_v1';
/** 1.4.0 / 11.9.0 (audit): a temporary Keystore / SQLite hiccup at start-up is retried before anything is replaced. */
export const INIT_ATTEMPTS = 3;
export const INIT_RETRY_MS = typeof process !== 'undefined' && process.env?.JEST_WORKER_ID ? 0 : 400;

export type SecureStorageMode = 'pending' | 'encrypted' | 'locked';
let mode: SecureStorageMode = 'pending';
let lastError = '';
/** True after the user explicitly started a new protected store (D2); the old file is kept, never deleted. */
let recovered = false;
let dbPromise: Promise<SqlDb> | null = null;
let opener: OpenDb | null = null;
/** Tests inject the "does an older encrypted database file exist?" check; the app reads the SQLite directory. */
let presence: (() => Promise<boolean>) | null = null;
const chains = new Map<string, Promise<void>>();

/** Non-secret marker in AsyncStorage: written once, after the first verified encrypted open on this phone. */
export const SECURE_DB_ESTABLISHED_MARKER = 'smartpath_sqlcipher_established_v1';
/**
 * A4 fix r2: non-secret note written when this build creates the protected store on a proven first install (before its
 * key). Never removed. An established store WITHOUT it was created by a pre-A4 build, so this phone was used before:
 * an empty identity seed slot there is never a first install (ProfileIdentity, via the app store's evidence).
 */
export const SECURE_DB_FIRST_INSTALL_NOTE = 'smartpath_sqlcipher_first_install_v1';
/** Prefixes of the slots that keep an old key value and old database name after a D2 new store (never overwritten). */
export const SECURE_DB_KEY_KEPT_PREFIX = 'smartpath_secure_db_key_kept_';
export const SECURE_DB_NAME_KEPT_PREFIX = 'smartpath_secure_db_name_kept_';
export const SECURE_STORAGE_UNAVAILABLE = 'SECURE_STORAGE_UNAVAILABLE';
export const SECURE_DB_KEY_CORRUPT = 'SECURE_DB_KEY_CORRUPT';
export const SECURE_DB_KEY_MISSING_RECOVERY_REQUIRED = 'SECURE_DB_KEY_MISSING_RECOVERY_REQUIRED';
export const SECURE_DB_WRONG_KEY_RECOVERY_REQUIRED = 'SECURE_DB_WRONG_KEY_RECOVERY_REQUIRED';
const RECOVERY_CODES = [SECURE_DB_KEY_CORRUPT, SECURE_DB_KEY_MISSING_RECOVERY_REQUIRED, SECURE_DB_WRONG_KEY_RECOVERY_REQUIRED];

export interface SecureStorageStatus {
  mode: SecureStorageMode;
  error: string;
  recovered: boolean;
  /** True when retrying cannot help (wrong, corrupt or missing key): the D2 "new protected store" choice applies. */
  recoveryRequired: boolean;
}

export function secureStorageStatus(): SecureStorageStatus {
  return { mode, error: lastError, recovered, recoveryRequired: mode === 'locked' && RECOVERY_CODES.some((c) => lastError.includes(c)) };
}

/** Explicit retry (e.g. after the phone was unlocked). Never changes keys or database names. */
export function retrySecureStorage(): void {
  dbPromise = null;
  mode = 'pending';
  lastError = '';
}

/** Tests inject an opener (and optionally the old-database presence check); the app uses expo-sqlite. */
export function __setSecureDbOpener(o: OpenDb | null, presenceCheck: (() => Promise<boolean>) | null = null): void {
  opener = o;
  presence = presenceCheck;
  dbPromise = null;
  mode = 'pending';
  lastError = '';
  recovered = false;
  chains.clear();
}

async function defaultOpener(name: string): Promise<SqlDb> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  let SQLite: { openDatabaseAsync: (n: string) => Promise<SqlDb> };
  try {
    SQLite = require('expo-sqlite') as { openDatabaseAsync: (n: string) => Promise<SqlDb> };
  } catch {
    // The module is not in this build: permanent, never retried.
    throw new Error('sqlcipher missing: expo-sqlite unavailable');
  }
  if (!SQLite || typeof SQLite.openDatabaseAsync !== 'function') throw new Error('sqlcipher missing: expo-sqlite unavailable');
  return SQLite.openDatabaseAsync(name);
}

/**
 * Does an encrypted database from an earlier start exist? Checked before a NEW key is ever created, so a phone whose
 * Keystore key vanished is sent to recovery instead of silently starting an empty store. A check that cannot run is an
 * error, never "no file".
 */
async function oldDatabasePresent(): Promise<boolean> {
  if (presence) return presence();
  if (opener) return false; // unit-test opener without an injected presence check
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const SQLite = require('expo-sqlite') as { defaultDatabaseDirectory?: unknown };
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const FS = require('expo-file-system/legacy') as {
    getInfoAsync?(uri: string): Promise<{ exists: boolean }>;
    readDirectoryAsync?(uri: string): Promise<string[]>;
  };
  const raw = SQLite?.defaultDatabaseDirectory;
  if (typeof raw !== 'string' || raw.length === 0 || typeof FS?.getInfoAsync !== 'function') {
    throw new Error('SECURE_DB_PRESENCE_CHECK_UNAVAILABLE');
  }
  const directory = (raw.startsWith('file://') ? raw : `file://${raw}`).replace(/\\/g, '/');
  const info = await FS.getInfoAsync(`${directory}${directory.endsWith('/') ? '' : '/'}${SECURE_DB_DEFAULT_NAME}`);
  if (typeof info?.exists !== 'boolean') throw new Error('SECURE_DB_PRESENCE_UNVERIFIED');
  if (info.exists) return true;
  const folder = await FS.getInfoAsync(directory);
  if (typeof folder?.exists !== 'boolean') throw new Error('SECURE_DB_DIRECTORY_UNVERIFIED');
  if (!folder.exists) return false;
  if (typeof FS.readDirectoryAsync !== 'function') throw new Error('SECURE_DB_LIST_UNAVAILABLE');
  const names = await FS.readDirectoryAsync(directory);
  return names.some((f) => /^smartpath-secure(?:-[a-zA-Z0-9_-]+)?\.db$/.test(f));
}

const SLOT_OPTS = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

/**
 * A4 fix r2: true when the protected store was established by a build before the first-install note (an upgraded phone
 * that was used before). A check that cannot run is an error (the caller reports "cannot tell"), never false.
 */
export async function secureStoreEstablishedBeforeFirstInstallNote(): Promise<boolean> {
  if ((await AsyncStorage.getItem(SECURE_DB_ESTABLISHED_MARKER)) === null) return false;
  return (await AsyncStorage.getItem(SECURE_DB_FIRST_INSTALL_NOTE)) === null;
}

/**
 * P0-A / A4: true only on a proven first install of the protected store: no "established" marker, no stored database
 * name (a D2 new store always writes one) and no older encrypted database file. A check that cannot run is an error,
 * never "fresh". A4 r3 (owner decision 2026-12-07): it no longer lets an identity be created while the store is locked;
 * no identity is created until the encrypted store and the Keystore both work.
 */
export async function secureStoreNeverEstablished(): Promise<boolean> {
  if ((await AsyncStorage.getItem(SECURE_DB_ESTABLISHED_MARKER)) !== null) return false;
  if ((await SecureStore.getItemAsync(SECURE_DB_NAME_SLOT)) !== null) return false;
  return !(await oldDatabasePresent());
}


/** Write a SecureStore slot and read it back: never rely on a value that was not stored. */
async function setSlotVerified(slot: string, value: string): Promise<void> {
  await SecureStore.setItemAsync(slot, value, SLOT_OPTS);
  if ((await SecureStore.getItemAsync(slot)) !== value) throw new Error('key not persisted');
}

async function keyHex(): Promise<string> {
  const k = await SecureStore.getItemAsync(SECURE_DB_KEY_SLOT);
  // A malformed key is not a new installation: the old database may still be recoverable. Never replace it here.
  if (k !== null && !/^[0-9a-f]{64}$/.test(k)) throw new Error(SECURE_DB_KEY_CORRUPT);
  if (k !== null) return k;
  // No key. A marker, a stored database name or an existing database file proves an earlier encrypted store.
  const marker = await AsyncStorage.getItem(SECURE_DB_ESTABLISHED_MARKER);
  const priorName = await SecureStore.getItemAsync(SECURE_DB_NAME_SLOT);
  if (marker !== null || priorName !== null || (await oldDatabasePresent())) {
    throw new Error(SECURE_DB_KEY_MISSING_RECOVERY_REQUIRED);
  }
  const fresh = bytesToHex(Crypto.getRandomBytes(32));
  // A4 fix r2: a failed note only makes a later identity check stricter (recovery screen), never looser.
  await Promise.resolve().then(() => AsyncStorage.setItem(SECURE_DB_FIRST_INSTALL_NOTE, '1')).catch(() => undefined);
  await setSlotVerified(SECURE_DB_KEY_SLOT, fresh);
  return fresh;
}

async function openKeyed(open: OpenDb, name: string, hex: string): Promise<SqlDb> {
  const db = await open(name);
  // Raw 256-bit key (no passphrase KDF needed: the key is already random).
  await db.execAsync(`PRAGMA key = "x'${hex}'";`);
  // Fails with "file is not a database" when the key is wrong.
  await db.getFirstAsync('SELECT count(*) AS n FROM sqlite_master;');
  const cipher = await db.getFirstAsync<{ cipher_version?: string }>('PRAGMA cipher_version;');
  if (!cipher || !cipher.cipher_version) throw new Error('sqlcipher missing');
  await db.execAsync('PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY NOT NULL, v TEXT NOT NULL);');
  return db;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function init(): Promise<SqlDb> {
  for (let attempt = 1; attempt <= INIT_ATTEMPTS; attempt++) {
    const opened = await initOnce();
    if (opened) return opened;
    // A missing SQLCipher build or a wrong/corrupt/missing key will not fix itself; a locked file or a busy Keystore
    // often does.
    const permanent = lastError.includes('sqlcipher missing') || RECOVERY_CODES.some((c) => lastError.includes(c));
    if (permanent || attempt === INIT_ATTEMPTS) break;
    if (INIT_RETRY_MS > 0) await sleep(INIT_RETRY_MS * attempt);
  }
  // Never an apparent blank store, never plaintext: every caller sees the failure.
  throw new Error(lastError ? `${SECURE_STORAGE_UNAVAILABLE}: ${lastError}` : SECURE_STORAGE_UNAVAILABLE);
}

async function initOnce(): Promise<SqlDb | null> {
  const open = opener ?? defaultOpener;
  try {
    const hex = await keyHex();
    const name = (await SecureStore.getItemAsync(SECURE_DB_NAME_SLOT)) || SECURE_DB_DEFAULT_NAME;
    let opened: SqlDb;
    try {
      opened = await openKeyed(open, name, hex);
    } catch (e) {
      // "file is not a database": the key does not open this file (e.g. files restored without their Keystore). Do NOT
      // rotate the name or create a new empty store: that is only done when the user chooses it (D2).
      if (/not a database|file is encrypted|SQLITE_NOTADB/i.test(String((e as Error)?.message ?? e))) {
        throw new Error(SECURE_DB_WRONG_KEY_RECOVERY_REQUIRED);
      }
      throw e;
    }
    if ((await AsyncStorage.getItem(SECURE_DB_ESTABLISHED_MARKER)) === null) {
      await AsyncStorage.setItem(SECURE_DB_ESTABLISHED_MARKER, '1');
    }
    mode = 'encrypted';
    lastError = '';
    return opened;
  } catch (e) {
    mode = 'locked';
    lastError = String((e as Error)?.message ?? e).slice(0, 200);
    return null;
  }
}

/**
 * Owner decision D2: the user explicitly chose "Start a new protected store and keep the old file untouched". Allowed
 * only while storage is locked for a reason a retry cannot fix. The old database file is never opened, changed or
 * deleted; an old key value (even a malformed one) and the old database name are kept in their own new slots.
 */
export async function startNewProtectedStore(): Promise<void> {
  if (!secureStorageStatus().recoveryRequired) throw new Error('SECURE_NEW_STORE_NOT_ALLOWED');
  const stamp = Date.now().toString(36);
  const oldKey = await SecureStore.getItemAsync(SECURE_DB_KEY_SLOT);
  const oldName = (await SecureStore.getItemAsync(SECURE_DB_NAME_SLOT)) || SECURE_DB_DEFAULT_NAME;
  await setSlotVerified(`${SECURE_DB_NAME_KEPT_PREFIX}${stamp}`, oldName);
  if (oldKey !== null) await setSlotVerified(`${SECURE_DB_KEY_KEPT_PREFIX}${stamp}`, oldKey);
  // A well-formed key that does not open the old file can open a new one; a missing or malformed key is replaced
  // (its old value is kept above).
  if (oldKey === null || !/^[0-9a-f]{64}$/.test(oldKey)) await setSlotVerified(SECURE_DB_KEY_SLOT, bytesToHex(Crypto.getRandomBytes(32)));
  await setSlotVerified(SECURE_DB_NAME_SLOT, `smartpath-secure-${stamp}.db`);
  recovered = true;
  retrySecureStorage();
  await db();
}

function db(): Promise<SqlDb> {
  if (!dbPromise) dbPromise = init();
  return dbPromise;
}

/** Serialises operations per key so an older write can never land after a newer one. */
function serial<T>(key: string, op: () => Promise<T>): Promise<T> {
  const prev = chains.get(key) ?? Promise.resolve();
  const run = prev.then(op, op);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  chains.set(key, tail);
  void tail.then(() => {
    if (chains.get(key) === tail) chains.delete(key);
  });
  return run;
}

/**
 * Gate M2 option kept for callers; since A2 every name is encrypted-only (no plaintext fallback for anything).
 */
export interface SecureItemOptions { encryptedOnly?: boolean }

export async function secureGetItem(key: string, _opts?: SecureItemOptions): Promise<string | null> {
  return serial(key, async () => {
    const d = await db();
    const row = await d.getFirstAsync<{ v: string }>('SELECT v FROM kv WHERE k = ?;', key);
    if (row) return row.v;
    // Migration hook: copy the legacy plain value, verify it, then remove the plain copy. If the copy or its read-back
    // fails, the read fails and the plain value stays where it is (nothing is lost, nothing is used unprotected).
    const legacy = await AsyncStorage.getItem(key);
    if (legacy === null) return null;
    await d.runAsync('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?);', key, legacy);
    const back = await d.getFirstAsync<{ v: string }>('SELECT v FROM kv WHERE k = ?;', key);
    if (!back || back.v !== legacy) throw new Error('SECURE_MIGRATION_READBACK_FAILED');
    try {
      await AsyncStorage.removeItem(key);
    } catch {
      /* the encrypted copy is verified; the next write of this name removes the plain copy or fails */
    }
    return legacy;
  });
}

export async function secureSetItem(key: string, value: string, _opts?: SecureItemOptions): Promise<void> {
  return serial(key, async () => {
    const d = await db();
    await d.runAsync('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?);', key, value);
    // A plain copy may still exist if this key was never read since the upgrade: a write that leaves it behind fails.
    if ((await AsyncStorage.getItem(key)) !== null) await AsyncStorage.removeItem(key);
  });
}

export async function secureRemoveItem(key: string): Promise<void> {
  return serial(key, async () => {
    const d = await db();
    // Plain copy FIRST: if that fails the encrypted value stays, so a later migration can never resurrect an old value.
    await AsyncStorage.removeItem(key);
    await d.runAsync('DELETE FROM kv WHERE k = ?;', key);
  });
}

/** Strict APIs for media: never write to the compatibility plaintext fallback. */
export async function secureGetEncryptedItem(key: string): Promise<string | null> {
  return serial(key, async () => {
    const d = await db();
    if (mode !== 'encrypted') throw new Error('Encrypted storage unavailable');
    const row = await d.getFirstAsync<{ v: string }>('SELECT v FROM kv WHERE k = ?;', key);
    return row?.v ?? null;
  });
}
export async function secureSetEncryptedItem(key: string, value: string): Promise<void> {
  return serial(key, async () => {
    const d = await db();
    if (mode !== 'encrypted') throw new Error('Encrypted storage unavailable');
    await d.runAsync('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?);', key, value);
  });
}
