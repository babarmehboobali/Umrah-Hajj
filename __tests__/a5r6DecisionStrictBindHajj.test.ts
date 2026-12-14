/**
 * A5 r6 owner decision 2026-12-08 (STRICT A5-BIND-1, one identity-security contract for both apps; Hajj):
 *  C1 identity activation is blocked whenever the stored signing seed's public key and the hydrated profile record's
 *     full Ed25519 public key disagree (or the record names another key's user id), whatever the marker says and
 *     whatever the user confirmed before;
 *  C2 that is the protected recovery state: start-up is never 'ok', no profile / private-message / roster key is active,
 *     nothing signs, seals or advertises;
 *  C3 only authenticated evidence of the right binding resumes activation (an encrypted, passphrase-authenticated
 *     backup whose seed is the key the profile records; or one that re-establishes the profile record with the seed's
 *     own key; a hydrated profile record that names the seed's key). User confirmation alone never does;
 *  C4 nothing is deleted or overwritten and no replacement identity is created automatically.
 * Migration / recovery regressions for older installs (a marker the user confirmed under an earlier build next to a
 * profile that records another key). Production modules on simulated phones (helpers/a5RestoreHarness).
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
import {
  APP_STORE, DM, MARKER, PW, SEED, allValues, backupOf, errorOf, establish, newDisk, pairAB, settle, snapshot, start,
  type Disk, type Phone,
} from './helpers/a5RestoreHarness';

const MISMATCH = 'PROFILE_IDENTITY_BINDING_MISMATCH';
const PROFILE_REPLACED = 'smartpath_profile_identity_replaced_';

const pubOfSeed = (p: Phone, seedHex: string) => p.id.generateEd25519KeyPair(Uint8Array.from(Buffer.from(seedHex, 'hex'))).publicKeyHex;
const profileOnDisk = (d: Disk) => JSON.parse(d.enc!.get(APP_STORE)!).state.profile;

/** 'null' when it resolved to null (nothing there), 'resolved' when it produced something, else the error message. */
const outcome = (p: Promise<unknown>) => p.then((v) => (v === null ? 'null' : 'resolved'), (e: Error) => String(e?.message ?? e));

/** Everything that could act with an identity key on this phone right now. */
async function activity(p: Phone, seedPk = '00'.repeat(32)) {
  const dmPub = p.dk.directKeys.publicKey();
  let rosterPriv = 'none';
  const cached = p.roster.getCachedRosterSigner();
  if (cached) {
    try {
      rosterPriv = typeof cached.privateKeyHex === 'string' ? 'readable' : 'none';
    } catch {
      rosterPriv = 'stale';
    }
  }
  return {
    pk: p.id.profileIdentity.publicKeyHex(),
    uid: p.id.profileIdentity.userId(),
    sig: p.id.profileIdentity.signDetached('m'),
    dm: dmPub,
    dmPriv: p.dk.directKeys.identityPrivate(),
    roster: cached ? cached.publicKeyHex : null,
    rosterDefault: p.rosterBridge.getDefaultRosterSigner() ? 'set' : null,
    rosterPriv,
    signPersisted: await outcome(p.id.signWithPersistedProfile(seedPk, new Uint8Array([1]))),
    persistedPk: await outcome(p.id.readPersistedProfilePublicKey()),
    exportSeed: await outcome((p.id as any).exportProfileSeedHex()),
    ensureRoster: await outcome(p.roster.ensureRosterIdentity()),
  };
}
function expectNothingActive(a: Awaited<ReturnType<typeof activity>>) {
  expect([a.pk, a.uid, a.sig, a.dm, a.dmPriv, a.roster, a.rosterDefault]).toEqual([null, null, null, null, null, null, null]);
  expect(a.signPersisted).not.toBe('resolved');
  expect(a.persistedPk).not.toBe('resolved');
  expect(a.exportSeed).not.toBe('resolved');
  expect(a.ensureRoster).not.toBe('resolved');
}

/**
 * An older install: identity A established (profile records A), then, under an earlier build, the user confirmed
 * another stored seed B on the recovery screen: seed B with B's marker, the replaced marker of A kept, the encrypted
 * activation record of A kept, the profile still records A (and its user id). B is `seedB` (another phone's seed when
 * given, so its backup exists).
 */
function confirmedOlderInstall(p: Phone, d: Disk, seedB: string) {
  const oldMarker = d.async.get(MARKER)!;
  d.secure.set(SEED, seedB);
  d.async.set(MARKER, p.id.identityMarkerFor(pubOfSeed(p, seedB)));
  d.async.set(`${PROFILE_REPLACED}legacy0`, oldMarker);
}

describe('A5 r6 decision Hajj: strict profile-key binding (C1-C4)', () => {
  it('SB-MIG-1 an older install with a confirmed marker and a mismatched profile record: protected recovery, every key and record kept', async () => {
    const d = newDisk();
    const p = await establish(d, 'gA');
    await p.dk.directKeys.ensure();
    await p.roster.ensureRosterIdentity();
    const pkA = p.id.profileIdentity.publicKeyHex()!;
    const seedB = Buffer.from(require('crypto').randomBytes(32)).toString('hex');
    confirmedOlderInstall(p, d, seedB);
    const before = snapshot(d);
    const q = await start(d);
    expect(q.id.profileRecordContradictsKey(pubOfSeed(q, seedB))).toBe(true);
    const st = await q.rec.checkIdentityStartup(5000);
    expect(st).toEqual({ kind: 'needed', need: { profile: 'changed', privateKey: null } });
    expect(q.id.profileIdentityBindingProtected()).toBe(true);
    const a = await activity(q, pubOfSeed(q, seedB));
    console.log(`SB-MIG-1 start=${st.kind} active pk=${a.pk} dm=${a.dm} roster=${a.roster} sig=${a.sig} export=${a.exportSeed.slice(0, 60)}`);
    expectNothingActive(a);
    expect(snapshot(d)).toBe(before);
    // Both identities' material is still on the phone: seed B, the DM key, the signer, A's markers and A's profile.
    expect(d.secure.get(SEED)).toBe(seedB);
    expect(profileOnDisk(d).ed25519PublicKeyHex).toBe(pkA);
    expect(d.secure.has(DM)).toBe(true);
    // A restart changes nothing.
    const r = await start(d);
    expect((await r.rec.checkIdentityStartup(5000)).kind).toBe('needed');
    expectNothingActive(await activity(r, pubOfSeed(r, seedB)));
    expect(snapshot(d)).toBe(before);
  }, 180000);

  it('SB-CONF-1 user confirmation alone never activates the mismatched seed (repeated, and across a restart); nothing is written', async () => {
    const d = newDisk();
    const p = await establish(d, 'gA');
    const seedB = Buffer.from(require('crypto').randomBytes(32)).toString('hex');
    confirmedOlderInstall(p, d, seedB);
    const before = snapshot(d);
    const q = await start(d);
    expect((await q.rec.checkIdentityStartup(5000)).kind).toBe('needed');
    const results = [await q.rec.confirmIdentityRecovery(true), await q.rec.confirmIdentityRecovery(true)];
    const direct = await errorOf(q.id.confirmNewProfileIdentity(true));
    console.log(`SB-CONF-1 confirmIdentityRecovery=${results.join(',')} confirmNewProfileIdentity=${direct}`);
    expect(results).toEqual([false, false]);
    expect(direct).toContain(MISMATCH);
    expect((await q.rec.checkIdentityStartup(5000)).kind).toBe('needed');
    expectNothingActive(await activity(q, pubOfSeed(q, seedB)));
    expect(snapshot(d)).toBe(before);
    const r = await start(d);
    expect(await r.rec.confirmIdentityRecovery(true)).toBe(false);
    expect((await r.rec.checkIdentityStartup(5000)).kind).toBe('needed');
    expect(snapshot(d)).toBe(before);
  }, 180000);

  it('SB-AUTH-1 authenticated path: restoring the encrypted backup whose seed is the key the profile records activates that identity; the other seed is kept', async () => {
    const d = newDisk();
    const p = await establish(d, 'gA');
    const pkA = p.id.profileIdentity.publicKeyHex()!;
    const textA = await backupOf(p);
    const seedB = Buffer.from(require('crypto').randomBytes(32)).toString('hex');
    confirmedOlderInstall(p, d, seedB);
    const q = await start(d);
    expect((await q.rec.checkIdentityStartup(5000)).kind).toBe('needed');
    const res = await q.bk.restoreBackupText(textA, PW, { replaceIdentity: true });
    const st = await (await start(d)).rec.checkIdentityStartup(5000);
    const r = await start(d);
    const st2 = await r.rec.checkIdentityStartup(5000);
    console.log(`SB-AUTH-1 restore=${res.mode}/${res.outcome} start=${st.kind} restart=${st2.kind} pk=${r.id.profileIdentity.publicKeyHex() === pkA ? 'A' : 'other'}`);
    expect(st2).toEqual({ kind: 'ok' });
    expect(r.id.profileIdentity.publicKeyHex()).toBe(pkA);
    expect(profileOnDisk(d).ed25519PublicKeyHex).toBe(pkA);
    expect(allValues(d).some((v) => v.includes(seedB))).toBe(true);
  }, 240000);

  it('SB-AUTH-2 authenticated path: an encrypted backup of the stored seed\'s own identity re-establishes the profile record with that key; activation resumes', async () => {
    const { da, pa, db, text, idA, idB } = await pairAB();
    // Phone A, older build: the user confirmed B's seed (B's backup exists) while A's profile stayed recorded.
    confirmedOlderInstall(pa, da, db.secure.get(SEED)!);
    const q = await start(da);
    expect((await q.rec.checkIdentityStartup(5000)).kind).toBe('needed');
    expect(await q.rec.confirmIdentityRecovery(true)).toBe(false);
    const res = await q.bk.restoreBackupText(text, PW, { replaceIdentity: true });
    const r = await start(da);
    const st = await r.rec.checkIdentityStartup(5000);
    console.log(`SB-AUTH-2 restore=${res.mode}/${res.outcome} restart=${st.kind} profileKey=${profileOnDisk(da).ed25519PublicKeyHex === idB.pk ? 'B' : 'other'}`);
    expect(st).toEqual({ kind: 'ok' });
    expect(r.id.profileIdentity.publicKeyHex()).toBe(idB.pk);
    expect(profileOnDisk(da).ed25519PublicKeyHex).toBe(idB.pk);
    // A's identity material is not discarded (its marker, record and DM key stay on the phone).
    expect(allValues(da).some((v) => v === pa.id.identityMarkerFor(idA.pk!))).toBe(true);
  }, 240000);

  it('SB-LOST-1 a lost seed while the profile records a key: no replacement identity from a confirmation; restoring the matching backup activates it', async () => {
    const d = newDisk();
    const p = await establish(d, 'gA');
    const pkA = p.id.profileIdentity.publicKeyHex()!;
    const textA = await backupOf(p);
    d.secure.delete(SEED);
    const before = snapshot(d);
    const q = await start(d);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'needed', need: { profile: 'lost', privateKey: null } });
    expect(await q.rec.confirmIdentityRecovery(true)).toBe(false);
    expect(await errorOf(q.id.confirmNewProfileIdentity(true))).toContain(MISMATCH);
    expect(d.secure.has(SEED)).toBe(false);
    expect(snapshot(d)).toBe(before);
    expectNothingActive(await activity(q));
    const res = await q.bk.restoreBackupText(textA, PW);
    const r = await start(d);
    const st = await r.rec.checkIdentityStartup(5000);
    console.log(`SB-LOST-1 restore=${res.mode}/${res.outcome} restart=${st.kind}`);
    expect(st).toEqual({ kind: 'ok' });
    expect(r.id.profileIdentity.publicKeyHex()).toBe(pkA);
  }, 240000);

  it('SB-OK-1 a matching profile record still starts ok and keeps working across restarts', async () => {
    const d = newDisk();
    const p = await establish(d, 'gA');
    const pk = p.id.profileIdentity.publicKeyHex()!;
    for (let i = 0; i < 2; i++) {
      const q = await start(d);
      expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
      expect(q.id.profileIdentityBindingProtected()).toBe(false);
      expect(q.id.profileIdentity.publicKeyHex()).toBe(pk);
      expect(q.id.profileIdentity.signDetached('m')).not.toBeNull();
      expect((await q.roster.ensureRosterIdentity()).publicKeyHex).toMatch(/^[0-9a-f]{64}$/);
    }
  }, 180000);

  it('SB-LATE-1 a key loaded before the hydrated profile record named another key stops signing, sealing and advertising at once', async () => {
    const d = newDisk();
    const p = await establish(d, 'gA');
    const q = await start(d);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    await q.dk.directKeys.ensure();
    const signer = await q.roster.ensureRosterIdentity();
    const own = q.id.profileIdentity.publicKeyHex()!;
    const { ed25519 } = require('@noble/curves/ed25519');
    const other = Buffer.from(ed25519.getPublicKey(require('crypto').randomBytes(32))).toString('hex');
    q.app.setState((s: any) => ({ profile: { ...s.profile, ed25519PublicKeyHex: other } }));
    const peer = (require('../src/mesh/DirectCrypto') as typeof import('../src/mesh/DirectCrypto')).publicKeyFromPrivate(require('crypto').randomBytes(32));
    const a = {
      pk: q.id.profileIdentity.publicKeyHex(), sig: q.id.profileIdentity.signDetached('m'), dm: q.dk.directKeys.publicKey(),
      seal: q.dk.directKeys.seal('x', 1, 2, peer), roster: q.roster.getCachedRosterSigner(),
    };
    let rosterUse = 'readable';
    try { void signer.privateKeyHex; } catch (e: any) { rosterUse = String(e?.message ?? e).slice(0, 40); }
    console.log(`SB-LATE-1 after record change: pk=${a.pk} sig=${a.sig} dm=${a.dm} seal=${a.seal === null ? null : 'sealed'} roster=${a.roster} heldSigner=${rosterUse}`);
    expect(a).toEqual({ pk: null, sig: null, dm: null, seal: null, roster: null });
    expect(rosterUse).toMatch(/ROSTER_SIGNER_STALE/);
    expect((await q.rec.checkIdentityStartup(5000)).kind).not.toBe('ok');
    // The record names this key again (hydrated encrypted data): the identity is usable again; nothing was lost.
    q.app.setState((s: any) => ({ profile: { ...s.profile, ed25519PublicKeyHex: own } }));
    await settle(20);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(q.id.profileIdentity.publicKeyHex()).toBe(own);
    void p;
  }, 180000);

  it('SB-PREA4-1 a marker-less (pre-A4) seed next to a profile that records another key: protected, the confirmation does not accept it', async () => {
    const d = newDisk();
    const p = await establish(d, 'gA');
    const pkA = p.id.profileIdentity.publicKeyHex()!;
    const seedB = Buffer.from(require('crypto').randomBytes(32)).toString('hex');
    d.secure.set(SEED, seedB);
    d.async.delete(MARKER);
    const before = snapshot(d);
    const q = await start(d);
    expect((await q.rec.checkIdentityStartup(5000)).kind).toBe('needed');
    expect(await q.rec.confirmIdentityRecovery(true)).toBe(false);
    expect(await errorOf(q.id.confirmNewProfileIdentity(true))).toContain(MISMATCH);
    expectNothingActive(await activity(q));
    expect(snapshot(d)).toBe(before);
    expect(profileOnDisk(d).ed25519PublicKeyHex).toBe(pkA);
  }, 180000);
});
