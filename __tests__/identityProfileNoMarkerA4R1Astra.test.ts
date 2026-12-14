/**
 * A4 fix round 1 (2026-12-07): independent review r1 finding, both apps (same source, same test).
 *  - RoamMesh FAIL 2 / Hajj OBS-1: with the profile identity marker missing, a stored seed that is not the key the
 *    encrypted profile records was silently adopted (and the marker written for it, making the mismatch permanent).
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

describe('A4 r1 ProfileIdentity: without the identity marker the encrypted profile decides', () => {
  it('a stored seed that differs from the key the encrypted profile records is not adopted, never signs, never overwritten', async () => {
    const d = newDisk();
    const { r } = await established(d);
    d.async.delete(MARKER);
    const other = '44'.repeat(32);
    d.secure.set(SEED, other);
    d.log = [];
    const p = await start(d);
    expect(await errorOf(p.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED');
    expect(p.id.profileIdentity.userId()).toBeNull();
    expect(await p.id.assessProfileIdentity()).toEqual({ state: 'changed', storedPublicKeyHex: expect.any(String) });
    expect(await errorOf(p.id.readPersistedProfilePublicKey())).toContain('PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED');
    await expect(p.id.signWithPersistedProfile(r.publicKeyHex, new Uint8Array([1]))).rejects.toThrow();
    await settle();
    expect(d.async.has(MARKER)).toBe(false); // the mismatch is never made permanent
    expect(d.secure.get(SEED)).toBe(other);
    expect(d.log).toEqual([]);
  });

  it('upgrade path: a stored seed that matches the encrypted profile is adopted and its marker written', async () => {
    const d = newDisk();
    const { r } = await established(d);
    const marker = d.async.get(MARKER);
    d.async.delete(MARKER);
    const p = await start(d);
    expect(await p.id.profileIdentity.ensure()).toEqual(r);
    await settle();
    expect(d.async.get(MARKER)).toBe(marker);
  });

  it('a seed stored before onboarding recorded it (profile has no key yet) is adopted', async () => {
    const d = newDisk();
    const p0 = await start(d);
    const r = await p0.id.profileIdentity.ensure();
    await settle();
    d.async.delete(MARKER);
    const p = await start(d);
    expect(await p.id.profileIdentity.ensure()).toEqual(r);
  });

  // A4 r5 (owner authorization 2026-12-07, correction 1; review r4 Q1/A1): this case used to expect the seed to be "used as
  // before" while the profile could not be consulted. The owner's primary acceptance rule forbids that (an identity is
  // never active unless its continuity is verified), so the expectation is now stricter: ensure() rejects with
  // PROFILE_IDENTITY_UNAVAILABLE and nothing is active. Every other assertion of this case is unchanged.
  it('marker missing and the profile cannot be consulted: the seed is NOT used (continuity unverified) and not adopted (no marker written)', async () => {
    const d = newDisk();
    const { r } = await established(d);
    d.async.delete(MARKER);
    const enc = d.enc!;
    d.enc = null; // the protected store is locked today
    d.async.set(ESTABLISHED, '1');
    const p = await start(d);
    expect(await errorOf(p.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_UNAVAILABLE');
    expect(p.id.profileIdentity.userId()).toBeNull();
    expect(p.id.profileIdentity.signDetached('x')).toBeNull();
    expect(r.userId).toBeTruthy();
    await settle();
    expect(d.async.has(MARKER)).toBe(false); // checked again against the encrypted profile on the next start
    // Next start with the store readable, but the seed slot now holds another key: CHANGED, not adopted.
    d.enc = enc;
    d.secure.set(SEED, '55'.repeat(32));
    const q = await start(d);
    expect(await errorOf(q.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED');
    expect(d.async.has(MARKER)).toBe(false);
  }, 15000);
});
