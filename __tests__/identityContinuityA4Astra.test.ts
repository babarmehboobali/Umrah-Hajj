/**
 * P0-A / A4 identity continuity (owner directive 2026-12-07, Stage 2). Real production modules (ProfileIdentity,
 * useAppStore, secureKv); every simulated phone runs in its own module registry with its own Keystore, AsyncStorage
 * and encrypted-database maps (no require outside isolateModules: see stage-a4/root-cause.md).
 *
 * An established identity is never silently replaced after a temporary secure-storage failure or an empty/null read.
 * A new identity needs the user's explicit confirmation; the old encrypted store is left unchanged.
 */
import { assertOwnStorageModules, phoneStorageModules } from './helpers/phoneIsolation';

type Disk = {
  secure: Map<string, string>;
  async: Map<string, string>;
  enc: Map<string, string> | null;
  failSeedReads?: number;
  seedReadsNull?: boolean;
  failSeedWrites?: boolean;
  dropSeedWrites?: boolean;
  failDmReads?: number;
  dropDmWrites?: boolean;
};
const newDisk = (encrypted = true): Disk => ({ secure: new Map(), async: new Map(), enc: encrypted ? new Map() : null });
const SEED = 'umrah_identity_ed25519_v10_2';
const MARKER = 'smartpath_profile_identity_marker_v1';
const ESTABLISHED = 'smartpath_sqlcipher_established_v1';
const DM = 'umrah_dm_x25519_v10_2';
const DM_MARKER = 'smartpath_dm_key_marker_v1';

function installMocks(disk: Disk) {
  jest.doMock('expo-secure-store', () => ({
    getItemAsync: jest.fn(async (k: string) => {
      if (k === SEED && disk.failSeedReads && disk.failSeedReads-- > 0) throw new Error('keystore busy');
      if (k === SEED && disk.seedReadsNull) return null;
      if (k === DM && disk.failDmReads && disk.failDmReads-- > 0) throw new Error('keystore busy');
      return disk.secure.get(k) ?? null;
    }),
    setItemAsync: jest.fn(async (k: string, v: string) => {
      if (k === SEED && disk.failSeedWrites) throw new Error('keystore write failed');
      if (k === SEED && disk.dropSeedWrites) return;
      if (k === DM && disk.dropDmWrites) return;
      disk.secure.set(k, v);
    }),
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
}

interface Booted {
  app: any;
  dk: typeof import('../src/engines/DirectKeys');
  id: typeof import('../src/engines/ProfileIdentity');
  kv: typeof import('../src/store/secureKv');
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
          if (sql.includes('cipher_version')) return { cipher_version: 'a4' };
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
    assertOwnStorageModules(`a4 phone ${++phoneNo}`, phoneStorageModules());
    out = { app: require('@/store/useAppStore').useAppStore, id: require('@/engines/ProfileIdentity'), dk: require('@/engines/DirectKeys'), kv };
  });
  return out;
}

async function start(disk: Disk): Promise<Booted> {
  const p = boot(disk);
  await p.app.persist.rehydrate().catch(() => undefined);
  return p;
}

/** What the app does after ensure (onboarding / ensureFriendKeys): the encrypted profile records the signed identity. */
async function ensureAndRecord(p: Booted) {
  const r = await p.id.profileIdentity.ensure();
  if (!p.app.getState().profile.userId) p.app.getState().updateProfile({ userId: r.userId, ed25519PublicKeyHex: r.publicKeyHex });
  await new Promise((r2) => setImmediate(r2));
  return r;
}
const errorOf = (p: Promise<unknown>) => p.then(() => 'resolved', (e: Error) => String(e?.message ?? e));
const snapshot = (d: Disk) => JSON.stringify({ secure: [...d.secure], enc: d.enc ? [...d.enc] : null });

describe('A4 identity separation across simulated phones', () => {
  it('three phones in one process get three distinct identities and keys; a crash/restart keeps each one', async () => {
    const disks = [newDisk(), newDisk(), newDisk()];
    const first: { userId: string; publicKeyHex: string }[] = [];
    for (const d of disks) first.push(await ensureAndRecord(await start(d)));
    expect(new Set(first.map((x) => x.userId)).size).toBe(3);
    expect(new Set(first.map((x) => x.publicKeyHex)).size).toBe(3);
    expect(new Set(disks.map((d) => d.secure.get(SEED))).size).toBe(3);
    for (const d of disks) expect(d.async.get(MARKER)).toMatch(/^[0-9a-f]{32}$/);
    // Crash: every module and in-memory state is gone; each phone starts again from its own disk.
    for (let i = 0; i < disks.length; i++) {
      const again = await start(disks[i]!);
      expect(again.app.getState().profile.userId).toBe(first[i]!.userId);
      expect(await again.id.profileIdentity.ensure()).toEqual(first[i]);
    }
  });
});

describe('A4 (a) an empty or null seed read never becomes a new identity', () => {
  it('lost seed while the encrypted profile holds the identity: recovery required, nothing generated or written', async () => {
    const d = newDisk();
    await ensureAndRecord(await start(d));
    d.secure.delete(SEED);
    const before = snapshot(d);
    const p = await start(d);
    expect(await errorOf(p.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_RECOVERY_REQUIRED');
    expect(p.id.profileIdentity.userId()).toBeNull();
    expect(snapshot(d)).toBe(before);
    expect(await p.id.assessProfileIdentity()).toEqual({ state: 'recovery-required' });
  });

  it('a null read of a seed that is still stored: recovery required, the stored seed is never overwritten', async () => {
    const d = newDisk();
    const id = await ensureAndRecord(await start(d));
    const seed = d.secure.get(SEED);
    d.seedReadsNull = true;
    const p = await start(d);
    expect(await errorOf(p.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_RECOVERY_REQUIRED');
    expect(d.secure.get(SEED)).toBe(seed);
    d.seedReadsNull = false;
    expect(await (await start(d)).id.profileIdentity.ensure()).toEqual(id);
  });

  it('only the identity marker remains (encrypted profile also gone): still recovery required', async () => {
    const d = newDisk();
    await ensureAndRecord(await start(d));
    d.secure.delete(SEED);
    d.enc!.clear();
    const p = await start(d);
    expect(await errorOf(p.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_RECOVERY_REQUIRED');
    expect(d.secure.has(SEED)).toBe(false);
  });

  it('the profile cannot be consulted on a phone that had encrypted storage: unavailable, nothing written', async () => {
    const d = newDisk(false);
    d.async.set(ESTABLISHED, '1'); // this phone opened its protected store before; today it is locked
    const p = await start(d);
    expect(await errorOf(p.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_UNAVAILABLE');
    expect(d.secure.has(SEED)).toBe(false);
    expect(d.async.has(MARKER)).toBe(false);
  }, 15000);

  // A4 r3 (owner decision 2026-12-07, "A4 identity creation while encrypted storage is locked") supersedes the earlier
  // case "a proven first install whose encrypted store is locked still gets one identity": no identity is created,
  // advertised or used while the store is locked, even on a proven first install. Once it opens, one identity is made.
  it('a proven first install whose encrypted store is locked gets no identity until the store opens; then exactly one', async () => {
    const d = newDisk(false);
    const p = await start(d);
    expect(await errorOf(p.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_UNAVAILABLE');
    expect(p.id.profileIdentity.userId()).toBeNull();
    expect(p.id.profileIdentity.publicKeyHex()).toBeNull();
    expect(d.secure.has(SEED)).toBe(false);
    expect(d.async.has(MARKER)).toBe(false);
    await p.dk.directKeys.ensure();
    expect(p.dk.directKeys.publicKey()).toBeNull();
    expect(d.secure.has(DM)).toBe(false);
    d.enc = new Map(); // the phone was unlocked
    const q = await start(d);
    const id = await q.id.profileIdentity.ensure();
    expect(id.userId).toMatch(/^HUR-/);
    expect(d.secure.get(SEED)).toMatch(/^[0-9a-f]{64}$/);
    expect(await (await start(d)).id.profileIdentity.ensure()).toEqual(id);
  }, 15000);
});

describe('A4 transient read errors and failed writes', () => {
  it('a transient seed read failure is retried; a persistent one rejects and writes nothing; a later start loads the same identity', async () => {
    const d = newDisk();
    const id = await ensureAndRecord(await start(d));
    d.failSeedReads = 2;
    expect(await (await start(d)).id.profileIdentity.ensure()).toEqual(id);
    d.failSeedReads = 3;
    const before = snapshot(d);
    const p = await start(d);
    expect(await errorOf(p.id.profileIdentity.ensure())).toMatch(/unreadable/);
    expect(snapshot(d)).toBe(before);
    expect(await p.id.profileIdentity.ensure()).toEqual(id); // the same process retries later
  });

  it('first run: a seed write that fails, or that does not read back, is never used and leaves no marker', async () => {
    const d = newDisk();
    d.failSeedWrites = true;
    let p = await start(d);
    expect(await errorOf(p.id.profileIdentity.ensure())).not.toBe('resolved');
    expect(p.id.profileIdentity.userId()).toBeNull();
    expect(d.async.has(MARKER)).toBe(false);
    d.failSeedWrites = false;
    d.dropSeedWrites = true;
    p = await start(d);
    expect(await errorOf(p.id.profileIdentity.ensure())).toContain('not persisted');
    expect(p.id.profileIdentity.userId()).toBeNull();
    expect(d.async.has(MARKER)).toBe(false);
    d.dropSeedWrites = false;
    expect((await p.id.profileIdentity.ensure()).userId).toMatch(/^HUR-/);
  });
});

describe('A4 (d) a stored seed that is not the recorded identity', () => {
  it('is not used (changed, recovery required) and never signs; it is never overwritten', async () => {
    const d = newDisk();
    await ensureAndRecord(await start(d));
    const other = '11'.repeat(32);
    d.secure.set(SEED, other);
    const p = await start(d);
    expect(await errorOf(p.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED');
    expect(await errorOf(p.id.readPersistedProfilePublicKey())).toContain('PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED');
    expect(d.secure.get(SEED)).toBe(other);
  });
});

describe('A4 a new identity only after explicit confirmation; the old encrypted store is unchanged', () => {
  // A5 r6 owner decision 2026-12-08 (STRICT A5-BIND-1, C3/C4). Unsafe prior assumption: that the user's confirmation may
  // create a new identity while the encrypted profile still records the lost one (the new key and the recorded key then
  // disagree, i.e. a confirmation authorising a key mismatch). Now that confirmation is refused with nothing written
  // (protected recovery; restoring the matching encrypted backup is the authenticated path). The A4 rule itself (a new
  // identity only after explicit confirmation, old marker kept, messages and profile records untouched) is kept and
  // still checked for a phone whose profile never recorded an identity. Original: decision/a4-original/.
  it('recovery: confirmation is required; the old marker is kept; messages and profile records are not touched', async () => {
    const d = newDisk();
    const old = await ensureAndRecord(await start(d));
    d.enc!.set('hajj-friend-chat-v1', '{"state":{"chats":{"x":[{"id":"m1","text":"kept"}]}}}');
    d.secure.delete(SEED);
    const oldMarker = d.async.get(MARKER);
    const recorded = await start(d);
    const encRecorded = JSON.stringify([...d.enc!]);
    await expect(recorded.id.confirmNewProfileIdentity(true)).rejects.toThrow('PROFILE_IDENTITY_BINDING_MISMATCH');
    expect(d.secure.has(SEED)).toBe(false);
    expect(JSON.stringify([...d.enc!])).toBe(encRecorded);
    expect(d.async.get(MARKER)).toBe(oldMarker);
    // A profile that never recorded the identity (pre-A4 onboarding): the A4 confirmation flow applies unchanged.
    recorded.app.getState().updateProfile({ userId: '', ed25519PublicKeyHex: '' });
    for (let i = 0; i < 100 && (d.enc!.get('umrah-app-store-v9') ?? '').includes(old.publicKeyHex); i++) await new Promise((r) => setTimeout(r, 10));
    const encBefore = JSON.stringify([...d.enc!]);
    const p = await start(d);
    await expect(p.id.confirmNewProfileIdentity(false)).rejects.toThrow('PROFILE_IDENTITY_CONFIRMATION_REQUIRED');
    expect(d.secure.has(SEED)).toBe(false);
    const fresh = await p.id.confirmNewProfileIdentity(true);
    expect(fresh.userId).not.toBe(old.userId);
    expect(JSON.stringify([...d.enc!])).toBe(encBefore);
    const kept = [...d.async].filter(([k]) => k.startsWith('smartpath_profile_identity_replaced_'));
    expect(kept.map(([, v]) => v)).toEqual([oldMarker]);
    expect(d.async.get(MARKER)).not.toBe(oldMarker);
    // The new identity survives a restart; a second confirmation is not allowed while the identity is intact.
    const again = await start(d);
    expect(await again.id.profileIdentity.ensure()).toEqual(fresh);
    await expect(again.id.confirmNewProfileIdentity(true)).rejects.toThrow('PROFILE_IDENTITY_NEW_NOT_ALLOWED');
  });

  // A5 r6 owner decision 2026-12-08 (STRICT A5-BIND-1, C1/C3). Unsafe prior assumption: that the user's confirmation may
  // accept a stored seed whose key differs from the key the encrypted profile records (that is exactly the R2 mixed
  // identity). Now refused, nothing written, never overwritten or regenerated; still accepted when the profile records
  // no identity (only the marker disagrees: the A4 case). Original: decision/a4-original/.
  it('changed: confirmation accepts the seed stored on this phone (never overwritten, never regenerated)', async () => {
    const d = newDisk();
    const first = await ensureAndRecord(await start(d));
    const other = '22'.repeat(32);
    d.secure.set(SEED, other);
    const recorded = await start(d);
    const before = snapshot(d);
    await expect(recorded.id.confirmNewProfileIdentity(true)).rejects.toThrow('PROFILE_IDENTITY_BINDING_MISMATCH');
    expect(snapshot(d)).toBe(before);
    expect(d.secure.get(SEED)).toBe(other);
    recorded.app.getState().updateProfile({ userId: '', ed25519PublicKeyHex: '' });
    for (let i = 0; i < 100 && (d.enc!.get('umrah-app-store-v9') ?? '').includes(first.publicKeyHex); i++) await new Promise((r) => setTimeout(r, 10));
    const p = await start(d);
    const accepted = await p.id.confirmNewProfileIdentity(true);
    expect(d.secure.get(SEED)).toBe(other);
    expect(accepted.publicKeyHex).toBe(p.id.generateEd25519KeyPair(p.id.hexToBytes(other)!).publicKeyHex);
  });
});

// Decided from the source text: requiring the module here (outside isolateModules) would leak its mocks into every phone.
describe('A4 DirectKeys (X25519 private-message key) is never silently replaced', () => {
  const settle = () => new Promise((r) => setImmediate(r));
  it('three phones have three distinct keys; a restart keeps each; a transient read error is retried', async () => {
    const disks = [newDisk(), newDisk(), newDisk()];
    const pubs: (string | null)[] = [];
    for (const d of disks) {
      const p = await start(d);
      await p.dk.directKeys.ensure();
      pubs.push(p.dk.directKeys.publicKey());
      await settle();
    }
    expect(new Set(pubs).size).toBe(3);
    for (const d of disks) expect(d.async.get(DM_MARKER)).toMatch(/^[0-9a-f]{32}$/);
    disks[0]!.failDmReads = 2;
    for (let i = 0; i < 3; i++) {
      const p = await start(disks[i]!);
      await p.dk.directKeys.ensure();
      expect(p.dk.directKeys.publicKey()).toBe(pubs[i]);
    }
  });

  it('a lost key on a phone that recorded one: no key, recovery required, nothing written', async () => {
    const d = newDisk();
    const p1 = await start(d);
    await p1.dk.directKeys.ensure();
    await settle();
    d.secure.delete(DM);
    const before = snapshot(d);
    const p = await start(d);
    await p.dk.directKeys.ensure();
    expect(p.dk.directKeys.publicKey()).toBeNull();
    expect(p.dk.directKeys.hasDurableIdentity()).toBe(false);
    expect(p.dk.directKeys.recoveryState()).toBe('DM_KEY_RECOVERY_REQUIRED');
    expect(snapshot(d)).toBe(before);
  });

  it('a stored key that is not the recorded one is not used and never overwritten', async () => {
    const d = newDisk();
    const p1 = await start(d);
    await p1.dk.directKeys.ensure();
    await settle();
    const other = Buffer.alloc(32, 7).toString('base64');
    d.secure.set(DM, other);
    const p = await start(d);
    await p.dk.directKeys.ensure();
    expect(p.dk.directKeys.publicKey()).toBeNull();
    expect(p.dk.directKeys.recoveryState()).toBe('DM_KEY_CHANGED_RECOVERY_REQUIRED');
    expect(d.secure.get(DM)).toBe(other);
  });

  it('a new key that does not read back is never used and leaves no marker', async () => {
    const d = newDisk();
    d.dropDmWrites = true;
    const p = await start(d);
    await p.dk.directKeys.ensure();
    await settle();
    expect(p.dk.directKeys.publicKey()).toBeNull();
    expect(d.async.has(DM_MARKER)).toBe(false);
  });

  it('export rejects on a read error (a backup never silently omits the key); import reads back and moves the marker', async () => {
    const d = newDisk();
    const p = await start(d);
    await p.dk.directKeys.ensure();
    await settle();
    d.failDmReads = 1;
    await expect(p.dk.exportDirectPrivateKeyB64()).rejects.toThrow('keystore busy');
    const restored = Buffer.alloc(32, 9).toString('base64');
    d.dropDmWrites = true;
    expect(await p.dk.importDirectPrivateKeyB64(restored)).toBe(false);
    d.dropDmWrites = false;
    expect(await p.dk.importDirectPrivateKeyB64(restored)).toBe(true);
    const after = await start(d);
    await after.dk.directKeys.ensure();
    expect(after.dk.directKeys.publicKey()).toBeTruthy();
    expect(after.dk.directKeys.recoveryState()).toBeNull();
  });

  it('a new key only after explicit confirmation; the old marker is kept; the encrypted store is unchanged', async () => {
    const d = newDisk();
    const p1 = await start(d);
    await p1.dk.directKeys.ensure();
    const old = p1.dk.directKeys.publicKey();
    await settle();
    d.secure.delete(DM);
    const oldMarker = d.async.get(DM_MARKER);
    const encBefore = JSON.stringify([...d.enc!]);
    const p = await start(d);
    await p.dk.directKeys.ensure();
    await expect(p.dk.confirmNewDirectKey(false)).rejects.toThrow('DM_KEY_CONFIRMATION_REQUIRED');
    expect(d.secure.has(DM)).toBe(false);
    const fresh = await p.dk.confirmNewDirectKey(true);
    expect(fresh).not.toBe(old);
    expect(p.dk.directKeys.publicKey()).toBe(fresh);
    expect(JSON.stringify([...d.enc!])).toBe(encBefore);
    expect([...d.async].filter(([k]) => k.startsWith('smartpath_dm_key_replaced_')).map(([, v]) => v)).toEqual([oldMarker]);
    await expect(p.dk.confirmNewDirectKey(true)).rejects.toThrow('DM_KEY_NEW_NOT_ALLOWED');
  });
});

const hajjOnly = /export async function exportProfileSeedHex/.test(
  jest.requireActual<typeof import('fs')>('fs').readFileSync(jest.requireActual<typeof import('path')>('path').join(__dirname, '../src/engines/ProfileIdentity.ts'), 'utf8'),
) ? describe : describe.skip;
hajjOnly('A4 (c)/(e) seed export and import (Hajj encrypted backup)', () => {
  it('(c) export rejects when the seed slot cannot be read (a backup never silently omits the key)', async () => {
    const d = newDisk();
    await ensureAndRecord(await start(d));
    d.failSeedReads = 1;
    const p = await start(d);
    await expect((p.id as any).exportProfileSeedHex()).rejects.toThrow('keystore busy');
  });

  it('(e) import reads the seed back; a write that does not read back is refused; a good import moves the marker', async () => {
    const d = newDisk();
    await ensureAndRecord(await start(d));
    const p = await start(d);
    const restored = '33'.repeat(32);
    d.dropSeedWrites = true;
    expect(await (p.id as any).importProfileSeedHex(restored)).toBe(false);
    d.dropSeedWrites = false;
    expect(await (p.id as any).importProfileSeedHex(restored)).toBe(true);
    // A5 r6 owner decision 2026-12-08 (STRICT A5-BIND-1, C1). Unsafe prior assumption: that a bare seed import (a legacy
    // writer with no production caller) becomes active although the encrypted profile still records the replaced key.
    // The import itself is unchanged (reads back, moves the marker); the imported seed activates once the profile
    // record names its key (the real restore writes both; here the record is set as the restore's profile patch would).
    // Original: decision/a4-original/.
    const restoredPk = p.id.generateEd25519KeyPair(p.id.hexToBytes(restored)!).publicKeyHex;
    const mismatched = await start(d);
    expect(await errorOf(mismatched.id.profileIdentity.ensure())).toContain('PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED');
    expect(d.secure.get(SEED)).toBe(restored);
    mismatched.app.getState().updateProfile({ userId: mismatched.id.deriveUserIdFromPublicKeyHex(restoredPk), ed25519PublicKeyHex: restoredPk });
    for (let i = 0; i < 100 && !(d.enc!.get('umrah-app-store-v9') ?? '').includes(restoredPk); i++) await new Promise((r) => setTimeout(r, 10));
    const after = await start(d);
    expect((await after.id.profileIdentity.ensure()).publicKeyHex).toBe(after.id.generateEd25519KeyPair(after.id.hexToBytes(restored)!).publicKeyHex);
  });
});
