/**
 * A5 fix r4 (owner authorization 2026-12-07, OWNER-AUTHORIZATION-2026-12-07-A5-FINAL-CORRECTION, mandatory defect 1:
 * group-key rollback). Production modules on isolated simulated phones (helpers/a5RestoreHarness: one module registry
 * and one disk per phone; only the Keystore, AsyncStorage and the SQLCipher store are simulated).
 *
 * Red at the A5 baseline (Hajj e835611, RoamMesh 9b7cea7): IdentityBackup wrote every backup group key into its
 * Keystore slot and every backup group record into the mesh store without any check, in every mode. An older backup
 * of the same identity rolled a rotated group key back (and the newer key was kept nowhere), another person's seedless
 * backup replaced this phone's key of the same group, a group this phone left came back with its key, a restore onto a
 * phone holding 20 groups evicted one, and a recovery replay overwrote a key written between the crash and the
 * recovery. Reviewer probes kept here: Hajj review r3 Q7, Q10, Q11; RoamMesh review r3 R3-7; final maps H-GK-1..4 /
 * MAP-GK-1..4.
 *
 * Now: nothing can order two keys of one group, so a restore never replaces a group key or record. A backup group is
 * applied only when this phone has no key and no record for it, never left it, the restore is into this account and
 * there is room; everything else is quarantined (encrypted, inactive, never deleted by the app).
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
import {
  DM, GROUP_SLOT, JOURNAL, MESH_STORE, NOTE, PW, SEED, allValues, backupOf, diskIdentity, establish, group, newDisk,
  pairAB, rnd, settle, snapshot, start, type Disk, type Phone,
} from './helpers/a5RestoreHarness';

const QUARANTINE_PREFIX = 'smartpath_group_key_quarantine_v1_';
const quarantined = (d: Disk) => [...(d.enc ?? new Map())].filter(([k]) => k.startsWith(QUARANTINE_PREFIX)).map(([, v]) => JSON.parse(v));
const quarantinedGroups = (d: Disk) => quarantined(d).flatMap((r: any) => (r.groups ?? []).map((g: any) => ({ ...g, cas: false })).concat(r.slot ? [{ cas: true, slot: r.slot, key: r.key }] : []));
const meshOnDisk = (d: Disk) => JSON.parse(d.enc!.get(MESH_STORE)!).state;
const recordOf = (d: Disk, gid: string) => (meshOnDisk(d).groups as any[]).find((g) => g.groupId === gid);

async function persisted(d: Disk, pred: () => boolean) {
  for (let i = 0; i < 200 && !pred(); i++) await settle(10);
  expect(pred()).toBe(true);
}

/** group-roster.tsx rotateKeyForLostPhone / group-edit.tsx handleRotateKey: a new key saved and the record updated. */
async function rotate(p: Phone, d: Disk, gid: string, key: string) {
  await p.vault.secureKeyVault.saveGroupKey(key, gid);
  p.mesh.getState().updateGroupMeta(gid, { groupKeyBase64: key, groupHashHex: 'cd'.repeat(4) });
  await persisted(d, () => recordOf(d, gid)?.groupKeyBase64 === key);
}

/** MeshSession.removeGroupFromDevice: the key cleared and the record removed (with its messages). */
async function leave(p: Phone, d: Disk, gid: string) {
  await p.vault.secureKeyVault.clearGroupKey(gid);
  p.mesh.getState().removeGroupLocal(gid);
  await persisted(d, () => !recordOf(d, gid));
}

describe('A5 fix r4: no restore rolls back, replaces or resurrects a group key', () => {
  it('GK1 (Hajj Q10 / H-GK-1, RoamMesh R3-7 / MAP-GK-1) older same-identity backup vs a key rotated for a lost phone: the current key stays in use; the old one is quarantined; restart keeps it', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const old = await backupOf(pa);
    const rotated = Buffer.alloc(32, 0x77).toString('base64');
    await rotate(pa, da, 'gA', rotated);
    const r = await pa.bk.restoreBackupText(old, PW);
    expect(r).toMatchObject({ mode: 'same', identity: true, groups: 0, quarantinedGroups: 1 });
    expect(da.secure.get(GROUP_SLOT('gA'))).toBe(rotated);
    expect(pa.mesh.getState().groups.find((g: any) => g.groupId === 'gA').groupKeyBase64).toBe(rotated);
    // MeshSession.startMeshSession saves the active record's key (as on the next mesh start): still the rotated key.
    await pa.vault.secureKeyVault.saveGroupKey(pa.mesh.getState().groups.find((g: any) => g.groupId === 'gA').groupKeyBase64, 'gA');
    expect(da.secure.get(GROUP_SLOT('gA'))).toBe(rotated);
    const q = quarantinedGroups(da);
    expect(q.map((g: any) => [g.groupId, g.reason, g.key])).toEqual([['gA', 'different_key_on_this_phone', 'key-gA']]);
    for (let restart = 0; restart < 2; restart++) {
      const s = await start(da);
      expect(await s.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
      expect(da.secure.get(GROUP_SLOT('gA'))).toBe(rotated);
      expect(s.mesh.getState().groups.find((g: any) => g.groupId === 'gA').groupKeyBase64).toBe(rotated);
      expect(quarantined(da).length).toBe(1);
    }
  }, 60000);

  it('GK2 (Hajj Q7, RoamMesh R3-7) a newer key in the group\'s Keystore slot only (record unchanged) is neither overwritten nor lost', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const old = await backupOf(pa);
    await pa.vault.secureKeyVault.saveGroupKey('key-gA-NEWER', 'gA');
    const r = await pa.bk.restoreBackupText(old, PW);
    expect(r.mode).toBe('same');
    expect(da.secure.get(GROUP_SLOT('gA'))).toBe('key-gA-NEWER');
    // Kept somewhere other than the shared legacy slot (which the next save of ANY group overwrites).
    expect([...da.secure].some(([k, v]) => k === GROUP_SLOT('gA') && v === 'key-gA-NEWER')).toBe(true);
  }, 60000);

  it('GK3 (H-GK-4 / MAP-GK-3) a group this phone LEFT is never resurrected by an older backup (record or key); joining it again explicitly works', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    pa.mesh.getState().upsertGroup(group('gX'), false);
    await pa.vault.secureKeyVault.saveGroupKey('key-gX', 'gX');
    await persisted(da, () => !!recordOf(da, 'gX'));
    const old = await backupOf(pa);
    await leave(pa, da, 'gX');
    const r = await pa.bk.restoreBackupText(old, PW);
    expect(r).toMatchObject({ mode: 'same', groups: 0, quarantinedGroups: 1 });
    expect(recordOf(da, 'gX')).toBeUndefined();
    expect(da.secure.has(GROUP_SLOT('gX'))).toBe(false);
    expect(quarantinedGroups(da).find((g: any) => g.groupId === 'gX')?.reason).toBe('left_on_this_phone');
    const s = await start(da);
    expect(await s.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(s.mesh.getState().groups.some((g: any) => g.groupId === 'gX')).toBe(false);
    // An explicit re-join (invite / QR) is the user's decision: allowed, and it clears the left record.
    s.mesh.getState().upsertGroup(group('gX'), false);
    expect(s.mesh.getState().leftGroups.gX).toBeUndefined();
  }, 60000);

  it('GK4 (Hajj Q11 / H-GK-2, RoamMesh MAP-GK-2) a seedless backup of ANOTHER identity never replaces this phone\'s key or record of the same group, adds nothing, changes no identity', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const idA = diskIdentity(pa, da);
    const cur = da.secure.get(GROUP_SLOT('gA'));
    const recBefore = JSON.stringify(recordOf(da, 'gA'));
    const g = { ...group('gA'), groupKeyBase64: 'foreign-key-gA', groupName: 'attacker name' };
    const payload = {
      v: 1, createdAtMs: 1, signer: null, dmPrivB64: null,
      groups: [{ group: g, key: 'foreign-key-gA' }, { group: { ...group('gZ') }, key: 'key-gZ' }],
      profile: { displayName: 'x', ed25519PublicKeyHex: 'ee'.repeat(32), userId: 'HUR-0000' },
    };
    const r = await pa.bk.restoreBackupText(await pa.crypto.sealBackup(payload, PW, rnd), PW);
    expect(r).toMatchObject({ mode: 'groups-only', identity: false, groups: 0, quarantinedGroups: 2 });
    expect(da.secure.get(GROUP_SLOT('gA'))).toBe(cur);
    expect(da.secure.has(GROUP_SLOT('gZ'))).toBe(false);
    await settle(30);
    expect(JSON.stringify(recordOf(da, 'gA'))).toBe(recBefore);
    expect(diskIdentity(pa, da)).toEqual(idA);
    expect(quarantinedGroups(da).map((x: any) => x.reason)).toEqual(['ownership_unverified', 'ownership_unverified']);
  }, 60000);

  it('GK5 (H-GK-3 / MAP-GK-4) a restore onto a phone holding 20 groups evicts nothing; the group without room is quarantined', async () => {
    const db = newDisk(); const pb = await establish(db, 'gNew');
    const text = await backupOf(pb);
    const da = newDisk(); const pa = await establish(da, 'g0');
    for (let i = 1; i < 20; i++) {
      pa.mesh.getState().upsertGroup(group(`g${i}`), false);
      await pa.vault.secureKeyVault.saveGroupKey(`key-g${i}`, `g${i}`);
    }
    await persisted(da, () => meshOnDisk(da).groups.length === 20);
    const before = meshOnDisk(da).groups.map((g: any) => g.groupId).sort();
    const r = await pa.bk.restoreBackupText(text, PW, { replaceIdentity: true });
    expect(r).toMatchObject({ mode: 'replace', groups: 0, quarantinedGroups: 1 });
    await settle(30);
    expect(meshOnDisk(da).groups.map((g: any) => g.groupId).sort()).toEqual(before);
    expect(quarantinedGroups(da).map((x: any) => [x.groupId, x.reason])).toEqual([['gNew', 'no_room']]);
    for (let i = 0; i < 20; i++) expect(da.secure.get(GROUP_SLOT(`g${i}`))).toBe(`key-g${i}`);
  }, 60000);

  it('GK6 a backup group whose key disagrees with its own record (legacy shared-slot contamination) is quarantined, never activated', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const own = da.secure.get(DM)!;
    const payload = {
      v: 1, createdAtMs: 1, signer: null, dmPrivB64: own,
      groups: [{ group: group('gM'), key: 'key-of-ANOTHER-group' }],
      profile: { displayName: 'me', ed25519PublicKeyHex: pa.id.profileIdentity.publicKeyHex(), userId: pa.id.profileIdentity.userId() },
    };
    const r = await pa.bk.restoreBackupText(await pa.crypto.sealBackup(payload, PW, rnd), PW);
    expect(r).toMatchObject({ mode: 'legacy-same', groups: 0, quarantinedGroups: 1 });
    expect(da.secure.has(GROUP_SLOT('gM'))).toBe(false);
    expect(quarantinedGroups(da)[0].reason).toBe('key_record_mismatch');
  }, 60000);

  it('GK13 legacy Hajj B3.4-format backup (seed, no identity record, no checksum) of this phone: same identity, no identity or group-key corruption', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    pa.mesh.getState().upsertGroup(group('gN'), false);
    await pa.vault.secureKeyVault.saveGroupKey('key-gN', 'gN');
    await persisted(da, () => !!recordOf(da, 'gN'));
    const full = await pa.bk.gatherBackupPayload();
    const { identity: _i, digest: _d, ...b34 } = full as any; // the B3.4 format: seed present, no identity, no digest
    const text = await pa.crypto.sealBackup(b34, PW, rnd);
    const idA = diskIdentity(pa, da);
    // After the backup: gA's key rotated, gN lost on this phone by eviction (record gone, key slot kept).
    const rotated = Buffer.alloc(32, 0x42).toString('base64');
    await rotate(pa, da, 'gA', rotated);
    pa.mesh.setState((st: any) => ({ groups: st.groups.filter((g: any) => g.groupId !== 'gN') }));
    await persisted(da, () => !recordOf(da, 'gN'));
    const r = await pa.bk.restoreBackupText(text, PW);
    expect(r).toMatchObject({ mode: 'same', identity: true, groups: 1, quarantinedGroups: 1 });
    const s = await start(da);
    expect(await s.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const id = diskIdentity(s, da);
    expect({ ...id, groups: [] }).toEqual({ ...idA, groups: [] });
    expect(id.groups).toEqual(['gA', 'gN']);
    expect(da.secure.get(GROUP_SLOT('gA'))).toBe(rotated);
    expect(s.mesh.getState().groups.find((g: any) => g.groupId === 'gA').groupKeyBase64).toBe(rotated);
    expect(da.secure.get(GROUP_SLOT('gN'))).toBe('key-gN');
  }, 60000);

  it('GK7 a backup never binds the shared legacy slot (another group\'s key) to a group whose own slot is empty', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    pa.mesh.getState().upsertGroup(group('gE'), false); // record only: its own key slot is empty
    await persisted(da, () => !!recordOf(da, 'gE'));
    const payload = await pa.bk.gatherBackupPayload();
    expect(payload.groups.find((g: any) => g.group.groupId === 'gE').key).toBeNull();
    expect(payload.groups.find((g: any) => g.group.groupId === 'gA').key).toBe('key-gA');
  }, 60000);
});

describe('A5 fix r4: crash safety, journal replay and three phones with group keys', () => {
  /** Phone A (identity A, gA with key-gA) and B's backup holding gB and ANOTHER key of gA. */
  async function conflictPair() {
    const db = newDisk(); const pb = await establish(db, 'gB');
    pb.mesh.getState().upsertGroup({ ...group('gA'), groupKeyBase64: 'key-gA-of-B' }, false);
    await pb.vault.secureKeyVault.saveGroupKey('key-gA-of-B', 'gA');
    await persisted(db, () => !!recordOf(db, 'gA'));
    const text = await backupOf(pb);
    const da = newDisk(); const pa = await establish(da, 'gA');
    return { da, pa, db, pb, text, idA: diskIdentity(pa, da), idB: diskIdentity(pb, db) };
  }

  it('GK8 process death at EVERY write of a confirmed restore, then two restarts: A or B whole; this phone\'s gA key never replaced; gB all or none', async () => {
    const { da, text, idA, idB } = await conflictPair();
    const pristine = { secure: new Map(da.secure), async: new Map(da.async), enc: new Map(da.enc!) };
    const outcomes: string[] = [];
    for (let n = 1; n < 220; n++) {
      da.secure = new Map(pristine.secure); da.async = new Map(pristine.async); da.enc = new Map(pristine.enc);
      const p = await start(da);
      da.crashAtWrite = da.writes + n;
      const r = await p.bk.restoreBackupText(text, PW, { replaceIdentity: true }).then(() => 'done', () => 'crashed');
      const crashed = da.dead;
      await settle(5);
      for (let restart = 0; restart < 2; restart++) {
        const q = await start(da);
        expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
        const id = diskIdentity(q, da);
        const which = id.pk === idA.pk ? 'A' : id.pk === idB.pk ? 'B' : 'mixed';
        expect(which).not.toBe('mixed');
        expect(da.secure.get(GROUP_SLOT('gA'))).toBe('key-gA');
        expect(q.mesh.getState().groups.find((g: any) => g.groupId === 'gA').groupKeyBase64).toBe('key-gA');
        expect(id.groups).toEqual(which === 'A' ? ['gA'] : ['gA', 'gB']);
        expect(da.secure.get(GROUP_SLOT('gB')) ?? null).toBe(which === 'A' ? null : 'key-gB');
        expect(quarantined(da).length).toBe(which === 'A' ? 0 : 1);
        expect(da.async.has(NOTE)).toBe(false);
        expect(da.enc!.has(JOURNAL)).toBe(false);
        if (restart === 0) outcomes.push(which);
      }
      if (!crashed && r === 'done') break;
    }
    expect(outcomes).toContain('A');
    expect(outcomes[outcomes.length - 1]).toBe('B');
  }, 900000);

  /** Runs a confirmed restore of B and kills the process at the write that makes `pred(journal)` true. */
  async function interruptAt(pa: Phone, da: Disk, text: string, phase: 'prepared' | 'committed') {
    const journalPhase = () => {
      const raw = da.enc?.get(JOURNAL);
      return raw ? JSON.parse(raw).phase : null;
    };
    let armed = false;
    da.beforeWrite = (w) => {
      if (da.dead) return;
      // prepared: right after B's gB key landed (before the commit point); committed: right after the commit point.
      if (phase === 'prepared' && armed) { da.dead = true; throw new Error('killed'); }
      if (phase === 'prepared' && w === `secure.set ${GROUP_SLOT('gB')}`) armed = true;
      if (phase === 'committed' && journalPhase() === 'committed') { da.dead = true; throw new Error('killed'); }
    };
    await pa.bk.restoreBackupText(text, PW, { replaceIdentity: true }).then(() => undefined, () => undefined);
    da.beforeWrite = undefined;
    expect(da.async.has(NOTE)).toBe(true);
    expect(journalPhase()).toBe(phase);
  }

  it('GK9 crash immediately AFTER the commit point, then the user joins gB with a newer key before the recovery: roll-forward keeps the newer key (old one quarantined); idempotent restart', async () => {
    const { da, pa, text, idB } = await pairAB();
    await interruptAt(pa, da, text, 'committed');
    // Between the crash and the recovery the user joins gB by an invite with a newer key (FriendGroupInvite: key saved,
    // record stored), before anything runs the identity recovery.
    const j = await start(da);
    await j.vault.secureKeyVault.saveGroupKey('key-gB-NEWER', 'gB');
    j.mesh.getState().upsertGroup({ ...group('gB'), groupKeyBase64: 'key-gB-NEWER' }, false);
    await persisted(da, () => recordOf(da, 'gB')?.groupKeyBase64 === 'key-gB-NEWER');
    for (let restart = 0; restart < 2; restart++) {
      const q = await start(da);
      expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
      expect(diskIdentity(q, da).pk).toBe(idB.pk);
      expect(da.secure.get(GROUP_SLOT('gB'))).toBe('key-gB-NEWER');
      expect(q.mesh.getState().groups.find((g: any) => g.groupId === 'gB').groupKeyBase64).toBe('key-gB-NEWER');
      expect(quarantinedGroups(da).filter((x: any) => x.cas).map((x: any) => x.key)).toEqual(['key-gB']);
      expect(da.async.has(NOTE)).toBe(false);
      expect(da.enc!.has(JOURNAL)).toBe(false);
    }
  }, 60000);

  it('GK10 crash immediately BEFORE the commit point (gB key already written), then a newer gB key appears: the rollback never removes it; A whole', async () => {
    const { da, pa, text, idA } = await pairAB();
    await interruptAt(pa, da, text, 'prepared');
    da.dead = false;
    da.secure.set(GROUP_SLOT('gB'), 'key-gB-NEWER');
    for (let restart = 0; restart < 2; restart++) {
      const q = await start(da);
      expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
      expect(diskIdentity(q, da).pk).toBe(idA.pk);
      expect(da.secure.get(GROUP_SLOT('gB'))).toBe('key-gB-NEWER');
      expect(da.secure.get(SEED)).toBe(snapshotSeed(idA, da));
      expect(da.async.has(NOTE)).toBe(false);
    }
  }, 60000);

  it('GK11 three phones with distinct signing identities: restores with conflicting group keys on phone A change nothing on B or C', async () => {
    const { da, pa, db, text, idA } = await conflictPair();
    const dc = newDisk(); const pc = await establish(dc, 'gA'); // C: another member of gA? its own identity and key
    await pc.vault.secureKeyVault.saveGroupKey('key-gA-of-C', 'gA');
    const snapB = snapshot(db); const snapC = snapshot(dc);
    const keys = new Set([idA.pk, diskIdentity(pc, dc).pk, JSON.parse(db.enc!.get('umrah-app-store-v9')!).state.profile.ed25519PublicKeyHex]);
    expect(keys.size).toBe(3);
    const textC = await backupOf(pc);
    // C's backup (another identity, with its own gA key) refused without confirmation; confirmed: C's gA key never wins.
    expect((await pa.bk.restoreBackupText(textC, PW).then(() => null, (e: any) => e))?.code).toBe('different_identity');
    expect(await pa.bk.restoreBackupText(text, PW, { replaceIdentity: true })).toMatchObject({ mode: 'replace', quarantinedGroups: 1 });
    expect(da.secure.get(GROUP_SLOT('gA'))).toBe('key-gA');
    expect(snapshot(db)).toBe(snapB);
    expect(snapshot(dc)).toBe(snapC);
    expect(allValues(db).some((v) => v.includes('key-gA-of-C'))).toBe(false);
  }, 60000);
});

const ROAM = require('./helpers/a5RestoreHarness').ROAM as boolean;

(ROAM ? describe : describe.skip)('A5 fix r4 RoamMesh: an unverified seedless backup gains no message-store authority', () => {
  it('GK12 another person\'s seedless backup: its friends and 1:1 chats are not imported (isolated); this phone\'s are unchanged', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const friends = pa.stores[2]; const chats = pa.stores[3];
    const friendsBefore = JSON.stringify(friends.getState().friends ?? []);
    const chatsBefore = JSON.stringify(chats.getState().chats ?? {});
    const payload = {
      v: 1, createdAtMs: 1, signer: null, dmPrivB64: null, groups: [],
      profile: { displayName: 'x', ed25519PublicKeyHex: 'ee'.repeat(32), userId: 'HUR-0000' },
      friends: [{ userId: 'HUR-FOREIGN', memberId: 7, displayName: 'Foreign', role: 'pilgrim', ed25519PublicKeyHex: 'cd'.repeat(32), addedAtMs: 1 }],
      friendChats: { 'HUR-FOREIGN': [{ id: 'f1', mine: false, text: 'injected', ts: 5 }] },
      friendMedia: [],
    };
    const r = await pa.bk.restoreBackupText(await pa.crypto.sealBackup(payload, PW, rnd), PW);
    expect(r).toMatchObject({ mode: 'groups-only', identity: false, groups: 0 });
    expect(JSON.stringify(friends.getState().friends ?? [])).toBe(friendsBefore);
    expect(JSON.stringify(chats.getState().chats ?? {})).toBe(chatsBefore);
    await settle(50);
    expect(allValues(da).some((v) => v.includes('injected') || v.includes('HUR-FOREIGN'))).toBe(false);
  }, 60000);
});

function snapshotSeed(idA: { pk: string | null }, d: Disk): string | undefined {
  const seed = d.secure.get(SEED);
  const { ed25519 } = require('@noble/curves/ed25519');
  expect(Buffer.from(ed25519.getPublicKey(Buffer.from(seed!, 'hex'))).toString('hex')).toBe(idA.pk);
  return seed;
}
