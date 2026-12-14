/**
 * A5 r6 owner decision 2026-12-08 ("ROSTER SIGNER SECURITY"; Hajj): can a component that still holds the roster (group)
 * signer it obtained before a restore, or before an identity-generation change, produce a group action that this phone
 * or a receiving peer ACCEPTS? Production modules on simulated phones (helpers/a5RestoreHarness); only the platform
 * (Keystore, AsyncStorage, SQLCipher) is simulated. The receiving peer is a separate RosterSyncBridge that replays the
 * exported signed log (the same replay and signature rules a peer applies), and the admin-delete receiver check
 * (verifyAdminDelete against the roster key on file for that admin).
 *
 * Holders traced in the source (handed the signer object, privateKeyHex read at use): RosterSyncBridge default signer
 * and every create*Event({ signer }), GroupAdminActions.setMemberAdmin, MeshSession (create / leave), group-edit.tsx
 * (rename / rotate), P2PMeshBridge (hello rpk, admin delete, guardian context, roster ingest), GuardianProtocol
 * signGuardian, groupContact.ownGroupContactProof.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
import { PW, establish, newDisk, pairAB, rnd } from './helpers/a5RestoreHarness';

const GID = 'gA';
const STALE = /ROSTER_SIGNER_STALE/;

function edPub(): string {
  const { ed25519 } = require('@noble/curves/ed25519');
  return Buffer.from(ed25519.getPublicKey(rnd(32))).toString('hex');
}

/** Outcome of one attempt: what this phone and a receiving peer did with it. */
type Attempt = { made: boolean; local: boolean; peer: boolean; error: string | null };

/** A receiving peer: a fresh bridge that replays the signed log exported by the phone. */
function peerAccepts(p: any, eventSig: string): boolean {
  const Bridge = p.rosterBridge.RosterSyncBridge;
  const peer = new Bridge();
  peer.hydrateEvents(GID, p.rosterBridge.rosterSyncBridge.exportEvents(GID));
  return !!peer.getRosterState(GID)?.acceptedEvents.some((e: any) => e.sig === eventSig);
}

function tryRoster(p: any, make: () => { event: any; state: any }): Attempt {
  try {
    const { event, state } = make();
    const local = state.acceptedEvents.some((e: any) => e.sig === event.sig);
    return { made: true, local, peer: local && peerAccepts(p, event.sig), error: null };
  } catch (e: any) {
    return { made: false, local: false, peer: false, error: String(e?.message ?? e) };
  }
}

function tryAdminDelete(signer: any, knownKey: string): Attempt {
  const { signAdminDelete, verifyAdminDelete } = require('../src/mesh/AdminDelete') as typeof import('../src/mesh/AdminDelete');
  const claim = { gid: GID, tid: 'm1', at: 1_700_000_000_000, adminId: 7 };
  try {
    const proof = signAdminDelete(claim, signer.privateKeyHex, signer.publicKeyHex);
    const ok = verifyAdminDelete(claim, proof, knownKey);
    return { made: true, local: ok, peer: ok, error: null };
  } catch (e: any) {
    return { made: false, local: false, peer: false, error: String(e?.message ?? e) };
  }
}

/** A guardian message signed with the held roster signer and, as a stale component would, any account signature. */
function tryGuardian(signer: any, accountSign: (v: string) => string | null): Attempt {
  const { signGuardian } = require('../src/features/guardian/GuardianProtocol') as typeof import('../src/features/guardian/GuardianProtocol');
  const now = Date.now();
  try {
    const packet = signGuardian({
      type: 'probe', group: GID, epoch: 'e'.repeat(64), from: 'a'.repeat(64), to: 'b'.repeat(64), id: 'id-1',
      issued: now, expires: now + 60_000, seq: 0, kind: null, reply: null,
    } as any, signer, accountSign);
    return { made: packet !== null, local: packet !== null, peer: packet !== null, error: null };
  } catch (e: any) {
    return { made: false, local: false, peer: false, error: String(e?.message ?? e) };
  }
}

const brief = (a: Attempt) => (a.error ? `threw(${a.error.slice(0, 40)})` : `made=${a.made} local=${a.local} peer=${a.peer}`);

/** Phone A with its roster signer as group leader of gA and one member added (so promote / remove are possible). */
async function leaderPhone(p: any) {
  const old = await p.roster.ensureRosterIdentity();
  const bridge = p.rosterBridge.rosterSyncBridge;
  bridge.createGroupRoster(GID, 'Group gA', { actorRole: 'group_leader', signer: old });
  const member = edPub();
  const add = bridge.createAdminAddEvent(GID, member, { role: 'pilgrim', signer: old });
  expect(add.state.acceptedEvents.some((e: any) => e.sig === add.event.sig)).toBe(true);
  return { old, member };
}

describe('A5 r6 decision Hajj: a roster signer held across a restore or a generation change authorises nothing', () => {
  it('RS-0 control: before any restore the held signer signs roster events this phone and a peer accept', async () => {
    const d = newDisk();
    const p = await establish(d, GID);
    const { old, member } = await leaderPhone(p);
    const promote = tryRoster(p, () => p.rosterBridge.rosterSyncBridge.createPromoteEvent(GID, member, { signer: old }));
    const del = tryAdminDelete(old, old.publicKeyHex);
    console.log(`RS-0 control: promote ${brief(promote)} adminDelete ${brief(del)}`);
    expect(promote).toEqual({ made: true, local: true, peer: true, error: null });
    expect(del.peer).toBe(true);
    // The signer handed out is the live one and serialises like before while live.
    expect(p.roster.getCachedRosterSigner()?.publicKeyHex).toBe(old.publicKeyHex);
  }, 120000);

  it('RS-1 after a confirmed cross-identity restore, the signer held from before signs nothing anyone accepts', async () => {
    const { pa, text } = await pairAB();
    const { old, member } = await leaderPhone(pa);
    const result = await pa.bk.restoreBackupText(text, PW, { replaceIdentity: true });
    expect(result.mode).toBe('replace');
    const now = await pa.roster.ensureRosterIdentity();
    expect(now.publicKeyHex).not.toBe(old.publicKeyHex);
    const bridge = pa.rosterBridge.rosterSyncBridge;
    const verBefore = bridge.getRosterState(GID)?.ver ?? 0;
    const add = tryRoster(pa, () => bridge.createAdminAddEvent(GID, edPub(), { role: 'pilgrim', signer: old }));
    const promote = tryRoster(pa, () => bridge.createPromoteEvent(GID, member, { signer: old }));
    const remove = tryRoster(pa, () => bridge.createAdminRemoveEvent(GID, member, { signer: old }));
    const rename = tryRoster(pa, () => bridge.createRenameEvent(GID, 'stale rename', { signer: old }));
    const del = tryAdminDelete(old, old.publicKeyHex);
    // A stale component that also holds a working account signature (the strongest stale holder).
    const guardian = tryGuardian(old, () => 'f'.repeat(128));
    console.log(`RS-1 stale after restore: add ${brief(add)} promote ${brief(promote)} remove ${brief(remove)} rename ${brief(rename)} adminDelete ${brief(del)} guardian ${brief(guardian)}`);
    for (const a of [add, promote, remove, rename, del, guardian]) {
      expect(a.local).toBe(false);
      expect(a.peer).toBe(false);
      expect(a.error).toMatch(STALE);
    }
    expect(bridge.getRosterState(GID)?.ver ?? 0).toBe(verBefore);
    // Nothing of the old signer can be read or serialised any more.
    expect(() => old.privateKeyHex).toThrow(STALE);
    expect(() => JSON.stringify(old)).toThrow(STALE);
    // Control: the restored identity's own signer, fetched again, is usable (nothing refused wholesale).
    expect(() => now.privateKeyHex).not.toThrow();
  }, 180000);

  it('RS-2 after an identity-generation change with the same keys (same-identity restore), the held signer is disabled; a re-fetch works', async () => {
    const d = newDisk();
    const p = await establish(d, GID);
    const { old, member } = await leaderPhone(p);
    const text = await p.bk.createBackupText(PW);
    const gen0 = p.journal.identityRestoreGeneration();
    expect((await p.bk.restoreBackupText(text, PW)).mode).toBe('same');
    expect(p.journal.identityRestoreGeneration()).not.toBe(gen0);
    const bridge = p.rosterBridge.rosterSyncBridge;
    const stale = tryRoster(p, () => bridge.createPromoteEvent(GID, member, { signer: old }));
    const staleDel = tryAdminDelete(old, old.publicKeyHex);
    console.log(`RS-2 stale after generation change: promote ${brief(stale)} adminDelete ${brief(staleDel)}`);
    expect(stale.error).toMatch(STALE);
    expect(staleDel.error).toMatch(STALE);
    const fresh = await p.roster.ensureRosterIdentity();
    expect(fresh.publicKeyHex).toBe(old.publicKeyHex);
    const ok = tryRoster(p, () => bridge.createPromoteEvent(GID, member, { signer: fresh }));
    console.log(`RS-2 re-fetched: promote ${brief(ok)}`);
    expect(ok).toEqual({ made: true, local: true, peer: true, error: null });
  }, 180000);

  it('RS-3 a restore reservation disables the held signer at once (no await needed) and the default signer with it', async () => {
    const d = newDisk();
    const p = await establish(d, GID);
    const { old, member } = await leaderPhone(p);
    const bridge = p.rosterBridge.rosterSyncBridge;
    const reserving = p.journal.reserveIdentityRestore();
    const during = tryRoster(p, () => bridge.createPromoteEvent(GID, member, { signer: old }));
    const duringDefault = tryRoster(p, () => bridge.createPromoteEvent(GID, member));
    (await reserving)();
    console.log(`RS-3 during reservation: held ${brief(during)} default ${brief(duringDefault)}`);
    expect(during.error).toMatch(STALE);
    expect(duringDefault.local).toBe(false);
    // Released without any change: the held object stays dead; ensure gives a live one (same key, nothing generated).
    expect(() => old.privateKeyHex).toThrow(STALE);
    expect((await p.roster.ensureRosterIdentity()).publicKeyHex).toBe(old.publicKeyHex);
  }, 120000);
});
