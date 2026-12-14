/**
 * A5 fix r4: the reviewer and analyst probes that demonstrated the final A5 defects, kept as in-repo regressions (owner
 * authorization 2026-12-07, A5 final correction: "Reviewer probes to keep as in-repo regressions"). Copied from
 *  - work/astra-final-integration/stage-A5/review-r3-hajj/a5-e835611/probes/a5ReviewR3HajjProbe.test.ts: Q7, Q10, Q11;
 *  - work/astra-final-integration/stage-A5/review-r3-roammesh/probes/a5ReviewR3RoamMeshProbe.test.ts: R3-1, R3-7 (R3-7
 *    was an observation; it now asserts that the rotated key stays in use and is kept);
 *  - work/astra-final-integration/stage-A5/final-map-hajj/a5FinalMapHajjProbe.test.ts: H-R3-1, H-R3-1b, H-R3-1c,
 *    H-R3-1d, H-GK-1..4.
 * Assertions unchanged except where noted (titles keep the defect each probe demonstrated). Red at the A5 baseline (Hajj
 * e835611, RoamMesh 9b7cea7) except H-R3-1b, a control that passes at the baseline and is kept as a guard.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
import {
  APP_STORE, DM, GROUP_SLOT, JOURNAL, MARKER, MESH_STORE, NOTE, PROBE, PW, SEED, SIGNER, backupOf, diskIdentity, errorOf,
  establish, installMocks, newDisk, pairAB, rnd, setOpener, settle, snapshot, start, type Disk,
} from './helpers/a5RestoreHarness';

const ROAM = require('./helpers/a5RestoreHarness').ROAM as boolean;
void [DM, JOURNAL, NOTE, PROBE, errorOf, pairAB, snapshot];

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
      id: require('@/engines/ProfileIdentity'),
      dk: require('@/engines/DirectKeys'),
      rec: require('@/features/identityRecovery/identityRecovery'),
      bk: require('@/engines/IdentityBackup'),
      crypto: require('@/mesh/BackupCrypto'),
      roster: require('@/engines/RosterIdentity'),
      vault: require('@/engines/SecureKeyVault'),
    };
    out.extra = ROAM ? [require('@/store/useFriendsStore').useFriendsStore, require('@/features/nearby/useFriendChatStore').useFriendChatStore] : [];
  });
  for (const s of [out.app, out.mesh, ...out.extra]) await s.persist.rehydrate().catch(() => undefined);
  return out;
}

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

describe('A5 review r3 probes kept (Hajj Q7/Q10/Q11, RoamMesh R3-1/R3-7)', () => {
  it('Q7 same identity: the restore of an older own backup keeps the NEWER group key it overwrites (key material never destroyed)', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const text = await backupOf(pa);
    // The group's key changes after the backup (e.g. a key rotation / re-join).
    await pa.vault.secureKeyVault.saveGroupKey('key-gA-NEWER', 'gA');
    expect(da.secure.get(GROUP_SLOT('gA'))).toBe('key-gA-NEWER');
    const r = await pa.bk.restoreBackupText(text, PW);
    expect(r.mode).toBe('same');
    const where = [...da.secure, ...da.async, ...da.enc!].filter(([, v]) => v.includes('key-gA-NEWER')).map(([k]) => k);
    const survives = where.some((k) => k !== 'umrah_mesh_aes256_key_v8');
    console.log('Q7 OBS', JSON.stringify({ slotNow: da.secure.get(GROUP_SLOT('gA')), newerKeyFoundIn: where }));
    expect(survives).toBe(true);
  }, 60000);
  it('Q10 a group key rotated for a lost phone (group-roster path) is reverted to the REVOKED key by restoring an older own backup; the current key is lost', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const text = await backupOf(pa);
    const oldKey = da.secure.get(GROUP_SLOT('gA'))!;
    // group-roster.tsx rotateKeyForLostPhone: new key saved and the group record updated.
    const rotated = Buffer.alloc(32, 0x77).toString('base64');
    await pa.vault.secureKeyVault.saveGroupKey(rotated, 'gA');
    pa.mesh.getState().updateGroupMeta('gA', { groupKeyBase64: rotated, groupHashHex: 'cd'.repeat(16) });
    await settle(50);
    const r = await pa.bk.restoreBackupText(text, PW);
    expect(r.mode).toBe('same');
    const rec = pa.mesh.getState().groups.find((g: any) => g.groupId === 'gA');
    // MeshSession.startMeshSession saves the active record's key (as on the next mesh start).
    await pa.vault.secureKeyVault.saveGroupKey(rec.groupKeyBase64, 'gA');
    const where = [...da.secure, ...da.async, ...da.enc!].filter(([, v]) => v.includes(rotated)).map(([k]) => k);
    console.log('Q10 OBS', JSON.stringify({ oldKeySlot: oldKey, slotNow: da.secure.get(GROUP_SLOT('gA')), recordKeyIsRevoked: rec.groupKeyBase64 !== rotated, rotatedKeyFoundIn: where }));
    expect(rec.groupKeyBase64).toBe(rotated);
    expect(where.length).toBeGreaterThan(0);
  }, 60000);
  it('Q11 a seedless (legacy) backup of ANOTHER identity overwrites this phone\'s current key of the same group without any confirmation', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const cur = da.secure.get(GROUP_SLOT('gA'));
    const g = { ...(pa.mesh.getState().groups.find((x: any) => x.groupId === 'gA')), groupKeyBase64: Buffer.alloc(32, 0x11).toString('base64') };
    const payload = { v: 1, createdAtMs: 1, signer: null, dmPrivB64: null, groups: [{ group: g, key: 'foreign-key-gA' }], profile: { displayName: 'x', ed25519PublicKeyHex: 'ee'.repeat(32), userId: 'HUR-0000' } };
    const r = await pa.bk.restoreBackupText(await pa.crypto.sealBackup(payload, PW, rnd), PW);
    const where = [...da.secure, ...da.async, ...da.enc!].filter(([, v]) => cur && v.includes(cur)).map(([k]) => k);
    console.log('Q11 OBS', JSON.stringify({ mode: r.mode, slotNow: da.secure.get(GROUP_SLOT('gA')), previousKeyFoundIn: where }));
    expect(da.secure.get(GROUP_SLOT('gA'))).toBe(cur);
  }, 60000);
  it('R3-1 (RoamMesh review r3) TOCTOU: a profile ensure() in flight when a confirmed restore of identity B commits never leaves identity A active (disk = B)', async () => {
    const db = newDisk(); const pb = await establish(db, 'gB'); const text = await backupOf(pb);
    const idB = diskIdentity(pb, db);
    const da = newDisk(); await establish(da, 'gA');
    const q = await startWithHandle(da); // a later process on phone A: nothing loaded yet
    const release = delayNextRead(q.ss, SEED); // the Keystore answers this read slowly
    const inflight = q.id.profileIdentity.ensure().then((r: any) => r, (e: Error) => e);
    await settle(5);
    const r = await q.bk.restoreBackupText(text, PW, { replaceIdentity: true });
    expect(r.mode).toBe('replace');
    expect(diskIdentity(q as any, da).pk).toBe(idB.pk); // committed: the disk holds identity B
    release();
    await inflight;
    await settle(20);
    const active = q.id.profileIdentity.publicKeyHex();
    const idA = diskIdentity(q as any, da);
    process.stdout.write(`R3-1 active=${active} diskB=${idB.pk} diskNow=${idA.pk} signsNow=${q.id.profileIdentity.signDetached('x') !== null}\n`);
    // Primary rule: never an identity active that is not the verified one on disk.
    expect(active === null || active === idB.pk).toBe(true);
    const ensured = await q.id.profileIdentity.ensure().then((x: any) => x.publicKeyHex, () => null);
    expect(ensured === null || ensured === idB.pk).toBe(true);
  }, 60000);
  it('R3-7 OBSERVATION: same-identity restore of an older backup -> newer group key and private-message key: kept? active?', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const old = await backupOf(pa);
    await pa.dk.directKeys.ensure();
    const vault = require('./helpers/a5RestoreHarness').GROUP_SLOT('gA');
    da.secure.set(vault, 'key-gA-rotated');
    const r = await pa.bk.restoreBackupText(old, PW);
    const keptAnywhere = [...da.secure.values(), ...da.async.values(), ...da.enc!.values()].some((v) => v.includes('key-gA-rotated'));
    // eslint-disable-next-line no-console
    process.stdout.write(`R3-7 mode=${r.mode} groupKeyNow=${da.secure.get(vault)} rotatedKeptAnywhere=${keptAnywhere}\n`);
    expect(r.mode).toBe('same');
    // A5 fix r4: the observation is now a regression: the rotated key stays in use (never rolled back) and is kept.
    expect(da.secure.get(vault)).toBe('key-gA-rotated');
    expect(keptAnywhere).toBe(true);
    expect(da.secure.get(MARKER)).toBeUndefined();
    expect(da.async.get(MARKER)).toBeDefined();
    expect(JSON.parse(da.enc!.get(APP_STORE)!).state.profile.ed25519PublicKeyHex).toBe(pa.id.profileIdentity.publicKeyHex() ?? JSON.parse(da.enc!.get(APP_STORE)!).state.profile.ed25519PublicKeyHex);
    expect(da.secure.get(SIGNER)).toBeDefined();
  }, 60000);
});

describe('A5 final map probes (Hajj analyst; run in both apps)', () => {
  it('H-R3-1 TOCTOU: profile ensure() in flight when a confirmed restore of identity B commits never leaves identity A active', async () => {
    const db = newDisk(); const pb = await establish(db, 'gB'); const text = await backupOf(pb);
    const idB = diskIdentity(pb, db);
    const da = newDisk(); await establish(da, 'gA');
    const q = await startWithHandle(da);
    const release = delayNextRead(q.ss, SEED);
    const inflight = q.id.profileIdentity.ensure().then((r: any) => r, (e: Error) => e);
    await settle(5);
    const r = await q.bk.restoreBackupText(text, PW, { replaceIdentity: true });
    expect(r.mode).toBe('replace');
    expect(diskIdentity(q as any, da).pk).toBe(idB.pk);
    release();
    const res = await inflight;
    await settle(20);
    const active = q.id.profileIdentity.publicKeyHex();
    const idNow = diskIdentity(q as any, da);
    process.stdout.write(`H-R3-1 inflightResult=${res instanceof Error ? 'error:' + res.message : res.publicKeyHex} active=${active} diskB=${idB.pk} diskNow=${idNow.pk} signsNow=${q.id.profileIdentity.signDetached('x') !== null}\n`);
    expect(active === null || active === idB.pk).toBe(true);
    const ensured = await q.id.profileIdentity.ensure().then((x: any) => x.publicKeyHex, () => null);
    process.stdout.write(`H-R3-1 ensureAfter=${ensured}\n`);
    expect(ensured === null || ensured === idB.pk).toBe(true);
  }, 60000);

  it('H-R3-1b concurrent load and FAILED (rolled back) restore: identity A stays whole, nothing of B active', async () => {
    const db = newDisk(); const pb = await establish(db, 'gB'); const text = await backupOf(pb);
    const idB = diskIdentity(pb, db);
    const da = newDisk(); const pa0 = await establish(da, 'gA'); const idA = diskIdentity(pa0, da);
    const q = await startWithHandle(da);
    const release = delayNextRead(q.ss, SEED);
    const inflight = q.id.profileIdentity.ensure().then((r: any) => r, (e: Error) => e);
    await settle(5);
    da.failEncWritesOf = MESH_STORE; // post (groups) cannot persist -> rollback
    const err = await q.bk.restoreBackupText(text, PW, { replaceIdentity: true }).then(() => 'resolved', (e: any) => e?.code ?? String(e));
    da.failEncWritesOf = undefined;
    release();
    await inflight;
    await settle(20);
    const active = q.id.profileIdentity.publicKeyHex();
    const idNow = diskIdentity(q as any, da);
    process.stdout.write(`H-R3-1b restore=${err} active=${active} A=${idA.pk} B=${idB.pk} diskNow=${idNow.pk}\n`);
    expect(active === null || active === idNow.pk).toBe(true);
  }, 60000);

  it('H-R3-1c stale load signs after B restored: signDetached must not sign with A', async () => {
    const db = newDisk(); const pb = await establish(db, 'gB'); const text = await backupOf(pb);
    const da = newDisk(); const pa0 = await establish(da, 'gA'); const idA = diskIdentity(pa0, da);
    const q = await startWithHandle(da);
    const release = delayNextRead(q.ss, SEED);
    const inflight = q.id.profileIdentity.ensure().then((r: any) => r, (e: Error) => e);
    await settle(5);
    await q.bk.restoreBackupText(text, PW, { replaceIdentity: true });
    release(); await inflight; await settle(20);
    const sig = q.id.profileIdentity.signDetached('payload');
    const signedWithA = sig !== null && q.id.profileIdentity.verifyDetached('payload', sig, idA.pk!);
    process.stdout.write(`H-R3-1c signedWithA=${signedWithA}\n`);
    expect(signedWithA).toBe(false);
  }, 60000);

  it('H-GK-1 same-identity older backup overwrites a newer group key (rollback)', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const old = await backupOf(pa);
    da.secure.set(GROUP_SLOT('gA'), 'key-gA-rotated-epoch2');
    const r = await pa.bk.restoreBackupText(old, PW);
    const now = da.secure.get(GROUP_SLOT('gA'));
    const kept = [...da.secure.values(), ...da.async.values(), ...da.enc!.values()].some((v) => v.includes('key-gA-rotated-epoch2'));
    process.stdout.write(`H-GK-1 mode=${r.mode} groupKeyNow=${now} rotatedKeptAnywhere=${kept}\n`);
    expect(now).toBe('key-gA-rotated-epoch2');
  }, 60000);

  it('H-GK-2 seedless backup of ANOTHER identity (groups-only) replaces this phone group key of the same groupId', async () => {
    const db = newDisk(); const pb = await establish(db, 'gA'); // other person, same groupId
    db.secure.set(GROUP_SLOT('gA'), 'key-gA-other-person');
    const payload = await pb.bk.gatherBackupPayload();
    payload.profileSeedHex = null; payload.identity = null; delete payload.digest;
    const text = await pb.crypto.sealBackup(payload, PW, (n: number) => new Uint8Array(require('crypto').randomBytes(n)));
    const da = newDisk(); const pa = await establish(da, 'gA');
    const mine = da.secure.get(GROUP_SLOT('gA'));
    const r = await pa.bk.restoreBackupText(text, PW).then((x: any) => x, (e: any) => e);
    const now = da.secure.get(GROUP_SLOT('gA'));
    const meshGroup = JSON.parse(da.enc!.get(MESH_STORE)!).state.groups.find((g: any) => g.groupId === 'gA');
    process.stdout.write(`H-GK-2 result=${r?.mode ?? r?.code ?? r} keyBefore=${mine} keyNow=${now} groupName=${meshGroup?.groupName} groupKeyB64Changed=${meshGroup?.groupKeyBase64 !== undefined}\n`);
    expect(now).toBe(mine);
  }, 60000);

  it('H-R3-1d first-install ensure() in flight (past its availability probe) when a restore of B commits on a fresh phone: B is never overwritten', async () => {
    const db = newDisk(); const pb = await establish(db, 'gB'); const text = await backupOf(pb);
    const idB = diskIdentity(pb, db);
    const df = newDisk();
    const q = await startWithHandle(df);
    q.app.setState((s: any) => ({ profile: { ...s.profile } }));
    const release = delayNextRead(q.ss, 'smartpath_identity_keystore_probe_v1');
    const inflight = q.id.profileIdentity.ensure().then((r: any) => r, (e: Error) => e);
    await settle(5);
    const r = await q.bk.restoreBackupText(text, PW).then((x: any) => x, (e: any) => e);
    const afterRestore = diskIdentity(q as any, df);
    release();
    const res = await inflight;
    await settle(30);
    const idNow = diskIdentity(q as any, df);
    const active = q.id.profileIdentity.publicKeyHex();
    process.stdout.write(`H-R3-1d restore=${r?.mode ?? r?.code ?? r} diskAfterRestore=${afterRestore.pk} B=${idB.pk} inflight=${res instanceof Error ? 'error:' + res.message : res.publicKeyHex} diskNow=${idNow.pk} markerOk=${idNow.markerOk} recordOk=${idNow.recordOk} profileKey=${idNow.profileKey} active=${active} bSeedAnywhere=${[...df.secure.values(), ...df.async.values(), ...df.enc!.values()].some((v) => v.includes(db.secure.get(SEED)!))}\n`);
    if (afterRestore.pk === idB.pk) expect(idNow.pk).toBe(idB.pk);
    expect(active === null || active === idNow.pk).toBe(true);
  }, 60000);

  it('H-GK-3 MAX_GROUPS eviction: a restore that adds a group to a phone holding 20 groups silently drops an existing membership', async () => {
    const db = newDisk(); const pb = await establish(db, 'gNew');
    const text = await backupOf(pb);
    const da = newDisk(); const pa = await establish(da, 'g0');
    const { group } = require('./helpers/a5RestoreHarness');
    for (let i = 1; i < 20; i++) { pa.mesh.getState().upsertGroup(group(`g${i}`), false); await pa.vault.secureKeyVault.saveGroupKey(`key-g${i}`, `g${i}`); }
    for (let i = 0; i < 100 && JSON.parse(da.enc!.get(MESH_STORE)!).state.groups.length < 20; i++) await settle(10);
    const before = JSON.parse(da.enc!.get(MESH_STORE)!).state.groups.map((g: any) => g.groupId).sort();
    const r = await pa.bk.restoreBackupText(text, PW, { replaceIdentity: true }).then((x: any) => x.mode, (e: any) => e?.code ?? String(e));
    await settle(30);
    const after = JSON.parse(da.enc!.get(MESH_STORE)!).state.groups.map((g: any) => g.groupId).sort();
    const dropped = before.filter((g: string) => !after.includes(g));
    process.stdout.write(`H-GK-3 result=${r} before=${before.length} after=${after.length} dropped=${JSON.stringify(dropped)}\n`);
    expect(dropped).toEqual([]);
  }, 60000);

  it('H-GK-4 a group this phone left (key and record removed) is resurrected by restoring an older same-identity backup', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const { group } = require('./helpers/a5RestoreHarness');
    pa.mesh.getState().upsertGroup(group('gX'), false); await pa.vault.secureKeyVault.saveGroupKey('key-gX', 'gX');
    for (let i = 0; i < 100 && !(da.enc!.get(MESH_STORE) ?? '').includes('gX'); i++) await settle(10);
    const old = await backupOf(pa);
    // leave gX as MeshSession.removeGroupFromDevice does (key cleared, record removed)
    await pa.vault.secureKeyVault.clearGroupKey('gX'); pa.mesh.getState().removeGroupLocal('gX');
    for (let i = 0; i < 100 && (da.enc!.get(MESH_STORE) ?? '').includes('"gX"'); i++) await settle(10);
    const r = await pa.bk.restoreBackupText(old, PW).then((x: any) => x.mode, (e: any) => e?.code ?? String(e));
    const back = JSON.parse(da.enc!.get(MESH_STORE)!).state.groups.some((g: any) => g.groupId === 'gX');
    process.stdout.write(`H-GK-4 result=${r} leftGroupBack=${back} keyBack=${da.secure.get(GROUP_SLOT('gX')) ?? null}\n`);
    expect(back).toBe(false);
  }, 60000);
});
