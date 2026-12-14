/**
 * P0-A / A4 (owner directive 2026-12-07, Stage 2): the identity recovery path. A lost or changed identity is surfaced
 * (never swallowed), a new identity needs explicit confirmation and leaves the protected store unchanged, the stored
 * profile id never stands in for a missing or different signing key (review B3), emergency calls stay reachable, and
 * the screen text exists in all 26 languages (25 drafts, D6).
 */
import * as fs from 'fs';
import * as path from 'path';
import { assertOwnStorageModules, phoneStorageModules } from './helpers/phoneIsolation';

type Disk = { secure: Map<string, string>; async: Map<string, string>; enc: Map<string, string> };
const newDisk = (): Disk => ({ secure: new Map(), async: new Map(), enc: new Map() });
const SEED = 'umrah_identity_ed25519_v10_2';
const DM = 'umrah_dm_x25519_v10_2';

let n = 0;
function boot(disk: Disk) {
  let out!: { app: any; id: any; dk: any; rec: typeof import('../src/features/identityRecovery/identityRecovery'); nf: any };
  jest.isolateModules(() => {
    jest.doMock('expo-secure-store', () => ({
      getItemAsync: jest.fn(async (k: string) => disk.secure.get(k) ?? null),
      setItemAsync: jest.fn(async (k: string, v: string) => void disk.secure.set(k, v)),
      deleteItemAsync: jest.fn(async (k: string) => void disk.secure.delete(k)),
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
    jest.doMock('@/engines/P2PMeshBridge', () => ({ p2pMeshController: { isRunning: () => false }, isMeshHeadless: () => false, SOLO_GROUP_PREFIX: 'solo:' }));
    const kv = require('@/store/secureKv');
    kv.__setSecureDbOpener(async () => ({
      execAsync: async () => undefined,
      getFirstAsync: async (sql: string, ...args: unknown[]) => {
        if (sql.includes('cipher_version')) return { cipher_version: 'a4' };
        if (!sql.startsWith('SELECT v FROM kv')) return { n: disk.enc.size };
        const v = disk.enc.get(String(args[0]));
        return v === undefined ? null : { v };
      },
      runAsync: async (sql: string, k: unknown, v: unknown) => {
        if (sql.startsWith('DELETE')) disk.enc.delete(String(k));
        else disk.enc.set(String(k), String(v));
      },
    }), async () => disk.enc.size > 0);
    assertOwnStorageModules(`recovery phone ${++n}`, phoneStorageModules());
    out = {
      app: require('@/store/useAppStore').useAppStore,
      id: require('@/engines/ProfileIdentity'),
      dk: require('@/engines/DirectKeys'),
      rec: require('@/features/identityRecovery/identityRecovery'),
      nf: require('@/features/nearby/nearbyFriends'),
    };
  });
  return out;
}
async function start(disk: Disk) {
  const p = boot(disk);
  await p.app.persist.rehydrate().catch(() => undefined);
  return p;
}
async function established(disk: Disk) {
  const p = await start(disk);
  const id = await p.id.profileIdentity.ensure();
  p.app.getState().updateProfile({ userId: id.userId, ed25519PublicKeyHex: id.publicKeyHex });
  await p.dk.directKeys.ensure();
  await new Promise((r) => setTimeout(r, 10));
  return id as { userId: string; publicKeyHex: string };
}

describe('A4 identity recovery check and explicit confirmation', () => {
  it('nothing to decide on a fresh or intact phone', async () => {
    const d = newDisk();
    expect(await (await start(d)).rec.checkIdentityRecovery()).toBeNull();
    await established(d);
    expect(await (await start(d)).rec.checkIdentityRecovery()).toBeNull();
  });

  it('a lost seed and a lost private key are surfaced; Retry after the key is back finds nothing to decide', async () => {
    const d = newDisk();
    await established(d);
    const seed = d.secure.get(SEED)!;
    const dm = d.secure.get(DM)!;
    d.secure.delete(SEED);
    d.secure.delete(DM);
    expect(await (await start(d)).rec.checkIdentityRecovery()).toEqual({ profile: 'lost', privateKey: 'lost' });
    d.secure.set(SEED, seed);
    d.secure.set(DM, dm);
    expect(await (await start(d)).rec.checkIdentityRecovery()).toBeNull();
  });

  it('without confirmation nothing is created; with it a new identity is made and the protected store is unchanged', async () => {
    const d = newDisk();
    const old = await established(d);
    d.secure.delete(SEED);
    d.secure.delete(DM);
    const encBefore = JSON.stringify([...d.enc]);
    const p = await start(d);
    expect(await p.rec.confirmIdentityRecovery(false)).toBe(false);
    expect(d.secure.has(SEED)).toBe(false);
    expect(d.secure.has(DM)).toBe(false);
    // A5 r6 owner decision 2026-12-08 (STRICT A5-BIND-1, C3/C4). Unsafe prior assumption: that the confirmation may create
    // a new identity while the encrypted profile records the lost one (a confirmation authorising a key mismatch). Now
    // refused, nothing created or written; the A4 flow is kept for a profile that never recorded an identity.
    // Original: decision/a4-original/.
    expect(await p.rec.confirmIdentityRecovery(true)).toBe(false);
    expect(d.secure.has(SEED)).toBe(false);
    expect(JSON.stringify([...d.enc])).toBe(encBefore);
    p.app.getState().updateProfile({ userId: '', ed25519PublicKeyHex: '' });
    for (let i = 0; i < 100 && JSON.stringify([...d.enc]).includes(old.publicKeyHex); i++) await new Promise((r) => setTimeout(r, 10));
    const unrecorded = JSON.stringify([...d.enc]);
    const p2 = await start(d);
    expect(await p2.rec.confirmIdentityRecovery(true)).toBe(true);
    expect(JSON.stringify([...d.enc])).toBe(unrecorded);
    const after = await start(d);
    expect(await after.rec.checkIdentityRecovery()).toBeNull();
    expect((await after.id.profileIdentity.ensure()).userId).not.toBe(old.userId);
    expect(p.rec.identityProblemReport({ profile: 'lost', privateKey: null }, '1.0')).not.toMatch(/[0-9a-f]{32}|HUR-/);
  });
});

describe('A4 review B3: the stored profile id never stands in for a missing or different signing key', () => {
  it('while recovery is needed the stale stored id is not ours; with another key loaded only the signed id is ours', async () => {
    const d = newDisk();
    const old = await established(d);
    d.secure.delete(SEED);
    const p = await start(d);
    await expect(p.id.profileIdentity.ensure()).rejects.toThrow('PROFILE_IDENTITY_RECOVERY_REQUIRED');
    expect(p.app.getState().profile.userId).toBe(old.userId);
    expect(p.nf.isMyUserId(old.userId)).toBe(false);
    expect(p.nf.myUserId()).toBe('');
    // A5 r6 owner decision 2026-12-08 (STRICT A5-BIND-1, C3). Unsafe prior assumption: that another key may be loaded
    // next to the stale stored id of the lost one (a key the profile record contradicts). That state is now never
    // reached: the confirmation is refused and nothing is ours. With a profile that records no identity, only the
    // signed id of the new key is ours, as before. Original: decision/a4-original/.
    await expect(p.id.confirmNewProfileIdentity(true)).rejects.toThrow('PROFILE_IDENTITY_BINDING_MISMATCH');
    expect(p.id.profileIdentity.userId()).toBeNull();
    expect(p.nf.isMyUserId(old.userId)).toBe(false);
    expect(p.nf.myUserId()).toBe('');
    p.app.getState().updateProfile({ userId: '', ed25519PublicKeyHex: '' });
    await new Promise((r) => setTimeout(r, 20));
    await p.id.confirmNewProfileIdentity(true);
    const fresh = p.id.profileIdentity.userId();
    expect(fresh).toMatch(/^HUR-/);
    expect(p.nf.isMyUserId(old.userId)).toBe(false);
    expect(p.nf.isMyUserId(fresh)).toBe(true);
    expect(p.nf.myUserId()).toBe(fresh);
  });
});

describe('A4 recovery screen wiring and text', () => {
  const root = path.join(__dirname, '..');
  it('mounted inside the secure boot and hydration gates, before the app runtime; emergency calls, Retry, explicit confirmation and "later" are on the screen', () => {
    const layout = fs.readFileSync(path.join(root, 'app/_layout.tsx'), 'utf8');
    expect(layout).toMatch(/<SecureBootstrapGate>\s*<HydrationGate>\s*<IdentityRecoveryGate>[\s\S]*<AppRuntime \/>[\s\S]*<\/IdentityRecoveryGate>\s*<\/HydrationGate>/);
    const gate = fs.readFileSync(path.join(root, 'src/components/IdentityRecoveryGate.tsx'), 'utf8');
    expect(gate).toContain('tel:${n}');
    expect(gate).toContain('degradedSosNumbers');
    expect(gate).toMatch(/Alert\.alert\(s\.warnTitle, s\.warnBody/);
    expect(gate).toContain('confirmIdentityRecovery(true)');
    expect(gate).not.toMatch(/encrypted (offline )?SOS/i);
  });

  it('all 26 languages have every string; only English is reviewed (others show the draft label)', () => {
    const { IDENTITY_GATE_STRINGS } = jest.requireActual('../src/i18n/identityGateStrings');
    const { storageGateIsDraft } = jest.requireActual('../src/i18n/storageGateStrings');
    const langs = Object.keys(IDENTITY_GATE_STRINGS);
    expect(langs).toHaveLength(26);
    const keys = Object.keys(IDENTITY_GATE_STRINGS.en);
    for (const l of langs) {
      for (const k of keys) expect(String(IDENTITY_GATE_STRINGS[l][k]).trim().length).toBeGreaterThan(0);
      expect(storageGateIsDraft(l)).toBe(l !== 'en');
    }
    expect(Object.values(IDENTITY_GATE_STRINGS.en).join(" ")).not.toMatch(/deleted for good|permanently lost|SOS/i);
  });
});
