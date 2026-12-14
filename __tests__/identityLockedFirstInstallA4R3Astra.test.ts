/**
 * A4 r3 (owner decision 2026-12-07, verbatim in work/astra-final-integration/OWNER-DECISION-2026-12-07-A4-LOCKED-FIRST-
 * INSTALL.md): even a proven first-install phone MUST NOT create or advertise a cryptographic identity (profile signing
 * seed, user id, X25519 private-message key) while encrypted storage or the Keystore is unavailable.
 * A4 acceptance rule: no cryptographic identity becomes active unless its secure persistence and identity continuity
 * have been verified.
 *
 * Required cases (both apps): first install with locked and unlocked storage, failed write, failed read-back, restart
 * (including a restart between any two first-install steps), multi-phone isolation, recovery after unlocking; plus the
 * reviewer's literal R9 (an activated first-install identity whose marker is lost and whose seed reads empty).
 * Real production modules; every simulated phone runs in its own module registry (see stage-a4/root-cause.md).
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
    assertOwnStorageModules(`a4 r3 phone ${++phoneNo}`, phoneStorageModules());
    out = {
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

describe('A4 r3 first install while encrypted storage is locked', () => {
  it('locked: no identity is generated, stored, recorded or advertised; after unlocking exactly one identity is created and kept', async () => {
    const d = newDisk(false);
    const p = await start(d);
    expect(await firstStart(p)).toContain('PROFILE_IDENTITY_UNAVAILABLE');
    await expectNoActiveIdentity(p, d);
    expect(await p.rec.checkIdentityStartup(2000)).toEqual({ kind: 'unavailable' });
    await settle();
    expect(d.secure.has(SEED)).toBe(false);
    expect(d.secure.has(DM)).toBe(false);
    for (const k of [MARKER, DM_MARKER, ACTIVATION_PENDING]) expect(d.async.has(k)).toBe(false);
    expect(d.log.filter((l) => l.includes(SEED) || l.includes(DM))).toEqual([]);

    // Recovery after unlocking: the encrypted store opens on the next start (or Retry).
    d.enc = new Map();
    const q = await start(d);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const id = q.id.profileIdentity.userId();
    expect(id).toMatch(/^HUR-/);
    const dm = q.dk.directKeys.publicKey();
    expect(dm).toBeTruthy();
    expect(d.async.has(ACTIVATION_PENDING)).toBe(false);
    expect(d.enc.get(ACTIVATION_RECORD)).toBe(d.async.get(MARKER));
    const z = await start(d);
    expect((await z.id.profileIdentity.ensure()).userId).toBe(id);
    await z.dk.directKeys.ensure();
    expect(z.dk.directKeys.publicKey()).toBe(dm);
    expect(await z.rec.checkIdentityRecovery()).toBeNull();
  }, 20000);

  it('the Keystore does not store (encrypted store open): nothing generated or advertised; recovery once it works', async () => {
    const d = newDisk();
    const p = await start(d); // the encrypted store opens (its key is stored)
    expect(d.async.get('smartpath_sqlcipher_established_v1')).toBe('1');
    d.keystoreWritesFail = true; // then the Keystore stops storing
    expect(await firstStart(p)).toContain('PROFILE_IDENTITY_UNAVAILABLE');
    await expectNoActiveIdentity(p, d);
    expect(d.log.filter((l) => l === `secure.set ${SEED}` || l === `secure.set ${DM}`)).toEqual([]);
    expect(d.async.has(MARKER)).toBe(false);
    expect(d.async.has(ACTIVATION_PENDING)).toBe(false);
    expect(d.enc!.has(ACTIVATION_RECORD)).toBe(false);
    expect(await p.rec.checkIdentityStartup(2000)).toEqual({ kind: 'unavailable' });
    d.keystoreWritesFail = false;
    // Retry in the same process.
    expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(p.id.profileIdentity.userId()).toMatch(/^HUR-/);
  }, 20000);
});

describe('A4 r3 failed steps abort safely', () => {
  it('a seed write that fails: not active, not recorded; the next attempt creates one identity', async () => {
    const d = newDisk();
    d.failSeedWrites = true;
    const p = await start(d);
    expect(await firstStart(p)).not.toBe('resolved');
    await expectNoActiveIdentity(p, d);
    expect(d.async.has(MARKER)).toBe(false);
    expect(d.enc!.has(ACTIVATION_RECORD)).toBe(false);
    d.failSeedWrites = false;
    const r = await p.id.profileIdentity.ensure();
    expect(r.userId).toMatch(/^HUR-/);
    expect((await (await start(d)).id.profileIdentity.ensure())).toEqual(r);
  });

  it('a seed that does not read back: not active, not recorded; the next attempt creates one identity', async () => {
    const d = newDisk();
    d.dropSeedWrites = true;
    const p = await start(d);
    expect(await firstStart(p)).toMatch(/not persisted/);
    await expectNoActiveIdentity(p, d);
    expect(d.async.has(MARKER)).toBe(false);
    expect(d.enc!.has(ACTIVATION_RECORD)).toBe(false);
    d.dropSeedWrites = false;
    const r = await p.id.profileIdentity.ensure();
    expect((await (await start(d)).id.profileIdentity.ensure())).toEqual(r);
  });

  it('the first-install note cannot be written: aborted before any key is generated', async () => {
    const d = newDisk();
    const p0 = await start(d); // the encrypted store is created (its own first-install note is written)
    await settle();
    d.failAsyncWritesOf = ACTIVATION_PENDING;
    d.log = [];
    expect(await firstStart(p0)).toContain('PROFILE_IDENTITY_UNAVAILABLE');
    await expectNoActiveIdentity(p0, d);
    expect(d.log.filter((l) => l === `secure.set ${SEED}` || l === `secure.set ${DM}`)).toEqual([]);
  });

  it.each([
    ['identity marker', { failAsyncWritesOf: MARKER }],
    ['encrypted activation record', { failEncWritesOf: ACTIVATION_RECORD }],
  ])('activation fails (%s): the stored seed is never used or advertised; a restart activates that same seed', async (_l, fault) => {
    const d = newDisk();
    Object.assign(d, fault);
    const p = await start(d);
    expect(await firstStart(p)).toContain('PROFILE_IDENTITY_UNAVAILABLE');
    await expectNoActiveIdentity(p, d);
    expect(d.async.get(ACTIVATION_PENDING)).toBe('1');
    const seed = d.secure.get(SEED);
    expect(seed).toMatch(/^[0-9a-f]{64}$/);
    await expect(p.id.exportProfileSeedHex()).rejects.toThrow('PROFILE_IDENTITY_UNAVAILABLE');
    expect(d.secure.has(DM)).toBe(false); // no private-message key before the profile identity is active
    delete d.failAsyncWritesOf;
    delete d.failEncWritesOf;
    const q = await start(d);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(d.secure.get(SEED)).toBe(seed);
    expect(d.async.has(ACTIVATION_PENDING)).toBe(false);
    expect(await q.rec.checkIdentityRecovery()).toBeNull();
  });

  it('a private-message key whose marker cannot be written is not used; the next start activates that same key', async () => {
    const d = newDisk();
    d.failAsyncWritesOf = DM_MARKER;
    const p = await start(d);
    const r = await p.id.profileIdentity.ensure();
    await p.dk.directKeys.ensure();
    expect(p.dk.directKeys.publicKey()).toBeNull();
    const dm = d.secure.get(DM);
    expect(dm).toBeTruthy();
    delete d.failAsyncWritesOf;
    const q = await start(d);
    await q.dk.directKeys.ensure();
    expect(q.dk.directKeys.publicKey()).toBeTruthy();
    expect(d.secure.get(DM)).toBe(dm);
    expect(await q.rec.checkIdentityRecovery()).toBeNull();
    expect(await q.id.profileIdentity.ensure()).toEqual(r);
  });
});

describe('A4 r3 restart between any two first-install steps', () => {
  it('a process death at every write of a first install: the next start resumes or restarts cleanly, no false recovery screen, an activated identity is never replaced', async () => {
    // Count the writes of a clean first install (store creation, identity, private-message key).
    const clean = newDisk();
    await firstStart(await start(clean));
    await settle();
    const total = clean.writes;
    expect(total).toBeGreaterThan(8);
    for (let n = 1; n <= total; n++) {
      const d = newDisk();
      const p = await start(d);
      d.crashAtWrite = n;
      await firstStart(p);
      await settle();
      expect(d.dead).toBe(true);
      // What the killed process had activated (if anything) must survive the restart unchanged.
      const activatedId = p.id.profileIdentity.userId();
      const activatedDm = p.dk.directKeys.publicKey();
      const q = await start(d);
      const result = await q.rec.checkIdentityStartup(5000);
      expect({ n, result }).toEqual({ n, result: { kind: 'ok' } });
      const id = q.id.profileIdentity.userId();
      if (activatedId !== null) expect({ n, id }).toEqual({ n, id: activatedId });
      if (activatedDm !== null) expect({ n, dm: q.dk.directKeys.publicKey() }).toEqual({ n, dm: activatedDm });
      const z = await start(d);
      expect((await z.id.profileIdentity.ensure()).userId).toBe(id);
      await z.dk.directKeys.ensure();
      expect(z.dk.directKeys.publicKey()).toBe(q.dk.directKeys.publicKey());
      expect(await z.rec.checkIdentityRecovery()).toBeNull();
    }
  }, 60000);
});

describe('A4 r3 an activated identity is never replaced (review r2 R9, literal)', () => {
  it('first install activated, no private-message key yet, marker lost, seed reads empty: recovery required, nothing written; same identity once reads work', async () => {
    const d = newDisk();
    const p = await start(d);
    const old = await p.id.profileIdentity.ensure(); // activated; the private-message key is not created yet
    await settle();
    expect(d.async.get('smartpath_dm_key_first_install_pending_v1')).toBe('1');
    const seed = d.secure.get(SEED);
    d.async.delete(MARKER);
    d.seedReadsNull = true;
    d.log = [];
    const q = await start(d);
    expect(await errorOf(q.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_RECOVERY_REQUIRED');
    await q.dk.directKeys.ensure();
    await expectNoActiveIdentity(q, d);
    await settle();
    expect(d.log.filter((l) => l.startsWith('secure.') || l.includes(MARKER))).toEqual([]);
    expect(d.secure.get(SEED)).toBe(seed);
    d.seedReadsNull = false;
    expect(await (await start(d)).id.profileIdentity.ensure()).toEqual(old);
  });

  it('an existing installation: an empty key read never triggers a replacement (profile seed or private-message key)', async () => {
    const d = newDisk();
    const p = await start(d);
    expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const id = p.id.profileIdentity.userId();
    const seed = d.secure.get(SEED);
    const dm = d.secure.get(DM);
    d.seedReadsNull = true;
    d.log = [];
    const q = await start(d);
    const r = await q.rec.checkIdentityStartup(5000);
    expect(r.kind).toBe('needed');
    await settle();
    expect(d.log.filter((l) => l.startsWith('secure.'))).toEqual([]);
    d.seedReadsNull = false;
    expect(d.secure.get(SEED)).toBe(seed);
    expect(d.secure.get(DM)).toBe(dm);
    const z = await start(d);
    expect(await z.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(z.id.profileIdentity.userId()).toBe(id);
  });
});

describe('A4 r3 multi-phone isolation', () => {
  it('three phones, one locked: the locked one gets nothing; the others distinct; unlocking gives a third distinct identity; each survives restart', async () => {
    const disks = [newDisk(), newDisk(false), newDisk()];
    const ids: (string | null)[] = [];
    for (const d of disks) {
      const p = await start(d);
      await firstStart(p);
      ids.push(p.id.profileIdentity.userId());
    }
    expect(ids[1]).toBeNull();
    expect(disks[1]!.secure.has(SEED)).toBe(false);
    expect(ids[0]).toMatch(/^HUR-/);
    expect(ids[2]).toMatch(/^HUR-/);
    expect(ids[0]).not.toBe(ids[2]);
    disks[1]!.enc = new Map();
    const q = await start(disks[1]!);
    await firstStart(q);
    ids[1] = q.id.profileIdentity.userId();
    expect(new Set(ids).size).toBe(3);
    for (let i = 0; i < disks.length; i++) {
      expect((await (await start(disks[i]!)).id.profileIdentity.ensure()).userId).toBe(ids[i]);
    }
    expect(new Set(disks.map((d) => d.secure.get(SEED))).size).toBe(3);
    expect(new Set(disks.map((d) => d.secure.get(DM))).size).toBe(3);
  }, 20000);
});

describe('A4 r3 start-up screens', () => {
  it('the provisional 15 s threshold: a check that does not finish shows the Retry screen (unavailable), never "ok"', async () => {
    const d = newDisk();
    const p = await start(d);
    const hang = new Promise<never>(() => undefined);
    const spy = jest.spyOn(p.id.profileIdentity, 'ensure').mockReturnValue(hang);
    expect(await p.rec.checkIdentityStartup(30)).toEqual({ kind: 'unavailable' });
    expect(p.rec.IDENTITY_CHECK_TIMEOUT_MS).toBe(15_000);
    // Let the abandoned background check finish before the test ends (it may still create the first identity).
    spy.mockRestore();
    await p.id.profileIdentity.ensure().catch(() => undefined);
    await settle();
  });

  const root = path.join(__dirname, '..');
  const src = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
  it('emergency calls are reachable during the checking phase of both start-up gates', () => {
    for (const f of ['src/components/SecureBootstrapGate.tsx', 'src/components/IdentityRecoveryGate.tsx']) {
      const s = src(f);
      const checking = s.slice(s.indexOf("if (state === 'checking')"), s.indexOf("if (state === 'checking')") + 600);
      expect({ f, hasEmergency: /\{emergency\}/.test(checking) }).toEqual({ f, hasEmergency: true });
      expect(s.slice(s.indexOf('const emergency'), s.indexOf("if (state === 'checking')"))).toContain('tel:${n}');
      expect(s).not.toMatch(/encrypted (offline )?SOS|SOS (was |is )?delivered/i);
    }
  });

  it('the identity Retry screen says storage is temporarily unavailable; no screen text promises a backup restore or claims data loss', () => {
    const gate = src('src/components/IdentityRecoveryGate.tsx');
    expect(gate).toMatch(/state === 'unavailable'[\s\S]*base\.temporary[\s\S]*s\.unavailableBody[\s\S]*retry/);
    const { IDENTITY_GATE_STRINGS } = jest.requireActual('../src/i18n/identityGateStrings');
    const { STORAGE_GATE_STRINGS } = jest.requireActual('../src/i18n/storageGateStrings');
    expect(Object.keys(IDENTITY_GATE_STRINGS)).toHaveLength(26);
    for (const lang of Object.keys(IDENTITY_GATE_STRINGS)) {
      expect(String(IDENTITY_GATE_STRINGS[lang].unavailableBody).trim().length).toBeGreaterThan(0);
      expect(String(STORAGE_GATE_STRINGS[lang].temporary).trim().length).toBeGreaterThan(0);
      if (lang !== 'en') expect(IDENTITY_GATE_STRINGS[lang].unavailableBody).not.toBe(IDENTITY_GATE_STRINGS.en.unavailableBody);
    }
    const en = IDENTITY_GATE_STRINGS.en;
    expect(en.lostBody).not.toMatch(/restor|backup/i);
    expect(en.unavailableBody).not.toMatch(/restor|backup|lost|permanent/i);
    expect(STORAGE_GATE_STRINGS.en.temporary).toMatch(/temporarily unavailable/);
    // The lost-key text no longer advises restoring a backup in any language (A5 is not available yet).
    const restoreWords = /استعادة نسختك|بیک اپ بحال|بازیابی نسخه|بیک اپ په بیا|بيڪ اپ بحال|memulihkan|yedeğinizi|restaurant votre|Wiederherstellen|restaurando|восстановления|tiklash|maido da|kurejesha|恢复您的加密备份|बैकअप बहाल|மீட்டெடுப்பதன்|പുനഃസ്ഥാപിച്ചാൽ|bərpa etməklə|қалпына келтіргенде|rikthyer kopjen|vraćanjem|soo celiso/;
    for (const lang of Object.keys(IDENTITY_GATE_STRINGS)) expect({ lang, lost: restoreWords.test(IDENTITY_GATE_STRINGS[lang].lostBody) }).toEqual({ lang, lost: false });
  });

  it('the proven-fresh locked first-install path is gone from the identity evidence', () => {
    const store = src('src/store/useAppStore.ts');
    const reg = store.slice(store.indexOf('registerIdentityEvidence(async'));
    expect(reg).not.toMatch(/secureStoreNeverEstablished/);
    expect(reg).toMatch(/return \{ hydrated: false, profileKeyHex: '', userId: '' \};/);
  });
});
