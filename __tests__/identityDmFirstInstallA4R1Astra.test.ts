/**
 * A4 fix round 1 (2026-12-07): independent review r1 finding, both apps (same source, same test).
 *  - RoamMesh FAIL 1 / Hajj OBS-2: an empty X25519 slot with no DM marker was treated as a first install, so one empty
 *    read on an established phone (pre-A4 upgrade, or a DM marker write that failed) overwrote the stored key.
 * Real production modules; every simulated phone runs in its own module registry with its own Keystore, AsyncStorage
 * and encrypted-database maps (see stage-a4/root-cause.md).
 */
import { assertOwnStorageModules, phoneStorageModules } from './helpers/phoneIsolation';

type Disk = {
  secure: Map<string, string>;
  async: Map<string, string>;
  enc: Map<string, string> | null;
  dmNullReads?: number;
  failAsyncSet?: Set<string>;
  log: string[];
};
const newDisk = (encrypted = true): Disk => ({ secure: new Map(), async: new Map(), enc: encrypted ? new Map() : null, log: [] });
const SEED = 'umrah_identity_ed25519_v10_2';
const MARKER = 'smartpath_profile_identity_marker_v1';
const ESTABLISHED = 'smartpath_sqlcipher_established_v1';
const DM = 'umrah_dm_x25519_v10_2';
const DM_MARKER = 'smartpath_dm_key_marker_v1';

function installMocks(disk: Disk) {
  jest.doMock('expo-secure-store', () => ({
    getItemAsync: jest.fn(async (k: string) => {
      if (k === DM && disk.dmNullReads && disk.dmNullReads-- > 0) return null;
      return disk.secure.get(k) ?? null;
    }),
    setItemAsync: jest.fn(async (k: string, v: string) => {
      disk.log.push(`secure.set ${k}`);
      disk.secure.set(k, v);
    }),
    deleteItemAsync: jest.fn(async (k: string) => {
      disk.log.push(`secure.del ${k}`);
      disk.secure.delete(k);
    }),
    AFTER_FIRST_UNLOCK: 1,
  }));
  jest.doMock('@react-native-async-storage/async-storage', () => {
    const api = {
      getItem: jest.fn(async (k: string) => disk.async.get(k) ?? null),
      setItem: jest.fn(async (k: string, v: string) => {
        if (disk.failAsyncSet?.has(k)) throw new Error('async storage full');
        disk.async.set(k, v);
      }),
      removeItem: jest.fn(async (k: string) => void disk.async.delete(k)),
      getAllKeys: jest.fn(async () => [...disk.async.keys()]),
      multiGet: jest.fn(async (ks: string[]) => ks.map((k) => [k, disk.async.get(k) ?? null])),
      multiSet: jest.fn(async (kv: [string, string][]) => kv.forEach(([k, v]) => disk.async.set(k, v))),
      multiRemove: jest.fn(async (ks: string[]) => ks.forEach((k) => disk.async.delete(k))),
      clear: jest.fn(async () => disk.async.clear()),
    };
    return { __esModule: true, default: api, ...api };
  });
}

interface Booted {
  app: any;
  dk: typeof import('../src/engines/DirectKeys');
  id: typeof import('../src/engines/ProfileIdentity');
}

let phoneNo = 0;
function boot(disk: Disk): Booted {
  let out!: Booted;
  jest.isolateModules(() => {
    installMocks(disk);
    const kv = require('@/store/secureKv');
    const enc = disk.enc;
    if (enc) {
      kv.__setSecureDbOpener(async () => ({
        execAsync: async () => undefined,
        getFirstAsync: async (sql: string, ...args: unknown[]) => {
          if (sql.includes('cipher_version')) return { cipher_version: 'a4r1' };
          if (!sql.startsWith('SELECT v FROM kv')) return { n: enc.size };
          const v = enc.get(String(args[0]));
          return v === undefined ? null : { v };
        },
        runAsync: async (sql: string, k: unknown, v: unknown) => {
          if (sql.startsWith('DELETE')) enc.delete(String(k));
          else enc.set(String(k), String(v));
        },
      }), async () => enc.size > 0);
    } else {
      kv.__setSecureDbOpener(async () => { throw new Error('sqlcipher missing: encrypted storage unavailable'); }, async () => false);
    }
    assertOwnStorageModules(`a4 r1 phone ${++phoneNo}`, phoneStorageModules());
    out = { app: require('@/store/useAppStore').useAppStore, id: require('@/engines/ProfileIdentity'), dk: require('@/engines/DirectKeys') };
  });
  return out;
}

async function start(disk: Disk): Promise<Booted> {
  const p = boot(disk);
  await p.app.persist.rehydrate().catch(() => undefined);
  return p;
}
const settle = () => new Promise((r) => setTimeout(r, 5));
const errorOf = (p: Promise<unknown>) => p.then(() => 'resolved', (e: Error) => String(e?.message ?? e));

/** An established phone: profile identity recorded in the encrypted profile, then the private-message key (onboarding order). */
async function established(d: Disk) {
  const p = await start(d);
  const r = await p.id.profileIdentity.ensure();
  p.app.getState().updateProfile({ userId: r.userId, ed25519PublicKeyHex: r.publicKeyHex });
  await p.dk.directKeys.ensure();
  await settle();
  return { r, dm: p.dk.directKeys.publicKey() };
}

describe('A4 r1 DirectKeys: an empty slot without a DM marker is a first install only when that is proven', () => {
  it('fresh phones still get one key, whether the profile identity is created before or after it, and keep it', async () => {
    const before = newDisk();
    const pb = await start(before);
    await pb.dk.directKeys.ensure(); // boot-time check before onboarding
    const keyFirst = pb.dk.directKeys.publicKey();
    expect(keyFirst).toBeTruthy();
    const after = newDisk();
    const { dm: profileFirst } = await established(after); // onboarding created the profile identity first, same process
    expect(profileFirst).toBeTruthy();
    expect(profileFirst).not.toBe(keyFirst);
    for (const [d, key] of [[before, keyFirst], [after, profileFirst]] as const) {
      const q = await start(d);
      await q.dk.directKeys.ensure();
      expect(q.dk.directKeys.publicKey()).toBe(key);
      expect(d.async.get(DM_MARKER)).toMatch(/^[0-9a-f]{32}$/);
    }
  });

  it('upgraded established phone (no DM marker yet), one empty read: no new key, slot not overwritten, recovery required; next start same key', async () => {
    const d = newDisk();
    const { dm } = await established(d);
    d.async.delete(DM_MARKER); // pre-A4 install: the DM marker does not exist yet
    const slot = d.secure.get(DM);
    d.dmNullReads = 1;
    d.log = [];
    const p = await start(d);
    await p.dk.directKeys.ensure();
    await settle();
    expect(p.dk.directKeys.publicKey()).toBeNull();
    expect(p.dk.directKeys.recoveryState()).toBe('DM_KEY_RECOVERY_REQUIRED');
    expect(d.secure.get(DM)).toBe(slot);
    expect(d.log).toEqual([]);
    const q = await start(d);
    await q.dk.directKeys.ensure();
    expect(q.dk.directKeys.publicKey()).toBe(dm);
    expect(q.dk.directKeys.recoveryState()).toBeNull();
  });

  it('the DM marker write keeps failing: a later empty read never overwrites the established key', async () => {
    const d = newDisk();
    d.failAsyncSet = new Set([DM_MARKER]);
    const { dm } = await established(d);
    expect(d.async.has(DM_MARKER)).toBe(false);
    const slot = d.secure.get(DM);
    const q0 = await start(d);
    await q0.dk.directKeys.ensure();
    expect(q0.dk.directKeys.publicKey()).toBe(dm);
    d.dmNullReads = 1;
    d.log = [];
    const p = await start(d);
    await p.dk.directKeys.ensure();
    await settle();
    expect(p.dk.directKeys.publicKey()).toBeNull();
    expect(d.secure.get(DM)).toBe(slot);
    expect(d.log).toEqual([]);
  });

  it('only the encrypted profile shows an earlier identity (no markers, profile seed also unreadable): no new key', async () => {
    const d = newDisk();
    await established(d);
    d.async.delete(DM_MARKER);
    d.async.delete(MARKER);
    d.secure.delete(SEED);
    d.dmNullReads = 1;
    d.log = [];
    const p = await start(d);
    await p.dk.directKeys.ensure();
    await settle();
    expect(p.dk.directKeys.publicKey()).toBeNull();
    expect(d.log).toEqual([]);
  });

  it('the profile cannot be consulted on a phone that had encrypted storage: no DM key is made up, nothing written', async () => {
    const d = newDisk(false);
    d.async.set(ESTABLISHED, '1');
    const p = await start(d);
    await p.dk.directKeys.ensure();
    expect(p.dk.directKeys.publicKey()).toBeNull();
    expect(d.secure.has(DM)).toBe(false);
    expect(d.async.has(DM_MARKER)).toBe(false);
  }, 15000);

  it('a lost key on an upgraded phone is replaced only after explicit confirmation; the encrypted store is unchanged', async () => {
    const d = newDisk();
    const { dm } = await established(d);
    d.async.delete(DM_MARKER);
    d.secure.delete(DM);
    const enc = JSON.stringify([...d.enc!]);
    const p = await start(d);
    await p.dk.directKeys.ensure();
    expect(p.dk.directKeys.recoveryState()).toBe('DM_KEY_RECOVERY_REQUIRED');
    expect(d.secure.has(DM)).toBe(false);
    const fresh = await p.dk.confirmNewDirectKey(true);
    expect(fresh).not.toBe(dm);
    expect(JSON.stringify([...d.enc!])).toBe(enc);
  });
});

describe('A4 r1 DirectKeys: a first install interrupted before its first private-message key', () => {
  it('the profile identity was created, the app stopped before the first DM key: the next start creates it (no false recovery)', async () => {
    const d = newDisk();
    const p0 = await start(d);
    const r = await p0.id.profileIdentity.ensure();
    p0.app.getState().updateProfile({ userId: r.userId, ed25519PublicKeyHex: r.publicKeyHex });
    await settle();
    expect(d.secure.has(DM)).toBe(false);
    const p = await start(d);
    await p.dk.directKeys.ensure();
    const key = p.dk.directKeys.publicKey();
    expect(key).toBeTruthy();
    expect(p.dk.directKeys.recoveryState()).toBeNull();
    expect(d.async.has('smartpath_dm_key_first_install_pending_v1')).toBe(false);
    // From now on the key is established: an empty read never replaces it, even without the DM marker.
    d.async.delete(DM_MARKER);
    const slot = d.secure.get(DM);
    d.dmNullReads = 1;
    d.log = [];
    const q = await start(d);
    await q.dk.directKeys.ensure();
    expect(q.dk.directKeys.publicKey()).toBeNull();
    expect(d.secure.get(DM)).toBe(slot);
    expect(d.log).toEqual([]);
  });
});
