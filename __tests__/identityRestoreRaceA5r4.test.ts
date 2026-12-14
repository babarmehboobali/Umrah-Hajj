/**
 * A5 fix r4 (owner authorization 2026-12-07, OWNER-AUTHORIZATION-2026-12-07-A5-FINAL-CORRECTION, mandatory defect 2:
 * identity race during restore). Production modules on isolated simulated phones (helpers/a5RestoreHarness); only the
 * platform is simulated, and one Keystore read is delayed (a slow Keystore) to fix the interleaving deterministically.
 *
 * Red at the A5 baseline (Hajj e835611, RoamMesh 9b7cea7): ProfileIdentity.ensure() checked only whether a restore was
 * STILL pending right before it made its key active. A load that read identity A before a restore committed identity B
 * finished after the restore removed its note and made A active (signing, QR, user id) while the disk held B (RoamMesh
 * review r3 R3-1, 3 of 3; Hajj final map H-R3-1, 3 of 3). A first install in flight overwrote the restored seed and
 * activated a new key over B (H-R3-1d: data loss + unauthorized activation). Persisted-seed signing checked only on
 * entry.
 *
 * Now one synchronization contract (IdentityRestoreJournal): every identity writer takes a write lease for the
 * generation it read in; a restore reserves the identity before it reads anything; every load checks, immediately
 * before a key becomes active, that no restore is reserved or running and none ran since its read; the synchronous
 * accessors serve a key only while it is live.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
import {
  MESH_STORE, NOTE, PROBE, PW, SEED, backupOf, diskIdentity, establish, installMocks, newDisk, setOpener, settle, snapshot,
  start, type Disk,
} from './helpers/a5RestoreHarness';

const ROAM = require('./helpers/a5RestoreHarness').ROAM as boolean;

/** A later process on a phone, with its expo-secure-store mock reachable (to delay one Keystore read). */
async function startWithHandle(d: Disk) {
  d.dead = false; d.crashAtWrite = undefined; d.beforeWrite = undefined;
  let out: any;
  jest.isolateModules(() => {
    installMocks(d);
    const kv = require('@/store/secureKv');
    setOpener(kv, d);
    out = {
      ss: require('expo-secure-store'),
      app: require('@/store/useAppStore').useAppStore,
      mesh: require('@/store/useMeshStore').useMeshStore,
      stores: [] as any[],
      id: require('@/engines/ProfileIdentity'),
      dk: require('@/engines/DirectKeys'),
      rec: require('@/features/identityRecovery/identityRecovery'),
      bk: require('@/engines/IdentityBackup'),
      crypto: require('@/mesh/BackupCrypto'),
      roster: require('@/engines/RosterIdentity'),
      journal: require('@/engines/IdentityRestoreJournal'),
    };
    out.stores = [out.app, out.mesh];
    if (ROAM) {
      out.stores.push(require('@/store/useFriendsStore').useFriendsStore);
      out.stores.push(require('@/features/nearby/useFriendChatStore').useFriendChatStore);
    }
  });
  for (const s of out.stores) await s.persist.rehydrate().catch(() => undefined);
  return out;
}

/** Delays the NEXT read of `slot`: it reads the value present at call time, then waits for release(). */
function delayNextRead(ss: any, slot: string) {
  const orig = ss.getItemAsync.getMockImplementation();
  let armed = true;
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  ss.getItemAsync.mockImplementation(async (k: string) => {
    if (armed && k === slot) {
      armed = false;
      const v = await orig(k);
      await gate;
      return v;
    }
    return orig(k);
  });
  return () => release();
}

async function phonesAB() {
  const db = newDisk(); const pb = await establish(db, 'gB'); const text = await backupOf(pb);
  const idB = diskIdentity(pb, db);
  const da = newDisk(); const pa = await establish(da, 'gA'); const idA = diskIdentity(pa, da);
  return { db, pb, text, idB, da, pa, idA };
}

describe('A5 fix r4: an identity load or write racing a restore never activates the wrong identity', () => {
  it('RC1 (RoamMesh R3-1, Hajj H-R3-1) ensure() in flight while a confirmed restore of B commits: A is never active; the next ensure() loads B from the committed records', async () => {
    const { text, idB, da } = await phonesAB();
    const q = await startWithHandle(da);
    const release = delayNextRead(q.ss, SEED);
    const inflight = q.id.profileIdentity.ensure().then((r: any) => r, (e: Error) => e);
    await settle(5);
    const r = await q.bk.restoreBackupText(text, PW, { replaceIdentity: true });
    expect(r.mode).toBe('replace');
    expect(diskIdentity(q, da).pk).toBe(idB.pk);
    release();
    const res = await inflight;
    await settle(20);
    expect(res instanceof Error).toBe(true);
    expect([null, idB.pk]).toContain(q.id.profileIdentity.publicKeyHex());
    expect(q.id.profileIdentity.signDetached('x')).toBeNull();
    expect((await q.id.profileIdentity.ensure()).publicKeyHex).toBe(idB.pk);
    expect(q.id.profileIdentity.publicKeyHex()).toBe(idB.pk);
  }, 60000);

  it('RC2 (H-R3-1b) a load in flight while a restore FAILS and rolls back: A stays whole and becomes active again; nothing of B', async () => {
    const { text, idB, da, idA } = await phonesAB();
    const q = await startWithHandle(da);
    const release = delayNextRead(q.ss, SEED);
    const inflight = q.id.profileIdentity.ensure().then((r: any) => r, (e: Error) => e);
    await settle(5);
    da.failEncWritesOf = MESH_STORE;
    const code = await q.bk.restoreBackupText(text, PW, { replaceIdentity: true }).then(() => 'resolved', (e: any) => e?.code);
    da.failEncWritesOf = undefined;
    expect(code).toBe('rolled_back');
    release();
    await inflight;
    await settle(20);
    expect([null, idA.pk]).toContain(q.id.profileIdentity.publicKeyHex());
    expect(q.id.profileIdentity.publicKeyHex()).not.toBe(idB.pk);
    expect((await q.id.profileIdentity.ensure()).publicKeyHex).toBe(idA.pk);
    expect(diskIdentity(q, da)).toEqual(idA);
  }, 60000);

  it('RC3 (H-R3-1c) a stale load can never sign, show a QR or answer a user id for A after B was restored', async () => {
    const { text, da, idA, idB } = await phonesAB();
    const q = await startWithHandle(da);
    const release = delayNextRead(q.ss, SEED);
    const inflight = q.id.profileIdentity.ensure().then((r: any) => r, (e: Error) => e);
    await settle(5);
    await q.bk.restoreBackupText(text, PW, { replaceIdentity: true });
    release(); await inflight; await settle(20);
    const sig = q.id.profileIdentity.signDetached('payload');
    expect(sig !== null && q.id.profileIdentity.verifyDetached('payload', sig, idA.pk!)).toBe(false);
    expect(q.id.profileIdentity.userId()).not.toBe(q.id.deriveUserIdFromPublicKeyHex(idA.pk!));
    expect(q.id.profileIdentity.buildMyProfileQr(q.app.getState().profile)).toBeNull();
    // After ensure(): B signs (verified under B's key).
    await q.id.profileIdentity.ensure();
    const sigB = q.id.profileIdentity.signDetached('payload');
    expect(q.id.profileIdentity.verifyDetached('payload', sigB, idB.pk!)).toBe(true);
  }, 60000);

  it('RC4 a key loaded BEFORE a restore is unusable after it (accessors null) until ensure() verified the committed identity', async () => {
    const { text, da, pa, idB } = await phonesAB();
    expect(pa.id.profileIdentity.publicKeyHex()).not.toBeNull();
    // Simulate a cached key surviving the restore's reset (e.g. a load that repopulated it): the generation decides.
    const cached = pa.id.profileIdentity as any;
    const keep = { priv: cached.priv, pubHex: cached.pubHex, uid: cached.uid, gen: cached.loadedGeneration };
    await pa.bk.restoreBackupText(text, PW, { replaceIdentity: true });
    Object.assign(cached, { priv: keep.priv, pubHex: keep.pubHex, uid: keep.uid, loadedGeneration: keep.gen });
    expect(pa.id.profileIdentity.publicKeyHex()).toBeNull();
    expect(pa.id.profileIdentity.signDetached('x')).toBeNull();
    expect((await pa.id.profileIdentity.ensure()).publicKeyHex).toBe(idB.pk);
  }, 60000);

  it('RC5 (H-R3-1d) a first-install ensure() in flight on a fresh phone while a restore of B commits: B is never overwritten; no new key is activated', async () => {
    const db = newDisk(); const pb = await establish(db, 'gB'); const text = await backupOf(pb);
    const idB = diskIdentity(pb, db);
    const bSeed = db.secure.get(SEED)!;
    const df = newDisk();
    const q = await startWithHandle(df);
    const release = delayNextRead(q.ss, PROBE);
    const inflight = q.id.profileIdentity.ensure().then((r: any) => r, (e: Error) => e);
    await settle(5);
    const r = await q.bk.restoreBackupText(text, PW);
    expect(r.mode).toBe('new');
    release();
    const res = await inflight;
    await settle(30);
    expect(res instanceof Error).toBe(true);
    const id = diskIdentity(q, df);
    expect(id.pk).toBe(idB.pk);
    expect(id.markerOk).toBe(true);
    expect(id.recordOk).toBe(true);
    expect(df.secure.get(SEED)).toBe(bSeed);
    // The stale first install wrote nothing after the restore (no activation-pending or first-install note on B).
    expect(df.async.has('smartpath_profile_identity_activation_pending_v1')).toBe(false);
    expect(df.async.has('smartpath_dm_key_first_install_pending_v1')).toBe(false);
    expect([null, idB.pk]).toContain(q.id.profileIdentity.publicKeyHex());
    const s = await start(df);
    expect(await s.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(s.id.profileIdentity.publicKeyHex()).toBe(idB.pk);
  }, 60000);

  it('RC6 a restore that starts while a first install HOLDS its write lease waits for it, then sees that identity (needs confirmation); nothing mixed', async () => {
    const db = newDisk(); const pb = await establish(db, 'gB'); const text = await backupOf(pb);
    const df = newDisk();
    const q = await startWithHandle(df);
    // Delay the seed read-back inside the first install's write section (lease held).
    const orig = q.ss.getItemAsync.getMockImplementation();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let seen = 0;
    q.ss.getItemAsync.mockImplementation(async (k: string) => {
      if (k === SEED && df.secure.has(SEED) && seen++ === 0) { const v = await orig(k); await gate; return v; }
      return orig(k);
    });
    const inflight = q.id.profileIdentity.ensure().then((r: any) => r, (e: Error) => e);
    for (let i = 0; i < 100 && !df.secure.has(SEED); i++) await settle(5);
    expect(df.secure.has(SEED)).toBe(true);
    const restore = q.bk.restoreBackupText(text, PW).then((x: any) => x.mode, (e: any) => e?.code);
    // The restore has reserved the identity and is waiting for the lease (it has read nothing for its journal yet).
    for (let i = 0; i < 400 && !q.journal.identityRestoreRunning(); i++) await settle(5);
    expect(q.journal.identityRestoreRunning()).toBe(true);
    await settle(20);
    expect(df.async.has(NOTE)).toBe(false);
    release();
    await inflight; // it may refuse to make its key active while the restore holds the identity (never a wrong key)
    expect(await restore).toBe('different_identity');
    const id = diskIdentity(q, df);
    expect(id.pk).not.toBeNull();
    expect(id.markerOk && id.recordOk).toBe(true);
    expect((await q.id.profileIdentity.ensure()).publicKeyHex).toBe(id.pk);
  }, 60000);

  it('RC7 a user-confirmed new identity and a confirmed new private-message key are refused while a restore holds the identity (nothing written)', async () => {
    const { da, idA } = await phonesAB();
    const q = await startWithHandle(da);
    const releaseRestore = await q.journal.reserveIdentityRestore();
    const before = snapshot(da);
    await expect(q.id.confirmNewProfileIdentity(true)).rejects.toThrow(/PROFILE_IDENTITY_UNAVAILABLE|restore/);
    await expect(q.dk.confirmNewDirectKey(true)).rejects.toThrow();
    expect(snapshot(da)).toBe(before);
    releaseRestore();
    expect(diskIdentity(q, da)).toEqual(idA);
  }, 60000);

  it('RC8 persisted-seed signing (SPIN / reports) across a restore never signs with A', async () => {
    const { text, da, idA } = await phonesAB();
    const q = await startWithHandle(da);
    await q.rec.checkIdentityStartup(5000);
    const release = delayNextRead(q.ss, SEED);
    const sig = q.id.signWithPersistedProfile(idA.pk!, new Uint8Array([1, 2, 3])).then((x: string) => x, (e: Error) => e);
    await settle(5);
    await q.bk.restoreBackupText(text, PW, { replaceIdentity: true });
    release();
    const out = await sig;
    expect(out instanceof Error).toBe(true);
  }, 60000);

  it('RC9 three phones with distinct signing identities: a raced restore on phone A changes nothing on B or C; each signs only with its own key', async () => {
    const { text, idB, da, db, idA } = await phonesAB();
    const dc = newDisk(); const pc = await establish(dc, 'gC'); const idC = diskIdentity(pc, dc);
    expect(new Set([idA.pk, idB.pk, idC.pk]).size).toBe(3);
    const snapB = snapshot(db); const snapC = snapshot(dc);
    const q = await startWithHandle(da);
    const release = delayNextRead(q.ss, SEED);
    const inflight = q.id.profileIdentity.ensure().then((r: any) => r, (e: Error) => e);
    await settle(5);
    await q.bk.restoreBackupText(text, PW, { replaceIdentity: true });
    release(); await inflight; await settle(20);
    // In the raced process itself: never A (B or nothing until ensure() verified B).
    expect([null, idB.pk]).toContain(q.id.profileIdentity.publicKeyHex());
    expect(q.id.profileIdentity.signDetached('m') === null || q.id.profileIdentity.verifyDetached('m', q.id.profileIdentity.signDetached('m')!, idB.pk!)).toBe(true);
    const s = await start(da);
    expect(await s.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const sigA = s.id.profileIdentity.signDetached('m')!;
    expect(s.id.profileIdentity.verifyDetached('m', sigA, idB.pk!)).toBe(true);
    expect(s.id.profileIdentity.verifyDetached('m', sigA, idC.pk!)).toBe(false);
    expect(pc.id.profileIdentity.verifyDetached('m', pc.id.profileIdentity.signDetached('m')!, idC.pk!)).toBe(true);
    expect(snapshot(db)).toBe(snapB);
    expect(snapshot(dc)).toBe(snapC);
    expect(da.async.has(NOTE)).toBe(false);
  }, 60000);
});
