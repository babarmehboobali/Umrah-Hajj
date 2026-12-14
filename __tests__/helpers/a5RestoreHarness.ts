/**
 * A5 fix r1 (2026-12-07): the simulated-phone harness of the A5 restore suites (identityBackupTransactionalA5Astra and
 * the A5 review r1 probes), shared by the A5 fix r1 regressions. Production modules on simulated phones: one module
 * registry and one disk per phone (phoneIsolation); only the platform (Keystore, AsyncStorage, SQLCipher) is simulated.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
import * as fs from 'fs';
import * as path from 'path';
import { assertOwnStorageModules, phoneStorageModules } from './phoneIsolation';

export const ROAM = fs.existsSync(path.join(__dirname, '..', '..', 'src/features/nearby/media/vault.ts'));

export type Disk = {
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
export const newDisk = (encrypted = true): Disk => ({ secure: new Map(), async: new Map(), enc: encrypted ? new Map() : null, writes: 0, dead: false });

export const SEED = 'umrah_identity_ed25519_v10_2';
export const MARKER = 'smartpath_profile_identity_marker_v1';
export const DM = 'umrah_dm_x25519_v10_2';
export const DM_MARKER = 'smartpath_dm_key_marker_v1';
export const SIGNER = 'umrah_roster_ed25519_v11_2';
export const RECORD = 'smartpath_profile_identity_activated_v1';
export const PROBE = 'smartpath_identity_keystore_probe_v1';
export const NOTE = 'smartpath_identity_restore_pending_v1';
export const JOURNAL = 'smartpath_identity_restore_journal_v1';
export const APP_STORE = 'umrah-app-store-v9';
export const MESH_STORE = 'umrah-mesh-store-v8';
export const GROUP_SLOT = (id: string) => `umrah_mesh_aes256_key_v10_group_${id}`;
export const PW = 'correct horse battery staple';

export class Killed extends Error {}
export function write(d: Disk, what: string): void {
  if (d.dead) throw new Killed('process killed');
  d.beforeWrite?.(what);
  d.writes += 1;
  if (d.crashAtWrite !== undefined && d.writes >= d.crashAtWrite) {
    d.dead = true;
    throw new Killed('process killed');
  }
}
export function read(d: Disk): void {
  if (d.dead) throw new Killed('process killed');
}

export function installMocks(d: Disk) {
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

export function setOpener(kv: any, d: Disk) {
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

export interface Phone {
  kv: any;
  app: any;
  mesh: any;
  stores: any[];
  id: typeof import('../../src/engines/ProfileIdentity');
  dk: typeof import('../../src/engines/DirectKeys');
  rec: typeof import('../../src/features/identityRecovery/identityRecovery');
  bk: any;
  crypto: typeof import('../../src/mesh/BackupCrypto');
  vault: typeof import('../../src/engines/SecureKeyVault');
  /** RoamMesh only: this phone's media protocol and vault modules. */
  media: any;
  roster: typeof import('../../src/engines/RosterIdentity');
  rosterBridge: typeof import('../../src/engines/RosterSyncBridge');
  journal: typeof import('../../src/engines/IdentityRestoreJournal');
}

let phoneNo = 0;
export function boot(d: Disk): Phone {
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
      roster: require('@/engines/RosterIdentity'),
      rosterBridge: require('@/engines/RosterSyncBridge'),
      journal: require('@/engines/IdentityRestoreJournal'),
      media: ROAM ? { protocol: require('@/features/nearby/media/protocol'), vault: require('@/features/nearby/media/vault') } : null,
    };
  });
  return out;
}

export async function start(d: Disk): Promise<Phone> {
  d.dead = false;
  d.crashAtWrite = undefined;
  d.beforeWrite = undefined;
  const p = boot(d);
  for (const s of p.stores) await s.persist.rehydrate().catch(() => undefined);
  return p;
}
export const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
export const errorOf = (p: Promise<unknown>) => p.then(() => 'resolved', (e: Error) => String(e?.message ?? e));
export const rnd = (n: number) => new Uint8Array(require('crypto').randomBytes(n));

export // A5 fix r4: the group record carries the same key the phone keeps in the group's Keystore slot (`key-<id>`, saved by
// establish), as the app keeps them (review r3 Hajj note: the fixture's record key did not match its vault key).
function group(id: string) {
  return {
    groupId: id, groupName: `Group ${id}`, groupKeyBase64: `key-${id}`,
    groupHashHex: 'ab'.repeat(16), referencePressureHpa: 1013, createdAtMs: 1,
    hotel: { name: 'H', city: 'Makkah', addressArabic: '', roomNumber: '', leaderPhone: '', coord: { lat: 21.4, lng: 39.8 } },
  };
}

/** A phone with an established identity (first install), its profile recorded, and one group with its key. */
export async function establish(d: Disk, groupId: string): Promise<Phone> {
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
export function diskIdentity(p: Phone, d: Disk) {
  const seed = d.secure.get(SEED) ?? null;
  const pk = seed ? p.id.generateEd25519KeyPair(Uint8Array.from(Buffer.from(seed, 'hex'))).publicKeyHex : null;
  const app = JSON.parse(d.enc?.get(APP_STORE) ?? '{}')?.state;
  const mesh = JSON.parse(d.enc?.get(MESH_STORE) ?? '{}')?.state;
  const dm = d.secure.get(DM) ?? null;
  const dmPub = dm ? (require('../../src/mesh/DirectCrypto') as typeof import('../../src/mesh/DirectCrypto')).publicKeyFromPrivate(new Uint8Array(Buffer.from(dm, 'base64'))) : null;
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
export function snapshot(d: Disk): string {
  const secure = [...d.secure].filter(([k]) => k !== PROBE);
  return JSON.stringify({ secure, async: [...d.async], enc: [...(d.enc ?? new Map())] });
}

export async function backupOf(p: Phone): Promise<string> {
  return p.bk.createBackupText(PW);
}

export const dmPubOf = (b64: string) =>
  (require('../../src/mesh/DirectCrypto') as typeof import('../../src/mesh/DirectCrypto')).publicKeyFromPrivate(new Uint8Array(Buffer.from(b64, 'base64')));
export const allValues = (d: Disk) => [...d.secure.values(), ...d.async.values(), ...(d.enc ? [...d.enc.values()] : [])];

/** Phone B (identity B, group gB) and its backup; phone A (identity A, group gA). */
export async function pairAB() {
  const db = newDisk(); const pb = await establish(db, 'gB');
  const text = await backupOf(pb);
  const da = newDisk(); const pa = await establish(da, 'gA');
  return { da, pa, db, pb, text, idA: diskIdentity(pa, da), idB: diskIdentity(pb, db) };
}
