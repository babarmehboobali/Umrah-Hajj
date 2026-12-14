/**
 * A5 fix r2 (2026-12-07; review r2 Hajj FAIL 1 / Q1; the same code in RoamMesh). Production modules on simulated phones
 * (helpers/a5RestoreHarness: one module registry and one disk per phone; only the Keystore, AsyncStorage and the
 * SQLCipher store are simulated).
 * A seedless (legacy) backup whose profile records this phone's own key next to another identity's user id was restored
 * as 'legacy-same' and wrote the foreign user id into the encrypted profile (a mixed identity; startup said ok). Now such
 * a backup is refused ('ownership', nothing changed); a legacy-same restore never changes the profile's key or user id;
 * and a profile that records the active key next to another user id is a CHANGED identity at startup (not active,
 * nothing written), settled only after the user's confirmation (the old user id kept, no new key).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  APP_STORE, PW, SEED, SIGNER, diskIdentity, errorOf, establish, group, newDisk, rnd, settle, snapshot, start,
} from './helpers/a5RestoreHarness';

const ROSTER_MARKER = 'smartpath_roster_signer_marker_v1';
const UNAVAILABLE = /ROSTER_SIGNER_UNAVAILABLE/;
const pubOf = (json: string | null | undefined) => (json ? JSON.parse(json).publicKeyHex : null);

// A5 fix r4: `dm` = this phone's own private-message key where the test needs a seedless backup that IS this phone's
// (ownership evidence; owner A5 decision: the public profile key alone does not prove ownership).
function legacyPayload(pa: any, profile: Record<string, unknown>, dm?: string) {
  return {
    v: 1, createdAtMs: 1, signer: null, dmPrivB64: dm ?? Buffer.alloc(32, 0x5c).toString('base64'),
    groups: [{ group: group('gL'), key: 'key-gL' }], profile,
  };
}

async function profileUserIdOnDisk(d: any): Promise<string | null> {
  return JSON.parse(d.enc?.get(APP_STORE) ?? '{}')?.state?.profile?.userId ?? null;
}

describe('A5 fix r2: no mixed identity from a legacy backup', () => {
  it('a seedless backup whose profile records THIS key but ANOTHER user id is refused; nothing changes; restart keeps A', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const idA = diskIdentity(pa, da);
    const pk = pa.id.profileIdentity.publicKeyHex()!;
    const otherUid = pa.id.deriveUserIdFromPublicKeyHex('ee'.repeat(32));
    expect(pa.id.isValidUserId(otherUid)).toBe(true);
    const text = await pa.crypto.sealBackup(legacyPayload(pa, { displayName: 'x', ed25519PublicKeyHex: pk, userId: otherUid }), PW, rnd);
    const before = snapshot(da);
    const err = await pa.bk.restoreBackupText(text, PW).then(() => null, (e: any) => e);
    await settle(50);
    expect(err?.code).toBe('ownership');
    expect(snapshot(da)).toBe(before);
    const q = await start(da);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(q.id.profileIdentity.publicKeyHex()).toBe(pk);
    expect(diskIdentity(q, da).profileUserId).toBe(idA.profileUserId);
    await expect(q.bk.createBackupText(PW)).resolves.toEqual(expect.any(String));
  }, 60000);

  it('a legacy-same restore keeps this phone\'s profile key and user id (only other profile fields are restored)', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const idA = diskIdentity(pa, da);
    const pk = pa.id.profileIdentity.publicKeyHex()!;
    const text = await pa.crypto.sealBackup(
      legacyPayload(pa, { displayName: 'restored name', ed25519PublicKeyHex: pk.toUpperCase(), userId: idA.profileUserId }, idA.dm!), PW, rnd,
    );
    const r = await pa.bk.restoreBackupText(text, PW);
    expect(r.mode).toBe('legacy-same');
    await settle(50);
    const after = diskIdentity(pa, da);
    expect(after.profileKey).toBe(pk);
    expect(after.profileUserId).toBe(idA.profileUserId);
    expect(JSON.parse(da.enc!.get(APP_STORE)!).state.profile.displayName).toBe('restored name');
    const q = await start(da);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(q.id.profileIdentity.publicKeyHex()).toBe(pk);
  }, 60000);

  it('startup: a profile recording the active key next to another user id is CHANGED (not active, nothing written); the user\'s confirmation keeps the old id and records the key\'s own; restart continuity', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const idA = diskIdentity(pa, da);
    const otherUid = pa.id.deriveUserIdFromPublicKeyHex('ee'.repeat(32));
    pa.app.setState((s: any) => ({ profile: { ...s.profile, userId: otherUid } }));
    for (let i = 0; i < 100 && (await profileUserIdOnDisk(da)) !== otherUid; i++) await settle(10);
    expect(await profileUserIdOnDisk(da)).toBe(otherUid);
    const q = await start(da);
    const seedBefore = da.secure.get(SEED);
    const before = snapshot(da);
    const s = await q.rec.checkIdentityStartup(5000);
    expect(s).toEqual({ kind: 'needed', need: { profile: 'changed', privateKey: null } });
    expect(q.id.profileIdentity.publicKeyHex()).toBeNull();
    expect(q.dk.directKeys.publicKey()).toBeNull();
    await expect(q.id.signWithPersistedProfile(idA.pk!, new Uint8Array([1]))).rejects.toThrow();
    expect(await errorOf(q.roster.ensureRosterIdentity())).toMatch(UNAVAILABLE);
    expect(snapshot(da)).toBe(before);
    // The user confirms on the recovery screen: no new key; the old user id is kept; the profile records the key's id.
    expect(await q.rec.confirmIdentityRecovery(true)).toBe(true);
    expect(da.secure.get(SEED)).toBe(seedBefore);
    expect(await profileUserIdOnDisk(da)).toBe(idA.profileUserId);
    expect([...da.enc!.entries()].some(([k, v]) => k.startsWith('smartpath_profile_user_id_replaced_v1_') && v === otherUid)).toBe(true);
    expect(q.id.profileIdentity.publicKeyHex()).toBe(idA.pk);
    const r = await start(da);
    expect(await r.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(r.id.profileIdentity.publicKeyHex()).toBe(idA.pk);
  }, 60000);
});
