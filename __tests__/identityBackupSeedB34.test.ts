/**
 * B3.4 task A (B3.3 open item, STEP3 [IDENTITY high]): the encrypted identity backup carried the roster signer, the
 * X25519 DM key, the groups and the profile, but not the Ed25519 PROFILE seed. After a restore on a new phone the
 * profile (its userId and public key) was restored while a fresh seed was generated, so the signed profile QR and
 * friend packets no longer matched the restored identity, and friends saw a stranger. The backup now carries the seed
 * (an optional field of the same v1 payload: older builds ignore it, older backups still restore), and restore writes
 * it back. A malformed seed in a backup is ignored, never written.
 */
const disk = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn(async (k: string, v: string) => void disk.set(k, v)),
  getItemAsync: jest.fn(async (k: string) => disk.get(k) ?? null),
  deleteItemAsync: jest.fn(async (k: string) => void disk.delete(k)),
  AFTER_FIRST_UNLOCK: 1,
}));
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(require('crypto').randomBytes(n)) }));
import { gatherBackupPayload, restoreBackupText } from '../src/engines/IdentityBackup';
import { sealBackup } from '../src/mesh/BackupCrypto';
import { PROFILE_SEED_SLOT, ProfileIdentityManager } from '../src/engines/ProfileIdentity';

const SEED = '0b'.repeat(32);
const rnd = (n: number) => new Uint8Array(require('crypto').randomBytes(n));

beforeEach(() => disk.clear());

describe('the identity backup carries the Ed25519 profile seed', () => {
  it('gather includes the stored seed', async () => {
    disk.set(PROFILE_SEED_SLOT, SEED);
    const p = await gatherBackupPayload();
    expect(p.v).toBe(1);
    expect(p.profileSeedHex).toBe(SEED);
  });

  it('restore on a new phone writes the seed back: the restored identity is the original one', async () => {
    disk.set(PROFILE_SEED_SLOT, SEED);
    const original = await new ProfileIdentityManager().ensure();
    const text = await sealBackup(await gatherBackupPayload(), 'correct horse', rnd);
    disk.clear(); // the new phone
    const r = await restoreBackupText(text, 'correct horse');
    expect(r.identity).toBe(true);
    expect(disk.get(PROFILE_SEED_SLOT)).toBe(SEED);
    expect(await new ProfileIdentityManager().ensure()).toEqual(original);
  }, 30_000);

  it('an older backup without the seed still restores; a malformed seed is never written', async () => {
    const old = { v: 1, createdAtMs: 1, signer: null, dmPrivB64: null, groups: [], profile: null };
    await expect(restoreBackupText(await sealBackup(old, 'correct horse', rnd), 'correct horse')).resolves.toMatchObject({ groups: 0 });
    expect(disk.has(PROFILE_SEED_SLOT)).toBe(false);
    // A5 (plan A5, owner D5): a malformed seed is now refused before any change (it was ignored and the rest applied).
    const bad = { ...old, profileSeedHex: 'zz' };
    await expect(restoreBackupText(await sealBackup(bad, 'correct horse', rnd), 'correct horse')).rejects.toThrow('bad_format');
    expect(disk.has(PROFILE_SEED_SLOT)).toBe(false);
  }, 30_000);
});
