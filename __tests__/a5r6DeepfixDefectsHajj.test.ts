/**
 * A5 r6 deepfix (owner authorization 2026-12-08, A5 deepfix integration; Hajj): regressions for the seven defects the
 * independent A5 audit claimed (A5-D20-1..4, A5-CACHE-1, A5-CACHE-2, A5-BIND-1), the two architectural corrections of
 * this round (collision-resistant historical record names; a mandatory identity-consistency verifier), and controls that
 * keep a fix from simply refusing everything (a clean start, a matching profile key, the accepted A4 "new identity"
 * recovery). Production modules on simulated phones (helpers/a5RestoreHarness); only the platform is simulated.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
import {
  APP_STORE, DM, DM_MARKER, JOURNAL, NOTE, SEED, establish, newDisk, rnd, settle, snapshot, start, type Disk, type Phone,
} from './helpers/a5RestoreHarness';

const DM_REPLACED = 'smartpath_dm_key_replaced_';
const PROFILE_REPLACED = 'smartpath_profile_identity_replaced_';
const GEN = 'smartpath_identity_restore_generation_v1';
const codeOf = (p: Promise<unknown>) => p.then(() => 'done', (e: any) => `err:${e?.code ?? e?.message}`);
/** Resolves to the value, or 'rejected' (an error is never "false"). */
const valueOf = <T>(p: Promise<T>) => p.then((v) => v as T | 'rejected', () => 'rejected' as const);

/** A journal left on disk without its note (the r4-defect state), valid for readJournal(). */
function orphanJournal(): string {
  return JSON.stringify({ v: 1, id: 'orphan-r6', phase: 'prepared', startedAtMs: 1, slots: [], post: { groups: [], profilePatch: null } });
}

class HookMap extends Map<string, string> {
  onGet?: (k: string) => void;
  get(k: string) { this.onGet?.(k); return super.get(k); }
}

const otherDmPub = () => (require('../src/mesh/DirectCrypto') as typeof import('../src/mesh/DirectCrypto')).publicKeyFromPrivate(rnd(32));
function otherEdPubHex(): string {
  const { ed25519 } = require('@noble/curves/ed25519');
  return Buffer.from(ed25519.getPublicKey(rnd(32))).toString('hex');
}

function active(p: Phone) {
  return {
    pk: p.id.profileIdentity.publicKeyHex(),
    sig: p.id.profileIdentity.signDetached('m'),
    dm: p.dk.directKeys.publicKey(),
    dmPriv: p.dk.directKeys.identityPrivate(),
  };
}
const noneActive = (a: ReturnType<typeof active>) => a.pk === null && a.sig === null && a.dm === null && a.dmPriv === null;

async function established(): Promise<{ d: Disk; p: Phone }> {
  const d = newDisk();
  const p = await establish(d, 'gA');
  await p.dk.directKeys.ensure();
  return { d, p };
}

/** An established phone whose disk now carries an orphaned journal (no note), then a fresh process on it. */
async function orphanPhone(opts: { locked?: boolean } = {}) {
  const { d } = await established();
  d.enc!.set(JOURNAL, orphanJournal());
  d.async.delete(NOTE);
  const evidence = snapshot(d);
  const enc = d.enc;
  if (opts.locked) d.enc = null;
  const q = await start(d);
  const unlock = async () => {
    d.enc = enc;
    q.kv.retrySecureStorage();
    for (const s of q.stores) await s.persist.rehydrate().catch(() => undefined);
  };
  return { d, q, evidence, unlock };
}

describe('A5 r6 deepfix Hajj: controls (a fix must not refuse everything)', () => {
  it('C0 clean start-up: ok, every key active, restore barrier known clear', async () => {
    const { d } = await established();
    const q = await start(d);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    await q.dk.directKeys.ensure();
    const a = active(q);
    expect(a.pk).not.toBeNull();
    expect(a.sig).not.toBeNull();
    expect(a.dm).not.toBeNull();
    expect(q.dk.directKeys.seal('x', 1, 2, otherDmPub())).not.toBeNull();
    expect(q.journal.identityRestoreKnownClear()).toBe(true);
    expect(await q.journal.identityRestorePending()).toBe(false);
    expect(await q.journal.identityRestoreOrphanedJournal()).toBe(false);
  }, 120000);

  it('C1 matching profile key (same full key, its own user id): accepted, signs, never treated as a contradiction', async () => {
    const { d, p } = await established();
    const pk = p.id.profileIdentity.publicKeyHex()!;
    expect(JSON.parse(d.enc!.get(APP_STORE)!).state.profile.ed25519PublicKeyHex).toBe(pk);
    const q = await start(d);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(q.id.profileRecordContradictsKey(pk)).toBe(false);
    expect(q.id.profileRecordContradictsKey(pk.toUpperCase())).toBe(false);
    expect(q.id.profileIdentity.signDetached('m')).not.toBeNull();
    expect(await q.id.readPersistedProfilePublicKey()).toBe(pk);
  }, 120000);

  // A5 r6 owner decision 2026-12-08 (STRICT A5-BIND-1, C3/C4): this control used to have the user's confirmation create a
  // new identity while the profile still recorded the lost one (and the r6 writer settled the contradiction by
  // rewriting the profile). That is a user confirmation authorising a key mismatch: no longer allowed. Original text and
  // evidence: decision/a4-original/. C2 now checks both sides: refused (protected, nothing written) while the profile
  // records the lost key; still allowed for a phone whose profile never recorded an identity (the A4 recovery itself).
  it('C2 accepted A4 recovery: a lost signing seed, the user confirms a new identity: ok, new key active, the old marker kept', async () => {
    const { d, p } = await established();
    const oldPk = p.id.profileIdentity.publicKeyHex()!;
    d.secure.delete(SEED);
    const blocked = await start(d);
    expect((await blocked.rec.checkIdentityStartup(5000)).kind).toBe('needed');
    const before = snapshot(d);
    expect(await blocked.rec.confirmIdentityRecovery(true)).toBe(false);
    expect(snapshot(d)).toBe(before);
    expect(d.secure.has(SEED)).toBe(false);
    // The same phone whose profile never recorded the identity (a pre-A4 profile): the A4 confirmation still works.
    blocked.app.setState((s: any) => ({ profile: { ...s.profile, ed25519PublicKeyHex: '', userId: '' } }));
    for (let i = 0; i < 100 && (d.enc?.get(APP_STORE) ?? '').includes(oldPk); i++) await settle(10);
    const q = await start(d);
    const st = await q.rec.checkIdentityStartup(5000);
    expect(st.kind).toBe('needed');
    expect(await q.rec.confirmIdentityRecovery(true)).toBe(true);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const newPk = q.id.profileIdentity.publicKeyHex();
    expect(newPk).not.toBeNull();
    expect(newPk).not.toBe(oldPk);
    expect(q.id.profileIdentity.signDetached('m')).not.toBeNull();
    expect([...d.async].some(([k, v]) => k.startsWith(PROFILE_REPLACED) && v === q.id.identityMarkerFor(oldPk))).toBe(true);
    // And it stays ok after a restart.
    const r = await start(d);
    expect(await r.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(r.id.profileIdentity.publicKeyHex()).toBe(newPk);
  }, 120000);
});

describe('A5 r6 deepfix Hajj: orphaned / unreadable restore journal (A5-D20-1..4)', () => {
  it('A5-D20-1a an empty note is not "clear": a fresh process with a journal on disk reports a pending restore (no start-up check ran)', async () => {
    const { d, q, evidence } = await orphanPhone();
    expect(await q.journal.identityRestorePending()).toBe(true);
    expect(q.journal.identityRestoreKnownClear()).toBe(false);
    expect(snapshot(d)).toBe(evidence);
  }, 120000);

  it('A5-D20-1b a locked encrypted store never establishes "clear" (the journal was not read): pending while locked and after unlock', async () => {
    const { d, q, evidence, unlock } = await orphanPhone({ locked: true });
    const lockedPending = await q.journal.identityRestorePending();
    const lockedClear = q.journal.identityRestoreKnownClear();
    await unlock();
    const unlockedClear = q.journal.identityRestoreKnownClear();
    const unlockedPending = await q.journal.identityRestorePending();
    expect({ lockedPending, lockedClear, unlockedClear, unlockedPending }).toEqual({ lockedPending: true, lockedClear: false, unlockedClear: false, unlockedPending: true });
    expect(snapshot(d)).toBe(evidence);
  }, 120000);

  it('A5-D20-2 a locked or failed journal read in the orphan check is never "no orphan"', async () => {
    const locked = await orphanPhone({ locked: true });
    const whileLocked = await valueOf(locked.q.journal.identityRestoreOrphanedJournal());
    await locked.unlock();
    const afterUnlock = await valueOf(locked.q.journal.identityRestoreOrphanedJournal());
    expect(whileLocked).not.toBe(false);
    expect(afterUnlock).toBe(true);
    expect(snapshot(locked.d)).toBe(locked.evidence);

    const { d } = await established();
    d.enc!.set(JOURNAL, orphanJournal());
    d.async.delete(NOTE);
    const evidence = snapshot(d);
    const hm = new HookMap(d.enc!); d.enc = hm;
    let failed = 0;
    hm.onGet = (k) => { if (k === JOURNAL && failed === 0) { failed++; throw new Error('transient read error'); } };
    const q = await start(d);
    const once = await valueOf(q.journal.identityRestoreOrphanedJournal());
    expect(failed).toBe(1);
    expect(once).not.toBe(false);
    expect(q.journal.identityRestoreKnownClear()).toBe(false);
    expect(await q.journal.identityRestoreOrphanedJournal()).toBe(true);
    expect(snapshot(d)).toBe(evidence);
  }, 120000);

  it('A5-D20-3 start-up honours the orphan verdict: locked start, unlock in the same process, open start: never ok, no key active', async () => {
    const { d, q, evidence, unlock } = await orphanPhone({ locked: true });
    const st1 = await q.rec.checkIdentityStartup(3000);
    await unlock();
    const ensured = await Promise.all([codeOf(q.id.profileIdentity.ensure()), codeOf(q.dk.directKeys.ensure())]);
    const st2 = await q.rec.checkIdentityStartup(3000);
    const a = active(q);
    expect({ st1: st1.kind, st2: st2.kind, profileEnsure: ensured[0] === 'done' ? 'done' : 'refused' }).toEqual({ st1: 'unavailable', st2: 'unavailable', profileEnsure: 'refused' });
    expect(noneActive(a)).toBe(true);
    expect(snapshot(d)).toBe(evidence);

    const open = await orphanPhone();
    expect(await open.q.rec.checkIdentityStartup(3000)).toEqual({ kind: 'unavailable' });
    expect(noneActive(active(open.q))).toBe(true);
    expect(snapshot(open.d)).toBe(open.evidence);
  }, 120000);

  it('A5-D20-4 recovery with no note still reads the journal: refuses (protected state), keeps it; a direct ensure() never loads a key', async () => {
    const { d, q, evidence } = await orphanPhone();
    expect(await codeOf(q.journal.recoverPendingIdentityRestore())).toMatch(/^err:/);
    expect(await codeOf(q.id.profileIdentity.ensure())).toMatch(/^err:/);
    await q.dk.directKeys.ensure();
    expect(noneActive(active(q))).toBe(true);
    expect(await codeOf(q.id.readPersistedProfilePublicKey())).toMatch(/^err:/);
    expect(await codeOf(q.dk.exportDirectPrivateKeyB64())).toMatch(/^err:/);
    expect(d.enc!.get(JOURNAL)).toBe(orphanJournal());
    expect(snapshot(d)).toBe(evidence);
  }, 120000);

  it('A5-D20-N an orphaned journal is never deleted, applied or rolled back by start-up, recovery, loads or a new restore', async () => {
    const { d, q, evidence } = await orphanPhone();
    for (let i = 0; i < 3; i++) {
      await q.rec.checkIdentityStartup(3000);
      await codeOf(q.journal.recoverPendingIdentityRestore());
      await codeOf(q.id.profileIdentity.ensure());
      await q.dk.directKeys.ensure();
      await codeOf(q.rec.confirmIdentityRecovery(true));
      await settle(5);
    }
    expect(snapshot(d)).toBe(evidence);
    const r = await start(d);
    expect((await r.rec.checkIdentityStartup(3000)).kind).toBe('unavailable');
    expect(snapshot(d)).toBe(evidence);
  }, 120000);
});

describe('A5 r6 deepfix Hajj: cached key material across a restore (A5-CACHE-1, A5-CACHE-2)', () => {
  it('A5-CACHE-1 a restore reservation synchronously drops and zeroes the private-message key and every key derived from it', async () => {
    const { p } = await established();
    const dk = p.dk.directKeys;
    const peer = otherDmPub();
    const pub = dk.publicKey();
    const held = dk.identityPrivate();
    expect(pub).not.toBeNull();
    expect(held).not.toBeNull();
    expect(dk.seal('x', 1, 2, peer)).not.toBeNull();
    expect(dk.friendBridgeKey(peer)).not.toBeNull();
    const reserving = p.journal.reserveIdentityRestore();
    // Synchronously, before any await:
    const during = {
      pub: dk.publicKey(), priv: dk.identityPrivate(), durable: dk.hasDurableIdentity(),
      seal: dk.seal('x', 1, 2, peer), bridge: dk.friendBridgeKey(peer), heldZeroed: held!.every((b: number) => b === 0),
    };
    const release = await reserving;
    release();
    expect(during).toEqual({ pub: null, priv: null, durable: false, seal: null, bridge: null, heldZeroed: true });
    // Control: once the reservation is released (nothing changed), ensure() loads the same key again.
    await p.id.profileIdentity.ensure();
    await dk.ensure();
    expect(dk.publicKey()).toBe(pub);
    expect(dk.seal('x', 1, 2, peer)).not.toBeNull();
  }, 120000);

  it('A5-CACHE-1b a key cached before a restore generation moved is never served (recovery ran in this process)', async () => {
    const { p } = await established();
    const dk = p.dk.directKeys;
    const pub = dk.publicKey();
    const peer = otherDmPub();
    const recovering = p.journal.recoverPendingIdentityRestore();
    const during = { pub: dk.publicKey(), priv: dk.identityPrivate(), seal: dk.seal('x', 1, 2, peer), bridge: dk.friendBridgeKey(peer) };
    expect(await recovering).toBe('none');
    const after = { pub: dk.publicKey(), priv: dk.identityPrivate() };
    expect({ during, after }).toEqual({ during: { pub: null, priv: null, seal: null, bridge: null }, after: { pub: null, priv: null } });
    await p.id.profileIdentity.ensure();
    await dk.ensure();
    expect(dk.publicKey()).toBe(pub);
  }, 120000);

  it('A5-CACHE-2 the default roster (group) signer is cleared synchronously by a restore reservation and by a recovery', async () => {
    const { p } = await established();
    const signer = await p.roster.ensureRosterIdentity();
    expect(p.rosterBridge.getDefaultRosterSigner()?.publicKeyHex).toBe(signer.publicKeyHex);
    const reserving = p.journal.reserveIdentityRestore();
    const duringReserve = { def: p.rosterBridge.getDefaultRosterSigner(), cached: p.roster.getCachedRosterSigner() };
    (await reserving)();
    await p.roster.ensureRosterIdentity();
    expect(p.rosterBridge.getDefaultRosterSigner()).not.toBeNull();
    const recovering = p.journal.recoverPendingIdentityRestore();
    const duringRecovery = { def: p.rosterBridge.getDefaultRosterSigner(), cached: p.roster.getCachedRosterSigner() };
    await recovering;
    expect({ duringReserve, duringRecovery }).toEqual({ duringReserve: { def: null, cached: null }, duringRecovery: { def: null, cached: null } });
    // Control: loaded again afterwards (same signer, nothing generated).
    expect((await p.roster.ensureRosterIdentity()).publicKeyHex).toBe(signer.publicKeyHex);
  }, 120000);
});

describe('A5 r6 deepfix Hajj: full public-key binding of the hydrated profile (A5-BIND-1)', () => {
  /** The profile records ANOTHER full signing key next to this key's own user id (the marker matches the seed). */
  async function contradictingProfilePhone() {
    const { d, p } = await established();
    const pk = p.id.profileIdentity.publicKeyHex()!;
    const uid = p.id.profileIdentity.userId()!;
    const other = otherEdPubHex();
    p.app.setState((s: any) => ({ profile: { ...s.profile, ed25519PublicKeyHex: other, userId: uid } }));
    for (let i = 0; i < 100 && !(d.enc?.get(APP_STORE) ?? '').includes(other); i++) await settle(10);
    expect(d.enc!.get(APP_STORE)).toContain(other);
    return { d, pk, uid, other };
  }

  it('A5-BIND-1 a hydrated profile whose full public signing key differs is refused: never ok, never signs', async () => {
    const { d, pk, other } = await contradictingProfilePhone();
    const q = await start(d);
    expect(q.id.profileRecordContradictsKey(pk)).toBe(true);
    const st = await q.rec.checkIdentityStartup(5000);
    expect(st.kind).not.toBe('ok');
    expect(q.id.profileIdentity.publicKeyHex()).toBeNull();
    expect(q.id.profileIdentity.signDetached('m')).toBeNull();
    expect(await codeOf(q.id.signWithPersistedProfile(pk, new Uint8Array([1])))).toMatch(/^err:/);
    // Nothing was changed on disk by the refusal.
    expect(JSON.parse(d.enc!.get(APP_STORE)!).state.profile.ed25519PublicKeyHex).toBe(other);
  }, 120000);

  // A5 r6 owner decision 2026-12-08 (STRICT A5-BIND-1, C3): this test used to assert that the user's confirmation
  // settles the mismatch (the profile then recorded the phone's key). User confirmation alone never authorises a
  // mismatch any more. Original text and evidence: decision/a4-original/.
  it('A5-BIND-1r the user\'s confirmation does not settle it: refused, nothing written, never ok, the contradicting profile key is kept', async () => {
    const { d, pk, other } = await contradictingProfilePhone();
    const q = await start(d);
    const st = await q.rec.checkIdentityStartup(5000);
    expect(st).toEqual({ kind: 'needed', need: { profile: 'changed', privateKey: null } });
    const before = snapshot(d);
    expect(await q.rec.confirmIdentityRecovery(true)).toBe(false);
    expect(await codeOf(q.id.confirmNewProfileIdentity(true))).toBe('err:PROFILE_IDENTITY_BINDING_MISMATCH');
    expect(snapshot(d)).toBe(before);
    expect((await q.rec.checkIdentityStartup(5000)).kind).toBe('needed');
    expect(q.id.profileIdentity.publicKeyHex()).toBeNull();
    expect(JSON.parse(d.enc!.get(APP_STORE)!).state.profile.ed25519PublicKeyHex).toBe(other);
    expect(d.secure.get(SEED)).toBeDefined();
    void pk;
  }, 120000);
});

describe('A5 r6 deepfix Hajj: historical record names (architectural risk 6)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('NAME-1 two private-message key replacements in the same millisecond keep both replaced markers', async () => {
    const { d, p } = await established();
    const m1 = d.async.get(DM_MARKER)!;
    jest.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    d.secure.delete(DM);
    const q = await start(d);
    await q.dk.directKeys.ensure();
    await q.dk.confirmNewDirectKey(true);
    const m2 = d.async.get(DM_MARKER)!;
    expect(m2).not.toBe(m1);
    d.secure.delete(DM);
    const r = await start(d);
    await r.dk.directKeys.ensure();
    await r.dk.confirmNewDirectKey(true);
    const kept = [...d.async].filter(([k]) => k.startsWith(DM_REPLACED)).map(([, v]) => v).sort();
    expect(kept).toEqual([m1, m2].sort());
    void p;
  }, 120000);

  it('NAME-2 two profile identity replacements in the same millisecond keep both replaced markers', async () => {
    const { d, p } = await established();
    const m1 = p.id.identityMarkerFor(p.id.profileIdentity.publicKeyHex()!);
    // A5 r6 owner decision (STRICT A5-BIND-1): a confirmation creates a new identity only while the profile records no
    // other identity, so this naming test uses a profile that never recorded one (a pre-A4 profile).
    const pk0 = p.id.profileIdentity.publicKeyHex()!;
    p.app.setState((s: any) => ({ profile: { ...s.profile, ed25519PublicKeyHex: '', userId: '' } }));
    for (let i = 0; i < 100 && (d.enc?.get(APP_STORE) ?? '').includes(pk0); i++) await settle(10);
    jest.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    d.secure.delete(SEED);
    const q = await start(d);
    expect((await q.rec.checkIdentityStartup(5000)).kind).toBe('needed');
    expect(await q.rec.confirmIdentityRecovery(true)).toBe(true);
    const m2 = q.id.identityMarkerFor(q.id.profileIdentity.publicKeyHex()!);
    d.secure.delete(SEED);
    const r = await start(d);
    expect((await r.rec.checkIdentityStartup(5000)).kind).toBe('needed');
    expect(await r.rec.confirmIdentityRecovery(true)).toBe(true);
    const kept = [...d.async].filter(([k]) => k.startsWith(PROFILE_REPLACED)).map(([, v]) => v).sort();
    expect(kept).toEqual([m1, m2].sort());
  }, 120000);
});

describe('A5 r6 deepfix Hajj: mandatory identity-consistency verifier (architectural risk 7)', () => {
  it('VERIFY-1 a restore transaction never commits when no consistency verifier is registered (rolled back, nothing kept from it)', async () => {
    const { d, p } = await established();
    const genBefore = d.enc!.get(GEN) ?? null;
    p.journal.registerRestoreConsistencyCheck(null);
    const hooks = { beforeCommit: async () => undefined, applyPost: async () => undefined, revertPost: async () => undefined };
    const r = await codeOf(p.journal.runRestoreTransaction([], { groups: [], profilePatch: null }, hooks));
    expect(r).toBe('err:rolled_back');
    expect(d.enc!.get(GEN) ?? null).toBe(genBefore);
    expect(d.async.has(NOTE) || d.enc!.has(JOURNAL)).toBe(false);
  }, 120000);
});
