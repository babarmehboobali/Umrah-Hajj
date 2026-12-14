/** 1.3.0 / 11.8.0 — encrypted store (SQLCipher) migration hook from plain AsyncStorage. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { __setSecureDbOpener, secureGetItem, secureRemoveItem, secureSetItem, secureStorageStatus, type SqlDb } from '@/store/secureKv';

const secure = new Map<string, string>();
(SecureStore.getItemAsync as jest.Mock).mockImplementation(async (k: string) => secure.get(k) ?? null);
(SecureStore.setItemAsync as jest.Mock).mockImplementation(async (k: string, v: string) => void secure.set(k, v));

/** Tiny fake SQLCipher DB: a file = { key, rows }. Wrong key -> "file is not a database". */
const files = new Map<string, { key: string | null; rows: Map<string, string> }>();
function fakeOpen(cipher = true) {
  return async (name: string): Promise<SqlDb> => {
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
        if (sql.startsWith('INSERT')) file.rows.set(String(p[0]), String(p[1]));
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

beforeEach(async () => {
  secure.clear();
  files.clear();
  await AsyncStorage.clear();
});

describe('secureKv', () => {
  it('migrates a legacy plain value into the encrypted DB, verifies, then removes the plain copy', async () => {
    __setSecureDbOpener(fakeOpen());
    await AsyncStorage.setItem('roammesh-friend-chat-v1', '{"chats":{"u":[{"text":"salam"}]}}');
    expect(await secureGetItem('roammesh-friend-chat-v1')).toContain('salam');
    expect(secureStorageStatus().mode).toBe('encrypted');
    expect(await AsyncStorage.getItem('roammesh-friend-chat-v1')).toBeNull();
    const file = [...files.values()][0]!;
    expect(file.rows.get('roammesh-friend-chat-v1')).toContain('salam');
    expect(file.key).toMatch(/^[0-9a-f]{64}$/);
    // key only in secure storage, never in AsyncStorage
    expect(JSON.stringify(await AsyncStorage.multiGet(await AsyncStorage.getAllKeys()))).not.toContain(file.key!);
  });

  it('writes go to the DB and remove any stale plain copy; latest write wins', async () => {
    __setSecureDbOpener(fakeOpen());
    await AsyncStorage.setItem('k', 'old-plain');
    await Promise.all([secureSetItem('k', 'v1'), secureSetItem('k', 'v2'), secureSetItem('k', 'v3')]);
    expect(await secureGetItem('k')).toBe('v3');
    expect(await AsyncStorage.getItem('k')).toBeNull();
    await secureRemoveItem('k');
    expect(await secureGetItem('k')).toBeNull();
  });

  // P0-A / A2 (owner decision D1, 2026-12-07): was "falls back to AsyncStorage". Without SQLCipher nothing is stored in
  // plaintext; the legacy plain value is kept (not lost) and the store is locked.
  it('locks (no crash, no loss, no plaintext) when SQLCipher is not available', async () => {
    __setSecureDbOpener(fakeOpen(false));
    await AsyncStorage.setItem('x', 'keep');
    await expect(secureGetItem('x')).rejects.toThrow(/SECURE_STORAGE_UNAVAILABLE/);
    expect(secureStorageStatus().mode).toBe('locked');
    await expect(secureSetItem('y', '1')).rejects.toThrow(/SECURE_STORAGE_UNAVAILABLE/);
    expect(await AsyncStorage.getItem('y')).toBeNull();
    expect(await AsyncStorage.getItem('x')).toBe('keep');
  });

  // P0-A / A2 (owner decision D2, 2026-12-07): was "a new encrypted DB is used" automatically. Now the store is locked,
  // the old file is left untouched and no key or database is created until the user chooses a new protected store.
  it('a DB whose key was lost (restored files) is left untouched and storage is locked until the user chooses', async () => {
    __setSecureDbOpener(fakeOpen());
    await secureSetItem('a', '1');
    secure.clear(); // Keystore key gone
    __setSecureDbOpener(fakeOpen());
    await expect(secureGetItem('a')).rejects.toThrow(/SECURE_DB_KEY_MISSING_RECOVERY_REQUIRED/);
    expect(secureStorageStatus().mode).toBe('locked');
    expect(files.size).toBe(1);
    expect(secure.size).toBe(0);
  });
});
