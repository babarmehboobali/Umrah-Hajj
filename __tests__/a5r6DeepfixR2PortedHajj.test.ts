/**
 * A5 r6 deepfix (owner authorization 2026-12-08, A5 deepfix integration): the r5 Hajj reviewer's R2 and R2b probes,
 * ported verbatim (same scenarios, same assertions) from stage-A5/review-r5-hajj/probes/a5ReviewR5HajjProbe.test.ts so
 * they stay in the repository as regressions. Both failed at a2885d2 (mixed identity: pk=B dm=B profileRecord=A).
 * Production modules on simulated phones (helpers/a5RestoreHarness).
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
import {
  APP_STORE, DM, DM_MARKER, GROUP_SLOT, JOURNAL, MESH_STORE, NOTE, PW, SIGNER, backupOf, diskIdentity, dmPubOf,
  establish, newDisk, settle, snapshot, start, type Disk, type Phone,
} from './helpers/a5RestoreHarness';

const GEN = 'smartpath_identity_restore_generation_v1';
const HIST_PREFIX = 'smartpath_identity_historical_keys_v1_';
const SIGNER_MARKER = 'smartpath_roster_signer_marker_v1';
type Snap = { secure: Map<string, string>; async: Map<string, string>; enc: Map<string, string> };
const clone = (d: Disk): Snap => ({ secure: new Map(d.secure), async: new Map(d.async), enc: new Map(d.enc!) });
const restoreTo = (d: Disk, s: Snap) => { d.secure = new Map(s.secure); d.async = new Map(s.async); d.enc = new Map(s.enc); };
const codeOf = (p: Promise<unknown>) => p.then(() => 'done', (e: any) => `err:${e?.code ?? e?.message}`);
const whole = (id: any, want: any) => !!want && id.pk === want.pk && id.markerOk && id.recordOk && id.profileKey === want.pk && id.dm === want.dm && id.dmMarkerOk;
const phaseOf = (d: Disk) => (d.enc?.has(JOURNAL) ? (() => { try { return JSON.parse(d.enc!.get(JOURNAL)!).phase ?? 'bad'; } catch { return 'bad'; } })() : null);
const history = (d: Disk) => [...(d.enc ?? new Map())].filter(([k]) => k.startsWith(HIST_PREFIX)).map(([, v]) => JSON.parse(v));
function newSigner(): string {
  const { ed25519 } = require('@noble/curves/ed25519');
  const priv = require('crypto').randomBytes(32);
  return JSON.stringify({ publicKeyHex: Buffer.from(ed25519.getPublicKey(priv)).toString('hex'), privateKeyHex: priv.toString('hex') });
}
const signerPub = (s: string) => JSON.parse(s).publicKeyHex as string;

/** A Map whose get() may be intercepted (simulates a read error or a lock of the encrypted store on one record). */
class HookMap extends Map<string, string> {
  onGet?: (k: string) => void;
  get(k: string) { this.onGet?.(k); return super.get(k); }
}

async function activeOf(s: Phone) {
  const pk = s.id.profileIdentity.publicKeyHex();
  const dm = s.dk.directKeys.publicKey();
  const sig = s.id.profileIdentity.signDetached('m');
  const roster = await s.roster.ensureRosterIdentity().then((r: any) => r.publicKeyHex as string, () => null);
  return { pk, dm, sig, roster };
}

async function threePhones() {
  const db = newDisk(); const pb = await establish(db, 'gB'); await pb.roster.ensureRosterIdentity();
  const textB = await backupOf(pb); const idB = diskIdentity(pb, db);
  const dc = newDisk(); const pc = await establish(dc, 'gC'); await pc.roster.ensureRosterIdentity();
  const textC = await backupOf(pc); const idC = diskIdentity(pc, dc);
  const da = newDisk(); const pa = await establish(da, 'gA'); await pa.roster.ensureRosterIdentity();
  const idA = diskIdentity(pa, da);
  return { da, db, dc, textB, textC, idA, idB, idC };
}
const nameOf = (pk: string | null, ids: Record<string, any>) => (pk === null ? null : Object.keys(ids).find((k) => ids[k].pk === pk) ?? `mixed:${pk.slice(0, 8)}`);
const dmName = (dm: string | null, ids: Record<string, any>) => (dm === null ? null : Object.keys(ids).find((k) => ids[k].dm && dmPubOf(ids[k].dm) === dm) ?? `other:${dm.slice(0, 8)}`);

async function restartReport(d: Disk, ids: Record<string, any>) {
  const s = await start(d);
  const st = await s.rec.checkIdentityStartup(5000);
  const id = diskIdentity(s, d);
  const w = nameOf(id.pk, ids);
  const a = await activeOf(s);
  const ok = st.kind === 'ok' && whole(id, ids[w ?? '']) && nameOf(a.pk, ids) === w && dmName(a.dm, ids) === w;
  return { s, st, id, w, a, ok, pending: d.async.has(NOTE) || !!d.enc?.has(JOURNAL) };
}
describe('A5 r6 deepfix: r5 Hajj reviewer probes R2/R2b (ported)', () => {
  it('R2 orphaned journal (r4-build state: journal without note) + LOCKED start + "Later" + unlock: no identity key may become active without a recheck', async () => {
    const { da, textB, idA, idB } = await threePhones();
    const ids = { A: idA, B: idB };
    const pristine = clone(da);
    // Last crash point whose journal is still prepared (the most B slots applied).
    let last = -1;
    for (let n = 1; n < 250; n++) {
      restoreTo(da, pristine);
      const p = await start(da);
      da.crashAtWrite = da.writes + n;
      const r = await codeOf(p.bk.restoreBackupText(textB, PW, { replaceIdentity: true }));
      if (!da.dead && r === 'done') break;
      if (phaseOf(da) === 'prepared') last = n;
    }
    expect(last).toBeGreaterThan(0);
    restoreTo(da, pristine);
    const p = await start(da);
    da.crashAtWrite = da.writes + last;
    await codeOf(p.bk.restoreBackupText(textB, PW, { replaceIdentity: true }));
    da.async.delete(NOTE); // the r4 defect removed the note
    const enc = da.enc; da.enc = null;
    const q = await start(da);
    const st1 = await q.rec.checkIdentityStartup(3000);
    da.enc = enc; // unlocked; the app runs behind "Later"
    q.kv.retrySecureStorage();
    for (const s of q.stores) await s.persist.rehydrate().catch(() => undefined);
    const results = await Promise.all([codeOf(q.id.profileIdentity.ensure()), codeOf(q.dk.directKeys.ensure())]);
    const a = await activeOf(q);
    const prof = q.app.getState().profile?.ed25519PublicKeyHex ?? null;
    const row = `locked start=${st1.kind} ensure=${results.join(',')} active pk=${nameOf(a.pk, ids)} dm=${dmName(a.dm, ids)} roster=${!!a.roster} sig=${!!a.sig} profileRecord=${nameOf(prof, ids)}`;
    console.log(`R2: ${row}`);
    const bad: string[] = [];
    if (a.pk !== null || a.dm !== null || a.sig !== null) bad.push(`key active from an orphaned journal state: ${row}`);
    // And a recheck in the same process detects it.
    const st2 = await q.rec.checkIdentityStartup(3000);
    console.log(`R2 recheck: ${st2.kind}`);
    if (st2.kind === 'ok') bad.push('recheck after unlock reported ok for an orphaned journal');
    expect(bad).toEqual([]);
  }, 900000);

  it('R2b orphaned journal + store OPEN at start but the journal read fails once during the orphan check (transient error): no identity key may become active', async () => {
    const { da, textB, idA, idB } = await threePhones();
    const ids = { A: idA, B: idB };
    const pristine = clone(da);
    let last = -1;
    for (let n = 1; n < 250; n++) {
      restoreTo(da, pristine);
      const p = await start(da);
      da.crashAtWrite = da.writes + n;
      const r = await codeOf(p.bk.restoreBackupText(textB, PW, { replaceIdentity: true }));
      if (!da.dead && r === 'done') break;
      if (phaseOf(da) === 'prepared') last = n;
    }
    restoreTo(da, pristine);
    const p = await start(da);
    da.crashAtWrite = da.writes + last;
    await codeOf(p.bk.restoreBackupText(textB, PW, { replaceIdentity: true }));
    da.async.delete(NOTE);
    const hm = new HookMap(da.enc!); da.enc = hm;
    let failed = 0;
    hm.onGet = (k) => { if (k === JOURNAL && failed === 0) { failed++; throw new Error('transient read error'); } };
    const q = await start(da);
    const st = await q.rec.checkIdentityStartup(3000);
    hm.onGet = undefined;
    const a = await activeOf(q);
    const prof = q.app.getState().profile?.ed25519PublicKeyHex ?? null;
    const row = `start=${st.kind} failedReads=${failed} active pk=${nameOf(a.pk, ids)} dm=${dmName(a.dm, ids)} sig=${!!a.sig} profileRecord=${nameOf(prof, ids)}`;
    console.log(`R2b: ${row}`);
    const bad: string[] = [];
    if (a.pk !== null || a.dm !== null || a.sig !== null) bad.push(`key active from an orphaned journal after a transient read error: ${row}`);
    expect(bad).toEqual([]);
  }, 900000);
});
