/**
 * B3.4 task A (B3.3 open item, STEP3 [IDENTITY medium]): ProfileIdentity.ensure created a fresh Ed25519 identity when
 * the secure store threw (a transient keystore error), so for that session the user had another user id and key, and
 * friends saw a stranger; a stored value that read back malformed was overwritten with a new key (the identity lost
 * for good). Now: the read is retried; if the store cannot be read, or holds a malformed value, or a new key cannot be
 * saved, no identity is made up (ensure rejects, nothing is overwritten) and a later call tries again.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  IDENTITY_KEYSTORE_PROBE_SLOT, PROFILE_IDENTITY_ACTIVATION_RECORD, PROFILE_IDENTITY_MARKER, PROFILE_SEED_SLOT as SEED_SLOT,
  ProfileIdentityManager, generateEd25519KeyPair,
} from '../src/engines/ProfileIdentity';
import { SECURE_DB_KEY_SLOT, secureRemoveItem } from '../src/store/secureKv';

const get = SecureStore.getItemAsync as jest.Mock;
const set = SecureStore.setItemAsync as jest.Mock;
const SEED_HEX = '0b'.repeat(32);
const stored = generateEd25519KeyPair(new Uint8Array(32).fill(11));

beforeEach(() => {
  get.mockReset();
  set.mockReset();
  set.mockImplementation(async () => undefined);
});

/**
 * A4 r5 (owner authorization 2026-12-07, correction 1): a stored seed with no identity marker becomes active only after
 * its continuity is verified against the hydrated encrypted profile. The two read-retry cases below therefore run with
 * encrypted-profile evidence that records this seed (before r5 they ran with no evidence, which loaded the seed
 * unverified: the defect closed in r5). Their assertions are unchanged.
 */
const recordsThisSeed = async () => ({ hydrated: true, profileKeyHex: stored.publicKeyHex, userId: stored.userId });

describe('the profile identity fails closed', () => {
  it('a store that cannot be read: no identity is made up and nothing is written; a later call loads the stored one', async () => {
    get.mockImplementation(async () => {
      throw new Error('keystore busy');
    });
    const m = new ProfileIdentityManager(recordsThisSeed);
    await expect(m.ensure()).rejects.toThrow();
    expect(m.publicKeyHex()).toBeNull();
    expect(m.userId()).toBeNull();
    expect(set).not.toHaveBeenCalled();
    get.mockImplementation(async () => SEED_HEX);
    await expect(m.ensure()).resolves.toEqual({ publicKeyHex: stored.publicKeyHex, userId: stored.userId });
  });

  it('a single transient read error is retried within the same call', async () => {
    let n = 0;
    get.mockImplementation(async () => {
      n += 1;
      if (n === 1) throw new Error('busy');
      return SEED_HEX;
    });
    const m = new ProfileIdentityManager(recordsThisSeed);
    await expect(m.ensure()).resolves.toMatchObject({ userId: stored.userId });
  });

  it('a malformed stored value is never overwritten with a new key', async () => {
    get.mockImplementation(async () => 'not-a-seed');
    const m = new ProfileIdentityManager();
    await expect(m.ensure()).rejects.toThrow();
    expect(set).not.toHaveBeenCalled();
    expect(m.userId()).toBeNull();
  });

  it('an empty stored value is treated as corrupt and never overwritten', async () => {
    get.mockResolvedValue('');
    const m = new ProfileIdentityManager();
    await expect(m.ensure()).rejects.toThrow();
    expect(set).not.toHaveBeenCalled();
  });

  it('first run: a new key is created and saved; if it cannot be saved it is not used', async () => {
    // P0-A / A4 (2026-12-07): a first run is one with no earlier-identity evidence (no identity marker, and the
    // encrypted profile was consulted and holds no identity), and a new key is used only after it reads back, so the
    // store keeps what is written. Earlier cases loaded (and marked) another identity: start from a clean phone.
    const slots = new Map<string, string>();
    get.mockImplementation(async (k: string) => slots.get(k) ?? null);
    set.mockImplementation(async (k: string, v: string) => void slots.set(k, v));
    await AsyncStorage.removeItem(PROFILE_IDENTITY_MARKER);
    // A4 r3: an earlier case's encrypted activation record is earlier-identity evidence too (setup only: a clean phone).
    await secureRemoveItem(PROFILE_IDENTITY_ACTIVATION_RECORD);
    const firstRun = async () => ({ hydrated: true, profileKeyHex: '', userId: '' });
    const ok = new ProfileIdentityManager(firstRun);
    const id = await ok.ensure();
    // A4 r3: the seed is written exactly once; the only other Keystore writes allowed are the availability probe made
    // before generating (owner decision 2026-12-07) and the encrypted store's own key.
    const written = set.mock.calls.map(([k]) => k as string);
    expect(written.filter((k) => k === SEED_SLOT)).toHaveLength(1);
    expect(written.filter((k) => k !== SEED_SLOT && k !== IDENTITY_KEYSTORE_PROBE_SLOT && k !== SECURE_DB_KEY_SLOT)).toEqual([]);
    expect(id.userId).toMatch(/^HUR-/);
    slots.clear();
    await AsyncStorage.removeItem(PROFILE_IDENTITY_MARKER); // a true first run again
    await secureRemoveItem(PROFILE_IDENTITY_ACTIVATION_RECORD);
    set.mockImplementation(async () => {
      throw new Error('no keystore');
    });
    const bad = new ProfileIdentityManager(firstRun);
    await expect(bad.ensure()).rejects.toThrow();
    expect(bad.userId()).toBeNull();
  });

  it('callers that did not catch now handle an unavailable identity', () => {
    const friends = fs.readFileSync(path.join(__dirname, '..', 'src/features/nearby/nearbyFriends.ts'), 'utf8');
    const myQr = friends.slice(friends.indexOf('async function myQr()'), friends.indexOf('function myUserId()'));
    expect(myQr).toMatch(/try \{\s*await profileIdentity\.ensure\(\);/);
    for (const f of ['app/(modals)/profile-setup.tsx', 'app/(modals)/friends.tsx']) {
      const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
      const at = src.indexOf('profileIdentity.ensure()');
      expect(src.slice(Math.max(0, at - 80), at)).toMatch(/try \{/);
    }
  });
});
