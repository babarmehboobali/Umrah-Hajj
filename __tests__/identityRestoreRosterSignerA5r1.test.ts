/**
 * A5 fix r1 (2026-12-07; review r1 Hajj FAIL 2 / Q2, RoamMesh FAIL 1 / Q1): after a restore, the running process never
 * keeps signing or advertising with the replaced identity's roster signer. Before the fix RosterIdentity's cached signer
 * (and RosterSyncBridge's default signer) survived a confirmed restore of identity B: identity B's profile was active
 * next to identity A's roster key (hello `rpk`, roster, admin, group contact and group edit signatures). Now the restore
 * forgets the cached and default signer before and after its transaction and loads the one on disk (never generating
 * one); no signer is loaded, cached or created while a restore runs or must be recovered; a signer cached before a
 * restore or recovery (generation bump) is never returned.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  DM, JOURNAL, PW, SIGNER, diskIdentity, errorOf, establish, newDisk, pairAB, snapshot, start,
} from './helpers/a5RestoreHarness';

const pubOf = (signerJson: string | null | undefined) => (signerJson ? JSON.parse(signerJson).publicKeyHex : null);

describe('A5 fix r1: the roster signer follows the restored identity', () => {
  it('confirmed restore of identity B: the cached, ensured and default signer are B\'s, never A\'s', async () => {
    const { da, pa, text, idA, idB } = await pairAB();
    expect((await pa.roster.ensureRosterIdentity()).publicKeyHex).toBe(pubOf(idA.signer));
    expect((await pa.bk.restoreBackupText(text, PW, { replaceIdentity: true })).mode).toBe('replace');
    expect(pubOf(da.secure.get(SIGNER))).toBe(pubOf(idB.signer));
    expect(pa.roster.getCachedRosterSigner()?.publicKeyHex).toBe(pubOf(idB.signer));
    expect(pa.rosterBridge.getDefaultRosterSigner()?.publicKeyHex).toBe(pubOf(idB.signer));
    expect((await pa.roster.ensureRosterIdentity()).publicKeyHex).toBe(pubOf(idB.signer));
    await pa.id.profileIdentity.ensure();
    expect(pa.id.profileIdentity.publicKeyHex()).toBe(idB.pk);
  }, 60000);

  it('a restore that fails and rolls back leaves identity A\'s signer in use (re-read from disk)', async () => {
    const { da, pa, text, idA } = await pairAB();
    await pa.roster.ensureRosterIdentity();
    da.failSecureWriteOf = DM;
    const err = await pa.bk.restoreBackupText(text, PW, { replaceIdentity: true }).then(() => null, (e: any) => e);
    da.failSecureWriteOf = undefined;
    expect(err?.code).toBe('rolled_back');
    expect(pa.roster.getCachedRosterSigner()?.publicKeyHex).toBe(pubOf(idA.signer));
    expect((await pa.roster.ensureRosterIdentity()).publicKeyHex).toBe(pubOf(idA.signer));
  }, 60000);

  it('while the restore transaction runs, no signer is returned, ensured or cached', async () => {
    const { da, pa, text } = await pairAB();
    await pa.roster.ensureRosterIdentity();
    const during: { cached: unknown; ensured: string }[] = [];
    let sampled = false;
    da.beforeWrite = (w) => {
      if (!sampled && w === `secure.set ${SIGNER}`) {
        sampled = true;
        during.push({ cached: pa.roster.getCachedRosterSigner(), ensured: '' });
      }
    };
    const ensuring = (async () => {
      // started while the transaction is running (after its first write)
      while (!sampled) await new Promise((r) => setTimeout(r, 1));
      return errorOf(pa.roster.ensureRosterIdentity());
    })();
    await pa.bk.restoreBackupText(text, PW, { replaceIdentity: true });
    expect(sampled).toBe(true);
    expect(during[0]!.cached).toBeNull();
    expect(await ensuring).toMatch(/ROSTER_SIGNER_UNAVAILABLE|resolved/);
  }, 60000);

  it('restart with an interrupted restore pending: no signer is loaded or generated before recovery; after it, the whole identity\'s signer', async () => {
    for (const phase of ['prepared', 'committed'] as const) {
      const { da, text, idA, idB } = await pairAB();
      const pristine = { secure: new Map(da.secure), async: new Map(da.async), enc: new Map(da.enc!) };
      let got = false;
      for (let n = 1; n < 200 && !got; n++) {
        da.secure = new Map(pristine.secure); da.async = new Map(pristine.async); da.enc = new Map(pristine.enc);
        const p = await start(da);
        da.crashAtWrite = da.writes + n;
        await p.bk.restoreBackupText(text, PW, { replaceIdentity: true }).catch(() => undefined);
        got = da.dead && !!da.enc!.get(JOURNAL) && JSON.parse(da.enc!.get(JOURNAL)!).phase === phase
          && (phase === 'committed' || pubOf(da.secure.get(SIGNER)) === pubOf(idB.signer));
      }
      expect(got).toBe(true);
      const q = await start(da);
      const before = snapshot(da);
      expect(await errorOf(q.roster.ensureRosterIdentity())).toMatch(/ROSTER_SIGNER_UNAVAILABLE/);
      expect(q.roster.getCachedRosterSigner()).toBeNull();
      expect(snapshot(da)).toBe(before); // nothing generated or written
      expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
      const want = phase === 'prepared' ? idA : idB;
      expect(diskIdentity(q, da).pk).toBe(want.pk);
      expect((await q.roster.ensureRosterIdentity()).publicKeyHex).toBe(pubOf(want.signer));
      // restart continuity
      const r = await start(da);
      expect(await r.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
      expect((await r.roster.ensureRosterIdentity()).publicKeyHex).toBe(pubOf(want.signer));
      expect(r.id.profileIdentity.publicKeyHex()).toBe(want.pk);
    }
  }, 600000);

  it('three isolated phones: a restore on phone A changes no other phone\'s signer or cache', async () => {
    const { da, pa, text, db, pb, idB } = await pairAB();
    const dc = newDisk();
    const pc = await establish(dc, 'gC');
    const bSigner = await pb.roster.ensureRosterIdentity();
    const cSigner = await pc.roster.ensureRosterIdentity();
    const b = snapshot(db); const c = snapshot(dc);
    await pa.roster.ensureRosterIdentity();
    await pa.bk.restoreBackupText(text, PW, { replaceIdentity: true });
    expect(pa.roster.getCachedRosterSigner()?.publicKeyHex).toBe(pubOf(idB.signer));
    expect(pubOf(da.secure.get(SIGNER))).toBe(pubOf(idB.signer));
    expect(pb.roster.getCachedRosterSigner()).toEqual(bSigner);
    expect(pc.roster.getCachedRosterSigner()).toEqual(cSigner);
    expect(snapshot(db)).toBe(b);
    expect(snapshot(dc)).toBe(c);
  }, 60000);
});
