/**
 * A5 fix r2 (2026-12-07; review r2 Hajj FAIL 2 / Q2, Q2b, Q3, Q4; the same code in RoamMesh). Production modules on
 * simulated phones (helpers/a5RestoreHarness: one module registry and one disk per phone; only the Keystore,
 * AsyncStorage and the SQLCipher store are simulated).
 * ensureRosterIdentity() generated a new roster signer over the stored one after one failed Keystore read, returned and
 * advertised a signer that could not be saved, and created one while the encrypted store was locked. Now it fails
 * closed: nothing is loaded before the profile identity is verified; a read error, a malformed or unrecorded value or a
 * lost established signer throws ROSTER_SIGNER_UNAVAILABLE and nothing is overwritten; a first signer is created only
 * for an empty, unrecorded slot after secure storage was checked, and is active only after it and its marker read back.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  APP_STORE, PW, SEED, SIGNER, diskIdentity, errorOf, establish, group, newDisk, rnd, settle, snapshot, start,
} from './helpers/a5RestoreHarness';

const ROSTER_MARKER = 'smartpath_roster_signer_marker_v1';
const UNAVAILABLE = /ROSTER_SIGNER_UNAVAILABLE/;
const pubOf = (json: string | null | undefined) => (json ? JSON.parse(json).publicKeyHex : null);

function legacyPayload(pa: any, profile: Record<string, unknown>) {
  return {
    v: 1, createdAtMs: 1, signer: null, dmPrivB64: Buffer.alloc(32, 0x5c).toString('base64'),
    groups: [{ group: group('gL'), key: 'key-gL' }], profile,
  };
}

async function profileUserIdOnDisk(d: any): Promise<string | null> {
  return JSON.parse(d.enc?.get(APP_STORE) ?? '{}')?.state?.profile?.userId ?? null;
}

describe('A5 fix r2: the roster signer is never replaced silently or used unsaved', () => {
  it('an established signer survives a transient Keystore read failure (error, never a new signer); restart loads it', async () => {
    const da = newDisk(); await establish(da, 'gA');
    const s0 = da.secure.get(SIGNER)!;
    const p = await start(da);
    expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect((await p.roster.ensureRosterIdentity()).publicKeyHex).toBe(pubOf(s0)); // adopts it, writes its marker
    expect(da.async.get(ROSTER_MARKER)).toBe(p.roster.rosterSignerMarkerFor(pubOf(s0)));
    const q = await start(da);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    da.failSecureReadOf = SIGNER;
    expect(await errorOf(q.roster.ensureRosterIdentity())).toMatch(UNAVAILABLE);
    da.failSecureReadOf = undefined;
    expect(da.secure.get(SIGNER)).toBe(s0);
    expect(q.roster.getCachedRosterSigner()).toBeNull();
    expect(q.rosterBridge.getDefaultRosterSigner()).toBeNull();
    expect((await q.roster.ensureRosterIdentity()).publicKeyHex).toBe(pubOf(s0));
  }, 60000);

  it('an unmarked (pre-fix) stored signer with a read failure is never replaced either', async () => {
    const da = newDisk(); await establish(da, 'gA');
    const s0 = da.secure.get(SIGNER)!;
    const p = await start(da);
    expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    da.failSecureReadOf = SIGNER;
    expect(await errorOf(p.roster.ensureRosterIdentity())).toMatch(UNAVAILABLE);
    da.failSecureReadOf = undefined;
    expect(da.secure.get(SIGNER)).toBe(s0);
    expect(da.async.has(ROSTER_MARKER)).toBe(false);
  }, 60000);

  it('after a same-identity restore the restored signer is recorded and survives a restart with a read failure', async () => {
    const da = newDisk(); const pa = await establish(da, 'gA');
    const text = await pa.bk.createBackupText(PW);
    const s0 = da.secure.get(SIGNER)!;
    expect((await pa.bk.restoreBackupText(text, PW)).mode).toBe('same');
    expect(da.async.get(ROSTER_MARKER)).toBe(pa.roster.rosterSignerMarkerFor(pubOf(s0)));
    const q = await start(da);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    da.failSecureReadOf = SIGNER;
    expect(await errorOf(q.roster.ensureRosterIdentity())).toMatch(UNAVAILABLE);
    da.failSecureReadOf = undefined;
    expect(da.secure.get(SIGNER)).toBe(s0);
    expect((await q.roster.ensureRosterIdentity()).publicKeyHex).toBe(pubOf(s0));
  }, 60000);

  it('a malformed stored signer is never overwritten', async () => {
    const da = newDisk(); await establish(da, 'gA');
    da.secure.set(SIGNER, '{"publicKeyHex":"zz"}');
    const p = await start(da);
    expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const before = snapshot(da);
    expect(await errorOf(p.roster.ensureRosterIdentity())).toMatch(UNAVAILABLE);
    expect(snapshot(da)).toBe(before);
    expect(p.rosterBridge.getDefaultRosterSigner()).toBeNull();
  }, 60000);

  it('an established signer whose slot reads empty (marker present) is lost: nothing is generated', async () => {
    const da = newDisk(); await establish(da, 'gA');
    const p = await start(da);
    expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    await p.roster.ensureRosterIdentity();
    da.secure.delete(SIGNER);
    const q = await start(da);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const before = snapshot(da);
    expect(await errorOf(q.roster.ensureRosterIdentity())).toMatch(UNAVAILABLE);
    expect(snapshot(da)).toBe(before);
    expect(q.rosterBridge.getDefaultRosterSigner()).toBeNull();
  }, 60000);

  it('a stored signer that is not the recorded one is not used and not overwritten', async () => {
    const da = newDisk(); await establish(da, 'gA');
    const p = await start(da);
    expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    await p.roster.ensureRosterIdentity();
    da.async.set(ROSTER_MARKER, p.roster.rosterSignerMarkerFor('ab'.repeat(32)));
    const q = await start(da);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const before = snapshot(da);
    expect(await errorOf(q.roster.ensureRosterIdentity())).toMatch(UNAVAILABLE);
    expect(snapshot(da)).toBe(before);
  }, 60000);

  it('no signer yet and the Keystore write fails: nothing returned, cached, set as default or recorded; a later call creates one', async () => {
    const da = newDisk(); await establish(da, 'gA');
    da.secure.delete(SIGNER);
    const p = await start(da);
    expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    da.failSecureWriteOf = SIGNER;
    expect(await errorOf(p.roster.ensureRosterIdentity())).toMatch(UNAVAILABLE);
    da.failSecureWriteOf = undefined;
    expect(da.secure.has(SIGNER)).toBe(false);
    expect(da.async.has(ROSTER_MARKER)).toBe(false);
    expect(p.roster.getCachedRosterSigner()).toBeNull();
    expect(p.rosterBridge.getDefaultRosterSigner()).toBeNull();
    const s = await p.roster.ensureRosterIdentity();
    expect(pubOf(da.secure.get(SIGNER))).toBe(s.publicKeyHex);
    expect(da.async.get(ROSTER_MARKER)).toBe(p.roster.rosterSignerMarkerFor(s.publicKeyHex));
    const r = await start(da);
    expect(await r.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    expect((await r.roster.ensureRosterIdentity()).publicKeyHex).toBe(s.publicKeyHex);
  }, 60000);

  it('a signer written but not read back is never used; the next call adopts what the slot holds', async () => {
    const da = newDisk(); await establish(da, 'gA');
    da.secure.delete(SIGNER);
    const p = await start(da);
    expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    da.beforeWrite = (w) => {
      if (w === `secure.set ${SIGNER}`) da.failSecureReadOf = SIGNER;
    };
    expect(await errorOf(p.roster.ensureRosterIdentity())).toMatch(UNAVAILABLE);
    da.beforeWrite = undefined; da.failSecureReadOf = undefined;
    expect(p.rosterBridge.getDefaultRosterSigner()).toBeNull();
    expect(da.async.has(ROSTER_MARKER)).toBe(false);
    const stored = da.secure.get(SIGNER)!;
    expect((await p.roster.ensureRosterIdentity()).publicKeyHex).toBe(pubOf(stored));
  }, 60000);

  it('first install while the encrypted store is locked: no signer created, written or set as default; after unlocking, one is', async () => {
    const d = newDisk(false);
    const p = await start(d);
    expect((await p.rec.checkIdentityStartup(2000)).kind).not.toBe('ok');
    expect(await errorOf(p.roster.ensureRosterIdentity())).toMatch(UNAVAILABLE);
    expect(d.secure.has(SIGNER)).toBe(false);
    expect(d.async.has(ROSTER_MARKER)).toBe(false);
    expect(p.rosterBridge.getDefaultRosterSigner()).toBeNull();
    d.enc = new Map();
    const q = await start(d);
    expect(await q.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
    const s = await q.roster.ensureRosterIdentity();
    expect(pubOf(d.secure.get(SIGNER))).toBe(s.publicKeyHex);
  }, 60000);

  it('the encrypted store relocks after the profile check: no signer is created or adopted', async () => {
    for (const kind of ['new', 'unmarked'] as const) {
      const da = newDisk(); await establish(da, 'gA');
      if (kind === 'new') da.secure.delete(SIGNER);
      const s0 = da.secure.get(SIGNER) ?? null;
      const p = await start(da);
      expect(await p.rec.checkIdentityStartup(5000)).toEqual({ kind: 'ok' });
      const enc = da.enc;
      // lock right after the profile identity was verified (the first Keystore read of the signer slot)
      const realGet = da.secure.get.bind(da.secure);
      da.secure.get = ((k: string) => {
        if (k === SIGNER) da.enc = null;
        return realGet(k);
      }) as any;
      expect(await errorOf(p.roster.ensureRosterIdentity())).toMatch(UNAVAILABLE);
      da.secure.get = realGet as any;
      da.enc = enc;
      expect(da.secure.get(SIGNER) ?? null).toBe(s0);
      expect(da.async.has(ROSTER_MARKER)).toBe(false);
      expect(p.rosterBridge.getDefaultRosterSigner()).toBeNull();
    }
  }, 60000);

  it('three isolated phones: each keeps its own signer; a failure on one changes no other', async () => {
    const disks = [newDisk(), newDisk(), newDisk()];
    const phones = [];
    for (const [i, d] of disks.entries()) phones.push(await establish(d, `g${i}`));
    const signers = [];
    for (const p of phones) signers.push((await p.roster.ensureRosterIdentity()).publicKeyHex);
    expect(new Set(signers).size).toBe(3);
    const snaps = disks.map((d) => snapshot(d));
    disks[0]!.failSecureReadOf = SIGNER;
    const q0 = await start(disks[0]!);
    await q0.rec.checkIdentityStartup(5000);
    expect(await errorOf(q0.roster.ensureRosterIdentity())).toMatch(UNAVAILABLE);
    disks[0]!.failSecureReadOf = undefined;
    for (const [i, d] of disks.entries()) expect(pubOf(d.secure.get(SIGNER))).toBe(signers[i]);
    expect(snapshot(disks[1]!)).toBe(snaps[1]);
    expect(snapshot(disks[2]!)).toBe(snaps[2]);
    expect(phones[1]!.roster.getCachedRosterSigner()?.publicKeyHex).toBe(signers[1]);
  }, 60000);
});
