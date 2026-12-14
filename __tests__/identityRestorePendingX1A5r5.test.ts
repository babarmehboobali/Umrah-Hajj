/**
 * A5 fix r5 (owner authorization 2026-12-08, A5 restore-journal security correction): a second restore while an
 * interrupted restore is still pending must never discard the pending restore's note or journal. Taken from the
 * isolated candidate (branch candidate/a5-journal-x1-2026-12-08, identityRestorePendingX1A5cand.test.ts), read line by
 * line; changes: the refusal while a restore is pending is the r5 code 'recovery_pending' (the candidate reused
 * 'incomplete', whose message describes this restore as interrupted).
 *
 * Defect (A5 review r4 RoamMesh X1/X1d/X1r; Hajj has the identical journal code): IdentityRestoreJournal.runTransaction
 * step 1 threw 'another restore is pending' and its catch then removed IDENTITY_RESTORE_PENDING_NOTE, a note this
 * transaction did not write. After a crash mid-restore and a second restore attempt (e.g. crash, restart with the
 * encrypted store briefly locked, the Retry screen's "Later", Settings > Backup), the next start reported 'ok' and loaded
 * a half-applied identity (keys of A and B active together).
 *
 * X1, X1d, X1r: the reviewer's probes (review-r4-roammesh/probes/a5ReviewR4RoamMeshProbe.test.ts), kept as regressions.
 * C1-C6: the candidate writer's own adverse tests: a transaction refused at step 1 keeps a note it did not write; crash at
 * every write of a restore, a second restore, double restart; a crash at every write of the recovery itself (rollback and
 * roll-forward idempotence); a pending note left by an older app build; three isolated phones; an interrupted restore
 * with the encrypted store locked completes after unlocking (Hajj r1 Q4 with a consistent group fixture).
 * Production modules on simulated phones (helpers/a5RestoreHarness); only the platform is simulated. The same file runs
 * unchanged in Hajj and RoamMesh.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
import {
  DM, JOURNAL, NOTE, PW, SIGNER, backupOf, diskIdentity, dmPubOf, establish, newDisk, snapshot, start, type Disk,
} from './helpers/a5RestoreHarness';

const clone = (d: Disk) => ({ secure: new Map(d.secure), async: new Map(d.async), enc: new Map(d.enc!) });
const restoreTo = (d: Disk, s: ReturnType<typeof clone>) => { d.secure = new Map(s.secure); d.async = new Map(s.async); d.enc = new Map(s.enc); };
const codeOf = (p: Promise<unknown>) => p.then(() => 'done', (e: any) => `err:${e?.code ?? e?.message}`);
const which = (id: any, ...ids: { name: string; id: any }[]) => ids.find((x) => x.id.pk === id.pk)?.name ?? `mixed:${id.pk}`;
const whole = (id: any, want: any) => !!want && id.pk === want.pk && id.markerOk && id.recordOk && id.profileKey === want.pk && id.dm === want.dm && id.dmMarkerOk;

async function phonesAB() {
  const db = newDisk(); const pb = await establish(db, 'gB'); const text = await backupOf(pb);
  const idB = diskIdentity(pb, db);
  const signerB = db.secure.get(SIGNER)!;
  const da = newDisk(); const pa = await establish(da, 'gA'); const idA = diskIdentity(pa, da);
  // Phone A's roster signer is established (marker written) as the app does on its first mesh start.
  await pa.roster.ensureRosterIdentity();
  const signerA = da.secure.get(SIGNER)!;
  return { db, pb, text, idB, da, pa, idA, signerA, signerB, dmB: db.secure.get(DM)! };
}

/** Starts the phone (a restart), runs the startup check and reports what is on disk and what is active. */
async function restartReport(d: Disk, ids: { name: string; id: any }[]) {
  const s = await start(d);
  const st = await s.rec.checkIdentityStartup(5000);
  const id = diskIdentity(s, d);
  const w = which(id, ...ids);
  const want = ids.find((x) => x.name === w)?.id;
  const pk = s.id.profileIdentity.publicKeyHex();
  const dm = s.dk.directKeys.publicKey();
  const activeOk = st.kind === 'ok' && pk === want?.pk && dm === (want?.dm ? dmPubOf(want.dm) : null);
  return { s, st, id, w, ok: st.kind === 'ok' && whole(id, want) && activeOk, pending: d.async.has(NOTE) || d.enc!.has(JOURNAL) };
}

describe('A5 fix r5 (X1): a second restore never discards a pending restore', () => {
  it('X1 a second restore while an interrupted restore is still pending never discards the pending journal: after restarts the phone is A or B whole', async () => {
    const { da, text, idA, idB } = await phonesAB();
    const pristine = clone(da);
    const failures: string[] = [];
    for (let n = 1; n < 200; n++) {
      restoreTo(da, pristine);
      const p = await start(da);
      da.crashAtWrite = da.writes + n;
      const r = await p.bk.restoreBackupText(text, PW, { replaceIdentity: true }).then(() => 'done', () => 'crashed');
      if (!da.dead && r === 'done') break;
      if (!da.async.has(NOTE)) continue; // nothing pending: not this scenario
      const q = await start(da);
      const second = await codeOf(q.bk.restoreBackupText(text, PW, { replaceIdentity: true }));
      const notePresent = da.async.has(NOTE);
      const journalPresent = da.enc!.has(JOURNAL);
      for (let restart = 0; restart < 2; restart++) {
        const s = await start(da);
        const st = await s.rec.checkIdentityStartup(5000);
        const id = diskIdentity(s, da);
        const w = id.pk === idA.pk ? 'A' : id.pk === idB.pk ? 'B' : `mixed:${id.pk}`;
        const ok = w === 'A' ? id.markerOk && id.recordOk && id.profileKey === idA.pk && id.dm === idA.dm
          : w === 'B' ? id.markerOk && id.recordOk && id.profileKey === idB.pk && id.dm === idB.dm : false;
        if (st.kind !== 'ok' || !ok) {
          failures.push(`crash@${n} second=${second} note=${notePresent} journal=${journalPresent} restart${restart}: startup=${JSON.stringify(st)} disk=${w} markerOk=${id.markerOk} recordOk=${id.recordOk} profile=${id.profileKey === idA.pk ? 'A' : id.profileKey === idB.pk ? 'B' : id.profileKey} dm=${id.dm === idA.dm ? 'A' : id.dm === idB.dm ? 'B' : id.dm}`);
          break;
        }
      }
    }
    if (failures.length) console.log(`X1 failures (${failures.length}):\n${failures.slice(0, 12).join('\n')}`);
    expect(failures).toEqual([]);
  }, 900000);

  it('X1d detail: crash mid-restore of B (journal prepared), restart, a second restore attempt, restart: which keys become ACTIVE', async () => {
    const { da, text, idA, idB, signerA, signerB } = await phonesAB();
    const pristine = clone(da);
    const rows: string[] = [];
    const bad: string[] = [];
    for (const n of [7, 8, 10, 12, 14, 16]) {
      restoreTo(da, pristine);
      const p = await start(da);
      da.crashAtWrite = da.writes + n;
      await p.bk.restoreBackupText(text, PW, { replaceIdentity: true }).catch(() => undefined);
      const phase = JSON.parse(da.enc!.get(JOURNAL) ?? '{"phase":null}').phase;
      const q = await start(da);
      const second = await q.bk.restoreBackupText(text, PW, { replaceIdentity: true }).then(() => 'done', (e: any) => `err:${e?.code}`);
      const s = await start(da);
      const st = await s.rec.checkIdentityStartup(5000);
      const pk = s.id.profileIdentity.publicKeyHex();
      const dm = s.dk.directKeys.publicKey();
      const dmA = dmPubOf(idA.dm!);
      const dmB = dmPubOf(idB.dm!);
      const signer = await s.roster.ensureRosterIdentity().then((x: any) => x.publicKeyHex, () => null);
      const sg = signer === JSON.parse(signerA).publicKeyHex ? 'A' : signer === JSON.parse(signerB).publicKeyHex ? 'B' : signer;
      const prof = s.app.getState().profile;
      const row = `crash@${n} journalPhase=${phase} second=${second} note=${da.async.has(NOTE)} journalLeft=${da.enc!.has(JOURNAL)} startup=${st.kind} ACTIVE profileKey=${pk === idA.pk ? 'A' : pk === idB.pk ? 'B' : pk} dmKey=${dm === dmA ? 'A' : dm === dmB ? 'B' : dm} rosterSigner=${sg} profileRecord=${prof.ed25519PublicKeyHex === idA.pk ? 'A' : prof.ed25519PublicKeyHex === idB.pk ? 'B' : prof.ed25519PublicKeyHex} userId=${prof.userId === idA.profileUserId ? 'A' : prof.userId === idB.profileUserId ? 'B' : prof.userId} groups=${(s.mesh.getState().groups ?? []).map((g: any) => g.groupId).join(',')}`;
      rows.push(row);
      const active = [pk === idA.pk ? 'A' : pk === idB.pk ? 'B' : null, dm === dmA ? 'A' : dm === dmB ? 'B' : null, sg, prof.ed25519PublicKeyHex === idA.pk ? 'A' : prof.ed25519PublicKeyHex === idB.pk ? 'B' : null].filter((x) => x === 'A' || x === 'B');
      if (new Set(active).size > 1) bad.push(`MIXED ACTIVE IDENTITY: ${row}`);
      if (phase === 'prepared' && pk === idB.pk) bad.push(`B ACTIVATED from an uncommitted (prepared) journal: ${row}`);
    }
    console.log(`X1d:\n${rows.join('\n')}`);
    if (bad.length) console.log(`X1d violations:\n${bad.join('\n')}`);
    expect(bad).toEqual([]);
  }, 300000);

  it('X1r realistic path: crash mid-restore; next start the encrypted store is briefly locked (startup recovery cannot run: Retry screen, user taps Later); store unlocks; user restores from Settings; restart', async () => {
    const { da, text, idA, idB } = await phonesAB();
    const pristine = clone(da);
    const bad: string[] = [];
    for (const n of [8, 10, 12, 14]) {
      restoreTo(da, pristine);
      const p = await start(da);
      da.crashAtWrite = da.writes + n;
      await p.bk.restoreBackupText(text, PW, { replaceIdentity: true }).catch(() => undefined);
      const phase = JSON.parse(da.enc!.get(JOURNAL) ?? '{"phase":null}').phase;
      const q = await start(da);
      const enc = da.enc; da.enc = null; // locked
      const st1 = await q.rec.checkIdentityStartup(5000);
      da.enc = enc; // unlocked again; the user is in the app via "Later"
      const second = await q.bk.restoreBackupText(text, PW, { replaceIdentity: true }).then(() => 'done', (e: any) => `err:${e?.code}`);
      const s = await start(da);
      const st = await s.rec.checkIdentityStartup(5000);
      const pk = s.id.profileIdentity.publicKeyHex();
      const dm = s.dk.directKeys.publicKey();
      const dmA = dmPubOf(idA.dm!);
      const row = `crash@${n} phase=${phase} lockedStartup=${st1.kind} second=${second} note=${da.async.has(NOTE)} startup=${st.kind} profileKey=${pk === idA.pk ? 'A' : pk === idB.pk ? 'B' : pk} dm=${dm === dmA ? 'A' : dm === null ? null : 'B'} profileRecord=${s.app.getState().profile.ed25519PublicKeyHex === idA.pk ? 'A' : 'B'}`;
      console.log(row);
      if (phase === 'prepared' && pk === idB.pk) bad.push(`B activated from an uncommitted journal: ${row}`);
      if (pk !== null && s.app.getState().profile.ed25519PublicKeyHex !== pk) bad.push(`active key differs from the profile record: ${row}`);
    }
    expect(bad).toEqual([]);
  }, 300000);

  it('C1 a transaction refused at step 1 never removes (or changes) a pending note it did not write; nothing else changes', async () => {
    const d = newDisk(); const p = await establish(d, 'gA');
    const hooks = { beforeCommit: async () => undefined, applyPost: async () => undefined, revertPost: async () => undefined };
    for (const other of ['0a1b2c-older', '1', '{"v":0}']) {
      d.async.set(NOTE, other);
      const before = snapshot(d);
      const r = await codeOf(p.journal.runRestoreTransaction([], { groups: [], profilePatch: null }, hooks));
      expect(r).toBe('err:recovery_pending');
      expect(d.async.get(NOTE)).toBe(other);
      expect(snapshot(d)).toBe(before);
    }
    // A note write that does not land: nothing is left behind (no note, no journal), as before.
    d.async.delete(NOTE);
    const before = snapshot(d);
    d.beforeWrite = (what) => { if (what === `async.set ${NOTE}`) throw new Error('disk full'); };
    expect(await codeOf(p.journal.runRestoreTransaction([], { groups: [], profilePatch: null }, hooks))).toBe('err:unavailable');
    d.beforeWrite = undefined;
    expect(snapshot(d)).toBe(before);
  }, 120000);

  it('C2 crash at every write of a restore of B, then a second restore of B and of a third identity C, then a double restart: refused while pending, never a mix, idempotent', async () => {
    const { da, text, idA, idB } = await phonesAB();
    const dc = newDisk(); const pc = await establish(dc, 'gC'); const textC = await backupOf(pc); const idC = diskIdentity(pc, dc);
    const ids = [{ name: 'A', id: idA }, { name: 'B', id: idB }, { name: 'C', id: idC }];
    const pristine = clone(da);
    const failures: string[] = [];
    let pendingCases = 0;
    for (let n = 1; n < 200; n++) {
      restoreTo(da, pristine);
      const p = await start(da);
      da.crashAtWrite = da.writes + n;
      const r = await codeOf(p.bk.restoreBackupText(text, PW, { replaceIdentity: true }));
      if (!da.dead && r === 'done') break;
      const phase = JSON.parse(da.enc!.get(JOURNAL) ?? '{"phase":null}').phase;
      const pending = da.async.has(NOTE);
      // Without a journal the slots on disk are final: before the journal they are A's, after the journal was removed
      // (step 6, everything durable) they are B's. The recovery only clears the note.
      const atCrash = which(diskIdentity(p, da), ...ids);
      const q = await start(da);
      for (const [label, t] of [['B', text], ['C', textC]] as const) {
        const before = snapshot(da);
        const second = await codeOf(q.bk.restoreBackupText(t, PW, { replaceIdentity: true }));
        if (pending) {
          pendingCases += 1;
          // Refused before anything is read or written: the pending restore stays exactly as it was.
          if (second !== 'err:recovery_pending') failures.push(`crash@${n} phase=${phase}: second restore of ${label} while pending = ${second}`);
          if (snapshot(da) !== before) failures.push(`crash@${n} phase=${phase}: second restore of ${label} changed the disk`);
          if (q.id.profileIdentity.publicKeyHex() !== null) failures.push(`crash@${n}: a key is active while a restore is pending`);
        } else if (second !== 'done') {
          failures.push(`crash@${n}: nothing was pending, the restore of ${label} = ${second}`);
        }
        if (!pending) break; // a restore landed: the C restore below is not this scenario
      }
      let first: string | null = null;
      for (let restart = 0; restart < 2; restart++) {
        const rr = await restartReport(da, ids);
        const expectW = !pending ? 'B' : phase === 'committed' ? 'B' : phase === 'prepared' ? 'A' : atCrash;
        if (!rr.ok || rr.pending || rr.w !== expectW) {
          failures.push(`crash@${n} phase=${phase} pending=${pending} restart${restart}: startup=${JSON.stringify(rr.st)} disk=${rr.w} pendingLeft=${rr.pending} expected ${expectW}`);
          break;
        }
        const snap = snapshot(da);
        if (restart === 0) first = snap;
        else if (snap !== first) failures.push(`crash@${n}: the second restart changed the disk (not idempotent)`);
      }
      // After the recovery a restore works again (C), whole.
      if (pending) {
        const s = await start(da);
        expect((await s.rec.checkIdentityStartup(5000)).kind).toBe('ok');
        const rc = await codeOf(s.bk.restoreBackupText(textC, PW, { replaceIdentity: true }));
        const rr = await restartReport(da, ids);
        if (rc !== 'done' || !rr.ok || rr.w !== 'C') failures.push(`crash@${n}: restore of C after recovery = ${rc}, disk=${rr.w} ok=${rr.ok}`);
      }
    }
    if (failures.length) console.log(`C2 failures (${failures.length}):\n${failures.slice(0, 30).join('\n')}`);
    expect(pendingCases).toBeGreaterThan(10);
    expect(failures).toEqual([]);
  }, 1800000);

  it('C3 recovery idempotence: a crash at every write of the rollback / roll-forward itself, a second restore in between, then restarts: prepared -> A whole, committed -> B whole', async () => {
    const { da, text, idA, idB } = await phonesAB();
    const ids = [{ name: 'A', id: idA }, { name: 'B', id: idB }];
    const pristine = clone(da);
    const failures: string[] = [];
    const seen = new Set<string>();
    let cases = 0;
    for (let n = 1; n < 200; n++) {
      restoreTo(da, pristine);
      const p = await start(da);
      da.crashAtWrite = da.writes + n;
      const r = await codeOf(p.bk.restoreBackupText(text, PW, { replaceIdentity: true }));
      if (!da.dead && r === 'done') break;
      if (!da.async.has(NOTE) || !da.enc!.has(JOURNAL)) continue; // no journal: nothing to roll back or forward
      const phase = JSON.parse(da.enc!.get(JOURNAL)!).phase as string;
      const expectW = phase === 'committed' ? 'B' : 'A';
      const crashed = clone(da);
      for (let m = 1; m < 200; m++) {
        restoreTo(da, crashed);
        // Recovery after crash n, itself killed at its m-th write; then a second restore attempt; then two restarts.
        const s = await start(da);
        da.crashAtWrite = da.writes + m;
        await s.rec.checkIdentityStartup(5000);
        const recoveryDied = da.dead;
        const q = await start(da);
        const second = await codeOf(q.bk.restoreBackupText(text, PW, { replaceIdentity: true }));
        const stillPending = da.async.has(NOTE);
        cases += 1;
        for (let restart = 0; restart < 2; restart++) {
          const rr = await restartReport(da, ids);
          seen.add(`${phase}->${rr.w}`);
          // A second restore that ran (nothing was pending any more) legitimately makes B whole.
          const want = second === 'done' ? 'B' : expectW;
          if (!rr.ok || rr.pending || rr.w !== want) {
            failures.push(`crash@${n}(${phase}) recovery-crash@${m} second=${second} pendingBeforeSecond=${stillPending} restart${restart}: ${JSON.stringify(rr.st)} disk=${rr.w} want=${want}`);
            break;
          }
        }
        if (!recoveryDied) break; // the recovery finished before its m-th write: sweep done for this n
      }
    }
    if (failures.length) console.log(`C3 failures (${failures.length}):\n${failures.slice(0, 30).join('\n')}`);
    expect(cases).toBeGreaterThan(20);
    expect(seen.has('prepared->A')).toBe(true);
    expect(seen.has('committed->B')).toBe(true);
    expect(failures).toEqual([]);
  }, 3600000);

  it('C4 a pending note left by an older app build (no journal / an older journal / an unreadable journal): a new restore is refused and changes nothing; the start-up recovery decides', async () => {
    const { da, text, idA, idB } = await phonesAB();
    const ids = [{ name: 'A', id: idA }, { name: 'B', id: idB }];
    const pristine = clone(da);
    const dc = newDisk(); const pc = await establish(dc, 'gC'); const textC = await backupOf(pc);

    // (a) a note without a journal (the older build died between the note and the journal).
    restoreTo(da, pristine);
    da.async.set(NOTE, 'legacy-1');
    let q = await start(da);
    let before = snapshot(da);
    expect(await codeOf(q.bk.restoreBackupText(textC, PW, { replaceIdentity: true }))).toBe('err:recovery_pending');
    expect(snapshot(da)).toBe(before);
    expect(da.async.get(NOTE)).toBe('legacy-1');
    let rr = await restartReport(da, ids);
    expect([rr.ok, rr.w, rr.pending]).toEqual([true, 'A', false]);
    expect(await codeOf(rr.s.bk.restoreBackupText(text, PW, { replaceIdentity: true }))).toBe('done');
    rr = await restartReport(da, ids);
    expect([rr.ok, rr.w, rr.pending]).toEqual([true, 'B', false]);

    // (b) a note and a 'prepared' journal written by an older build (no compare-and-set fields) whose private-message
    // key slot already holds B's key (half applied): refused; the start-up rolls back to A whole.
    restoreTo(da, pristine);
    const oldJournal = { v: 1, id: 'legacy-2', phase: 'prepared', startedAtMs: 1, post: { groups: [], profilePatch: null }, slots: [{ kind: 'set', store: 'keystore', key: DM, before: idA.dm, after: idB.dm }] };
    da.async.set(NOTE, 'legacy-2');
    da.enc!.set(JOURNAL, JSON.stringify(oldJournal));
    da.secure.set(DM, idB.dm!);
    q = await start(da);
    before = snapshot(da);
    expect(await codeOf(q.bk.restoreBackupText(textC, PW, { replaceIdentity: true }))).toBe('err:recovery_pending');
    expect(await codeOf(q.bk.restoreBackupText(text, PW, { replaceIdentity: true }))).toBe('err:recovery_pending');
    expect(snapshot(da)).toBe(before);
    expect(q.dk.directKeys.publicKey()).toBeNull();
    rr = await restartReport(da, ids);
    expect([rr.ok, rr.w, rr.pending]).toEqual([true, 'A', false]);
    expect(da.secure.get(DM)).toBe(idA.dm);

    // (c) a note next to a journal this build cannot read: fail closed. Refused, nothing changed, no identity active; the
    // note and journal are never removed by a restore attempt.
    restoreTo(da, pristine);
    da.async.set(NOTE, 'legacy-3');
    da.enc!.set(JOURNAL, JSON.stringify({ v: 0, id: 'legacy-3' }));
    q = await start(da);
    before = snapshot(da);
    expect(await codeOf(q.bk.restoreBackupText(textC, PW, { replaceIdentity: true }))).toBe('err:recovery_pending');
    expect(snapshot(da)).toBe(before);
    const s = await start(da);
    expect((await s.rec.checkIdentityStartup(5000)).kind).not.toBe('ok');
    expect(s.id.profileIdentity.publicKeyHex()).toBeNull();
    expect(s.dk.directKeys.publicKey()).toBeNull();
    expect(da.async.get(NOTE)).toBe('legacy-3');
    expect(da.enc!.has(JOURNAL)).toBe(true);
  }, 300000);

  it('C5 three isolated phones: A crashes mid-restore of B; C\'s backup cannot be restored on A while pending; B and C never change; after recovery A takes C whole; each phone signs only with its own key', async () => {
    const { da, db, pb, text, idA, idB } = await phonesAB();
    const dc = newDisk(); const pc = await establish(dc, 'gC'); const textC = await backupOf(pc); const idC = diskIdentity(pc, dc);
    const ids = [{ name: 'A', id: idA }, { name: 'B', id: idB }, { name: 'C', id: idC }];
    const snapB = snapshot(db);
    const snapC = snapshot(dc);
    const pristine = clone(da);
    const phases = new Set<string>();
    for (let n = 1; n < 200; n++) {
      restoreTo(da, pristine);
      const p = await start(da);
      da.crashAtWrite = da.writes + n;
      const r = await codeOf(p.bk.restoreBackupText(text, PW, { replaceIdentity: true }));
      if (!da.dead && r === 'done') break;
      if (!da.enc!.has(JOURNAL)) continue;
      const phase = JSON.parse(da.enc!.get(JOURNAL)!).phase as string;
      if (phases.has(phase)) continue; // one prepared and one committed case
      phases.add(phase);
      const q = await start(da);
      expect(await codeOf(q.bk.restoreBackupText(textC, PW, { replaceIdentity: true }))).toBe('err:recovery_pending');
      let rr = await restartReport(da, ids);
      expect([rr.ok, rr.w]).toEqual([true, phase === 'committed' ? 'B' : 'A']);
      expect(await codeOf(rr.s.bk.restoreBackupText(textC, PW, { replaceIdentity: true }))).toBe('done');
      rr = await restartReport(da, ids);
      expect([rr.ok, rr.w, rr.pending]).toEqual([true, 'C', false]);
      const sig = rr.s.id.profileIdentity.signDetached('m')!;
      expect(sig).not.toBeNull();
      expect(rr.s.id.profileIdentity.verifyDetached('m', sig, idC.pk!)).toBe(true);
      expect(rr.s.id.profileIdentity.verifyDetached('m', sig, idA.pk!)).toBe(false);
      expect(rr.s.id.profileIdentity.verifyDetached('m', sig, idB.pk!)).toBe(false);
      expect(snapshot(db)).toBe(snapB);
      expect(snapshot(dc)).toBe(snapC);
    }
    expect([...phases].sort()).toEqual(['committed', 'prepared']);
    for (const [d, want] of [[db, idB], [dc, idC]] as const) {
      const s = await start(d);
      expect(await s.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
      const sig = s.id.profileIdentity.signDetached('m')!;
      expect(sig).not.toBeNull();
      for (const other of [idA, idB, idC]) expect(s.id.profileIdentity.verifyDetached('m', sig, other.pk!)).toBe(other.pk === want.pk);
    }
    void pb;
  }, 900000);

  it('C6 (Hajj r1 Q4, consistent group fixture) an interrupted committed restore with the encrypted store locked: nothing active; after unlocking B whole and gB applied', async () => {
    const { da, text, idB } = await phonesAB();
    const pristine = clone(da);
    let got = false;
    for (let n = 1; n < 200 && !got; n++) {
      restoreTo(da, pristine);
      const p = await start(da);
      da.crashAtWrite = da.writes + n;
      await p.bk.restoreBackupText(text, PW, { replaceIdentity: true }).catch(() => undefined);
      got = !!da.enc!.get(JOURNAL) && JSON.parse(da.enc!.get(JOURNAL)!).phase === 'committed';
    }
    expect(got).toBe(true);
    const enc = da.enc!;
    da.enc = null;
    const q = await start(da);
    expect((await q.rec.checkIdentityStartup(3000)).kind).toBe('unavailable');
    expect(q.id.profileIdentity.publicKeyHex()).toBeNull();
    expect(q.dk.directKeys.publicKey()).toBeNull();
    // A second restore while locked and pending: refused, and the pending restore is kept.
    expect((await codeOf(q.bk.restoreBackupText(text, PW, { replaceIdentity: true }))).startsWith('err:')).toBe(true);
    expect(da.async.has(NOTE)).toBe(true);
    da.enc = enc;
    expect(enc.has(JOURNAL)).toBe(true);
    const u = await start(da);
    expect(await u.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const id = diskIdentity(u, da);
    expect(whole(id, idB)).toBe(true);
    expect(id.groups).toEqual(['gA', 'gB']);
  }, 600000);
});
