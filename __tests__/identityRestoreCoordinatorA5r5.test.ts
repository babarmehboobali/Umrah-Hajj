/**
 * A5 fix r5 (owner authorization 2026-12-08, A5 restore-journal security correction, section 6 items 1-18): the
 * transactional restore coordinator, the post-recovery cross-identity consistency check, the final key-replacement
 * decision (an older backup of the same identity never replaces a newer active private-message key or roster/group-admin
 * signer) and the honest restore messages. Production modules on simulated phones (helpers/a5RestoreHarness: one module
 * registry and one disk per phone; only the platform is simulated). The same file runs unchanged in Hajj and RoamMesh.
 *
 * Each test names the section 6 item it covers. Tests that pass at the r5 baseline (Hajj 394b3f8, RoamMesh 94ca0aa) are
 * proven by the mutation runs kept with the evidence (stage-A5/fix-r5/<app>/mutations).
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
import {
  APP_STORE, DM, DM_MARKER, GROUP_SLOT, JOURNAL, MARKER, MESH_STORE, NOTE, PW, RECORD, SEED, SIGNER, allValues, backupOf,
  diskIdentity, dmPubOf, establish, newDisk, settle, snapshot, start, type Disk, type Phone,
} from './helpers/a5RestoreHarness';

const GEN = 'smartpath_identity_restore_generation_v1';
const HIST_PREFIX = 'smartpath_identity_historical_keys_v1_';
const SIGNER_MARKER = 'smartpath_roster_signer_marker_v1';
const history = (d: Disk) => [...(d.enc ?? new Map())].filter(([k]) => k.startsWith(HIST_PREFIX)).map(([, v]) => JSON.parse(v));

type Snap = { secure: Map<string, string>; async: Map<string, string>; enc: Map<string, string> };
const clone = (d: Disk): Snap => ({ secure: new Map(d.secure), async: new Map(d.async), enc: new Map(d.enc!) });
const restoreTo = (d: Disk, s: Snap) => { d.secure = new Map(s.secure); d.async = new Map(s.async); d.enc = new Map(s.enc); };
const codeOf = (p: Promise<unknown>) => p.then(() => 'done', (e: any) => `err:${e?.code ?? e?.message}`);
const whole = (id: any, want: any) => !!want && id.pk === want.pk && id.markerOk && id.recordOk && id.profileKey === want.pk && id.dm === want.dm && id.dmMarkerOk;
const pending = (d: Disk) => d.async.has(NOTE) || !!d.enc?.has(JOURNAL);
const phaseOf = (d: Disk) => (d.enc?.has(JOURNAL) ? (() => { try { return JSON.parse(d.enc!.get(JOURNAL)!).phase ?? 'bad'; } catch { return 'bad'; } })() : null);

function newSigner(): string {
  const { ed25519 } = require('@noble/curves/ed25519');
  const priv = require('crypto').randomBytes(32);
  return JSON.stringify({ publicKeyHex: Buffer.from(ed25519.getPublicKey(priv)).toString('hex'), privateKeyHex: priv.toString('hex') });
}
const signerPub = (s: string) => JSON.parse(s).publicKeyHex as string;

async function phonesAB() {
  const db = newDisk(); const pb = await establish(db, 'gB'); await pb.roster.ensureRosterIdentity();
  const text = await backupOf(pb);
  const idB = diskIdentity(pb, db);
  const da = newDisk(); const pa = await establish(da, 'gA'); await pa.roster.ensureRosterIdentity();
  const idA = diskIdentity(pa, da);
  return { db, pb, text, idB, da, pa, idA };
}

/** Restart: start-up check, then what is on disk and what is ACTIVE (profile key, private-message key, roster signer). */
async function restart(d: Disk, ids: { name: string; id: any }[]) {
  const s = await start(d);
  const st = await s.rec.checkIdentityStartup(5000);
  const id = diskIdentity(s, d);
  const w = ids.find((x) => x.id.pk === id.pk)?.name ?? `mixed:${id.pk}`;
  const want = ids.find((x) => x.name === w)?.id;
  const pk = s.id.profileIdentity.publicKeyHex();
  const dm = s.dk.directKeys.publicKey();
  const activeOk = st.kind === 'ok' && pk === want?.pk && dm === (want?.dm ? dmPubOf(want.dm) : null);
  return { s, st, id, w, ok: st.kind === 'ok' && whole(id, want) && activeOk, pending: pending(d) };
}

/** Nothing of any identity is usable: no profile key, no private-message key, no roster signer. */
async function nothingActive(s: Phone) {
  expect(s.id.profileIdentity.publicKeyHex()).toBeNull();
  expect(s.id.profileIdentity.signDetached('m')).toBeNull();
  expect(s.dk.directKeys.publicKey()).toBeNull();
  expect(await s.roster.ensureRosterIdentity().then(() => 'signer', () => null)).toBeNull();
}

/** Crashes a confirmed restore of `text` on `d` at write n (counted from the start of the restore). */
async function crashRestore(d: Disk, pristine: Snap, text: string, n: number) {
  restoreTo(d, pristine);
  const p = await start(d);
  d.crashAtWrite = d.writes + n;
  const r = await codeOf(p.bk.restoreBackupText(text, PW, { replaceIdentity: true }));
  return { p, r, crashed: d.dead, phase: phaseOf(d) };
}

/** The first crash point whose journal is in `phase`. */
async function crashAt(d: Disk, pristine: Snap, text: string, phase: 'prepared' | 'committed') {
  for (let n = 1; n < 200; n++) {
    const c = await crashRestore(d, pristine, text, n);
    if (c.crashed && c.phase === phase) return n;
  }
  throw new Error(`no crash point with a ${phase} journal`);
}

/** Phone A with an older backup (DM key K1), then K1 lost and a newer key K2 confirmed on the A4 recovery screen. */
async function phoneWithNewerDmKey() {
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

/** Phone A with an older backup (roster signer S1); afterwards a newer signer S2 is established (slot and marker). */
async function phoneWithNewerSigner() {
  const da = newDisk();
  const pa = await establish(da, 'gA');
  await pa.roster.ensureRosterIdentity();
  const oldText = await backupOf(pa);
  const s1 = da.secure.get(SIGNER)!;
  const s2 = newSigner();
  da.secure.set(SIGNER, s2);
  da.async.set(SIGNER_MARKER, pa.roster.rosterSignerMarkerFor(signerPub(s2)));
  const q = await start(da);
  expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
  expect((await q.roster.ensureRosterIdentity()).publicKeyHex).toBe(signerPub(s2));
  return { da, q, oldText, s1, s2 };
}

describe('A5 fix r5: transactional restore coordinator (section 2)', () => {
  it('6.1 crash with a pending restore journal at every write: after restarts A or B whole (prepared -> A, committed -> B); the committed restore generation is durable and agrees', async () => {
    const { da, text, idA, idB } = await phonesAB();
    const ids = [{ name: 'A', id: idA }, { name: 'B', id: idB }];
    const pristine = clone(da);
    const bad: string[] = [];
    const seen = new Set<string>();
    for (let n = 1; n < 200; n++) {
      const c = await crashRestore(da, pristine, text, n);
      if (!c.crashed && c.r === 'done') break;
      const jid = da.enc!.has(JOURNAL) ? JSON.parse(da.enc!.get(JOURNAL)!).id : null;
      for (let k = 0; k < 2; k++) {
        const rr = await restart(da, ids);
        seen.add(`${c.phase}->${rr.w}`);
        const want = c.phase === 'prepared' ? 'A' : c.phase === 'committed' ? 'B' : rr.w;
        const gen = da.enc!.get(GEN) ?? null;
        if (!rr.ok || rr.pending || rr.w !== want) bad.push(`crash@${n} phase=${c.phase} restart${k}: ${JSON.stringify(rr.st)} disk=${rr.w} pending=${rr.pending}`);
        // The committed restore generation: B on disk <=> generation 1 of exactly this restore; A <=> none.
        if (rr.w === 'B' && (gen === null || JSON.parse(gen).n !== 1 || (jid !== null && JSON.parse(gen).id !== jid))) bad.push(`crash@${n}: B without its committed generation (${gen})`);
        if (rr.w === 'A' && gen !== null) bad.push(`crash@${n}: A with a restore generation left (${gen})`);
      }
    }
    if (bad.length) console.log(`6.1 failures (${bad.length}):\n${bad.slice(0, 20).join('\n')}`);
    expect(seen.has('prepared->A')).toBe(true);
    expect(seen.has('committed->B')).toBe(true);
    expect(bad).toEqual([]);
  }, 900000);

  it('6.2 storage locked during start-up recovery: nothing active, the pending journal and note are kept byte-identical; a restore attempt while locked changes nothing', async () => {
    const { da, text, idA, idB } = await phonesAB();
    const dc = newDisk(); const textC = await backupOf(await establish(dc, 'gC'));
    const pristine = clone(da);
    for (const phase of ['prepared', 'committed'] as const) {
      const n = await crashAt(da, pristine, text, phase);
      await crashRestore(da, pristine, text, n);
      const crashed = snapshot(da);
      const enc = da.enc; da.enc = null;
      const q = await start(da);
      expect((await q.rec.checkIdentityStartup(3000)).kind).toBe('unavailable');
      await nothingActive(q);
      expect(await codeOf(q.bk.restoreBackupText(textC, PW, { replaceIdentity: true }))).toMatch(/^err:(unavailable|recovery_pending)$/);
      da.enc = enc;
      expect(snapshot(da)).toBe(crashed);
      const rr = await restart(da, [{ name: 'A', id: idA }, { name: 'B', id: idB }]);
      expect([rr.ok, rr.w, rr.pending]).toEqual([true, phase === 'prepared' ? 'A' : 'B', false]);
    }
  }, 600000);

  it('6.3 a second restore attempted before the first recovery completes (crash; locked start, "Later"; unlocked; restore from Settings): refused, nothing changed; then A or B whole', async () => {
    const { da, text, idA, idB } = await phonesAB();
    const dc = newDisk(); const pc = await establish(dc, 'gC'); const textC = await backupOf(pc); const idC = diskIdentity(pc, dc);
    const ids = [{ name: 'A', id: idA }, { name: 'B', id: idB }, { name: 'C', id: idC }];
    const pristine = clone(da);
    const bad: string[] = [];
    let cases = 0;
    for (let n = 1; n < 200; n++) {
      const c = await crashRestore(da, pristine, text, n);
      if (!c.crashed && c.r === 'done') break;
      if (!pending(da)) continue;
      cases += 1;
      const q = await start(da);
      const enc = da.enc; da.enc = null;
      await q.rec.checkIdentityStartup(3000);
      da.enc = enc;
      const before = snapshot(da);
      for (const t of [textC, text]) {
        const second = await codeOf(q.bk.restoreBackupText(t, PW, { replaceIdentity: true }));
        if (second !== 'err:recovery_pending') bad.push(`crash@${n} phase=${c.phase}: second restore = ${second}`);
      }
      if (snapshot(da) !== before) bad.push(`crash@${n} phase=${c.phase}: the refused restore changed the disk`);
      if (q.id.profileIdentity.publicKeyHex() !== null || q.dk.directKeys.publicKey() !== null) bad.push(`crash@${n}: a key is active while a restore is pending`);
      const rr = await restart(da, ids);
      const want = c.phase === 'committed' ? 'B' : 'A';
      if (!rr.ok || rr.pending || (c.phase !== null && rr.w !== want)) bad.push(`crash@${n} phase=${c.phase}: after restart ${JSON.stringify(rr.st)} disk=${rr.w} pending=${rr.pending}`);
    }
    if (bad.length) console.log(`6.3 failures (${bad.length}):\n${bad.slice(0, 20).join('\n')}`);
    expect(cases).toBeGreaterThan(10);
    expect(bad).toEqual([]);
  }, 900000);

  it('6.4 the pending journal is preserved across repeated restarts while it cannot be recovered (locked), then recovered once', async () => {
    const { da, text, idA, idB } = await phonesAB();
    const pristine = clone(da);
    const n = await crashAt(da, pristine, text, 'committed');
    await crashRestore(da, pristine, text, n);
    const crashed = snapshot(da);
    const enc = da.enc!;
    for (let k = 0; k < 5; k++) {
      da.enc = null;
      const q = await start(da);
      expect((await q.rec.checkIdentityStartup(2000)).kind).toBe('unavailable');
      await nothingActive(q);
      da.enc = enc;
      expect(snapshot(da)).toBe(crashed);
    }
    const rr = await restart(da, [{ name: 'A', id: idA }, { name: 'B', id: idB }]);
    expect([rr.ok, rr.w, rr.pending]).toEqual([true, 'B', false]);
    const again = snapshot(da);
    const rr2 = await restart(da, [{ name: 'A', id: idA }, { name: 'B', id: idB }]);
    expect([rr2.ok, rr2.w]).toEqual([true, 'B']);
    expect(snapshot(da)).toBe(again);
  }, 600000);

  it('6.5 crash during journal creation (the note, the journal, the journal note): nothing of B was written; the start-up clears it and A is whole', async () => {
    const { da, text, idA, idB } = await phonesAB();
    const pristine = clone(da);
    const idSlots = (d: Disk) => JSON.stringify([SEED, DM, SIGNER].map((k) => d.secure.get(k) ?? null).concat([MARKER, DM_MARKER, SIGNER_MARKER].map((k) => d.async.get(k) ?? null), [d.enc!.get(RECORD) ?? null]));
    const base = idSlots(da);
    let cases = 0;
    for (let n = 1; n < 200; n++) {
      const c = await crashRestore(da, pristine, text, n);
      if (!c.crashed) break;
      if (idSlots(da) !== base) break; // the first identity slot was written: journal creation is over
      cases += 1;
      const rr = await restart(da, [{ name: 'A', id: idA }, { name: 'B', id: idB }]);
      expect([rr.ok, rr.w, rr.pending]).toEqual([true, 'A', false]);
      expect(da.enc!.has(GEN)).toBe(false);
    }
    expect(cases).toBeGreaterThan(2);
    // A journal write that does not land: refused, nothing changed, nothing pending.
    restoreTo(da, pristine);
    const p = await start(da);
    expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const before = snapshot(da);
    da.failEncWritesOf = JOURNAL;
    expect(await codeOf(p.bk.restoreBackupText(text, PW, { replaceIdentity: true }))).toBe('err:unavailable');
    da.failEncWritesOf = undefined;
    expect(snapshot(da)).toBe(before);
    const rr = await restart(da, [{ name: 'A', id: idA }]);
    expect([rr.ok, rr.w, rr.pending]).toEqual([true, 'A', false]);
  }, 600000);

  it('6.6 crash during each identity-affecting restore step (every slot write), then a second restore attempt and restarts: never mixed, every identity slot was crashed on', async () => {
    const { da, text, idA, idB } = await phonesAB();
    const ids = [{ name: 'A', id: idA }, { name: 'B', id: idB }];
    const pristine = clone(da);
    const crashedOn = new Set<string>();
    const bad: string[] = [];
    for (let n = 1; n < 200; n++) {
      restoreTo(da, pristine);
      const p = await start(da);
      const target = da.writes + n;
      let what = '';
      da.beforeWrite = (w) => { if (da.writes + 1 === target) what = w; };
      da.crashAtWrite = target;
      const r = await codeOf(p.bk.restoreBackupText(text, PW, { replaceIdentity: true }));
      if (!da.dead && r === 'done') break;
      const phase = phaseOf(da);
      for (const k of [SEED, DM, SIGNER, MARKER, DM_MARKER, SIGNER_MARKER, RECORD, GROUP_SLOT('gB')]) if (what.endsWith(` ${k}`)) crashedOn.add(k);
      const q = await start(da);
      const second = await codeOf(q.bk.restoreBackupText(text, PW, { replaceIdentity: true }));
      if (pending(da) && second !== 'err:recovery_pending') bad.push(`crash@${n} (${what}): second restore while pending = ${second}`);
      const rr = await restart(da, ids);
      const want = second === 'done' ? 'B' : phase === 'committed' ? 'B' : phase === 'prepared' ? 'A' : rr.w;
      if (!rr.ok || rr.pending || rr.w !== want) bad.push(`crash@${n} (${what}) phase=${phase} second=${second}: ${JSON.stringify(rr.st)} disk=${rr.w} want=${want}`);
    }
    if (bad.length) console.log(`6.6 failures (${bad.length}):\n${bad.slice(0, 20).join('\n')}`);
    expect([...crashedOn].sort()).toEqual([SEED, DM, SIGNER, MARKER, DM_MARKER, SIGNER_MARKER, RECORD, GROUP_SLOT('gB')].sort());
    expect(bad).toEqual([]);
  }, 1200000);

  it('6.7 commit verification: the encrypted store locks at the commit point -> rolled back, A whole; a stale writer changes a written slot before the commit -> never committed mixed', async () => {
    const { da, text, idA, idB } = await phonesAB();
    const ids = [{ name: 'A', id: idA }, { name: 'B', id: idB }];
    const pristine = clone(da);
    // (a) Locked right before the commit point (the committed journal write).
    let p = await start(da);
    const enc = da.enc;
    let armed = true;
    da.beforeWrite = (w) => {
      if (armed && w === `enc ${JOURNAL}` && JSON.stringify([...da.secure]).includes(idB.dm!)) { armed = false; da.enc = null; }
    };
    const r = await p.bk.restoreBackupText(text, PW, { replaceIdentity: true }).then(() => 'done', (e: any) => e?.code);
    da.beforeWrite = undefined;
    da.enc = enc;
    expect(['rolled_back', 'incomplete']).toContain(r);
    let rr = await restart(da, ids);
    expect([rr.ok, rr.w, rr.pending]).toEqual([true, 'A', false]);
    // (b) A stale asynchronous writer puts A's private-message marker back after the restore wrote B's, before the commit.
    restoreTo(da, pristine);
    p = await start(da);
    let tampered = false;
    da.beforeWrite = (w) => {
      if (!tampered && w === `enc ${JOURNAL}` && da.async.get(DM_MARKER) !== undefined && da.async.get(DM_MARKER) !== pristine.async.get(DM_MARKER)) {
        tampered = true;
        da.async.set(DM_MARKER, pristine.async.get(DM_MARKER)!);
      }
    };
    const r2 = await p.bk.restoreBackupText(text, PW, { replaceIdentity: true }).then(() => 'done', (e: any) => e?.code);
    da.beforeWrite = undefined;
    expect(tampered).toBe(true);
    expect(r2).not.toBe('done');
    rr = await restart(da, ids);
    expect(rr.ok).toBe(true);
    expect(rr.pending).toBe(false);
    expect(rr.w).toBe('A');
    // (c) Crash at every write from the commit point on (committed journal, store parts, journal removal): B whole.
    const n = await crashAt(da, pristine, text, 'committed');
    for (let m = n - 1; m < n + 40; m++) {
      const c = await crashRestore(da, pristine, text, m);
      if (!c.crashed) break;
      const x = await restart(da, ids);
      expect([x.ok, x.pending]).toEqual([true, false]);
      if (c.phase === 'committed') expect(x.w).toBe('B');
    }
  }, 900000);

  it('6.8 crash during a live rollback (a slot write fails, then the rollback is killed at each of its writes): restart -> A whole, nothing of B', async () => {
    const { da, text, idA, idB } = await phonesAB();
    const ids = [{ name: 'A', id: idA }, { name: 'B', id: idB }];
    const pristine = clone(da);
    let cases = 0;
    for (let m = 1; m < 80; m++) {
      restoreTo(da, pristine);
      const p = await start(da);
      da.failSecureWriteOf = SIGNER;
      let failedAt = -1;
      da.beforeWrite = (w) => {
        if (failedAt < 0 && w === `secure.set ${SIGNER}`) { failedAt = da.writes + 1; da.crashAtWrite = failedAt + m; }
      };
      const r = await codeOf(p.bk.restoreBackupText(text, PW, { replaceIdentity: true }));
      da.failSecureWriteOf = undefined;
      da.beforeWrite = undefined;
      if (!da.dead) { expect(r).toBe('err:rolled_back'); break; }
      cases += 1;
      const rr = await restart(da, ids);
      expect([rr.ok, rr.w, rr.pending]).toEqual([true, 'A', false]);
      expect(da.secure.get(SIGNER)).toBe(pristine.secure.get(SIGNER));
      expect(da.enc!.has(GEN)).toBe(false);
    }
    expect(cases).toBeGreaterThan(3);
  }, 900000);

  it('6.9 journal corruption, missing data and write failures are never taken as success: protected recovery state, evidence kept, no identity active', async () => {
    const { da, text, idA, idB } = await phonesAB();
    const dc = newDisk(); const textC = await backupOf(await establish(dc, 'gC'));
    const pristine = clone(da);
    const ids = [{ name: 'A', id: idA }, { name: 'B', id: idB }];
    const n = await crashAt(da, pristine, text, 'prepared');
    await crashRestore(da, pristine, text, n);
    const crashedPrepared = clone(da);
    const journal = JSON.parse(da.enc!.get(JOURNAL)!);
    const protectedState = async (label: string) => {
      const before = snapshot(da);
      for (let k = 0; k < 2; k++) {
        const s = await start(da);
        expect([label, (await s.rec.checkIdentityStartup(3000)).kind]).toEqual([label, 'unavailable']);
        await nothingActive(s);
        expect([label, await codeOf(s.bk.restoreBackupText(textC, PW, { replaceIdentity: true }))]).toEqual([label, 'err:recovery_pending']);
        expect([label, snapshot(da)]).toEqual([label, before]);
      }
    };
    // (a) The note says the journal was written, but the journal is missing.
    restoreTo(da, crashedPrepared);
    da.enc!.delete(JOURNAL);
    da.async.set(NOTE, `${journal.id}#journal`);
    await protectedState('journal missing');
    // (b) The note and the journal belong to different restores.
    restoreTo(da, crashedPrepared);
    da.async.set(NOTE, 'another-restore-id');
    await protectedState('note/journal disagree');
    // (c) The journal is not readable (corrupt).
    restoreTo(da, crashedPrepared);
    da.enc!.set(JOURNAL, '{"v":1,"phase":"prepared","slots":[');
    await protectedState('journal corrupt');
    // (d) A journal without its note (orphaned by the r4 defect): never ignored, never applied automatically.
    restoreTo(da, crashedPrepared);
    da.async.delete(NOTE);
    await protectedState('orphaned journal');
    // (e) A journal whose slots are malformed.
    restoreTo(da, crashedPrepared);
    da.enc!.set(JOURNAL, JSON.stringify({ ...journal, slots: [{ kind: 'set', key: 7 }] }));
    await protectedState('slots malformed');
    // (f) Restored evidence: the intact journal again -> recovered (rolled back) to A whole.
    restoreTo(da, crashedPrepared);
    const rr = await restart(da, ids);
    expect([rr.ok, rr.w, rr.pending]).toEqual([true, 'A', false]);
    // (g) Write failures of the journal and of the note: refused, nothing changed.
    for (const fail of ['journal', 'note'] as const) {
      restoreTo(da, pristine);
      const p = await start(da);
      expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
      const before = snapshot(da);
      if (fail === 'journal') da.failEncWritesOf = JOURNAL;
      else da.beforeWrite = (w) => { if (w === `async.set ${NOTE}`) throw new Error('disk full'); };
      expect(await codeOf(p.bk.restoreBackupText(text, PW, { replaceIdentity: true }))).toBe('err:unavailable');
      da.failEncWritesOf = undefined; da.beforeWrite = undefined;
      expect(snapshot(da)).toBe(before);
    }
  }, 600000);

  it('6.10 two concurrent restore requests: one runs, the other is refused without any change; the result is whole', async () => {
    const { da, text, idA, idB } = await phonesAB();
    const dc = newDisk(); const pc = await establish(dc, 'gC'); const textC = await backupOf(pc); const idC = diskIdentity(pc, dc);
    const p = await start(da);
    expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const [r1, r2] = await Promise.all([
      codeOf(p.bk.restoreBackupText(text, PW, { replaceIdentity: true })),
      codeOf(p.bk.restoreBackupText(textC, PW, { replaceIdentity: true })),
    ]);
    expect([r1, r2].sort()).toEqual(['done', 'err:unavailable']);
    const rr = await restart(da, [{ name: 'A', id: idA }, { name: 'B', id: idB }, { name: 'C', id: idC }]);
    expect([rr.ok, rr.w, rr.pending]).toEqual([true, r1 === 'done' ? 'B' : 'C', false]);
  }, 300000);

  it('6.11 identity loads concurrent with the journal recovery: no key is active while it runs, a restore started meanwhile is refused, the result is B whole', async () => {
    const { da, text, idA, idB } = await phonesAB();
    const dc = newDisk(); const textC = await backupOf(await establish(dc, 'gC'));
    const pristine = clone(da);
    const n = await crashAt(da, pristine, text, 'committed');
    await crashRestore(da, pristine, text, n);
    const q = await start(da);
    const seenActive: string[] = [];
    da.beforeWrite = () => {
      const pk = q.id.profileIdentity.publicKeyHex();
      const dm = q.dk.directKeys.publicKey();
      if (pk !== null || dm !== null) seenActive.push(`${pk === idA.pk ? 'A' : pk === idB.pk ? 'B' : pk}/${dm}`);
    };
    const results = await Promise.all([
      codeOf(q.id.profileIdentity.ensure()),
      codeOf(q.dk.directKeys.ensure()),
      codeOf(q.roster.ensureRosterIdentity()),
      codeOf(q.bk.restoreBackupText(textC, PW, { replaceIdentity: true })),
      codeOf(q.id.profileIdentity.ensure()),
    ]);
    da.beforeWrite = undefined;
    expect(results[3]).toMatch(/^err:(recovery_pending|unavailable)$/);
    expect(seenActive).toEqual([]);
    await settle(50);
    const rr = await restart(da, [{ name: 'A', id: idA }, { name: 'B', id: idB }]);
    expect([rr.ok, rr.w, rr.pending]).toEqual([true, 'B', false]);
    expect(snapshot(dc)).toBeDefined();
  }, 600000);
});

describe('A5 fix r5: final key-replacement decision (section 4)', () => {
  it('6.12 an older backup of the same identity never replaces the newer active private-message key: K2 stays active, K1 kept encrypted and inactive; also under a crash at every write', async () => {
    const { da, q, oldText, k1, k2 } = await phoneWithNewerDmKey();
    const pristine = clone(da);
    const res = await q.bk.restoreBackupText(oldText, PW);
    expect(res.mode).toBe('same');
    expect(res.outcome).toBe('historical_imported');
    expect(res.keysKeptInactive).toEqual(['dm']);
    expect(da.secure.get(DM)).toBe(k2);
    expect(da.async.get(DM_MARKER)).toBe(q.dk.dmKeyMarkerFor(dmPubOf(k2)));
    expect(history(da).map((h) => h.dmPrivB64)).toEqual([k1]);
    expect([...da.async.values()].some((v) => v.includes(k1))).toBe(false); // never in plaintext storage
    for (let k = 0; k < 2; k++) {
      const s = await start(da);
      expect(await s.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
      expect(s.dk.directKeys.publicKey()).toBe(dmPubOf(k2));
    }
    for (let n = 1; n < 200; n++) {
      restoreTo(da, pristine);
      const p = await start(da);
      da.crashAtWrite = da.writes + n;
      const r = await codeOf(p.bk.restoreBackupText(oldText, PW));
      const crashed = da.dead;
      const s = await start(da);
      expect(await s.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
      expect(s.dk.directKeys.publicKey()).toBe(dmPubOf(k2));
      expect(da.secure.get(DM)).toBe(k2);
      if (r === 'done' && !crashed) break;
    }
  }, 900000);

  it('6.13 an older backup of the same identity never replaces the newer roster (group-admin) signer, and never activates an old signer over a lost newer one', async () => {
    const { da, q, oldText, s1, s2 } = await phoneWithNewerSigner();
    const pristine = clone(da);
    const res = await q.bk.restoreBackupText(oldText, PW);
    expect(res.mode).toBe('same');
    expect(res.outcome).toBe('historical_imported');
    expect(res.keysKeptInactive).toEqual(['signer']);
    expect(da.secure.get(SIGNER)).toBe(s2);
    expect(history(da).map((h) => h.signer)).toEqual([s1]);
    let s = await start(da);
    expect(await s.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect((await s.roster.ensureRosterIdentity()).publicKeyHex).toBe(signerPub(s2));
    // The newer signer is lost (slot empty, its marker kept): the old one from the backup is not activated.
    restoreTo(da, pristine);
    da.secure.delete(SIGNER);
    s = await start(da);
    expect(await s.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const r2 = await s.bk.restoreBackupText(oldText, PW);
    expect(r2.keysKeptInactive).toEqual(['signer']);
    expect(da.secure.has(SIGNER)).toBe(false);
    expect(da.async.get(SIGNER_MARKER)).toBe(s.roster.rosterSignerMarkerFor(signerPub(s2)));
    s = await start(da);
    expect(await s.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect(await s.roster.ensureRosterIdentity().then((x: any) => x.publicKeyHex, () => null)).toBeNull();
  }, 600000);

  it('6.14 revoked group access and newer group keys in an older backup: a left group is not resurrected, a rotated key is not rolled back (kept aside, inactive)', async () => {
    const da = newDisk();
    const pa = await establish(da, 'gA');
    pa.mesh.getState().upsertGroup({ ...pa.mesh.getState().groups[0], groupId: 'gX', groupName: 'X', groupKeyBase64: 'key-gX' }, false);
    await pa.vault.secureKeyVault.saveGroupKey('key-gX', 'gX');
    for (let i = 0; i < 100 && !(da.enc?.get(MESH_STORE) ?? '').includes('gX'); i++) await settle(10);
    const oldText = await backupOf(pa);
    // After the backup: gA's key rotated (a member was removed), gX left (access revoked on this phone).
    const rotated = Buffer.alloc(32, 0x55).toString('base64');
    await pa.vault.secureKeyVault.saveGroupKey(rotated, 'gA');
    pa.mesh.getState().updateGroupMeta('gA', { groupKeyBase64: rotated });
    await pa.vault.secureKeyVault.clearGroupKey('gX');
    pa.mesh.getState().removeGroupLocal('gX');
    for (let i = 0; i < 200; i++) {
      const m = JSON.parse(da.enc!.get(MESH_STORE)!).state;
      if (!m.groups.some((g: any) => g.groupId === 'gX') && m.groups.find((g: any) => g.groupId === 'gA')?.groupKeyBase64 === rotated) break;
      await settle(10);
    }
    const q = await start(da);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const res = await q.bk.restoreBackupText(oldText, PW);
    expect(res.outcome).toBe('historical_imported');
    expect(res.quarantinedGroups).toBe(2);
    for (let k = 0; k < 2; k++) {
      const s = await start(da);
      expect(await s.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
      expect(da.secure.get(GROUP_SLOT('gA'))).toBe(rotated);
      expect(da.secure.has(GROUP_SLOT('gX'))).toBe(false);
      const groups = s.mesh.getState().groups.map((g: any) => g.groupId);
      expect(groups).toEqual(['gA']);
      expect(s.mesh.getState().groups[0].groupKeyBase64).toBe(rotated);
      expect(s.mesh.getState().leftGroups.gX).toBeDefined();
    }
  }, 300000);
});

describe('A5 fix r5: phones, messages, repeated recovery (sections 3, 5)', () => {
  it('6.15 four independent phones: an older same-identity restore on A, an interrupted restore with a refused second attempt on B; C and D never change; each phone signs only with its own key', async () => {
    const { da, q, oldText, k2 } = await phoneWithNewerDmKey();
    const db = newDisk(); const pb = await establish(db, 'gB'); const idB = diskIdentity(pb, db);
    const dc = newDisk(); const pc = await establish(dc, 'gC'); const textC = await backupOf(pc); const idC = diskIdentity(pc, dc);
    const dd = newDisk(); const pd = await establish(dd, 'gD'); const textD = await backupOf(pd); const idD = diskIdentity(pd, dd);
    const snapC = snapshot(dc); const snapD = snapshot(dd);
    const idA = diskIdentity(q, da);
    await q.bk.restoreBackupText(oldText, PW);
    expect(da.secure.get(DM)).toBe(k2);
    const pristineB = clone(db);
    const n = await crashAt(db, pristineB, textC, 'prepared');
    await crashRestore(db, pristineB, textC, n);
    const qb = await start(db);
    expect(await codeOf(qb.bk.restoreBackupText(textD, PW, { replaceIdentity: true }))).toBe('err:recovery_pending');
    const rb = await restart(db, [{ name: 'B', id: idB }, { name: 'C', id: idC }]);
    expect([rb.ok, rb.w]).toEqual([true, 'B']);
    expect(snapshot(dc)).toBe(snapC);
    expect(snapshot(dd)).toBe(snapD);
    const all = [idA, idB, idC, idD];
    for (const [d, want] of [[da, idA], [db, idB], [dc, idC], [dd, idD]] as const) {
      const s = await start(d);
      expect(await s.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
      const sig = s.id.profileIdentity.signDetached('m')!;
      for (const other of all) expect(s.id.profileIdentity.verifyDetached('m', sig, other.pk!)).toBe(other.pk === want.pk);
    }
  }, 900000);

  it('6.16 restore messages describe the committed change for all six outcomes (all shipped locales: English fallback); never "nothing was replaced" after a replacement', async () => {
    const strings = require('@/i18n/backupRestoreStrings');
    const s = strings.backupRestoreStrings('en');
    for (const lang of ['ar', 'ur', 'fa', 'tr', 'id', 'fr', 'de']) expect(strings.backupRestoreStrings(lang)).toBe(s);
    const all = JSON.stringify(s);
    expect(all).not.toMatch(/Nothing on this phone was replaced/);
    // Real restores, each outcome.
    const { da, q, oldText } = await phoneWithNewerDmKey();
    const sameText = await backupOf(q);
    const same = await q.bk.restoreBackupText(sameText, PW);
    expect(same.outcome).toBe('restored_unchanged');
    const mSame = strings.restoreResultMessage(s, same);
    expect(mSame).toBe(s.restoredUnchanged);
    const older = await q.bk.restoreBackupText(oldText, PW);
    const mOlder = strings.restoreResultMessage(s, older);
    expect(older.outcome).toBe('historical_imported');
    expect(mOlder).toContain(s.keysKeptInactive);
    expect(mOlder).not.toMatch(/replaced/i);
    const db = newDisk(); const textB = await backupOf(await establish(db, 'gB'));
    const refused = await q.bk.restoreBackupText(textB, PW).then(() => null, (e: any) => e);
    expect(refused?.code).toBe('different_identity');
    const replaced = await q.bk.restoreBackupText(textB, PW, { replaceIdentity: true });
    expect(replaced.outcome).toBe('identity_changed');
    expect(replaced.replacedKeysKept).toBe(true);
    const mReplaced = strings.restoreResultMessage(s, replaced);
    expect(mReplaced).toContain(s.identityChanged);
    expect(mReplaced).toContain(s.previousKeysKept);
    expect(mReplaced).not.toMatch(/nothing (on this phone )?was (replaced|changed)/i);
    const fresh = newDisk(); const pf = await start(fresh);
    pf.app.setState({ onboardingComplete: false } as never);
    const onFresh = await pf.bk.restoreBackupText(textB, PW).catch((e: any) => e);
    if (onFresh?.outcome) expect(strings.restoreResultMessage(s, onFresh)).not.toContain(s.previousKeysKept);
    // Errors: refused (incompatible keys), pending recovery, failed and preserved.
    expect(strings.restoreErrorMessage(s, 'ownership')).toBe(s.ownership);
    expect(strings.restoreErrorMessage(s, 'recovery_pending')).toBe(s.recoveryPending);
    expect(strings.restoreErrorMessage(s, 'incomplete')).toBe(s.incomplete);
    expect(strings.restoreErrorMessage(s, 'rolled_back')).toBe(s.rolledBack);
    expect(strings.restoreErrorMessage(s, 'unavailable')).toBe(s.unavailable);
    for (const k of ['restoredUnchanged', 'historicalImported', 'keysKeptInactive', 'identityChanged', 'previousKeysKept', 'recoveryPending', 'ownership', 'rolledBack', 'incomplete']) {
      expect(typeof s[k]).toBe('string');
      expect(s[k].length).toBeGreaterThan(20);
    }
    expect(s.incomplete).not.toMatch(/Nothing was lost/);
    void da;
  }, 600000);

  it('6.17 repeated recovery attempts (locked store, store parts not writable) never lose data; the final recovery completes B whole with every group and kept key', async () => {
    const { da, text, idA, idB } = await phonesAB();
    const pristine = clone(da);
    const n = await crashAt(da, pristine, text, 'committed');
    await crashRestore(da, pristine, text, n);
    const crashed = snapshot(da);
    const kept = [...da.secure].filter(([k]) => k.startsWith('smartpath_identity_replaced_keys_v1_'));
    expect(kept.length).toBe(1);
    const enc = da.enc!;
    let before = crashed;
    for (let k = 0; k < 6; k++) {
      before = snapshot(da);
      if (k % 2 === 0) da.enc = null;
      else da.failEncWritesOf = MESH_STORE;
      const q = await start(da);
      expect((await q.rec.checkIdentityStartup(2000)).kind).toBe('unavailable');
      await nothingActive(q);
      da.enc = enc; da.failEncWritesOf = undefined;
      expect(da.async.has(NOTE)).toBe(true);
      expect(da.enc.has(JOURNAL)).toBe(true);
      for (const [key, v] of kept) expect(da.secure.get(key)).toBe(v);
      expect(allValues(da).some((v) => v.includes(idA.dm!))).toBe(true);
      // A locked attempt changes nothing; an attempt whose store parts cannot be written may roll forward the slots
      // (idempotent, the journal is committed) but keeps the journal and the note.
      if (k % 2 === 0) expect(snapshot(da)).toBe(before);
    }
    const rr = await restart(da, [{ name: 'A', id: idA }, { name: 'B', id: idB }]);
    expect([rr.ok, rr.w, rr.pending]).toEqual([true, 'B', false]);
    expect(rr.id.groups).toEqual(['gA', 'gB']);
    for (const [key, v] of kept) expect(da.secure.get(key)).toBe(v);
    expect(JSON.parse(da.enc!.get(APP_STORE)!).state.profile.displayName).toBe('owner of gB');
  }, 600000);

  it('6.18 recovery after secure storage becomes available again (same process, no restart): the next check recovers; then a restore works', async () => {
    const { da, text, idA, idB } = await phonesAB();
    const dc = newDisk(); const pc = await establish(dc, 'gC'); const textC = await backupOf(pc); const idC = diskIdentity(pc, dc);
    const pristine = clone(da);
    for (const phase of ['prepared', 'committed'] as const) {
      const n = await crashAt(da, pristine, text, phase);
      await crashRestore(da, pristine, text, n);
      const enc = da.enc; da.enc = null;
      const q = await start(da);
      expect((await q.rec.checkIdentityStartup(2000)).kind).toBe('unavailable');
      await nothingActive(q);
      da.enc = enc;
      // Retry on the secure-boot screen (secureBoot.ts retrySecureBoot + checkSecureBoot): the protected store is opened
      // again and the encrypted stores reload; then the identity check runs again.
      q.kv.retrySecureStorage();
      for (const st of q.stores) await st.persist.rehydrate();
      expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
      const want = phase === 'prepared' ? idA : idB;
      expect(q.id.profileIdentity.publicKeyHex()).toBe(want.pk);
      expect(pending(da)).toBe(false);
      expect(await codeOf(q.bk.restoreBackupText(textC, PW, { replaceIdentity: true }))).toBe('done');
      const rr = await restart(da, [{ name: 'A', id: idA }, { name: 'B', id: idB }, { name: 'C', id: idC }]);
      expect([rr.ok, rr.w, rr.pending]).toEqual([true, 'C', false]);
    }
  }, 600000);
});
