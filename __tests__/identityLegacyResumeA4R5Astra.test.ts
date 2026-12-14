/**
 * A4 r5 (owner authorization 2026-12-07 "final A4 security correction", verbatim in
 * work/astra-final-integration/OWNER-AUTHORIZATION-2026-12-07-A4-FINAL-CORRECTION.md). Primary acceptance rule: an
 * identity must never be active or usable unless its continuity and secure persistence have been verified.
 *
 * Regressions for the review r4 defects (Hajj probes Q1/Q2/Q3, RoamMesh probes A1/A2/B3/H1):
 *  D-A4-1 a pre-A4 profile seed with no identity marker was activated, signed with and advertised (profile QR) while the
 *         encrypted store was locked (the 'unverified' branch);
 *  D-A4-2 a pre-A4 private-message key with no marker was loaded, published and permanently marked while locked;
 *  D-A4-3 the background (headless) resume started identity loading after its 5 s hydration waits with no gate;
 *  D-A4-4 confirmNewDirectKey (and the resumed first-install key) activated a key without checking the encrypted store
 *         again at the point of activation (time-of-check/time-of-use).
 * Plus the required coverage: legacy installs without markers, locked storage with an accessible Keystore key,
 * signing-key/profile mismatch, private-key activation, foreground and background resume, relocking during
 * initialisation, interrupted first install, failed persistence, restart continuity, and four isolated phones.
 *
 * Real production modules (ProfileIdentity, DirectKeys, identityRecovery, secureKv, useAppStore, secureBoot,
 * headlessResume); one module registry per simulated phone (helpers/phoneIsolation). Only the platform is simulated:
 * the Keystore (expo-secure-store), AsyncStorage and the SQLCipher store (null while locked). The radio engine is an
 * inert stand-in in the background-resume cases.
 */
import * as fs from 'fs';
import * as path from 'path';
import { assertOwnStorageModules, phoneStorageModules } from './helpers/phoneIsolation';

type Disk = {
  secure: Map<string, string>;
  async: Map<string, string>;
  /** The encrypted (SQLCipher) store; null while it is locked. */
  enc: Map<string, string> | null;
  keystoreWritesFail?: boolean;
  afterSecureSet?: (k: string) => void;
  failAsyncWritesOf?: string;
  failEncWritesOf?: string;
  /** Simulated process death: the Nth write (any store) and everything after it fails until the next start. */
  crashAtWrite?: number;
  writes: number;
  dead: boolean;
  log: string[];
};
const newDisk = (encrypted = true): Disk => ({ secure: new Map(), async: new Map(), enc: encrypted ? new Map() : null, writes: 0, dead: false, log: [] });
const SEED = 'umrah_identity_ed25519_v10_2';
const MARKER = 'smartpath_profile_identity_marker_v1';
const DM = 'umrah_dm_x25519_v10_2';
const DM_MARKER = 'smartpath_dm_key_marker_v1';
const ACTIVATION_PENDING = 'smartpath_profile_identity_activation_pending_v1';
const ACTIVATION_RECORD = 'smartpath_profile_identity_activated_v1';
const FIRST_DM_PENDING = 'smartpath_dm_key_first_install_pending_v1';
const KEYSTORE_PROBE = 'smartpath_identity_keystore_probe_v1';
const DM_REPLACED = 'smartpath_dm_key_replaced_';
const LEGACY_SEED = '0c'.repeat(32);
const OTHER_SEED = '5a'.repeat(32);
const LEGACY_DM = Buffer.from(new Uint8Array(32).fill(0x33)).toString('base64');

const readSrc = (f: string) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const HAS_SEED_EXPORT = /export async function exportProfileSeedHex/.test(readSrc('src/engines/ProfileIdentity.ts'));
const HEADLESS_ATTACHES_NEARBY = /ensureNearbyChannel\(\)/.test(readSrc('src/engines/headlessResume.ts'));

class Killed extends Error {}
function write(d: Disk, what: string): void {
  if (d.dead) throw new Killed('process killed');
  d.writes += 1;
  d.log.push(what);
  if (d.crashAtWrite !== undefined && d.writes >= d.crashAtWrite) {
    d.dead = true;
    throw new Killed('process killed');
  }
}
function read(d: Disk): void {
  if (d.dead) throw new Killed('process killed');
}

function installMocks(d: Disk) {
  jest.doMock('expo-secure-store', () => ({
    getItemAsync: jest.fn(async (k: string) => {
      read(d);
      return d.secure.get(k) ?? null;
    }),
    setItemAsync: jest.fn(async (k: string, v: string) => {
      write(d, `secure.set ${k}`);
      if (d.keystoreWritesFail) throw new Error('keystore unavailable');
      d.secure.set(k, v);
      d.afterSecureSet?.(k);
    }),
    deleteItemAsync: jest.fn(async (k: string) => {
      write(d, `secure.del ${k}`);
      d.secure.delete(k);
    }),
    AFTER_FIRST_UNLOCK: 1,
  }));
  jest.doMock('@react-native-async-storage/async-storage', () => {
    const api = {
      getItem: jest.fn(async (k: string) => {
        read(d);
        return d.async.get(k) ?? null;
      }),
      setItem: jest.fn(async (k: string, v: string) => {
        write(d, `async.set ${k}`);
        if (d.failAsyncWritesOf === k) throw new Error('storage full');
        d.async.set(k, v);
      }),
      removeItem: jest.fn(async (k: string) => {
        write(d, `async.del ${k}`);
        d.async.delete(k);
      }),
      getAllKeys: jest.fn(async () => [...d.async.keys()]),
      multiGet: jest.fn(async (ks: string[]) => ks.map((k) => [k, d.async.get(k) ?? null])),
      multiSet: jest.fn(async (kv: [string, string][]) => kv.forEach(([k, v]) => d.async.set(k, v))),
      multiRemove: jest.fn(async (ks: string[]) => ks.forEach((k) => d.async.delete(k))),
      clear: jest.fn(async () => d.async.clear()),
    };
    return { __esModule: true, default: api, ...api };
  });
}

/** Points this phone's secure store at the disk: the encrypted map when unlocked, an opener that fails when locked. */
function setOpener(kv: any, d: Disk) {
  const enc = d.enc;
  if (enc) {
    kv.__setSecureDbOpener(async () => ({
      execAsync: async () => read(d),
      getFirstAsync: async (sql: string, ...args: unknown[]) => {
        read(d);
        if (sql.includes('cipher_version')) return { cipher_version: 'a4r5' };
        if (!sql.startsWith('SELECT v FROM kv')) return { n: enc.size };
        const v = enc.get(String(args[0]));
        return v === undefined ? null : { v };
      },
      runAsync: async (sql: string, k: unknown, v: unknown) => {
        write(d, `enc ${String(k)}`);
        if (d.failEncWritesOf === String(k)) throw new Error('disk full');
        if (sql.startsWith('DELETE')) enc.delete(String(k));
        else enc.set(String(k), String(v));
      },
    }), async () => enc.size > 0);
  } else {
    kv.__setSecureDbOpener(async () => {
      throw new Error('encrypted storage locked');
    }, async () => false);
  }
}

interface Booted {
  kv: any;
  app: any;
  dk: typeof import('../src/engines/DirectKeys');
  id: typeof import('../src/engines/ProfileIdentity');
  rec: typeof import('../src/features/identityRecovery/identityRecovery');
}

let phoneNo = 0;
function boot(d: Disk, extra?: () => void): Booted {
  let out!: Booted;
  jest.isolateModules(() => {
    installMocks(d);
    extra?.();
    const kv = require('@/store/secureKv');
    setOpener(kv, d);
    assertOwnStorageModules(`a4 r5 phone ${++phoneNo}`, phoneStorageModules());
    out = {
      kv,
      app: require('@/store/useAppStore').useAppStore,
      id: require('@/engines/ProfileIdentity'),
      dk: require('@/engines/DirectKeys'),
      rec: require('@/features/identityRecovery/identityRecovery'),
    };
  });
  return out;
}

async function start(d: Disk): Promise<Booted> {
  d.dead = false;
  d.crashAtWrite = undefined;
  const p = boot(d);
  await p.app.persist.rehydrate().catch(() => undefined);
  return p;
}
const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const errorOf = (p: Promise<unknown>) => p.then(() => 'resolved', (e: Error) => String(e?.message ?? e));
const profile = { displayName: 'Amina', name: 'Amina', role: 'pilgrim', memberId: 7, groupId: 'g1' } as any;

/** The encrypted store stops opening in this running process (the phone locked again). */
function lockNow(p: Booted, d: Disk) {
  d.enc = null;
  setOpener(p.kv, d);
}
/** The encrypted store opens again in this running process (the user unlocked and tapped Retry). */
function unlockNow(p: Booted, d: Disk, enc: Map<string, string>) {
  d.enc = enc;
  setOpener(p.kv, d);
}

const pubOf = (p: Booted, seedHex: string) => p.id.generateEd25519KeyPair(Uint8Array.from(Buffer.from(seedHex, 'hex'))).publicKeyHex;
const uidOf = (p: Booted, seedHex: string) => p.id.deriveUserIdFromPublicKeyHex(pubOf(p, seedHex));
const dmPubOf = (b64: string) => (require('../src/mesh/DirectCrypto') as typeof import('../src/mesh/DirectCrypto')).publicKeyFromPrivate(new Uint8Array(Buffer.from(b64, 'base64')));

/** Nothing about an identity is exposed, advertised or usable on this booted phone. */
async function expectNoActiveIdentity(p: Booted, d: Disk) {
  expect(p.id.profileIdentity.userId()).toBeNull();
  expect(p.id.profileIdentity.publicKeyHex()).toBeNull();
  expect(p.id.profileIdentity.signDetached('x')).toBeNull();
  expect(p.id.profileIdentity.buildMyProfileQr(profile, null)).toBeNull();
  expect(p.dk.directKeys.publicKey()).toBeNull();
  expect(p.dk.directKeys.hasDurableIdentity()).toBe(false);
  if (d.secure.has(SEED)) {
    const was = d.dead;
    d.dead = false;
    await expect(p.id.signWithPersistedProfile('00'.repeat(32), new Uint8Array([1]))).rejects.toThrow();
    d.dead = was;
  }
}

/** The encrypted profile of this phone records a signing key / user id (as onboarding did on 9a4708a+ builds). */
async function recordProfile(p: Booted, d: Disk, keyHex: string, userId: string) {
  p.app.setState((s: any) => ({ profile: { ...s.profile, ed25519PublicKeyHex: keyHex, userId }, onboardingComplete: true }));
  for (let i = 0; i < 50 && ![...(d.enc?.values() ?? [])].some((v) => v.includes(keyHex)); i++) await settle(10);
  expect([...d.enc!.values()].some((v) => v.includes(keyHex))).toBe(true);
}
const recordedProfileKey = (p: Booted) => p.app.getState().profile?.ed25519PublicKeyHex;

// ---------------------------------------------------------------------------------------------------------------------
describe('A4 r5 legacy installations without identity markers, locked storage with an accessible Keystore key', () => {
  it('L1 (D-A4-1, r4 Q1/A1) a pre-A4 seed while the encrypted store is locked: not active, never signs, advertises or leaves the phone; nothing written', async () => {
    const d = newDisk(false);
    d.secure.set(SEED, LEGACY_SEED);
    const p = await start(d);
    expect(await errorOf(p.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_UNAVAILABLE');
    await expectNoActiveIdentity(p, d);
    expect(await errorOf(p.id.readPersistedProfilePublicKey())).toContain('PROFILE_IDENTITY_UNAVAILABLE');
    if (HAS_SEED_EXPORT) expect(await errorOf((p.id as any).exportProfileSeedHex())).toContain('PROFILE_IDENTITY_UNAVAILABLE');
    expect(await p.rec.checkIdentityStartup(3000)).toEqual({ kind: 'unavailable' });
    expect(p.id.profileIdentity.userId()).toBeNull();
    expect(d.secure.get(SEED)).toBe(LEGACY_SEED);
    expect(d.async.has(MARKER)).toBe(false);
    expect(d.async.has(ACTIVATION_PENDING)).toBe(false);
    expect(d.log.filter((w) => w === `secure.set ${SEED}`)).toEqual([]);
  }, 20000);

  it('L2 (D-A4-2, r4 Q3/A2) a pre-A4 seed and a pre-A4 private-message key while locked: the key is not loaded, published, exported or marked', async () => {
    const d = newDisk(false);
    d.secure.set(SEED, LEGACY_SEED);
    d.secure.set(DM, LEGACY_DM);
    const p = await start(d);
    await p.dk.directKeys.ensure();
    expect(p.dk.directKeys.publicKey()).toBeNull();
    expect(p.dk.directKeys.hasDurableIdentity()).toBe(false);
    expect(p.dk.directKeys.identityPrivate()).toBeNull();
    expect(p.dk.directKeys.seal('hi', 1, 2, dmPubOf(LEGACY_DM))).toBeNull();
    expect(d.async.has(DM_MARKER)).toBe(false);
    expect(await errorOf(p.dk.exportDirectPrivateKeyB64())).toContain('DM_KEY_UNVERIFIED');
    expect((await p.rec.checkIdentityStartup(3000)).kind).toBe('unavailable');
    await expectNoActiveIdentity(p, d);
    expect(d.secure.get(SEED)).toBe(LEGACY_SEED);
    expect(d.secure.get(DM)).toBe(LEGACY_DM);
    expect(d.async.has(DM_MARKER)).toBe(false);
  }, 20000);

  it('L3 after unlocking, the same legacy phone resumes the SAME identity and key, records them, and keeps them across restarts', async () => {
    const d = newDisk(false);
    d.secure.set(SEED, LEGACY_SEED);
    d.secure.set(DM, LEGACY_DM);
    const locked = await start(d);
    expect((await locked.rec.checkIdentityStartup(3000)).kind).toBe('unavailable');
    d.enc = new Map();
    const p = await start(d);
    expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(p.id.profileIdentity.userId()).toBe(uidOf(p, LEGACY_SEED));
    expect(p.dk.directKeys.publicKey()).toBe(dmPubOf(LEGACY_DM));
    expect(d.secure.get(SEED)).toBe(LEGACY_SEED);
    expect(d.secure.get(DM)).toBe(LEGACY_DM);
    const marker = p.id.identityMarkerFor(pubOf(p, LEGACY_SEED));
    expect(d.async.get(MARKER)).toBe(marker);
    expect(d.enc!.get(ACTIVATION_RECORD)).toBe(marker);
    expect(d.async.get(DM_MARKER)).toBe(p.dk.dmKeyMarkerFor(dmPubOf(LEGACY_DM)));
    expect(await p.dk.exportDirectPrivateKeyB64()).toBe(LEGACY_DM);
    if (HAS_SEED_EXPORT) expect(await (p.id as any).exportProfileSeedHex()).toBe(LEGACY_SEED);
    for (let i = 0; i < 2; i++) {
      const q = await start(d);
      expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
      expect(q.id.profileIdentity.userId()).toBe(uidOf(p, LEGACY_SEED));
      expect(q.dk.directKeys.publicKey()).toBe(dmPubOf(LEGACY_DM));
    }
  }, 30000);
});

// ---------------------------------------------------------------------------------------------------------------------
describe('A4 r5 signing-key / profile mismatch: identity recovery, neither record overwritten', () => {
  async function legacyWithRecordedProfile(keyHex: (p: Booted) => string, userId: (p: Booted) => string) {
    const d = newDisk(true);
    const p0 = await start(d);
    await recordProfile(p0, d, keyHex(p0), userId(p0));
    d.secure.set(SEED, LEGACY_SEED);
    d.secure.set(DM, LEGACY_DM);
    return d;
  }

  it('M1 (r4 Q2) the encrypted profile records another signing key: locked → nothing active; unlocked → recovery (changed); seed, profile and DM key untouched', async () => {
    const d = await legacyWithRecordedProfile((p) => pubOf(p, OTHER_SEED), (p) => uidOf(p, OTHER_SEED));
    const enc = d.enc!;
    d.enc = null;
    const locked = await start(d);
    expect(await errorOf(locked.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_UNAVAILABLE');
    await locked.dk.directKeys.ensure();
    await expectNoActiveIdentity(locked, d);
    // The verdict itself is decided from the encrypted profile alone (a mismatch never activates anything).
    const verdict = await locked.id.assessProfileIdentity(async () => ({ hydrated: true, profileKeyHex: pubOf(locked, OTHER_SEED), userId: '' }));
    expect(verdict.state).toBe('changed');
    d.enc = enc;
    const p = await start(d);
    const r = await p.rec.checkIdentityStartup(5000);
    expect(r).toEqual({ kind: 'needed', need: { profile: 'changed', privateKey: null } });
    await expectNoActiveIdentity(p, d);
    expect(d.secure.get(SEED)).toBe(LEGACY_SEED);
    expect(d.secure.get(DM)).toBe(LEGACY_DM);
    expect(d.async.has(MARKER)).toBe(false);
    expect(d.async.has(DM_MARKER)).toBe(false);
    expect(recordedProfileKey(p)).toBe(pubOf(p, OTHER_SEED));
    expect(enc.has(ACTIVATION_RECORD)).toBe(false);
  }, 20000);

  it('M2 the encrypted profile records another user id (no key): recovery (changed), nothing active or written', async () => {
    const d = await legacyWithRecordedProfile(() => '', (p) => uidOf(p, OTHER_SEED));
    const p = await start(d);
    expect((await p.rec.checkIdentityStartup(5000)).kind).toBe('needed');
    await expectNoActiveIdentity(p, d);
    expect(d.async.has(MARKER)).toBe(false);
    expect(d.secure.get(SEED)).toBe(LEGACY_SEED);
  }, 20000);

  it('M3 the encrypted activation record names another identity: recovery (changed), the record is kept', async () => {
    const d = newDisk(true);
    const p0 = await start(d);
    const otherMarker = p0.id.identityMarkerFor(pubOf(p0, OTHER_SEED));
    d.enc!.set(ACTIVATION_RECORD, otherMarker);
    d.secure.set(SEED, LEGACY_SEED);
    d.secure.set(DM, LEGACY_DM);
    const p = await start(d);
    expect(await errorOf(p.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED');
    expect((await p.rec.checkIdentityStartup(5000)).kind).toBe('needed');
    await expectNoActiveIdentity(p, d);
    expect(d.enc!.get(ACTIVATION_RECORD)).toBe(otherMarker);
    expect(d.async.has(MARKER)).toBe(false);
  }, 20000);

  it('M4 the encrypted profile records THIS signing key and user id: verified, resumed, marker written', async () => {
    const d = await legacyWithRecordedProfile((p) => pubOf(p, LEGACY_SEED), (p) => uidOf(p, LEGACY_SEED));
    const p = await start(d);
    expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(p.id.profileIdentity.userId()).toBe(uidOf(p, LEGACY_SEED));
    expect(d.async.get(MARKER)).toBe(p.id.identityMarkerFor(pubOf(p, LEGACY_SEED)));
    expect(p.dk.directKeys.publicKey()).toBe(dmPubOf(LEGACY_DM));
  }, 20000);

  it('M5 only the user accepts the stored seed after a mismatch (unlocked); the profile record of the other key is kept, nothing replaced', async () => {
    const d = await legacyWithRecordedProfile((p) => pubOf(p, OTHER_SEED), (p) => uidOf(p, OTHER_SEED));
    const p = await start(d);
    expect((await p.rec.checkIdentityStartup(5000)).kind).toBe('needed');
    // A5 r6 owner decision 2026-12-08 (STRICT A5-BIND-1, C1-C4). Unsafe prior assumption: that the user alone may accept a
    // stored seed next to a profile that records ANOTHER signing key, and then run with that mixed identity (seed of one
    // key, profile record of the other: the R2 shape). Now the confirmation is refused, nothing is written, nothing is
    // active, and seed, DM key and the other key's profile record are all kept (protected recovery). Original:
    // decision/a4-original/.
    const before = JSON.stringify({ secure: [...d.secure].filter(([k]) => k !== 'smartpath_identity_keystore_probe_v1'), async: [...d.async], enc: [...(d.enc ?? new Map())] });
    expect(await p.rec.confirmIdentityRecovery(true)).toBe(false);
    expect(p.id.profileIdentity.userId()).toBeNull();
    expect(d.secure.get(SEED)).toBe(LEGACY_SEED);
    expect(d.secure.get(DM)).toBe(LEGACY_DM);
    expect(JSON.stringify({ secure: [...d.secure].filter(([k]) => k !== 'smartpath_identity_keystore_probe_v1'), async: [...d.async], enc: [...(d.enc ?? new Map())] })).toBe(before);
    const q = await start(d);
    expect((await q.rec.checkIdentityStartup(5000)).kind).toBe('needed');
    await expectNoActiveIdentity(q, d);
    expect(recordedProfileKey(q)).toBe(pubOf(q, OTHER_SEED));
  }, 20000);
});

// ---------------------------------------------------------------------------------------------------------------------
describe('A4 r5 private-message key activation', () => {
  it('P1 a pre-A4 private-message key is not loaded or marked while the profile identity is not validated (changed), even unlocked', async () => {
    const d = newDisk(true);
    const p0 = await start(d);
    await recordProfile(p0, d, pubOf(p0, OTHER_SEED), uidOf(p0, OTHER_SEED));
    d.secure.set(SEED, LEGACY_SEED);
    d.secure.set(DM, LEGACY_DM);
    const p = await start(d);
    await p.dk.directKeys.ensure();
    expect(p.dk.directKeys.publicKey()).toBeNull();
    expect(d.async.has(DM_MARKER)).toBe(false);
  }, 20000);

  async function establishedThenDmLost() {
    const d = newDisk();
    const p = await start(d);
    expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const old = { id: p.id.profileIdentity.userId(), pub: p.dk.directKeys.publicKey(), dmMarker: d.async.get(DM_MARKER) };
    await settle();
    d.secure.delete(DM);
    const q = await start(d);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'needed', need: { profile: null, privateKey: 'lost' } });
    return { d, q, old };
  }

  it('P2 (D-A4-4, r4 B3) confirmed new key: the store locks right after the key is written → refused, not published, old marker kept; after unlocking the user finishes with that same key', async () => {
    const { d, q, old } = await establishedThenDmLost();
    const enc = d.enc!;
    d.afterSecureSet = (k) => { if (k === DM) { d.afterSecureSet = undefined; lockNow(q, d); } };
    expect(await q.rec.confirmIdentityRecovery(true)).toBe(false);
    expect(q.dk.directKeys.publicKey()).toBeNull();
    expect(q.dk.directKeys.hasDurableIdentity()).toBe(false);
    expect(d.async.get(DM_MARKER)).toBe(old.dmMarker);
    expect([...d.async.entries()].some(([k, v]) => k.startsWith(DM_REPLACED) && v === old.dmMarker)).toBe(true);
    const written = d.secure.get(DM)!;
    expect(written).toBeTruthy();
    const y = await start(d); // still locked: the new key is never active
    await y.dk.directKeys.ensure();
    expect(y.dk.directKeys.publicKey() === null || y.dk.directKeys.publicKey() === old.pub).toBe(true);
    d.enc = enc;
    const z = await start(d);
    const r = await z.rec.checkIdentityStartup(5000);
    expect(r).toEqual({ kind: 'needed', need: { profile: null, privateKey: 'changed' } });
    expect(await z.rec.confirmIdentityRecovery(true)).toBe(true);
    expect(z.dk.directKeys.publicKey()).toBe(dmPubOf(written));
    expect(d.secure.get(DM)).toBe(written); // never overwritten, never a second new key
    const w = await start(d);
    expect(await w.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(w.dk.directKeys.publicKey()).toBe(dmPubOf(written));
  }, 30000);

  it('P3 confirmed new key: the store locks after the availability check, before the key is written → no key written or active', async () => {
    const { d, q, old } = await establishedThenDmLost();
    d.afterSecureSet = (k) => { if (k === KEYSTORE_PROBE) { d.afterSecureSet = undefined; lockNow(q, d); } };
    expect(await q.rec.confirmIdentityRecovery(true)).toBe(false);
    expect(d.secure.has(DM)).toBe(false);
    expect(q.dk.directKeys.publicKey()).toBeNull();
    expect(d.async.get(DM_MARKER)).toBe(old.dmMarker);
  }, 20000);

  it('P4 (D-A4-4) interrupted first install: restart between the profile activation and the first key\'s marker, store LOCKED → key not active; unlocked → that same key is activated', async () => {
    const probe = newDisk();
    expect(await (await start(probe)).rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const at = probe.log.indexOf(`async.set ${DM_MARKER}`) + 1;
    expect(at).toBeGreaterThan(0);
    const d = newDisk();
    const p = await start(d);
    d.crashAtWrite = at;
    await p.rec.checkIdentityStartup(5000);
    expect(d.secure.has(DM)).toBe(true);
    expect(d.async.has(DM_MARKER)).toBe(false);
    expect(d.async.has(FIRST_DM_PENDING)).toBe(true);
    const key = d.secure.get(DM)!;
    const enc = d.enc!;
    d.enc = null;
    const y = await start(d);
    await y.dk.directKeys.ensure();
    expect(y.dk.directKeys.publicKey()).toBeNull();
    expect(d.async.has(DM_MARKER)).toBe(false);
    expect((await y.rec.checkIdentityStartup(3000)).kind).not.toBe('ok');
    d.enc = enc;
    const z = await start(d);
    expect(await z.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(z.dk.directKeys.publicKey()).toBe(dmPubOf(key));
    expect(d.secure.get(DM)).toBe(key);
    expect(d.async.has(FIRST_DM_PENDING)).toBe(false);
  }, 30000);
});

// ---------------------------------------------------------------------------------------------------------------------
describe('A4 r5 relocking during initialisation', () => {
  it('R1 legacy phone: the store opened for hydration, then locks before the identity check → not active, nothing written; Retry after unlocking resumes the same identity', async () => {
    const d = newDisk(true);
    d.secure.set(SEED, LEGACY_SEED);
    d.secure.set(DM, LEGACY_DM);
    const p = await start(d);
    const enc = d.enc!;
    lockNow(p, d);
    expect(await errorOf(p.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_UNAVAILABLE');
    await p.dk.directKeys.ensure();
    await expectNoActiveIdentity(p, d);
    expect(d.async.has(MARKER)).toBe(false);
    expect(d.async.has(DM_MARKER)).toBe(false);
    unlockNow(p, d, enc);
    expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(p.id.profileIdentity.userId()).toBe(uidOf(p, LEGACY_SEED));
    expect(p.dk.directKeys.publicKey()).toBe(dmPubOf(LEGACY_DM));
  }, 20000);

  it('R2 legacy private-message key: the store locks after the profile identity was verified, before the key is marked → key not loaded or marked', async () => {
    const d = newDisk(true);
    d.secure.set(SEED, LEGACY_SEED);
    d.secure.set(DM, LEGACY_DM);
    const p = await start(d);
    await p.id.profileIdentity.ensure();
    lockNow(p, d);
    await p.dk.directKeys.ensure();
    expect(p.dk.directKeys.publicKey()).toBeNull();
    expect(d.async.has(DM_MARKER)).toBe(false);
    expect(d.secure.get(DM)).toBe(LEGACY_DM);
  }, 20000);

  it('R3 first install: the store locks right after the seed is written → nothing active; locked restart nothing; unlocked restart activates the SAME seed', async () => {
    const d = newDisk(true);
    const enc = d.enc!;
    const p = await start(d);
    d.afterSecureSet = (k) => { if (k === SEED) { d.afterSecureSet = undefined; lockNow(p, d); } };
    expect(await errorOf(p.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_UNAVAILABLE');
    await p.dk.directKeys.ensure();
    await expectNoActiveIdentity(p, d);
    const seed = d.secure.get(SEED);
    expect(seed).toMatch(/^[0-9a-f]{64}$/);
    expect(d.async.has(MARKER)).toBe(false); // the encrypted store is checked BEFORE the marker
    const y = await start(d);
    expect((await y.rec.checkIdentityStartup(3000)).kind).not.toBe('ok');
    await expectNoActiveIdentity(y, d);
    d.enc = enc;
    const z = await start(d);
    expect(await z.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(d.secure.get(SEED)).toBe(seed);
    expect(d.async.has(ACTIVATION_PENDING)).toBe(false);
  }, 20000);

  it('R4 first install: the store locks after the availability check, before the seed would be written → no seed exists, nothing active', async () => {
    const d = newDisk(true);
    const p = await start(d);
    d.afterSecureSet = (k) => { if (k === KEYSTORE_PROBE) { d.afterSecureSet = undefined; lockNow(p, d); } };
    expect(await errorOf(p.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_UNAVAILABLE');
    expect(d.secure.has(SEED)).toBe(false);
    await expectNoActiveIdentity(p, d);
  }, 20000);
});

// ---------------------------------------------------------------------------------------------------------------------
describe('A4 r5 interrupted first install, failed persistence, restart continuity', () => {
  it('I1 process death at every write of a first install; restart LOCKED: only a fully activated identity may load; unlocked: one identity that stays across restarts', async () => {
    const probe = newDisk();
    const w0 = probe.writes;
    expect(await (await start(probe)).rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const total = probe.writes - w0;
    expect(total).toBeGreaterThan(5);
    for (let n = 1; n <= total; n++) {
      const d = newDisk();
      const enc = d.enc!;
      const p = await start(d);
      d.crashAtWrite = d.writes + n;
      await p.rec.checkIdentityStartup(5000).catch(() => undefined);
      const seedAfterCrash = d.secure.get(SEED);
      d.enc = null;
      const y = await start(d);
      await y.rec.checkIdentityStartup(3000);
      const pk = y.id.profileIdentity.publicKeyHex();
      if (pk !== null) {
        // Only an identity whose activation completed before the crash (marker + encrypted record, no pending note).
        expect({ n, done: d.async.get(MARKER) === y.id.identityMarkerFor(pk) && enc.get(ACTIVATION_RECORD) === d.async.get(MARKER) && !d.async.has(ACTIVATION_PENDING) })
          .toEqual({ n, done: true });
      }
      const dmPub = y.dk.directKeys.publicKey();
      if (dmPub !== null) expect({ n, marked: d.async.get(DM_MARKER) === y.dk.dmKeyMarkerFor(dmPub) }).toEqual({ n, marked: true });
      d.enc = enc;
      const z = await start(d);
      expect({ n, r: await z.rec.checkIdentityStartup(5000) }).toEqual({ n, r: { kind: 'ok' } });
      if (seedAfterCrash !== undefined) expect({ n, sameSeed: d.secure.get(SEED) }).toEqual({ n, sameSeed: seedAfterCrash });
      const uid = z.id.profileIdentity.userId();
      const dm = z.dk.directKeys.publicKey();
      const w = await start(d);
      expect({ n, r: await w.rec.checkIdentityStartup(5000), uid: w.id.profileIdentity.userId(), dm: w.dk.directKeys.publicKey() })
        .toEqual({ n, r: { kind: 'ok' }, uid, dm });
    }
  }, 180000);

  it('F1 legacy adoption: the identity marker cannot be stored → not active; the next start resumes the same identity', async () => {
    const d = newDisk(true);
    d.secure.set(SEED, LEGACY_SEED);
    d.secure.set(DM, LEGACY_DM);
    d.failAsyncWritesOf = MARKER;
    const p = await start(d);
    expect(await errorOf(p.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_UNAVAILABLE');
    await p.dk.directKeys.ensure();
    await expectNoActiveIdentity(p, d);
    d.failAsyncWritesOf = undefined;
    const q = await start(d);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(q.id.profileIdentity.userId()).toBe(uidOf(q, LEGACY_SEED));
  }, 20000);

  it('F2 legacy adoption: the encrypted activation record cannot be stored → not active; the next start resumes', async () => {
    const d = newDisk(true);
    d.secure.set(SEED, LEGACY_SEED);
    d.secure.set(DM, LEGACY_DM);
    d.failEncWritesOf = ACTIVATION_RECORD;
    const p = await start(d);
    expect(await errorOf(p.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_UNAVAILABLE');
    await p.dk.directKeys.ensure();
    expect(p.id.profileIdentity.userId()).toBeNull();
    expect(p.dk.directKeys.publicKey()).toBeNull();
    expect(d.enc!.has(ACTIVATION_RECORD)).toBe(false);
    d.failEncWritesOf = undefined;
    const q = await start(d);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(q.id.profileIdentity.userId()).toBe(uidOf(q, LEGACY_SEED));
  }, 20000);

  it('F3 legacy private-message key: its marker cannot be stored → not loaded; the next start loads the same key', async () => {
    const d = newDisk(true);
    d.secure.set(SEED, LEGACY_SEED);
    d.secure.set(DM, LEGACY_DM);
    d.failAsyncWritesOf = DM_MARKER;
    const p = await start(d);
    await p.id.profileIdentity.ensure();
    await p.dk.directKeys.ensure();
    expect(p.dk.directKeys.publicKey()).toBeNull();
    d.failAsyncWritesOf = undefined;
    const q = await start(d);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(q.dk.directKeys.publicKey()).toBe(dmPubOf(LEGACY_DM));
  }, 20000);
});

// ---------------------------------------------------------------------------------------------------------------------
describe('A4 r5 foreground and background resume', () => {
  it('G1 foreground: the start-up gate stays closed for a locked legacy phone and opens in the same process after unlocking + Retry', async () => {
    const d = newDisk(false);
    d.secure.set(SEED, LEGACY_SEED);
    d.secure.set(DM, LEGACY_DM);
    const p = await start(d);
    expect(await p.rec.checkIdentityStartup(3000)).toEqual({ kind: 'unavailable' });
    await expectNoActiveIdentity(p, d);
    unlockNow(p, d, new Map());
    await p.app.persist.rehydrate();
    expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(p.id.profileIdentity.userId()).toBe(uidOf(p, LEGACY_SEED));
  }, 20000);

  /** Boots this phone with the production headless resume task and an inert radio engine (identity code is real). */
  function bootHeadless(d: Disk) {
    d.dead = false;
    d.crashAtWrite = undefined;
    let headless = false;
    const resumed = jest.fn(async () => undefined);
    let out!: Booted & { task: () => Promise<void>; nearby: any };
    jest.isolateModules(() => {
      installMocks(d);
      const noop: any = new Proxy({}, { get: (_t, k) => (k === 'then' ? undefined : () => noop) });
      const radio = new Proxy({}, { get: (_t, k) => (k === 'isRunning' ? () => false : () => undefined) });
      jest.doMock('@/engines/P2PMeshBridge', () => ({
        p2pMeshController: radio,
        isMeshHeadless: () => headless,
        setMeshHeadless: (v: boolean) => { headless = v; },
        SOLO_GROUP_PREFIX: 'solo:',
      }));
      jest.doMock('@modules/umrah-p2p-bridge', () => ({ __esModule: true, default: noop, UmrahP2PBridge: noop }), { virtual: true });
      jest.doMock('@/engines/MeshSession', () => ({ resumeMeshIfArmed: resumed }));
      const kv = require('@/store/secureKv');
      setOpener(kv, d);
      assertOwnStorageModules(`a4 r5 headless phone ${++phoneNo}`, phoneStorageModules());
      out = {
        kv,
        app: require('@/store/useAppStore').useAppStore,
        id: require('@/engines/ProfileIdentity'),
        dk: require('@/engines/DirectKeys'),
        rec: require('@/features/identityRecovery/identityRecovery'),
        task: require('@/engines/headlessResume').default,
        nearby: HEADLESS_ATTACHES_NEARBY ? require('@/features/nearby/nearbyService') : null,
      };
    });
    return { b: out, resumed };
  }

  async function established(): Promise<Disk> {
    const d = newDisk();
    const p = await start(d);
    expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    await settle();
    return d;
  }

  it('G2 (D-A4-3, r4 H1) background: headless resume on a locked legacy phone loads no identity and starts nothing (the 5 s waits authorise nothing)', async () => {
    const d = newDisk(false);
    d.secure.set(SEED, LEGACY_SEED);
    d.secure.set(DM, LEGACY_DM);
    const { b, resumed } = bootHeadless(d);
    await b.task();
    await settle(100);
    expect(resumed).not.toHaveBeenCalled();
    if (b.nearby) expect(b.nearby.nearbyChannelStarted()).toBe(false);
    await expectNoActiveIdentity(b, d);
    expect(d.async.has(MARKER)).toBe(false);
    expect(d.async.has(DM_MARKER)).toBe(false);
    if (b.nearby) b.nearby.__stopNearbyChannelForTests?.();
  }, 30000);

  it('G3 background: headless resume on a locked phone with an established identity starts nothing (secure boot gate closed)', async () => {
    const d = await established();
    d.enc = null;
    const { b, resumed } = bootHeadless(d);
    await b.task();
    await settle(100);
    expect(resumed).not.toHaveBeenCalled();
    if (b.nearby) expect(b.nearby.nearbyChannelStarted()).toBe(false);
    if (b.nearby) b.nearby.__stopNearbyChannelForTests?.();
  }, 30000);

  it('G4 background: headless resume on an unlocked phone (legacy identity verified) resumes the engine with that identity', async () => {
    const d = newDisk(true);
    d.secure.set(SEED, LEGACY_SEED);
    d.secure.set(DM, LEGACY_DM);
    const { b, resumed } = bootHeadless(d);
    await b.task();
    expect(resumed).toHaveBeenCalledTimes(1);
    if (b.nearby) expect(b.nearby.nearbyChannelStarted()).toBe(true);
    expect(b.id.profileIdentity.userId()).toBe(uidOf(b, LEGACY_SEED));
    expect(b.dk.directKeys.publicKey()).toBe(dmPubOf(LEGACY_DM));
    if (b.nearby) b.nearby.__stopNearbyChannelForTests?.();
  }, 30000);
});

// ---------------------------------------------------------------------------------------------------------------------
describe('A4 r5 multi-phone isolation', () => {
  it('E1 four isolated phones (first install unlocked, first install locked, legacy locked, legacy unlocked): own disks, distinct identities, the locked ones none', async () => {
    const a = newDisk(true); const pa = await start(a);
    const b = newDisk(false); const pb = await start(b);
    const c = newDisk(false); c.secure.set(SEED, LEGACY_SEED); c.secure.set(DM, LEGACY_DM); const pc = await start(c);
    const e = newDisk(true); e.secure.set(SEED, OTHER_SEED); e.secure.set(DM, Buffer.from(new Uint8Array(32).fill(0x44)).toString('base64')); const pe = await start(e);
    const results = await Promise.all([pa, pb, pc, pe].map((p, i) => p.rec.checkIdentityStartup(i === 1 || i === 2 ? 3000 : 5000)));
    expect(results.map((r) => r.kind)).toEqual(['ok', 'unavailable', 'unavailable', 'ok']);
    await expectNoActiveIdentity(pb, b);
    await expectNoActiveIdentity(pc, c);
    expect(b.secure.has(SEED)).toBe(false);
    expect(b.secure.has(DM)).toBe(false);
    expect(c.secure.get(SEED)).toBe(LEGACY_SEED);
    expect(c.async.has(MARKER)).toBe(false);
    const ids = [pa.id.profileIdentity.userId(), pe.id.profileIdentity.userId()];
    expect(ids.every(Boolean)).toBe(true);
    expect(new Set(ids).size).toBe(2);
    expect(pe.id.profileIdentity.userId()).toBe(uidOf(pe, OTHER_SEED));
    expect(pa.dk.directKeys.publicKey()).not.toBe(pe.dk.directKeys.publicKey());
    // the locked legacy phone unlocks later and gets its own (unchanged) identity, not anyone else's
    c.enc = new Map();
    const qc = await start(c);
    expect(await qc.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(new Set([...ids, qc.id.profileIdentity.userId()]).size).toBe(3);
    expect(qc.id.profileIdentity.userId()).toBe(uidOf(qc, LEGACY_SEED));
  }, 30000);
});
