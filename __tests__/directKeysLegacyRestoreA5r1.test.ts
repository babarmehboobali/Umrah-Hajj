/**
 * A5 fix r1 (2026-12-07; review r1 Hajj FAIL 3 / Q5 + Q5d): a legacy phone (pre-A4 private-message key, never marked).
 * A restore interrupted after it wrote the backup's key and before that key's marker leaves: the backup's key, no marker,
 * the restore pending. Before the fix DirectKeys.ensure skipped its pending-restore check when the marker was absent; the
 * profile identity check then rolled the restore back (key A again), and DirectKeys wrote the marker of the backup's key
 * (read before the rollback) next to key A: every start then reported a 'changed' private key and the profile was not
 * loaded. Now the pending-restore check runs whatever the marker, and right before a marker is written the restore
 * generation and the slot are checked again (a marker only for the key the slot holds now).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  DM, DM_MARKER, JOURNAL, Killed, PW, diskIdentity, dmPubOf, newDisk, pairAB, snapshot, start, establish,
} from './helpers/a5RestoreHarness';

/** Phone A made legacy (no DM marker), then a restore of B killed right before it writes B's DM marker. */
async function interruptedLegacy() {
  const ab = await pairAB();
  const { da, text, idB } = ab;
  const dmA = da.secure.get(DM)!;
  da.async.delete(DM_MARKER);
  const p = await start(da);
  da.beforeWrite = (w) => {
    if (w === `async.set ${DM_MARKER}`) { da.dead = true; throw new Killed('process killed'); }
  };
  await p.bk.restoreBackupText(text, PW, { replaceIdentity: true }).catch(() => undefined);
  expect(da.dead).toBe(true);
  expect(da.secure.get(DM)).toBe(idB.dm);
  expect(da.async.has(DM_MARKER)).toBe(false);
  return { ...ab, dmA };
}

describe('A5 fix r1: a legacy unmarked private-message key and an interrupted restore', () => {
  it('restart: rolled back to the phone\'s own key A, never B\'s marker next to it; A whole on every later start', async () => {
    const { da, idA, dmA } = await interruptedLegacy();
    const q = await start(da);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(da.secure.get(DM)).toBe(dmA);
    expect(da.async.get(DM_MARKER)).toBe(q.dk.dmKeyMarkerFor(dmPubOf(dmA)));
    for (let restart = 0; restart < 2; restart++) {
      const r = await start(da);
      expect(await r.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
      expect(r.dk.directKeys.publicKey()).toBe(dmPubOf(dmA));
      expect(r.id.profileIdentity.publicKeyHex()).toBe(idA.pk);
    }
  }, 60000);

  it('resume path: DirectKeys.ensure() runs first (mesh start / background resume): it never marks the backup\'s key', async () => {
    const { da, idA, idB, dmA } = await interruptedLegacy();
    const q = await start(da);
    await q.dk.directKeys.ensure();
    const m = da.async.get(DM_MARKER) ?? null;
    expect(m).not.toBe(q.dk.dmKeyMarkerFor(dmPubOf(idB.dm!)));
    expect(q.dk.directKeys.publicKey() === null || q.dk.directKeys.publicKey() === dmPubOf(dmA)).toBe(true);
    expect(q.id.profileIdentity.publicKeyHex() === null || q.id.profileIdentity.publicKeyHex() === idA.pk).toBe(true);
    const r = await start(da);
    expect(await r.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(r.dk.directKeys.publicKey()).toBe(dmPubOf(dmA));
    expect(r.id.profileIdentity.publicKeyHex()).toBe(idA.pk);
  }, 60000);

  it('restart with the encrypted store locked: nothing loaded, nothing marked or changed; after unlocking A whole', async () => {
    const { da, idA, dmA } = await interruptedLegacy();
    const enc = da.enc!;
    da.enc = null;
    const locked = await start(da);
    const before = snapshot(da);
    expect((await locked.rec.checkIdentityStartup(3000)).kind).not.toBe('ok');
    await locked.dk.directKeys.ensure();
    expect(locked.dk.directKeys.publicKey()).toBeNull();
    expect(locked.id.profileIdentity.publicKeyHex()).toBeNull();
    expect(snapshot(da)).toBe(before);
    da.enc = enc;
    const u = await start(da);
    expect(await u.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(da.secure.get(DM)).toBe(dmA);
    expect(u.id.profileIdentity.publicKeyHex()).toBe(idA.pk);
    expect(u.dk.directKeys.publicKey()).toBe(dmPubOf(dmA));
  }, 60000);

  it('legacy phone, restore interrupted after its commit point: rolled forward to B whole (B\'s key with B\'s marker)', async () => {
    const { da, text, idB } = await pairAB();
    da.async.delete(DM_MARKER);
    const pristine = { secure: new Map(da.secure), async: new Map(da.async), enc: new Map(da.enc!) };
    let got = false;
    for (let n = 1; n < 200 && !got; n++) {
      da.secure = new Map(pristine.secure); da.async = new Map(pristine.async); da.enc = new Map(pristine.enc);
      const p = await start(da);
      da.crashAtWrite = da.writes + n;
      await p.bk.restoreBackupText(text, PW, { replaceIdentity: true }).catch(() => undefined);
      got = da.dead && !!da.enc!.get(JOURNAL) && JSON.parse(da.enc!.get(JOURNAL)!).phase === 'committed';
    }
    expect(got).toBe(true);
    const q = await start(da);
    await q.dk.directKeys.ensure();
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const id = diskIdentity(q, da);
    expect({ pk: id.pk, dm: id.dm, dmMarkerOk: id.dmMarkerOk, markerOk: id.markerOk }).toEqual({ pk: idB.pk, dm: idB.dm, dmMarkerOk: true, markerOk: true });
    expect(q.dk.directKeys.publicKey()).toBe(dmPubOf(idB.dm!));
  }, 600000);

  it('three isolated phones: the interrupted restore on phone A leaves phones B and C as they were', async () => {
    const { da, db, dmA } = await interruptedLegacy();
    const dc = newDisk(); await establish(dc, 'gC');
    const b = snapshot(db); const c = snapshot(dc);
    const q = await start(da);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(q.dk.directKeys.publicKey()).toBe(dmPubOf(dmA));
    expect(snapshot(db)).toBe(b);
    expect(snapshot(dc)).toBe(c);
  }, 60000);
});
