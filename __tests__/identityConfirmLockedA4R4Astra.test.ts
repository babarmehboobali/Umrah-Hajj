/**
 * A4 r4 (owner decision 2026-12-07, verbatim in work/astra-final-integration/OWNER-DECISION-2026-12-07-A4-LOCKED-FIRST-
 * INSTALL.md; review r3 P6/P7 and the RoamMesh "P7 OBS" observation made regression tests): the user-confirmed new
 * identity on the recovery screen (a lost or changed profile seed, a lost or changed private-message key) follows the
 * same rule as a first install. A4 acceptance rule: no cryptographic identity becomes active unless its secure
 * persistence and identity continuity have been verified. So a confirmed new identity is never created, stored,
 * recorded or used while the encrypted store or the Keystore is unavailable; it is persisted and read back, then
 * activated (marker and encrypted activation record read back); a failed step or a process death at any write never
 * leaves an unverified identity active, never loses the old marker, and the user can finish after unlocking.
 * Same harness as identityLockedFirstInstallA4R3Astra (real production modules, one module registry per phone).
 */
import { assertOwnStorageModules, phoneStorageModules } from './helpers/phoneIsolation';

type Disk = {
  secure: Map<string, string>;
  async: Map<string, string>;
  /** The encrypted (SQLCipher) store; null while it is locked. */
  enc: Map<string, string> | null;
  keystoreWritesFail?: boolean;
  failSeedWrites?: boolean;
  dropSeedWrites?: boolean;
  seedReadsNull?: boolean;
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
      if (k === SEED && d.seedReadsNull) return null;
      return d.secure.get(k) ?? null;
    }),
    setItemAsync: jest.fn(async (k: string, v: string) => {
      write(d, `secure.set ${k}`);
      if (d.keystoreWritesFail) throw new Error('keystore unavailable');
      if (k === SEED && d.failSeedWrites) throw new Error('keystore write failed');
      if (k === SEED && d.dropSeedWrites) return;
      d.secure.set(k, v);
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

interface Booted {
  kv: any;
  app: any;
  dk: typeof import('../src/engines/DirectKeys');
  id: typeof import('../src/engines/ProfileIdentity');
  rec: typeof import('../src/features/identityRecovery/identityRecovery');
}

let phoneNo = 0;
function boot(d: Disk): Booted {
  let out!: Booted;
  jest.isolateModules(() => {
    installMocks(d);
    const kv = require('@/store/secureKv');
    const enc = d.enc;
    if (enc) {
      kv.__setSecureDbOpener(async () => ({
        execAsync: async () => read(d),
        getFirstAsync: async (sql: string, ...args: unknown[]) => {
          read(d);
          if (sql.includes('cipher_version')) return { cipher_version: 'a4r3' };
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
    assertOwnStorageModules(`a4 r4 phone ${++phoneNo}`, phoneStorageModules());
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
const settle = () => new Promise((r) => setTimeout(r, 20));
const errorOf = (p: Promise<unknown>) => p.then(() => 'resolved', (e: Error) => String(e?.message ?? e));
const profile = { name: 'Amina', role: 'pilgrim', memberId: 7, groupId: 'g1' } as any;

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

/** A clean first start as the app runs it: profile identity first, then the private-message key. */
async function firstStart(p: Booted) {
  const r = await errorOf(p.id.profileIdentity.ensure());
  await p.dk.directKeys.ensure().catch(() => undefined);
  return r;
}

const REPLACED = 'smartpath_profile_identity_replaced_';
const DM_REPLACED = 'smartpath_dm_key_replaced_';

/** The encrypted store stops opening in this running process (the phone locked again before the user's tap). */
function lockNow(p: Booted, d: Disk) {
  d.enc = null;
  p.kv.__setSecureDbOpener(async () => {
    throw new Error('encrypted storage locked');
  }, async () => false);
}

const keptOld = (d: Disk, prefix: string, old: string | undefined) =>
  [...d.async.entries()].some(([k, v]) => k.startsWith(prefix) && v === old);

/** An established phone (identity and private-message key active), then the Keystore lost the given slot. */
async function establishedThenLost(slot: string, opts: { noActivationRecord?: boolean } = {}) {
  const d = newDisk();
  const p = await start(d);
  expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
  const old = { id: p.id.profileIdentity.userId(), pub: p.dk.directKeys.publicKey(), marker: d.async.get(MARKER), dmMarker: d.async.get(DM_MARKER), seed: d.secure.get(SEED) };
  await settle();
  d.secure.delete(slot);
  // A phone established before A4 r3 has no encrypted activation record yet.
  if (opts.noActivationRecord) d.enc!.delete(ACTIVATION_RECORD);
  const q = await start(d);
  const r = await q.rec.checkIdentityStartup(5000);
  expect(r.kind).toBe('needed');
  return { d, q, old };
}

describe('A4 r4 a confirmed new identity while encrypted storage is locked (review r3 P6/P7)', () => {
  it('P6 lost profile seed, store locked before the user confirms: nothing generated, stored, recorded or activated; after unlocking the confirmed identity is activated with its record', async () => {
    const { d, q, old } = await establishedThenLost(SEED);
    const enc = d.enc!;
    const recordBefore = enc.get(ACTIVATION_RECORD);
    lockNow(q, d);
    d.log = [];
    expect(await q.rec.confirmIdentityRecovery(true)).toBe(false);
    await settle();
    expect(q.id.profileIdentity.userId()).toBeNull();
    expect(q.id.profileIdentity.signDetached('x')).toBeNull();
    expect(q.id.profileIdentity.buildMyProfileQr(profile, null)).toBeNull();
    expect(d.secure.has(SEED)).toBe(false);
    expect(d.log.filter((l) => l.includes(SEED) || l.includes(MARKER) || l.includes(REPLACED) || l.includes(ACTIVATION_PENDING))).toEqual([]);
    expect(d.async.get(MARKER)).toBe(old.marker);
    expect(enc.get(ACTIVATION_RECORD)).toBe(recordBefore);

    // Recovery after unlocking (the next start): still the user's decision, then exactly one new identity, activated.
    d.enc = enc;
    const z = await start(d);
    expect((await z.rec.checkIdentityStartup(5000)).kind).toBe('needed');
    expect(await z.rec.confirmIdentityRecovery(true)).toBe(true);
    const id = z.id.profileIdentity.userId();
    expect(id).toBeTruthy();
    expect(id).not.toBe(old.id);
    expect(d.async.get(MARKER)).not.toBe(old.marker);
    expect(enc.get(ACTIVATION_RECORD)).toBe(recordBefore); // written once: the encrypted store is not changed
    expect(d.async.has(ACTIVATION_PENDING)).toBe(false);
    expect(keptOld(d, REPLACED, old.marker)).toBe(true);
    const y = await start(d);
    expect(await y.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(y.id.profileIdentity.userId()).toBe(id);
  }, 20000);

  it('P7 lost private-message key, store locked before the user confirms: no new key is generated, stored or published; after unlocking it is', async () => {
    const { d, q, old } = await establishedThenLost(DM);
    const enc = d.enc!;
    lockNow(q, d);
    d.log = [];
    expect(await q.rec.confirmIdentityRecovery(true)).toBe(false);
    await settle();
    expect(q.dk.directKeys.publicKey()).toBeNull();
    expect(q.dk.directKeys.hasDurableIdentity()).toBe(false);
    expect(d.secure.has(DM)).toBe(false);
    expect(d.log.filter((l) => l.includes(DM) || l.includes(DM_MARKER) || l.includes(DM_REPLACED))).toEqual([]);
    expect(d.async.get(DM_MARKER)).toBe(old.dmMarker);

    d.enc = enc;
    const z = await start(d);
    expect((await z.rec.checkIdentityStartup(5000)).kind).toBe('needed');
    expect(await z.rec.confirmIdentityRecovery(true)).toBe(true);
    const pub = z.dk.directKeys.publicKey();
    expect(pub).toBeTruthy();
    expect(pub).not.toBe(old.pub);
    expect((await z.id.profileIdentity.ensure()).userId).toBe(old.id); // the profile identity was not touched
    expect(keptOld(d, DM_REPLACED, old.dmMarker)).toBe(true);
  }, 20000);

  it('a changed profile seed, store locked: the stored seed is not accepted, nothing recorded; after unlocking it is', async () => {
    const d = newDisk();
    const p = await start(d);
    expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const oldMarker = d.async.get(MARKER);
    await settle();
    d.secure.set(SEED, '5a'.repeat(32)); // another seed in the slot
    const q = await start(d);
    expect((await q.rec.checkIdentityStartup(5000)).kind).toBe('needed');
    const enc = d.enc!;
    const recordBefore = enc.get(ACTIVATION_RECORD);
    lockNow(q, d);
    expect(await q.rec.confirmIdentityRecovery(true)).toBe(false);
    expect(q.id.profileIdentity.userId()).toBeNull();
    expect(d.async.get(MARKER)).toBe(oldMarker);
    expect(enc.get(ACTIVATION_RECORD)).toBe(recordBefore);
    expect(d.secure.get(SEED)).toBe('5a'.repeat(32));
    d.enc = enc;
    const z = await start(d);
    expect(await z.rec.confirmIdentityRecovery(true)).toBe(true);
    expect(d.secure.get(SEED)).toBe('5a'.repeat(32)); // accepted, never overwritten
    expect(enc.get(ACTIVATION_RECORD)).toBe(recordBefore);
  }, 20000);
});

describe('A4 r4 a confirmed new identity: failed steps abort safely', () => {
  it('the Keystore does not store: no seed, nothing recorded or active; the user can confirm again once it works', async () => {
    const { d, q, old } = await establishedThenLost(SEED);
    d.keystoreWritesFail = true;
    expect(await q.rec.confirmIdentityRecovery(true)).toBe(false);
    expect(q.id.profileIdentity.userId()).toBeNull();
    expect(d.secure.has(SEED)).toBe(false);
    expect(d.async.get(MARKER)).toBe(old.marker);
    d.keystoreWritesFail = false;
    expect(await q.rec.confirmIdentityRecovery(true)).toBe(true);
    expect(q.id.profileIdentity.userId()).not.toBe(old.id);
  }, 20000);

  it('a new seed that does not read back: not active, the marker and the activation record are unchanged', async () => {
    const { d, q, old } = await establishedThenLost(SEED);
    const recordBefore = d.enc!.get(ACTIVATION_RECORD);
    d.dropSeedWrites = true;
    expect(await q.rec.confirmIdentityRecovery(true)).toBe(false);
    expect(q.id.profileIdentity.userId()).toBeNull();
    expect(d.async.get(MARKER)).toBe(old.marker);
    expect(d.enc!.get(ACTIVATION_RECORD)).toBe(recordBefore);
  }, 20000);

  it('the activation record cannot be written (a phone established before A4 r3): the new seed is never used, signed with or advertised; a restart activates that same seed', async () => {
    const { d, q, old } = await establishedThenLost(SEED, { noActivationRecord: true });
    d.failEncWritesOf = ACTIVATION_RECORD;
    expect(await q.rec.confirmIdentityRecovery(true)).toBe(false);
    expect(q.id.profileIdentity.userId()).toBeNull();
    expect(q.id.profileIdentity.signDetached('x')).toBeNull();
    const seed = d.secure.get(SEED);
    expect(seed).toMatch(/^[0-9a-f]{64}$/);
    expect(seed).not.toBe(old.seed);
    await expect(q.id.readPersistedProfilePublicKey()).rejects.toThrow('PROFILE_IDENTITY_UNAVAILABLE');
    // Still failing on the next start: no identity is active (Retry screen), nothing is generated again.
    const z = await start(d);
    expect(await z.rec.checkIdentityStartup(2000)).toEqual({ kind: 'unavailable' });
    expect(z.id.profileIdentity.userId()).toBeNull();
    expect(d.secure.get(SEED)).toBe(seed);
    delete d.failEncWritesOf;
    const y = await start(d);
    expect(await y.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(d.secure.get(SEED)).toBe(seed);
    expect(d.enc!.get(ACTIVATION_RECORD)).toBe(d.async.get(MARKER));
    expect(d.async.has(ACTIVATION_PENDING)).toBe(false);
    expect(keptOld(d, REPLACED, old.marker)).toBe(true);
  }, 20000);

  it('a new private-message key with the Keystore not storing: no key stored or published', async () => {
    const { d, q } = await establishedThenLost(DM);
    d.keystoreWritesFail = true;
    expect(await q.rec.confirmIdentityRecovery(true)).toBe(false);
    expect(q.dk.directKeys.publicKey()).toBeNull();
    expect(d.secure.has(DM)).toBe(false);
  }, 20000);
});

describe('A4 r4 restart between any two steps of a confirmed new identity', () => {
  it.each([
    ['activation record present', {}],
    ['established before A4 r3 (no activation record yet)', { noActivationRecord: true }],
  ])('a process death at every write (%s): an identity is active after restart only with its activation record; the old marker is never lost; the user can always finish', async (_l, opts) => {
    const clean = await establishedThenLost(SEED, opts);
    const w0 = clean.d.writes;
    expect(await clean.q.rec.confirmIdentityRecovery(true)).toBe(true);
    await settle();
    const total = clean.d.writes - w0;
    expect(total).toBeGreaterThan(3);
    for (let n = 1; n <= total; n++) {
      const { d, q, old } = await establishedThenLost(SEED, opts);
      const recordBefore = d.enc!.get(ACTIVATION_RECORD);
      d.crashAtWrite = d.writes + n;
      await q.rec.confirmIdentityRecovery(true);
      await settle();
      const z = await start(d);
      const r = await z.rec.checkIdentityStartup(5000);
      expect({ n, kind: r.kind === 'ok' || r.kind === 'needed' }).toEqual({ n, kind: true });
      if (r.kind === 'ok') {
        expect({ n, changed: z.id.profileIdentity.userId() !== old.id }).toEqual({ n, changed: true });
        expect({ n, record: d.enc!.get(ACTIVATION_RECORD) }).toEqual({ n, record: recordBefore ?? d.async.get(MARKER) });
        expect({ n, pending: d.async.has(ACTIVATION_PENDING) }).toEqual({ n, pending: false });
      } else {
        expect({ n, id: z.id.profileIdentity.userId() }).toEqual({ n, id: null });
        expect({ n, ok: await z.rec.confirmIdentityRecovery(true) }).toEqual({ n, ok: true });
      }
      expect({ n, kept: d.async.get(MARKER) === old.marker || keptOld(d, REPLACED, old.marker) }).toEqual({ n, kept: true });
      const y = await start(d);
      expect({ n, r: await y.rec.checkIdentityStartup(5000) }).toEqual({ n, r: { kind: 'ok' } });
      expect({ n, record: d.enc!.get(ACTIVATION_RECORD) }).toEqual({ n, record: recordBefore ?? d.async.get(MARKER) });
    }
  }, 120000);
});

describe('A4 r4 multi-phone isolation of a confirmed new identity', () => {
  it('two phones lose their seed; the locked one gets nothing, the unlocked one gets a new identity distinct from both old ones', async () => {
    const a = await establishedThenLost(SEED);
    const b = await establishedThenLost(SEED);
    lockNow(a.q, a.d);
    expect(await a.q.rec.confirmIdentityRecovery(true)).toBe(false);
    expect(await b.q.rec.confirmIdentityRecovery(true)).toBe(true);
    expect(a.q.id.profileIdentity.userId()).toBeNull();
    expect(a.d.secure.has(SEED)).toBe(false);
    const nb = b.q.id.profileIdentity.userId();
    expect(new Set([a.old.id, b.old.id, nb]).size).toBe(3);
    expect(b.d.secure.get(SEED)).not.toBe(a.d.secure.get(SEED));
  }, 20000);
});
