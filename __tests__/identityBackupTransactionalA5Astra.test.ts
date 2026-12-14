/**
 * A5 (owner directive 2026-12-07, Stage 3; decisions D4/D5; A4 owner decision on locked storage): password-encrypted
 * identity backup and transactional restore. Production modules on simulated phones (one module registry and one disk
 * per phone, helpers/phoneIsolation): IdentityBackup, IdentityRestoreJournal, ProfileIdentity, DirectKeys,
 * identityRecovery, secureKv, the app and mesh stores (RoamMesh also its friends and friend-chat stores). Only the
 * platform is simulated: the Keystore (expo-secure-store), AsyncStorage and the SQLCipher store (null while locked).
 *
 * Red-first regressions for the defects earlier A5 reviewers demonstrated at the heads before A5:
 *  Hajj PR1/PR3/PR7 and RoamMesh P3: the restore was not transactional (a failure or crash left a mixed identity or
 *    partial groups); Hajj PR2 and RoamMesh P4: a failed write still reported success; Hajj PR4/PR5 and RoamMesh P5: no
 *    ownership or integrity check (a backup of another identity silently replaced this phone's; a profile that is not
 *    the seed's was applied); RoamMesh P6: the profile signing seed was missing from the backup.
 * Plus: backup refused when a protected credential cannot be read; restore refused while secure storage is locked
 * (A4); relocking during the restore; process death at every write of a restore with restart; three isolated phones;
 * D5 legacy backups without a seed.
 */
import * as fs from 'fs';
import * as path from 'path';
import { assertOwnStorageModules, phoneStorageModules } from './helpers/phoneIsolation';

const ROAM = fs.existsSync(path.join(__dirname, '..', 'src/features/nearby/media/vault.ts'));

type Disk = {
  secure: Map<string, string>;
  async: Map<string, string>;
  enc: Map<string, string> | null;
  failSecureReadOf?: string;
  failSecureWriteOf?: string;
  failEncWritesOf?: string;
  /** Called before every write (any store); may lock the encrypted store mid-restore. */
  beforeWrite?: (what: string) => void;
  crashAtWrite?: number;
  writes: number;
  dead: boolean;
};
const newDisk = (encrypted = true): Disk => ({ secure: new Map(), async: new Map(), enc: encrypted ? new Map() : null, writes: 0, dead: false });

const SEED = 'umrah_identity_ed25519_v10_2';
const MARKER = 'smartpath_profile_identity_marker_v1';
const DM = 'umrah_dm_x25519_v10_2';
const DM_MARKER = 'smartpath_dm_key_marker_v1';
const SIGNER = 'umrah_roster_ed25519_v11_2';
const RECORD = 'smartpath_profile_identity_activated_v1';
const PROBE = 'smartpath_identity_keystore_probe_v1';
const NOTE = 'smartpath_identity_restore_pending_v1';
const JOURNAL = 'smartpath_identity_restore_journal_v1';
const APP_STORE = 'umrah-app-store-v9';
const MESH_STORE = 'umrah-mesh-store-v8';
const GROUP_SLOT = (id: string) => `umrah_mesh_aes256_key_v10_group_${id}`;
const PW = 'correct horse battery staple';

class Killed extends Error {}
function write(d: Disk, what: string): void {
  if (d.dead) throw new Killed('process killed');
  d.beforeWrite?.(what);
  d.writes += 1;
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
      if (d.failSecureReadOf === k) throw new Error('keystore read failed');
      return d.secure.get(k) ?? null;
    }),
    setItemAsync: jest.fn(async (k: string, v: string) => {
      write(d, `secure.set ${k}`);
      if (d.failSecureWriteOf === k) throw new Error('keystore write failed');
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
  jest.doMock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(require('crypto').randomBytes(n)) }));
}

function setOpener(kv: any, d: Disk) {
  kv.__setSecureDbOpener(async () => {
    if (!d.enc) throw new Error('encrypted storage locked');
    return {
      execAsync: async () => read(d),
      getFirstAsync: async (sql: string, ...args: unknown[]) => {
        read(d);
        const enc = d.enc;
        if (!enc) throw new Error('encrypted storage locked');
        if (sql.includes('cipher_version')) return { cipher_version: 'a5' };
        if (!sql.startsWith('SELECT v FROM kv')) return { n: enc.size };
        const v = enc.get(String(args[0]));
        return v === undefined ? null : { v };
      },
      runAsync: async (sql: string, k: unknown, v: unknown) => {
        write(d, `enc ${String(k)}`);
        const enc = d.enc;
        if (!enc) throw new Error('encrypted storage locked');
        if (d.failEncWritesOf === String(k)) throw new Error('disk full');
        if (sql.startsWith('DELETE')) enc.delete(String(k));
        else enc.set(String(k), String(v));
      },
    };
  }, async () => (d.enc?.size ?? 0) > 0);
}

interface Phone {
  kv: any;
  app: any;
  mesh: any;
  stores: any[];
  id: typeof import('../src/engines/ProfileIdentity');
  dk: typeof import('../src/engines/DirectKeys');
  rec: typeof import('../src/features/identityRecovery/identityRecovery');
  bk: any;
  crypto: typeof import('../src/mesh/BackupCrypto');
  vault: typeof import('../src/engines/SecureKeyVault');
  /** RoamMesh only: this phone's media protocol and vault modules. */
  media: any;
}

let phoneNo = 0;
function boot(d: Disk): Phone {
  let out!: Phone;
  jest.isolateModules(() => {
    installMocks(d);
    const kv = require('@/store/secureKv');
    setOpener(kv, d);
    assertOwnStorageModules(`a5 phone ${++phoneNo}`, phoneStorageModules());
    const app = require('@/store/useAppStore').useAppStore;
    const mesh = require('@/store/useMeshStore').useMeshStore;
    const stores = [app, mesh];
    if (ROAM) {
      stores.push(require('@/store/useFriendsStore').useFriendsStore);
      stores.push(require('@/features/nearby/useFriendChatStore').useFriendChatStore);
    }
    out = {
      kv, app, mesh, stores,
      id: require('@/engines/ProfileIdentity'),
      dk: require('@/engines/DirectKeys'),
      rec: require('@/features/identityRecovery/identityRecovery'),
      bk: require('@/engines/IdentityBackup'),
      crypto: require('@/mesh/BackupCrypto'),
      vault: require('@/engines/SecureKeyVault'),
      media: ROAM ? { protocol: require('@/features/nearby/media/protocol'), vault: require('@/features/nearby/media/vault') } : null,
    };
  });
  return out;
}

async function start(d: Disk): Promise<Phone> {
  d.dead = false;
  d.crashAtWrite = undefined;
  d.beforeWrite = undefined;
  const p = boot(d);
  for (const s of p.stores) await s.persist.rehydrate().catch(() => undefined);
  return p;
}
const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const errorOf = (p: Promise<unknown>) => p.then(() => 'resolved', (e: Error) => String(e?.message ?? e));
const rnd = (n: number) => new Uint8Array(require('crypto').randomBytes(n));

// A5 fix r4: the group record carries the same key the phone keeps in the group's Keystore slot (`key-<id>`, saved by
// establish), as the app keeps them (review r3 Hajj note: the fixture's record key did not match its vault key).
function group(id: string) {
  return {
    groupId: id, groupName: `Group ${id}`, groupKeyBase64: `key-${id}`,
    groupHashHex: 'ab'.repeat(16), referencePressureHpa: 1013, createdAtMs: 1,
    hotel: { name: 'H', city: 'Makkah', addressArabic: '', roomNumber: '', leaderPhone: '', coord: { lat: 21.4, lng: 39.8 } },
  };
}

/** A phone with an established identity (first install), its profile recorded, and one group with its key. */
async function establish(d: Disk, groupId: string): Promise<Phone> {
  const p = await start(d);
  expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
  // This phone's roster signer (as RosterIdentity stores it).
  const { ed25519 } = require('@noble/curves/ed25519');
  const signerPriv = require('crypto').randomBytes(32);
  d.secure.set(SIGNER, JSON.stringify({ publicKeyHex: Buffer.from(ed25519.getPublicKey(signerPriv)).toString('hex'), privateKeyHex: signerPriv.toString('hex') }));
  const pk = p.id.profileIdentity.publicKeyHex()!;
  const uid = p.id.profileIdentity.userId()!;
  p.app.setState((s: any) => ({ profile: { ...s.profile, displayName: `owner of ${groupId}`, ed25519PublicKeyHex: pk, userId: uid }, onboardingComplete: true }));
  p.mesh.getState().upsertGroup(group(groupId), true);
  await p.vault.secureKeyVault.saveGroupKey(`key-${groupId}`, groupId);
  for (let i = 0; i < 100 && !(d.enc?.get(APP_STORE) ?? '').includes(pk); i++) await settle(10);
  for (let i = 0; i < 100 && !(d.enc?.get(MESH_STORE) ?? '').includes(groupId); i++) await settle(10);
  expect(d.enc!.get(APP_STORE)).toContain(pk);
  expect(d.enc!.get(MESH_STORE)).toContain(groupId);
  return p;
}

/** What identity a phone's disk holds: every identity part must agree. */
function diskIdentity(p: Phone, d: Disk) {
  const seed = d.secure.get(SEED) ?? null;
  const pk = seed ? p.id.generateEd25519KeyPair(Uint8Array.from(Buffer.from(seed, 'hex'))).publicKeyHex : null;
  const app = JSON.parse(d.enc?.get(APP_STORE) ?? '{}')?.state;
  const mesh = JSON.parse(d.enc?.get(MESH_STORE) ?? '{}')?.state;
  const dm = d.secure.get(DM) ?? null;
  const dmPub = dm ? (require('../src/mesh/DirectCrypto') as typeof import('../src/mesh/DirectCrypto')).publicKeyFromPrivate(new Uint8Array(Buffer.from(dm, 'base64'))) : null;
  return {
    pk,
    markerOk: pk !== null && d.async.get(MARKER) === p.id.identityMarkerFor(pk),
    recordOk: pk !== null && d.enc?.get(RECORD) === p.id.identityMarkerFor(pk),
    profileKey: app?.profile?.ed25519PublicKeyHex ?? null,
    profileUserId: app?.profile?.userId ?? null,
    dm,
    dmMarkerOk: dmPub !== null && d.async.get(DM_MARKER) === p.dk.dmKeyMarkerFor(dmPub),
    signer: d.secure.get(SIGNER) ?? null,
    groups: ((mesh?.groups ?? []) as { groupId: string }[]).map((g) => g.groupId).sort(),
  };
}

/** Everything on a phone's disk except the Keystore probe slot (written by every secure-storage availability check). */
function snapshot(d: Disk): string {
  const secure = [...d.secure].filter(([k]) => k !== PROBE);
  return JSON.stringify({ secure, async: [...d.async], enc: [...(d.enc ?? new Map())] });
}

async function backupOf(p: Phone): Promise<string> {
  return p.bk.createBackupText(PW);
}

// ---------------------------------------------------------------------------------------------------------------------
describe('A5 backup: password-encrypted, complete, refused when a protected credential cannot be read', () => {
  it('B1 (RoamMesh P6) the backup carries the profile signing seed, the private-message key, the signer, groups with keys, and its identity + checksum', async () => {
    const d = newDisk();
    const p = await establish(d, 'g1');
    const payload = await p.bk.gatherBackupPayload();
    expect(payload.profileSeedHex).toBe(d.secure.get(SEED));
    expect(payload.dmPrivB64).toBe(d.secure.get(DM));
    expect(payload.signer).toBe(d.secure.get(SIGNER));
    expect(payload.groups.map((g: any) => [g.group.groupId, g.key])).toEqual([['g1', 'key-g1']]);
    expect(payload.identity).toEqual({ publicKeyHex: p.id.profileIdentity.publicKeyHex(), userId: p.id.profileIdentity.userId() });
    expect(payload.digest).toMatch(/^[0-9a-f]{64}$/);
    const text = await backupOf(p);
    expect(text.startsWith('RMBK1.')).toBe(true);
    // Never plaintext: neither the seed nor the private-message key appears in the sealed text.
    expect(text).not.toContain(d.secure.get(SEED)!);
    expect(text).not.toContain(d.secure.get(DM)!);
    expect(Buffer.from(text.slice(6), 'base64url').toString('utf8')).not.toContain(d.secure.get(SEED)!);
  }, 30000);

  it.each([
    ['the roster signer', SIGNER],
    ['the private-message key', DM],
    ['the profile seed', SEED],
    ['a group key', GROUP_SLOT('g1')],
  ])('B2 a read error of %s blocks the backup (never a backup without that key)', async (_what, slot) => {
    const d = newDisk();
    const p = await establish(d, 'g1');
    d.failSecureReadOf = slot;
    expect(await errorOf(p.bk.createBackupText(PW))).not.toBe('resolved');
  }, 30000);

  it('B3 the profile records a signing key whose seed is not on this phone: the backup is refused', async () => {
    const d = newDisk();
    const p = await establish(d, 'g1');
    d.secure.delete(SEED);
    p.id.profileIdentity.reset();
    expect(await errorOf(p.bk.gatherBackupPayload())).not.toBe('resolved');
  }, 30000);

  it('B4 encrypted storage locked: the backup is refused (the stores and keys cannot be verified)', async () => {
    const d = newDisk();
    await establish(d, 'g1');
    d.enc = null;
    const p = await start(d);
    expect(await errorOf(p.bk.createBackupText(PW))).not.toBe('resolved');
  }, 30000);
});

// ---------------------------------------------------------------------------------------------------------------------
describe('A5 restore: isolated validation, ownership, integrity (nothing changes when refused)', () => {
  it('V1 (Hajj PR4, RoamMesh P5) a backup of ANOTHER identity is refused without any change unless the user explicitly confirmed it', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const db = newDisk(); const pb = await establish(db, 'gB');
    const text = await backupOf(pb);
    const before = snapshot(da);
    const err = await pa.bk.restoreBackupText(text, PW).then(() => null, (e: any) => e);
    expect(err?.code).toBe('different_identity');
    expect(err?.info?.backupUserId).toBe(pb.id.profileIdentity.userId());
    expect(snapshot(da)).toBe(before);
    // Identity A still active and whole after a restart.
    const qa = await start(da);
    expect(await qa.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    // A5 r6 (A5-CACHE-1, owner authorization 2026-12-08): the refused restore's reservation dropped the key phone A had
    // loaded (it is read again from disk on the next use), so A's identity is compared through ensure(). Before r6 the
    // in-memory key survived the reservation (the audited cache defect). Original: decision/a4-original/.
    expect(qa.id.profileIdentity.userId()).toBe((await pa.id.profileIdentity.ensure()).userId);
  }, 40000);

  it('V2 (Hajj PR5) a profile whose key / user id is not the backup seed\'s is refused before any change', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const db = newDisk(); const pb = await establish(db, 'gB');
    const payload = await pb.bk.gatherBackupPayload();
    const before = snapshot(da);
    for (const profile of [
      { ...payload.profile, ed25519PublicKeyHex: 'ff'.repeat(32) },
      { ...payload.profile, userId: 'HUR-0000' },
    ]) {
      const forged = { ...payload, profile, digest: undefined };
      const text = await pb.crypto.sealBackup(forged, PW, rnd);
      const err = await pa.bk.restoreBackupText(text, PW, { replaceIdentity: true }).then(() => null, (e: any) => e);
      expect(err?.code).toBe('ownership');
      expect(snapshot(da)).toBe(before);
    }
    // A checksum that does not match the content is refused too.
    const tampered = await pb.crypto.sealBackup({ ...payload, dmPrivB64: Buffer.alloc(32, 9).toString('base64') }, PW, rnd);
    expect((await pa.bk.restoreBackupText(tampered, PW, { replaceIdentity: true }).then(() => null, (e: any) => e))?.code).toBe('ownership');
    expect(snapshot(da)).toBe(before);
  }, 40000);

  it('V3 (Hajj PR6, RoamMesh P1/P2) wrong password, truncated, bit-flipped or malformed-seed backups: refused, no change', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const db = newDisk(); const pb = await establish(db, 'gB');
    const text = await backupOf(pb);
    const before = snapshot(da);
    expect(await errorOf(pa.bk.restoreBackupText(text, 'wrong password 123', { replaceIdentity: true }))).toContain('bad_password_or_corrupt');
    expect(await errorOf(pa.bk.restoreBackupText(text.slice(0, text.length - 40), PW, { replaceIdentity: true }))).not.toBe('resolved');
    const flipped = text.split('');
    const i = Math.floor(flipped.length * 0.7);
    flipped[i] = flipped[i] === 'A' ? 'B' : 'A';
    expect(await errorOf(pa.bk.restoreBackupText(flipped.join(''), PW, { replaceIdentity: true }))).not.toBe('resolved');
    const payload = await pb.bk.gatherBackupPayload();
    const badSeed = await pb.crypto.sealBackup({ ...payload, profileSeedHex: 'zz', digest: undefined }, PW, rnd);
    expect(await errorOf(pa.bk.restoreBackupText(badSeed, PW, { replaceIdentity: true }))).toContain('bad_format');
    expect(snapshot(da)).toBe(before);
  }, 60000);

  it('V4 (A4) encrypted storage locked: the restore is refused before any change; no identity becomes active', async () => {
    const db = newDisk(); const pb = await establish(db, 'gB');
    const text = await backupOf(pb);
    const da = newDisk(); await establish(da, 'gA');
    const enc = da.enc!;
    da.enc = null;
    const pa = await start(da);
    const before = snapshot(da);
    const err = await pa.bk.restoreBackupText(text, PW, { replaceIdentity: true }).then(() => null, (e: any) => e);
    expect(err?.code).toBe('unavailable');
    expect(snapshot(da)).toBe(before);
    expect(pa.id.profileIdentity.userId()).toBeNull();
    da.enc = enc;
    const qa = await start(da);
    expect(await qa.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(diskIdentity(qa, da).pk).toBe(qa.id.profileIdentity.publicKeyHex());
  }, 40000);
});

// ---------------------------------------------------------------------------------------------------------------------
describe('A5 restore: transactional commit (failed writes roll back with an error; identity A or B whole)', () => {
  async function pair() {
    const db = newDisk(); const pb = await establish(db, 'gB');
    const text = await backupOf(pb);
    const da = newDisk(); const pa = await establish(da, 'gA');
    return { da, pa, db, pb, text, idA: diskIdentity(pa, da), idB: diskIdentity(pb, db) };
  }

  it('T1 (Hajj PR1/PR2, RoamMesh P4) the seed write fails: the restore rejects (never reports success) and identity A is whole, nothing partial', async () => {
    const { da, pa, text, idA } = await pair();
    const before = snapshot(da);
    da.failSecureWriteOf = SEED;
    const err = await pa.bk.restoreBackupText(text, PW, { replaceIdentity: true }).then(() => null, (e: any) => e);
    expect(err?.code).toBe('rolled_back');
    da.failSecureWriteOf = undefined;
    expect(snapshot(da)).toBe(before);
    expect(diskIdentity(pa, da)).toEqual(idA);
    const qa = await start(da);
    expect(await qa.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(qa.id.profileIdentity.publicKeyHex()).toBe(idA.pk);
    expect(qa.dk.directKeys.publicKey()).not.toBeNull();
  }, 40000);

  it.each([[DM], [SIGNER], [GROUP_SLOT('gB')], [MARKER]])('T2 (Hajj PR3, RoamMesh P3) a write of %s fails mid-commit: rolled back, groups and identity unchanged', async (slot) => {
    const { da, pa, text, idA } = await pair();
    const before = snapshot(da);
    if (slot === MARKER) {
      da.beforeWrite = (w) => { if (w === `async.set ${MARKER}`) throw new Error('storage full'); };
    } else {
      da.failSecureWriteOf = slot;
    }
    const err = await pa.bk.restoreBackupText(text, PW, { replaceIdentity: true }).then(() => null, (e: any) => e);
    expect(err?.code).toBe('rolled_back');
    da.failSecureWriteOf = undefined;
    da.beforeWrite = undefined;
    expect(snapshot(da)).toBe(before);
    expect(pa.mesh.getState().groups.map((g: any) => g.groupId)).toEqual(['gA']);
    expect(diskIdentity(pa, da)).toEqual(idA);
  }, 40000);

  it('T3 the restored groups / profile cannot be persisted: everything rolls back (no partial groups, identity A)', async () => {
    const { da, pa, text, idA } = await pair();
    da.failEncWritesOf = MESH_STORE;
    const err = await pa.bk.restoreBackupText(text, PW, { replaceIdentity: true }).then(() => null, (e: any) => e);
    expect(err?.code).toBe('rolled_back');
    da.failEncWritesOf = undefined;
    await settle(50);
    const qa = await start(da);
    expect(await qa.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const id = diskIdentity(qa, da);
    expect(id).toEqual(idA);
    expect(qa.id.profileIdentity.publicKeyHex()).toBe(idA.pk);
    expect(da.async.has(NOTE)).toBe(false);
    expect(da.enc!.has(JOURNAL)).toBe(false);
  }, 40000);

  it('T4 (A4 r5 TOCTOU) the encrypted store locks during the commit: no identity is active; after unlocking, identity A (rolled back) is whole', async () => {
    const { da, pa, text, idA } = await pair();
    const enc = da.enc!;
    let seen = 0;
    da.beforeWrite = (w) => { if (w.startsWith('secure.set ') && ++seen === 2) da.enc = null; };
    const err = await pa.bk.restoreBackupText(text, PW, { replaceIdentity: true }).then(() => null, (e: any) => e);
    expect(['rolled_back', 'incomplete']).toContain(err?.code);
    da.beforeWrite = undefined;
    // Still locked: a restart has no active identity (the restore cannot be recovered yet).
    const locked = await start(da);
    expect((await locked.rec.checkIdentityStartup(3000)).kind).not.toBe('ok');
    expect(locked.id.profileIdentity.userId()).toBeNull();
    expect(locked.dk.directKeys.publicKey()).toBeNull();
    da.enc = enc;
    const qa = await start(da);
    expect(await qa.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(diskIdentity(qa, da)).toEqual(idA);
    expect(da.async.has(NOTE)).toBe(false);
  }, 40000);

  it('T5 (Hajj PR7) process death at EVERY write of a restore, then restart (and a second restart): identity A or B whole, never mixed; groups all or none', async () => {
    const { da, text, idA, idB } = await pair();
    const pristine = { secure: new Map(da.secure), async: new Map(da.async), enc: new Map(da.enc!) };
    const outcomes: string[] = [];
    for (let n = 1; n < 200; n++) {
      da.secure = new Map(pristine.secure); da.async = new Map(pristine.async); da.enc = new Map(pristine.enc);
      const p = await start(da);
      da.crashAtWrite = da.writes + n;
      const r = await p.bk.restoreBackupText(text, PW, { replaceIdentity: true }).then(() => 'done', () => 'crashed');
      const crashed = da.dead;
      await settle(5);
      for (let restart = 0; restart < 2; restart++) {
        const q = await start(da);
        const s = await q.rec.checkIdentityStartup(5000);
        const id = diskIdentity(q, da);
        expect(s).toEqual({ kind: 'ok' });
        const which = id.pk === idA.pk ? 'A' : id.pk === idB.pk ? 'B' : 'mixed';
        expect(which).not.toBe('mixed');
        const want = which === 'A' ? idA : idB;
        expect({ ...id, groups: id.groups.filter((g) => g !== 'gA') }).toEqual({ ...want, profileUserId: want.profileUserId, groups: want.groups.filter((g) => g !== 'gA') });
        expect(id.groups).toEqual(which === 'A' ? ['gA'] : ['gA', 'gB']);
        expect(q.id.profileIdentity.publicKeyHex()).toBe(want.pk);
        expect(q.dk.directKeys.publicKey()).not.toBeNull();
        expect(da.async.has(NOTE)).toBe(false);
        expect(da.enc!.has(JOURNAL)).toBe(false);
        if (restart === 0) outcomes.push(which);
      }
      if (!crashed && r === 'done') break;
    }
    expect(outcomes).toContain('A');
    expect(outcomes).toContain('B');
    expect(outcomes[outcomes.length - 1]).toBe('B');
  }, 600000);
});

// ---------------------------------------------------------------------------------------------------------------------
describe('A5 restore: confirmed replacement, same identity, new phone, three isolated phones', () => {
  it('R1 three isolated phones: A\'s backup restores A whole on a new phone; on phone C it needs confirmation, then C becomes A (C\'s keys kept); phone A unchanged', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const idA = diskIdentity(pa, da);
    const text = await backupOf(pa);
    const snapA = snapshot(da);
    // Phone N: a new phone whose app was installed but has no identity yet (encrypted store working).
    const dn = newDisk();
    const pn = await start(dn);
    const r = await pn.bk.restoreBackupText(text, PW);
    expect(r).toMatchObject({ mode: 'new', identity: true, groups: 1 });
    const qn = await start(dn);
    expect(await qn.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(qn.id.profileIdentity.userId()).toBe(pa.id.profileIdentity.userId());
    expect(qn.dk.directKeys.publicKey()).toBe(pa.dk.directKeys.publicKey());
    expect(diskIdentity(qn, dn)).toEqual(idA);
    // Phone C has its own identity: refused without confirmation, then replaced after it.
    const dc = newDisk(); const pc = await establish(dc, 'gC');
    const idC = diskIdentity(pc, dc);
    expect((await pc.bk.restoreBackupText(text, PW).then(() => null, (e: any) => e))?.code).toBe('different_identity');
    expect(diskIdentity(pc, dc)).toEqual(idC);
    expect(await pc.bk.restoreBackupText(text, PW, { replaceIdentity: true })).toMatchObject({ mode: 'replace', identity: true });
    const qc = await start(dc);
    expect(await qc.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(qc.id.profileIdentity.userId()).toBe(pa.id.profileIdentity.userId());
    expect(qc.dk.directKeys.publicKey()).toBe(pa.dk.directKeys.publicKey());
    const after = diskIdentity(qc, dc);
    expect({ ...after, groups: [] }).toEqual({ ...idA, groups: [] });
    expect(after.groups).toEqual(['gA', 'gC']);
    // C's replaced key material is kept (never deleted by the app).
    const kept = [...dc.secure].find(([k]) => k.startsWith('smartpath_identity_replaced_keys_v1_'));
    expect(kept).toBeDefined();
    pristineSeedOf(idC, dc, kept![1]);
    // Phone A untouched by all of this.
    expect(snapshot(da)).toBe(snapA);
  }, 60000);

  it('R2 the same identity (seed lost on this phone, A4 recovery state): restores without confirmation and resumes the SAME identity', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const idA = diskIdentity(pa, da);
    const text = await backupOf(pa);
    da.secure.delete(SEED);
    da.secure.delete(DM);
    const lost = await start(da);
    expect((await lost.rec.checkIdentityStartup(5000)).kind).toBe('needed');
    const r = await lost.bk.restoreBackupText(text, PW);
    expect(r).toMatchObject({ mode: 'same', identity: true });
    const q = await start(da);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(diskIdentity(q, da)).toEqual(idA);
    expect(q.id.profileIdentity.publicKeyHex()).toBe(idA.pk);
  }, 40000);
});

/** The replaced-keys record keeps C's seed: read it back from the record and check it derives C's key. */
function pristineSeedOf(idC: { pk: string | null }, _d: Disk, keptJson: string): string | null {
  const seed = JSON.parse(keptJson).seed as string;
  const { ed25519 } = require('@noble/curves/ed25519');
  expect(Buffer.from(ed25519.getPublicKey(Buffer.from(seed, 'hex'))).toString('hex')).toBe(idC.pk);
  return seed;
}

// ---------------------------------------------------------------------------------------------------------------------
// A5 fix r4 (owner A5 decisions 2026-12-07, OWNER-AUTHORIZATION-2026-12-07-A5-FINAL-CORRECTION): L1-L3 TIGHTENED. Before
// r4 they expected another person's seedless backup (L1) and an ownerless one (L2) to make their group active, and a
// backup naming this phone's PUBLIC key to activate a foreign private-message key (old L3). The owner decided: "A
// different person's seedless backup must not replace the active identity, group keys or message-store authority. Any
// permitted historical import must remain isolated and nonactive" and "Legacy backups without a signing seed may be
// restored into the active account only when ownership and compatibility with the current identity are verified".
const QUARANTINE_PREFIX = 'smartpath_group_key_quarantine_v1_';
const quarantined = (d: Disk) => [...(d.enc ?? new Map())].filter(([k]) => k.startsWith(QUARANTINE_PREFIX)).map(([, v]) => JSON.parse(v));

describe('A5 D5 legacy backups without a seed', () => {
  async function legacyText(p: Phone, profile: unknown, withDm: boolean | string, d: Disk) {
    const dm = typeof withDm === 'string' ? withDm : withDm ? Buffer.alloc(32, 0x5c).toString('base64') : null;
    const payload = { v: 1, createdAtMs: 1, signer: null, dmPrivB64: dm, groups: [{ group: group('gL'), key: 'key-gL' }], profile };
    void d;
    return p.crypto.sealBackup(payload, PW, rnd);
  }

  it('L1 a seedless backup of ANOTHER identity: isolated, nothing active (no group, no key), this phone\'s identity untouched — never mixed', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const idA = diskIdentity(pa, da);
    const text = await legacyText(pa, { displayName: 'x', ed25519PublicKeyHex: 'ee'.repeat(32), userId: 'HUR-0000' }, true, da);
    const r = await pa.bk.restoreBackupText(text, PW);
    expect(r).toMatchObject({ mode: 'groups-only', identity: false, groups: 0, quarantinedGroups: 1 });
    const q = await start(da);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const id = diskIdentity(q, da);
    expect(id).toEqual(idA);
    expect(id.groups).toEqual(['gA']);
    expect(da.secure.has(GROUP_SLOT('gL'))).toBe(false);
    const qr = quarantined(da);
    expect(qr.length).toBe(1);
    expect(qr[0].groups.map((g: any) => [g.groupId, g.reason, g.key])).toEqual([['gL', 'ownership_unverified', 'key-gL']]);
  }, 40000);

  it('L2 a seedless backup with profile:null (oldest format): isolated (ownership unknowable), nothing active, identity untouched', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const idA = diskIdentity(pa, da);
    const r = await pa.bk.restoreBackupText(await legacyText(pa, null, true, da), PW);
    expect(r).toMatchObject({ mode: 'groups-only', groups: 0, quarantinedGroups: 1 });
    expect(diskIdentity(pa, da)).toEqual(idA);
    expect(da.secure.has(GROUP_SLOT('gL'))).toBe(false);
  }, 40000);

  it('L3 a seedless backup with THIS phone\'s profile AND its own private-message key (ownership evidence) restores into this account', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const pk = pa.id.profileIdentity.publicKeyHex()!;
    const ownDm = da.secure.get(DM)!;
    const r = await pa.bk.restoreBackupText(await legacyText(pa, { displayName: 'me', ed25519PublicKeyHex: pk, userId: pa.id.profileIdentity.userId() }, ownDm, da), PW);
    expect(r).toMatchObject({ mode: 'legacy-same', identity: true, groups: 1, quarantinedGroups: 0 });
    expect(da.secure.get(DM)).toBe(ownDm);
    expect(da.secure.get(GROUP_SLOT('gL'))).toBe('key-gL');
    const q = await start(da);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(q.id.profileIdentity.publicKeyHex()).toBe(pk);
    expect(diskIdentity(q, da).dmMarkerOk).toBe(true);
    expect(diskIdentity(q, da).groups).toEqual(['gA', 'gL']);
  }, 40000);

  it('L3b a seedless backup naming THIS phone\'s public key but carrying a FOREIGN private-message key: isolated, the foreign key never active', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const idA = diskIdentity(pa, da);
    const pk = pa.id.profileIdentity.publicKeyHex()!;
    const r = await pa.bk.restoreBackupText(await legacyText(pa, { displayName: 'me', ed25519PublicKeyHex: pk, userId: pa.id.profileIdentity.userId() }, true, da), PW);
    expect(r).toMatchObject({ mode: 'groups-only', identity: false, groups: 0, quarantinedGroups: 1 });
    expect(diskIdentity(pa, da)).toEqual(idA);
    const q = await start(da);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(diskIdentity(q, da)).toEqual(idA);
    expect(allSecure(da).some((v) => v === Buffer.alloc(32, 0x5c).toString('base64'))).toBe(false);
  }, 40000);
});

const allSecure = (d: Disk) => [...d.secure.values()];

// ---------------------------------------------------------------------------------------------------------------------
// RoamMesh 1.4.2: friends, 1:1 chats and media are part of the same transaction (Hajj has none of these stores).
(ROAM ? describe : describe.skip)('A5 RoamMesh friends, chats and media in the restore transaction', () => {
  const PEER = 'HUR-PEER';
  async function phoneWithChat(d: Disk, groupId: string) {
    const p = await establish(d, groupId);
    const { protocol, vault } = p.media;
    const bytes = new Uint8Array(require('crypto').randomBytes(600));
    const att = protocol.makeAttachment('doc', bytes, undefined, 'note.bin');
    const friendChat = p.stores[3];
    const friends = p.stores[2];
    const ref = vault.mediaRef(PEER, 'm1', true);
    await vault.saveMedia(ref, att, bytes);
    friends.setState((s: any) => ({ friends: [...(s.friends ?? []), { userId: PEER, memberId: 9, displayName: 'Peer', role: 'pilgrim', ed25519PublicKeyHex: 'cd'.repeat(32), addedAtMs: 1 }] }));
    friendChat.setState((s: any) => ({ chats: { ...s.chats, [PEER]: [{ id: 'm1', mine: true, text: 'file', ts: 5, att, attUri: ref }, { id: 'm2', mine: false, text: 'hello', ts: 6 }] } }));
    for (let i = 0; i < 100 && !(d.enc?.get('roammesh-friend-chat-v1') ?? '').includes('hello'); i++) await settle(10);
    expect(d.enc!.get('roammesh-friend-chat-v1')).toContain('hello');
    return { p, ref };
  }

  it('M1 a failed commit removes the media it wrote and leaves friends and chats as they were', async () => {
    const db = newDisk(); const { p: pb, ref } = await phoneWithChat(db, 'gB');
    const text = await pb.bk.createBackupText(PW, true);
    const da = newDisk(); const pa = await establish(da, 'gA');
    const before = snapshot(da);
    da.failSecureWriteOf = GROUP_SLOT('gB');
    const err = await pa.bk.restoreBackupText(text, PW, { replaceIdentity: true }).then(() => null, (e: any) => e);
    expect(err?.code).toBe('rolled_back');
    da.failSecureWriteOf = undefined;
    expect(snapshot(da)).toBe(before);
    expect(da.enc!.has(ref)).toBe(false);
    expect(pa.stores[3].getState().chats[PEER]).toBeUndefined();
    expect((pa.stores[2].getState().friends ?? []).some((f: any) => f.userId === PEER)).toBe(false);
  }, 40000);

  it('M2 a successful restore brings friends, chats and media; a chats persistence failure reverts everything (identity A)', async () => {
    const db = newDisk(); const { p: pb, ref } = await phoneWithChat(db, 'gB');
    const text = await pb.bk.createBackupText(PW, true);
    const da = newDisk(); const pa = await establish(da, 'gA');
    const idA = diskIdentity(pa, da);
    da.failEncWritesOf = 'roammesh-friend-chat-v1';
    const err = await pa.bk.restoreBackupText(text, PW, { replaceIdentity: true }).then(() => null, (e: any) => e);
    expect(err?.code).toBe('rolled_back');
    da.failEncWritesOf = undefined;
    await settle(50);
    const qa = await start(da);
    expect(await qa.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(diskIdentity(qa, da)).toEqual(idA);
    expect(da.enc!.has(ref)).toBe(false);
    // Now without the fault: everything arrives, identity B whole.
    const r = await qa.bk.restoreBackupText(text, PW, { replaceIdentity: true });
    expect(r).toMatchObject({ mode: 'replace', identity: true });
    const q2 = await start(da);
    expect(await q2.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(q2.id.profileIdentity.publicKeyHex()).toBe(pb.id.profileIdentity.publicKeyHex());
    expect(q2.stores[3].getState().chats[PEER].map((m: any) => m.id)).toEqual(['m1', 'm2']);
    expect((q2.stores[2].getState().friends ?? []).some((f: any) => f.userId === PEER)).toBe(true);
    expect(da.enc!.get(ref)).toBe(db.enc!.get(ref));
  }, 60000);
});
