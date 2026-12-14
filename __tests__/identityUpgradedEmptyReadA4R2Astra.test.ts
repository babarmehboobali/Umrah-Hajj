/**
 * A4 fix round 2 (2026-12-07): independent review r2 finding (Hajj R10, R9 destructive variant; same rule ported to
 * RoamMesh).
 *  - An upgraded phone (encrypted store established by a pre-A4 build, profile seed, private-message key, onboarding
 *    complete, no A4 markers, and an encrypted profile that never recorded the identity: normal before 9a4708a) read
 *    its seed slot empty ONCE on the first A4 start. ProfileIdentity.ensure() treated that as a first install and
 *    silently minted a new identity, overwriting the stored seed (R10). With a persistent empty read the stored seed was
 *    overwritten and then "not persisted" was thrown (R9).
 * Required: the slot is read again right before any first write and is never written unless proven empty, and an empty
 * slot is a first install only when nothing shows an earlier identity (private-message key or its marker, onboarding
 * complete, or an encrypted store established before the first-install note existed).
 * Real production modules; every simulated phone runs in its own module registry (see stage-a4/root-cause.md).
 */
import { assertOwnStorageModules, phoneStorageModules } from './helpers/phoneIsolation';

type Disk = {
  secure: Map<string, string>;
  async: Map<string, string>;
  enc: Map<string, string> | null;
  seedReadsNull?: boolean;
  seedNullReads?: number;
  log: string[];
};
const newDisk = (): Disk => ({ secure: new Map(), async: new Map(), enc: new Map(), log: [] });
const SEED = 'umrah_identity_ed25519_v10_2';
const MARKER = 'smartpath_profile_identity_marker_v1';
const ESTABLISHED = 'smartpath_sqlcipher_established_v1';
const STORE_NOTE = 'smartpath_sqlcipher_first_install_v1';
const DM = 'umrah_dm_x25519_v10_2';
const DM_MARKER = 'smartpath_dm_key_marker_v1';
const PENDING = 'smartpath_dm_key_first_install_pending_v1';

function installMocks(disk: Disk) {
  jest.doMock('expo-secure-store', () => ({
    getItemAsync: jest.fn(async (k: string) => {
      if (k === SEED && disk.seedReadsNull) return null;
      if (k === SEED && disk.seedNullReads && disk.seedNullReads-- > 0) return null;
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
      setItem: jest.fn(async (k: string, v: string) => void disk.async.set(k, v)),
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
  rec: typeof import('../src/features/identityRecovery/identityRecovery');
}

let phoneNo = 0;
function boot(disk: Disk): Booted {
  let out!: Booted;
  jest.isolateModules(() => {
    installMocks(disk);
    const kv = require('@/store/secureKv');
    const enc = disk.enc!;
    kv.__setSecureDbOpener(async () => ({
      execAsync: async () => undefined,
      getFirstAsync: async (sql: string, ...args: unknown[]) => {
        if (sql.includes('cipher_version')) return { cipher_version: 'a4r2' };
        if (!sql.startsWith('SELECT v FROM kv')) return { n: enc.size };
        const v = enc.get(String(args[0]));
        return v === undefined ? null : { v };
      },
      runAsync: async (sql: string, k: unknown, v: unknown) => {
        if (sql.startsWith('DELETE')) enc.delete(String(k));
        else enc.set(String(k), String(v));
      },
    }), async () => enc.size > 0);
    assertOwnStorageModules(`a4 r2 phone ${++phoneNo}`, phoneStorageModules());
    out = {
      app: require('@/store/useAppStore').useAppStore,
      id: require('@/engines/ProfileIdentity'),
      dk: require('@/engines/DirectKeys'),
      rec: require('@/features/identityRecovery/identityRecovery'),
    };
  });
  return out;
}

async function start(disk: Disk): Promise<Booted> {
  const p = boot(disk);
  await p.app.persist.rehydrate().catch(() => undefined);
  return p;
}
const settle = () => new Promise((r) => setTimeout(r, 20));
const errorOf = (p: Promise<unknown>) => p.then(() => 'resolved', (e: Error) => String(e?.message ?? e));
const encSnap = (d: Disk) => JSON.stringify(d.enc ? [...d.enc] : null);

/**
 * A phone as a pre-A4 build left it: identity and private-message key exist, the encrypted profile never recorded the
 * identity (onboarding before 9a4708a), and no A4 marker, first-install note or store note exists.
 */
async function upgradedPreA4(d: Disk, opts: { dmKey: boolean; onboarded: boolean; storeNote?: boolean }) {
  const p = await start(d);
  const old = await p.id.profileIdentity.ensure();
  if (opts.dmKey) await p.dk.directKeys.ensure();
  p.app.getState().updateProfile({ displayName: 'Pilgrim' });
  if (opts.onboarded) p.app.getState().setOnboardingComplete(true);
  await settle();
  expect(p.app.getState().profile.userId ?? '').toBe('');
  d.async.delete(MARKER);
  d.async.delete(DM_MARKER);
  d.async.delete(PENDING);
  if (!opts.storeNote) d.async.delete(STORE_NOTE);
  if (!opts.dmKey) d.secure.delete(DM);
  expect(d.async.get(ESTABLISHED)).toBeTruthy();
  return { old, seed: d.secure.get(SEED)!, dm: d.secure.get(DM) };
}

describe('A4 r2 ProfileIdentity: an empty seed read on an upgraded phone never becomes a new identity', () => {
  it('R10: one temporary empty read on the first A4 start: no new identity, the stored seed is kept, the next start loads it', async () => {
    const d = newDisk();
    const { old, seed, dm } = await upgradedPreA4(d, { dmKey: true, onboarded: true });
    const enc = encSnap(d);
    d.seedNullReads = 1;
    d.log = [];
    const q = await start(d);
    const r = await errorOf(q.id.profileIdentity.ensure().then((x) => {
      if (x.userId !== old.userId) throw new Error(`SILENT_NEW_IDENTITY ${x.userId} replaced ${old.userId}`);
      return x;
    }));
    expect(r).not.toContain('SILENT_NEW_IDENTITY');
    expect(d.secure.get(SEED)).toBe(seed);
    expect(d.log.filter((l) => l.includes(SEED))).toEqual([]);
    await settle();
    const z = await start(d);
    expect(await z.id.profileIdentity.ensure()).toEqual(old);
    expect(await z.rec.checkIdentityRecovery()).toBeNull();
    expect(d.secure.get(DM)).toBe(dm);
    expect(encSnap(d)).toBe(enc);
  });

  it('R9: a persistent empty read: recovery required, nothing written, signing refused; once reads work the same identity loads', async () => {
    const d = newDisk();
    const { old, seed } = await upgradedPreA4(d, { dmKey: true, onboarded: true });
    const enc = encSnap(d);
    d.seedReadsNull = true;
    d.log = [];
    const q = await start(d);
    expect(await errorOf(q.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_RECOVERY_REQUIRED');
    expect(q.id.profileIdentity.userId()).toBeNull();
    await expect(q.id.signWithPersistedProfile(old.publicKeyHex, new Uint8Array([1]))).rejects.toThrow();
    await settle();
    expect(d.log).toEqual([]);
    d.seedReadsNull = false;
    expect(d.secure.get(SEED)).toBe(seed);
    expect(encSnap(d)).toBe(enc);
    const z = await start(d);
    expect(await z.id.profileIdentity.ensure()).toEqual(old);
  });

  it.each([
    ['the private-message key alone', { dmKey: true, onboarded: false, storeNote: true }],
    ['onboarding complete alone', { dmKey: false, onboarded: true, storeNote: true }],
    ['an encrypted store established before the first-install note alone', { dmKey: false, onboarded: false, storeNote: false }],
  ])('evidence %s blocks a first install on a persistent empty read (nothing written)', async (_label, opts) => {
    const d = newDisk();
    const { seed } = await upgradedPreA4(d, opts);
    d.seedReadsNull = true;
    d.log = [];
    const q = await start(d);
    expect(await errorOf(q.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_RECOVERY_REQUIRED');
    expect(await q.id.assessProfileIdentity()).toEqual({ state: 'recovery-required' });
    await q.dk.directKeys.ensure();
    await settle();
    expect(d.log).toEqual([]);
    d.seedReadsNull = false;
    expect(d.secure.get(SEED)).toBe(seed);
  });

  it('re-read before the first write: with no other evidence, one empty read never overwrites the stored seed', async () => {
    const d = newDisk();
    const p = await start(d);
    const old = await p.id.profileIdentity.ensure(); // first install, not yet recorded anywhere else
    await settle();
    d.async.delete(MARKER); // marker write lost
    const seed = d.secure.get(SEED);
    d.seedNullReads = 1;
    d.log = [];
    const q = await start(d);
    expect(await q.id.profileIdentity.ensure()).toEqual(old);
    expect(d.secure.get(SEED)).toBe(seed);
    expect(d.log.filter((l) => l.includes(SEED))).toEqual([]);
  });

  it('a confirmed recovery never writes over a seed slot that reads back non-empty (narrows OBS-3)', async () => {
    const d = newDisk();
    const p = await start(d);
    await p.id.profileIdentity.ensure();
    await settle();
    expect(d.async.get(MARKER)).toBeTruthy();
    const seed = d.secure.get(SEED);
    d.seedNullReads = 2; // ensure() sees an empty slot; confirm's assessment sees one more empty read, then the slot answers
    const q = await start(d);
    expect(await errorOf(q.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_RECOVERY_REQUIRED');
    d.log = [];
    expect(await errorOf(q.id.confirmNewProfileIdentity(true))).toContain('PROFILE_IDENTITY_NEW_NOT_ALLOWED');
    expect(d.secure.get(SEED)).toBe(seed);
    expect(d.log.filter((l) => l.includes(SEED))).toEqual([]);
  });

  it('first install still works whichever starts first, and the private-message key is created after the profile identity', async () => {
    for (const dmFirst of [true, false]) {
      const d = newDisk();
      const p = await start(d);
      expect(d.async.get(STORE_NOTE)).toBeTruthy(); // written when the encrypted store is created fresh
      if (dmFirst) await p.dk.directKeys.ensure();
      const r = await p.id.profileIdentity.ensure();
      await p.dk.directKeys.ensure();
      expect(p.dk.directKeys.publicKey()).toBeTruthy();
      await settle();
      expect(d.secure.has(SEED)).toBe(true);
      const q = await start(d);
      expect(await q.rec.checkIdentityRecovery()).toBeNull();
      expect(await q.id.profileIdentity.ensure()).toEqual(r);
    }
  });

  it('a hydrated phone with no evidence of an earlier identity still assesses as a first install', async () => {
    const d = newDisk();
    const p = await start(d);
    p.app.getState().updateProfile({ displayName: 'New' });
    await settle();
    expect(await p.id.assessProfileIdentity()).toEqual({ state: 'fresh' });
  });
});
