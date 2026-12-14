/**
 * P0-A / A1 (integration plan, 2026-12-07): persistStateStorage read errors propagate, and writes for a name are
 * latched until a read of that name has succeeded in this process. A store that has not loaded its record (read still
 * in flight, or failed) must never replace that record with in-memory defaults. setItem keeps its true/false
 * contract and never throws (5b9c291); removeItem never claims success when nothing was removed.
 */
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

const disk = new Map<string, string>();
let failReads = 0;
let failWrites = false;
let failRemoves = false;
const writes: string[] = [];

jest.mock('../src/store/secureKv', () => ({
  secureGetItem: jest.fn(async (name: string) => {
    if (failReads > 0) { failReads -= 1; throw new Error('SECURE_STORAGE_UNAVAILABLE'); }
    return disk.has(name) ? disk.get(name)! : null;
  }),
  secureSetItem: jest.fn(async (name: string, value: string) => {
    if (failWrites) throw new Error('SQLITE_FULL');
    writes.push(name);
    disk.set(name, value);
  }),
  secureRemoveItem: jest.fn(async (name: string) => {
    if (failRemoves) throw new Error('SQLITE_IOERR');
    disk.delete(name);
  }),
}));

type Storage = typeof import('../src/store/persistStorage');
function fresh(): Storage {
  let mod!: Storage;
  jest.isolateModules(() => { mod = require('../src/store/persistStorage'); });
  return mod;
}

beforeEach(() => { disk.clear(); failReads = 0; failWrites = false; failRemoves = false; writes.length = 0; });

describe('A1 persistStateStorage', () => {
  test('A1-1 [guard] a read error is passed on, never turned into null', async () => {
    const { persistStateStorage } = fresh();
    failReads = 1;
    await expect(persistStateStorage.getItem('x')).rejects.toThrow('SECURE_STORAGE_UNAVAILABLE');
  });

  test('A1-2 [guard] a store whose first read fails keeps the stored record when it is set afterwards', async () => {
    const { persistStateStorage } = fresh();
    disk.set('astra-a1', JSON.stringify({ state: { a: 1 }, version: 0 }));
    failReads = 1;
    const useStore = create<{ a: number }>()(persist(() => ({ a: 0 }), {
      name: 'astra-a1', storage: createJSONStorage(() => persistStateStorage),
    }));
    await new Promise(r => setTimeout(r, 0));
    useStore.setState({ a: 2 });
    await new Promise(r => setTimeout(r, 0));
    expect(JSON.parse(disk.get('astra-a1')!).state).toEqual({ a: 1 });
  });

  test('A1-3 [guard] setItem resolves false on a write failure and never throws', async () => {
    const { persistStateStorage } = fresh();
    await persistStateStorage.getItem('w');
    failWrites = true;
    await expect(persistStateStorage.setItem('w', 'v')).resolves.toBe(false);
    failWrites = false;
    await expect(persistStateStorage.setItem('w', 'v')).resolves.toBe(true);
  });

  test('A1-4 a write before any read of that name succeeded is refused and the stored record is untouched', async () => {
    const { persistStateStorage, persistWriteAllowed } = fresh();
    disk.set('early', 'STORED');
    expect(persistWriteAllowed('early')).toBe(false);
    await expect(persistStateStorage.setItem('early', 'DEFAULTS')).resolves.toBe(false);
    expect(disk.get('early')).toBe('STORED');
    expect(writes).toEqual([]);
  });

  test('A1-5 a write issued while hydration is still in flight does not overwrite the stored record', async () => {
    const { persistStateStorage } = fresh();
    disk.set('astra-a5', JSON.stringify({ state: { a: 1 }, version: 0 }));
    let release!: () => void;
    const gate = new Promise<void>(r => { release = r; });
    const slow = {
      ...persistStateStorage,
      getItem: async (name: string) => { await gate; return persistStateStorage.getItem(name); },
    };
    const useStore = create<{ a: number; b: number }>()(persist(() => ({ a: 0, b: 0 }), {
      name: 'astra-a5', storage: createJSONStorage(() => slow),
    }));
    useStore.setState({ b: 9 }); // before hydration: must not write {a:0,b:9} over {a:1}
    await new Promise(r => setTimeout(r, 0));
    expect(JSON.parse(disk.get('astra-a5')!).state).toEqual({ a: 1 });
    release();
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));
    expect(useStore.getState().a).toBe(1);
    useStore.setState({ b: 3 });
    await new Promise(r => setTimeout(r, 0));
    expect(JSON.parse(disk.get('astra-a5')!).state).toEqual({ a: 1, b: 3 });
  });

  test('A1-6 a successful empty read (no record yet) opens the latch', async () => {
    const { persistStateStorage, persistWriteAllowed } = fresh();
    await expect(persistStateStorage.getItem('new')).resolves.toBeNull();
    expect(persistWriteAllowed('new')).toBe(true);
    await expect(persistStateStorage.setItem('new', 'v')).resolves.toBe(true);
    expect(disk.get('new')).toBe('v');
  });

  test('A1-7 removeItem reports failure instead of claiming success, and is refused before a successful read', async () => {
    const { persistStateStorage } = fresh();
    disk.set('r', 'KEEP');
    await expect(Promise.resolve(persistStateStorage.removeItem('r'))).resolves.toBe(false);
    expect(disk.get('r')).toBe('KEEP');
    await persistStateStorage.getItem('r');
    failRemoves = true;
    await expect(Promise.resolve(persistStateStorage.removeItem('r'))).resolves.toBe(false);
    expect(disk.get('r')).toBe('KEEP');
    failRemoves = false;
    await expect(Promise.resolve(persistStateStorage.removeItem('r'))).resolves.toBe(true);
    expect(disk.has('r')).toBe(false);
  });

  test('A1-8 [guard] a read that fails after an earlier success write-protects the name again until a read succeeds', async () => {
    const { persistStateStorage } = fresh();
    disk.set('z', 'OLD');
    await persistStateStorage.getItem('z');
    failReads = 1;
    await expect(persistStateStorage.getItem('z')).rejects.toThrow();
    await expect(persistStateStorage.setItem('z', 'NEW')).resolves.toBe(false);
    expect(disk.get('z')).toBe('OLD');
    await persistStateStorage.getItem('z');
    await expect(persistStateStorage.setItem('z', 'NEW')).resolves.toBe(true);
  });
});
