/**
 * A5 r6 final correction (Hajj), 2026-12-08 — owner decision "STRICT group-membership verification" (item 3, GROUP-01)
 * and DATA-01 (item 5), on simulated phones (a5RestoreHarness: production modules, one disk per phone).
 *
 *  RG1: a backup restored onto a fresh phone applies its group (record + key, history kept) but the group is INACTIVE
 *       (restoreVerification pending, with the restore time) until authenticated evidence arrives. It survives a
 *       restart (persisted) and a re-upsert of the same group record does not clear it.
 *  RG2: a restore into the phone that already holds the group (same key) leaves that group, its messages and its key
 *       exactly as they were (no deactivation of groups this phone never lost), and keeps every key record.
 *
 * Labels: SIMULATED (Jest; platform simulated). Real Keystore / SQLCipher / process death: NOT EXECUTED (emulator not
 * authorized).
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
import { GROUP_SLOT, PW, backupOf, establish, newDisk, settle, start, type Disk } from './helpers/a5RestoreHarness';

jest.setTimeout(60000);

const meshOnDisk = (d: Disk) => JSON.parse(d.enc?.get('umrah-mesh-store-v8') ?? '{}')?.state ?? {};
const recordOf = (d: Disk, gid: string) => ((meshOnDisk(d).groups ?? []) as any[]).find((g) => g.groupId === gid);
async function persisted(d: Disk, ok: () => boolean) {
  for (let i = 0; i < 200 && !ok(); i++) await settle(10);
  expect(ok()).toBe(true);
}

describe('RG (item 3) restored groups stay inactive until authenticated evidence', () => {
  it('RG1 fresh phone: the restored group is applied (record, key) and pending verification, also after a restart', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const text = await backupOf(pa);
    const dn = newDisk(); const pn = await start(dn);
    const t0 = Date.now();
    const r = await pn.bk.restoreBackupText(text, PW);
    const g = pn.mesh.getState().groups.find((x: any) => x.groupId === 'gA');
    console.log(`RG1 restore onto a fresh phone: mode=${r.mode} groups=${r.groups} verification=${JSON.stringify(g?.restoreVerification ?? null)} slot=${dn.secure.get(GROUP_SLOT('gA')) ?? null}`);
    expect(r.groups).toBe(1);
    expect(g).toBeTruthy();
    expect(dn.secure.get(GROUP_SLOT('gA'))).toBe('key-gA');
    expect(g.restoreVerification?.state).toBe('pending');
    expect(g.restoreVerification?.restoredAtMs).toBeGreaterThanOrEqual(t0 - 60_000);
    await persisted(dn, () => recordOf(dn, 'gA')?.restoreVerification?.state === 'pending');
    const s = await start(dn);
    const after = s.mesh.getState().groups.find((x: any) => x.groupId === 'gA');
    expect(after?.restoreVerification?.state).toBe('pending');
    s.mesh.getState().upsertGroup({ ...after, restoreVerification: undefined, groupName: 'renamed' }, false);
    const reUpserted = s.mesh.getState().groups.find((x: any) => x.groupId === 'gA');
    console.log(`RG1 after restart: ${after?.restoreVerification?.state}; after re-upsert without the field: ${reUpserted?.restoreVerification?.state}`);
    expect(reUpserted?.restoreVerification?.state).toBe('pending');
  });

  it('RG2 (DATA-01) the phone that holds the group keeps it active with its messages and key; counts unchanged', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    pa.mesh.getState().addMessage({ id: 'msg-1', senderId: 5, senderName: 'x', type: 'text', text: 'kept', groupId: 'gA', timestampMs: Date.now(), hopCount: 0, verifiedSignature: true } as any);
    await persisted(da, () => ((meshOnDisk(da).messages ?? []) as any[]).some((m) => m.id === 'msg-1'));
    const text = await backupOf(pa);
    const before = {
      groups: pa.mesh.getState().groups.length,
      messages: pa.mesh.getState().messages.length,
      secureKeys: da.secure.size,
      slot: da.secure.get(GROUP_SLOT('gA')),
    };
    const r = await pa.bk.restoreBackupText(text, PW);
    const s = await start(da);
    const g = s.mesh.getState().groups.find((x: any) => x.groupId === 'gA');
    const after = {
      groups: s.mesh.getState().groups.length,
      messages: s.mesh.getState().messages.length,
      secureKeys: da.secure.size,
      slot: da.secure.get(GROUP_SLOT('gA')),
    };
    console.log(`RG2 same phone restore: mode=${r.mode} before=${JSON.stringify(before)} after=${JSON.stringify(after)} verification=${JSON.stringify(g?.restoreVerification ?? null)}`);
    expect(r.mode).toBe('same');
    expect(after.groups).toBe(before.groups);
    expect(after.messages).toBe(before.messages);
    expect(after.slot).toBe(before.slot);
    expect(after.secureKeys).toBeGreaterThanOrEqual(before.secureKeys);
    expect(g?.restoreVerification).toBeUndefined();
  });
});
