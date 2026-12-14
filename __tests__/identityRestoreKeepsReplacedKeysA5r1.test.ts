/**
 * A5 fix r1 (2026-12-07; review r1 Hajj FAIL 1 / Q1, RoamMesh FAIL 2 / Q2): a restore never destroys key material that
 * is on this phone. Before the fix only a user-confirmed restore of ANOTHER identity ('replace') kept the replaced key
 * material; a restore of an older backup of the SAME identity ('same', 'legacy-same') overwrote the private-message key
 * (for example one the user confirmed on the A4 recovery screen) and the roster signer without keeping them, so the newer
 * private key existed nowhere on the phone afterwards. Now the overwritten material is kept in the Keystore record
 * IDENTITY_REPLACED_KEYS_PREFIX in every mode (inside the restore transaction: a rollback removes it with the rest).
 * Production modules on isolated simulated phones (helpers/a5RestoreHarness).
 *
 * A5 fix r5 (owner decision 2026-12-08, section 4, "reverse any r4 behaviour that did"): an older backup of the SAME
 * identity no longer replaces the newer private-message key or roster signer at all. The phone's key stays ACTIVE and the
 * backup's is kept aside in the encrypted, inactive historical record (IDENTITY_HISTORICAL_KEYS_PREFIX). The tests below
 * keep their guarantee (the newer key is never lost) and now also require that it stays the active one; the expectations
 * that the older key becomes active were reversed by that owner decision (tightened, not loosened).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  DM, DM_MARKER, PW, SIGNER, allValues, backupOf, diskIdentity, dmPubOf, establish, newDisk, snapshot, start, type Disk,
} from './helpers/a5RestoreHarness';

const KEPT_PREFIX = 'smartpath_identity_replaced_keys_v1_';
const keptRecords = (d: Disk) => [...d.secure].filter(([k]) => k.startsWith(KEPT_PREFIX)).map(([, v]) => JSON.parse(v));
const HIST_PREFIX = 'smartpath_identity_historical_keys_v1_';
const history = (d: Disk) => [...(d.enc ?? new Map())].filter(([k]) => k.startsWith(HIST_PREFIX)).map(([, v]) => JSON.parse(v));

function newSigner(): string {
  const { ed25519 } = require('@noble/curves/ed25519');
  const priv = require('crypto').randomBytes(32);
  return JSON.stringify({ publicKeyHex: Buffer.from(ed25519.getPublicKey(priv)).toString('hex'), privateKeyHex: priv.toString('hex') });
}

/** Phone A with an older backup (key K1), then K1 lost and a new key K2 confirmed on the recovery screen (A4). */
async function phoneWithNewerKey() {
  const da = newDisk();
  const pa = await establish(da, 'gA');
  const oldText = await backupOf(pa);
  const k1 = da.secure.get(DM)!;
  da.secure.delete(DM);
  const lost = await start(da);
  expect((await lost.rec.checkIdentityStartup(5000)).kind).toBe('needed');
  await lost.dk.confirmNewDirectKey(true);
  const k2 = da.secure.get(DM)!;
  expect(k2).not.toBe(k1);
  const q = await start(da);
  expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
  return { da, q, oldText, k1, k2 };
}

describe('A5 fix r1: a restore keeps the key material it overwrites (every mode)', () => {
  it('same identity, older backup: the newer private-message key K2 is kept (A5 r5: and stays ACTIVE; K1 kept aside, inactive); K2 survives restarts', async () => {
    const { da, q, oldText, k1, k2 } = await phoneWithNewerKey();
    const r = await q.bk.restoreBackupText(oldText, PW);
    expect(r.mode).toBe('same');
    expect(da.secure.get(DM)).toBe(k2);
    expect(da.async.get(DM_MARKER)).toBe(q.dk.dmKeyMarkerFor(dmPubOf(k2)));
    expect(keptRecords(da)).toEqual([]);
    expect(history(da).map((h) => h.dmPrivB64)).toEqual([k1]);
    for (let restart = 0; restart < 2; restart++) {
      const s = await start(da);
      expect(await s.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
      expect(diskIdentity(s, da).dmMarkerOk).toBe(true);
      expect(s.dk.directKeys.publicKey()).toBe(dmPubOf(k2));
      expect(allValues(da).some((v) => v.includes(k2))).toBe(true);
      expect(allValues(da).some((v) => v.includes(k1))).toBe(true);
    }
  }, 60000);

  it('same identity, a different current roster signer is kept too', async () => {
    const da = newDisk();
    const pa = await establish(da, 'gA');
    const text = await backupOf(pa);
    const older = da.secure.get(SIGNER)!;
    const newer = newSigner();
    da.secure.set(SIGNER, newer);
    const q = await start(da);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const r = await q.bk.restoreBackupText(text, PW);
    expect(r.mode).toBe('same');
    // A5 r5: the phone's current signer stays in use; the backup's is kept aside (historical, inactive).
    expect(da.secure.get(SIGNER)).toBe(newer);
    expect(keptRecords(da)).toEqual([]);
    expect(history(da).map((k) => k.signer)).toEqual([older]);
  }, 60000);

  it('legacy-same (an older backup without a seed): the overwritten private-message key is kept (A5 r5: never overwritten)', async () => {
    const { da, q, oldText, k1, k2 } = await phoneWithNewerKey();
    const payload = await (async () => {
      const opened = await q.crypto.openBackup(oldText, PW);
      const { profileSeedHex: _s, identity: _i, digest: _d, ...rest } = opened as any;
      return rest;
    })();
    const legacy = await q.crypto.sealBackup(payload, PW, (n: number) => new Uint8Array(require('crypto').randomBytes(n)));
    const r = await q.bk.restoreBackupText(legacy, PW);
    expect(r.mode).toBe('legacy-same');
    // A5 r5: K2 stays the active key; the backup's K1 is kept aside (historical, inactive).
    expect(da.secure.get(DM)).toBe(k2);
    expect(keptRecords(da)).toEqual([]);
    expect(history(da).map((k) => k.dmPrivB64)).toEqual([k1]);
  }, 60000);

  it('restoring the same backup again keeps nothing extra (nothing is overwritten)', async () => {
    const da = newDisk();
    const pa = await establish(da, 'gA');
    const text = await backupOf(pa);
    const q = await start(da);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect((await q.bk.restoreBackupText(text, PW)).mode).toBe('same');
    expect(keptRecords(da)).toEqual([]);
  }, 60000);

  it('failed persistence of the restored key: rolled back, K2 active again, no kept record left behind', async () => {
    const { da, q, oldText, k2 } = await phoneWithNewerKey();
    const before = snapshot(da);
    // A5 r5: the private-message key slot is no longer written by this restore; the write that fails is the one that
    // keeps the backup's key aside (historical record): everything is rolled back the same way.
    da.beforeWrite = (w) => { if (w.startsWith(`enc ${HIST_PREFIX}`)) throw new Error('disk full'); };
    const err = await q.bk.restoreBackupText(oldText, PW).then(() => null, (e: any) => e);
    da.beforeWrite = undefined;
    expect(err?.code).toBe('rolled_back');
    expect(snapshot(da)).toBe(before);
    const s = await start(da);
    expect(await s.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(da.secure.get(DM)).toBe(k2);
  }, 60000);

  it('process death at every write of a same-identity restore, then a restart: K1 or K2 active whole, K2 never lost (A5 r5: always K2)', async () => {
    const { da, oldText, k1, k2 } = await phoneWithNewerKey();
    const pristine = { secure: new Map(da.secure), async: new Map(da.async), enc: new Map(da.enc!) };
    const seen = new Set<string>();
    for (let n = 1; n < 200; n++) {
      da.secure = new Map(pristine.secure); da.async = new Map(pristine.async); da.enc = new Map(pristine.enc);
      const p = await start(da);
      da.crashAtWrite = da.writes + n;
      const r = await p.bk.restoreBackupText(oldText, PW).then(() => 'done', () => 'failed');
      const crashed = da.dead;
      const q = await start(da);
      expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
      const dm = da.secure.get(DM);
      expect([k1, k2]).toContain(dm);
      expect(da.async.get(DM_MARKER)).toBe(q.dk.dmKeyMarkerFor(dmPubOf(dm!)));
      expect(allValues(da).some((v) => v.includes(k2))).toBe(true);
      seen.add(dm === k1 ? 'K1' : 'K2');
      if (r === 'done' && !crashed) break;
    }
    // A5 r5: the older key never becomes active at any crash point.
    expect(seen).toEqual(new Set(['K2']));
    expect(history(da).map((h) => h.dmPrivB64)).toEqual([k1]);
  }, 600000);

  it('three isolated phones: a restore on one phone changes nothing on the others', async () => {
    const { da, q, oldText } = await phoneWithNewerKey();
    const db = newDisk(); await establish(db, 'gB');
    const dc = newDisk(); await establish(dc, 'gC');
    const b = snapshot(db); const c = snapshot(dc);
    await q.bk.restoreBackupText(oldText, PW);
    expect(history(da).length).toBe(1);
    expect(snapshot(db)).toBe(b);
    expect(snapshot(dc)).toBe(c);
    expect(keptRecords(db)).toEqual([]);
    expect(keptRecords(dc)).toEqual([]);
  }, 60000);
});
