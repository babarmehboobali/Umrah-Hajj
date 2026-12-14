/**
 * P0-A / A2 (integration plan, owner decisions D1+D2+D3, 2026-12-07): encrypted storage fails closed.
 * No plaintext fallback, no automatic key rotation or replacement database, old files and key slots untouched,
 * strict migration read-back, no delete resurrection; a new protected store only by explicit user choice (D2).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import {
  __setSecureDbOpener, retrySecureStorage, secureGetItem, secureRemoveItem, secureSetItem, secureStorageStatus,
  startNewProtectedStore, SECURE_DB_KEY_SLOT, SECURE_DB_NAME_SLOT, SECURE_DB_KEY_PREV_SLOT, type SqlDb,
} from '@/store/secureKv';
import * as kv from '@/store/secureKv';

const MARKER = 'smartpath_sqlcipher_established_v1';
const secure = new Map<string, string>();
(SecureStore.getItemAsync as jest.Mock).mockImplementation(async (k: string) => secure.get(k) ?? null);
(SecureStore.setItemAsync as jest.Mock).mockImplementation(async (k: string, v: string) => void secure.set(k, v));

type File = { key: string | null; rows: Map<string, string> };
const files = new Map<string, File>();
let failInsert = false;
let corruptReadBack = false;
let openFailures = 0;
function fakeOpen(cipher = true) {
  return async (name: string): Promise<SqlDb> => {
    if (openFailures > 0) { openFailures -= 1; throw new Error('database is locked'); }
    let keyed: string | null = null;
    const file = files.get(name) ?? { key: null, rows: new Map() };
    files.set(name, file);
    const check = () => {
      if (file.key === null) file.key = keyed;
      if (file.key !== keyed) throw new Error('file is not a database');
    };
    return {
      async execAsync(sql: string) {
        const m = /PRAGMA key = "x'([0-9a-f]+)'"/.exec(sql);
        if (m) keyed = m[1]!;
        else check();
      },
      async runAsync(sql: string, ...p: (string | number | null)[]) {
        check();
        if (sql.startsWith('INSERT')) {
          if (failInsert) throw new Error('SQLITE_FULL');
          file.rows.set(String(p[0]), corruptReadBack ? 'garbled' : String(p[1]));
        }
        if (sql.startsWith('DELETE')) file.rows.delete(String(p[0]));
      },
      async getFirstAsync<T>(sql: string, ...p: (string | number | null)[]) {
        check();
        if (sql.includes('cipher_version')) return (cipher ? { cipher_version: '4.6.1 community' } : null) as T;
        if (sql.includes('sqlite_master')) return { n: 1 } as T;
        const v = file.rows.get(String(p[0]));
        return (v === undefined ? null : { v }) as T;
      },
    };
  };
}

async function establish(): Promise<void> {
  __setSecureDbOpener(fakeOpen());
  await secureSetItem('chat', 'OLD-PRIVATE');
}

beforeEach(async () => {
  secure.clear();
  files.clear();
  failInsert = false;
  corruptReadBack = false;
  openFailures = 0;
  await AsyncStorage.clear();
});

describe('A2 secureKv fails closed', () => {
  test('A2-a SQLCipher unavailable: a write rejects and nothing is written in plaintext', async () => {
    __setSecureDbOpener(fakeOpen(false));
    await expect(secureSetItem('chat', 'PRIVATE')).rejects.toThrow(/SECURE_STORAGE_UNAVAILABLE/);
    expect(await AsyncStorage.getItem('chat')).toBeNull();
    await expect(secureGetItem('chat')).rejects.toThrow(/SECURE_STORAGE_UNAVAILABLE/);
    expect(secureStorageStatus().mode).toBe('locked');
    expect(secureStorageStatus().recoveryRequired).toBe(false);
  });

  test('A2-a2 an opener that keeps failing locks storage; a legacy plaintext value is neither read nor removed', async () => {
    __setSecureDbOpener(async () => { throw new Error('Keystore busy'); });
    await AsyncStorage.setItem('x', 'legacy');
    await expect(secureGetItem('x')).rejects.toThrow(/SECURE_STORAGE_UNAVAILABLE/);
    expect(await AsyncStorage.getItem('x')).toBe('legacy');
  });

  test('A2-b wrong key ("file is not a database"): reads reject, the name slot is unchanged and no new file appears', async () => {
    await establish();
    const name = secure.get(SECURE_DB_NAME_SLOT);
    secure.set(SECURE_DB_KEY_SLOT, 'b'.repeat(64)); // well-formed key that does not open the file
    __setSecureDbOpener(fakeOpen());
    await expect(secureGetItem('chat')).rejects.toThrow(/SECURE_DB_WRONG_KEY_RECOVERY_REQUIRED/);
    expect(secure.get(SECURE_DB_NAME_SLOT)).toBe(name);
    expect(files.size).toBe(1);
    expect(secureStorageStatus().recoveryRequired).toBe(true);
  });

  test('A2-c a malformed key: reads reject, the key and PREV slots are untouched', async () => {
    await establish();
    secure.set(SECURE_DB_KEY_SLOT, 'invalid');
    __setSecureDbOpener(fakeOpen());
    await expect(secureGetItem('chat')).rejects.toThrow(/SECURE_DB_KEY_CORRUPT/);
    expect(secure.get(SECURE_DB_KEY_SLOT)).toBe('invalid');
    expect(secure.has(SECURE_DB_KEY_PREV_SLOT)).toBe(false);
    expect(files.size).toBe(1);
  });

  test('A2-d1 key missing while the established marker exists: reads reject and no key is created', async () => {
    await establish();
    expect(await AsyncStorage.getItem(MARKER)).toBe('1');
    secure.delete(SECURE_DB_KEY_SLOT);
    __setSecureDbOpener(fakeOpen());
    await expect(secureGetItem('chat')).rejects.toThrow(/SECURE_DB_KEY_MISSING_RECOVERY_REQUIRED/);
    expect(secure.has(SECURE_DB_KEY_SLOT)).toBe(false);
    expect(files.size).toBe(1);
  });

  test('A2-d2 key missing while the database name slot exists: no key is created', async () => {
    secure.set(SECURE_DB_NAME_SLOT, 'smartpath-secure-abc.db');
    __setSecureDbOpener(fakeOpen());
    await expect(secureGetItem('chat')).rejects.toThrow(/SECURE_DB_KEY_MISSING_RECOVERY_REQUIRED/);
    expect(secure.has(SECURE_DB_KEY_SLOT)).toBe(false);
  });

  test('A2-d3 key missing, no marker, but an older encrypted database file exists: no key is created', async () => {
    __setSecureDbOpener(fakeOpen(), async () => true);
    await expect(secureGetItem('chat')).rejects.toThrow(/SECURE_DB_KEY_MISSING_RECOVERY_REQUIRED/);
    expect(secure.has(SECURE_DB_KEY_SLOT)).toBe(false);
    expect(files.size).toBe(0);
  });

  test('A2-d4 a presence check that cannot run is an error, never "no file"', async () => {
    __setSecureDbOpener(fakeOpen(), async () => { throw new Error('SECURE_DB_PRESENCE_UNVERIFIED'); });
    await expect(secureGetItem('chat')).rejects.toThrow(/SECURE_DB_PRESENCE_UNVERIFIED/);
    expect(secure.has(SECURE_DB_KEY_SLOT)).toBe(false);
  });

  test('A2-e delete resurrection: a failed plaintext removal never lets an old plaintext value come back', async () => {
    __setSecureDbOpener(fakeOpen());
    await secureSetItem('erase', 'new');
    await AsyncStorage.setItem('erase', 'old'); // a stale plain copy written by an older build
    const spy = jest.spyOn(AsyncStorage, 'removeItem').mockRejectedValueOnce(new Error('disk'));
    await secureRemoveItem('erase').catch(() => undefined);
    spy.mockRestore();
    expect(await secureGetItem('erase')).not.toBe('old');
  });

  test('A2-f1 a failed migration INSERT: the read rejects and the plaintext is kept', async () => {
    __setSecureDbOpener(fakeOpen());
    await secureSetItem('warm', 'up');
    await AsyncStorage.setItem('legacy', 'PLAIN');
    failInsert = true;
    await expect(secureGetItem('legacy')).rejects.toThrow();
    expect(await AsyncStorage.getItem('legacy')).toBe('PLAIN');
  });

  test('A2-f2 a migration read-back mismatch: the read rejects and the plaintext is kept', async () => {
    __setSecureDbOpener(fakeOpen());
    await secureSetItem('warm', 'up');
    await AsyncStorage.setItem('legacy', 'PLAIN');
    corruptReadBack = true;
    await expect(secureGetItem('legacy')).rejects.toThrow(/SECURE_MIGRATION_READBACK_FAILED/);
    expect(await AsyncStorage.getItem('legacy')).toBe('PLAIN');
  });

  test('A2-f3 a write whose plaintext cleanup fails is reported as failed', async () => {
    __setSecureDbOpener(fakeOpen());
    await secureSetItem('warm', 'up');
    await AsyncStorage.setItem('w', 'PLAIN');
    const spy = jest.spyOn(AsyncStorage, 'removeItem').mockRejectedValueOnce(new Error('disk'));
    await expect(secureSetItem('w', 'ENC')).rejects.toThrow('disk');
    spy.mockRestore();
  });

  test('A2-m the established marker is written once, only when absent', async () => {
    const spy = jest.spyOn(AsyncStorage, 'setItem');
    spy.mockClear();
    __setSecureDbOpener(fakeOpen());
    await secureSetItem('a', '1');
    __setSecureDbOpener(fakeOpen());
    await secureGetItem('a');
    expect(spy.mock.calls.filter(([k]) => k === MARKER)).toHaveLength(1);
    spy.mockRestore();
  });

  test('A2-r retrySecureStorage after a transient failure reopens the same database with the same key', async () => {
    await establish();
    const key = secure.get(SECURE_DB_KEY_SLOT);
    openFailures = 99;
    __setSecureDbOpener(fakeOpen());
    await expect(secureGetItem('chat')).rejects.toThrow(/SECURE_STORAGE_UNAVAILABLE/);
    expect(secureStorageStatus().recoveryRequired).toBe(false);
    openFailures = 0;
    retrySecureStorage();
    expect(await secureGetItem('chat')).toBe('OLD-PRIVATE');
    expect(secure.get(SECURE_DB_KEY_SLOT)).toBe(key);
    expect(files.size).toBe(1);
  });
});

describe('A3 / D2 start a new protected store, keep the old file untouched', () => {
  test('D2-1 refused while a retry could still help (no recovery-required error)', async () => {
    __setSecureDbOpener(fakeOpen(false));
    await expect(secureGetItem('x')).rejects.toThrow();
    await expect(startNewProtectedStore()).rejects.toThrow('SECURE_NEW_STORE_NOT_ALLOWED');
  });

  test('D2-2 wrong key: a new database under a new name; the old file and its rows are untouched', async () => {
    await establish();
    const oldName = [...files.keys()][0]!;
    const oldRows = new Map(files.get(oldName)!.rows);
    secure.set(SECURE_DB_KEY_SLOT, 'b'.repeat(64));
    __setSecureDbOpener(fakeOpen());
    await expect(secureGetItem('chat')).rejects.toThrow();
    await startNewProtectedStore();
    expect(secureStorageStatus()).toMatchObject({ mode: 'encrypted', recovered: true });
    expect(await secureGetItem('chat')).toBeNull();
    await secureSetItem('chat', 'NEW');
    expect(files.size).toBe(2);
    expect(files.get(oldName)!.rows).toEqual(oldRows);
    expect([...secure.entries()].some(([k, v]) => k.startsWith(kv.SECURE_DB_NAME_KEPT_PREFIX) && v === oldName)).toBe(true);
    expect(secure.get(SECURE_DB_KEY_SLOT)).toBe('b'.repeat(64));
  });

  test('D2-3 key missing after an established store: the new store gets a new key; the old file is untouched', async () => {
    await establish();
    const oldName = [...files.keys()][0]!;
    const oldKey = files.get(oldName)!.key;
    secure.delete(SECURE_DB_KEY_SLOT);
    __setSecureDbOpener(fakeOpen());
    await expect(secureGetItem('chat')).rejects.toThrow();
    await startNewProtectedStore();
    expect(secure.get(SECURE_DB_KEY_SLOT)).toMatch(/^[0-9a-f]{64}$/);
    expect(files.get(oldName)!.key).toBe(oldKey);
    expect(files.get(oldName)!.rows.get('chat')).toBe('OLD-PRIVATE');
  });

  test('D2-4 malformed key: its old value is kept in its own slot before a new key is written', async () => {
    await establish();
    secure.set(SECURE_DB_KEY_SLOT, 'invalid');
    __setSecureDbOpener(fakeOpen());
    await expect(secureGetItem('chat')).rejects.toThrow();
    await startNewProtectedStore();
    expect([...secure.entries()].some(([k, v]) => k.startsWith(kv.SECURE_DB_KEY_KEPT_PREFIX) && v === 'invalid')).toBe(true);
    expect(secure.get(SECURE_DB_KEY_SLOT)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('A2-g group messages need encrypted persistence', () => {
  test('A2-g [guard] with the opener failing, hasDurableMeshMessage is false after addMessage', async () => {
    __setSecureDbOpener(async () => { throw new Error('sqlcipher missing'); });
    const { useMeshStore, hasDurableMeshMessage } = require('@/store/useMeshStore');
    const msg = { id: 'astra-g1', groupId: 'g', senderId: 2, senderName: 'B', text: 'hi', ts: Date.now(), kind: 'text' };
    useMeshStore.getState().addMessage(msg);
    await new Promise((r) => setTimeout(r, 0));
    expect(await hasDurableMeshMessage('astra-g1')).toBe(false);
    expect(await AsyncStorage.getItem('umrah-mesh-store-v8')).toBeNull();
  });
});
