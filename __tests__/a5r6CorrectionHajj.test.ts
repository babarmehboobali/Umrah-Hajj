/**
 * A5 r6 correction round (Hajj), 2026-12-08. Regressions for the Codex second independent review findings, verified
 * against the decision HEAD 04b68d7 before any source change (red there, green after the correction):
 *  CR-2  A live roster signer is serialised / spread / copied without its private key (Codex: enumerable getter).
 *  CR-3  Absent, unhydrated or throwing profile evidence is an explicit UNAVAILABLE result for a MARKED seed (protected
 *        state, nothing written); a key loaded earlier is not live while the registered profile source is unavailable.
 *  CR-4  SIGN-02: a stored roster signer whose seed does not derive its declared public key is never activated; both
 *        records stay as they are and signing is reported unavailable.
 *  CR-5  SIGN-01 / SIGN-03 boundaries: a group action that obtained its signer before a restore reservation or
 *        transaction and resumes after it does not persist, queue or hand anything to transport, and does not remove
 *        or rotate anything (leave, admin role change, roster broadcast, group-key rotation).
 *  CR-6  VAULT-LEGACY: the shared legacy group-key slot is never copied into another group's named slot unless it is that
 *        group's own recorded key.
 * Labels: SIMULATED (Jest). Production modules; only the platform (Keystore, AsyncStorage, SQLCipher, native radio) is
 * simulated. Nothing here is emulator- or device-verified.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
import { SIGNER, errorOf, establish, newDisk, rnd, snapshot, start, type Disk, type Phone } from './helpers/a5RestoreHarness';

const GID = 'gA';
const UNAVAILABLE = /PROFILE_IDENTITY_UNAVAILABLE/;

function edPair(): { publicKeyHex: string; privateKeyHex: string } {
  const { ed25519 } = require('@noble/curves/ed25519');
  const priv = rnd(32);
  return { publicKeyHex: Buffer.from(ed25519.getPublicKey(priv)).toString('hex'), privateKeyHex: Buffer.from(priv).toString('hex') };
}

/** Phone with an established identity, profile record and roster signer (marker written by the first ensure). */
async function phoneWithSigner(): Promise<{ d: Disk; p: Phone; pk: string; uid: string; signerJson: string }> {
  const d = newDisk();
  const p = await establish(d, GID);
  await p.roster.ensureRosterIdentity();
  return { d, p, pk: p.id.profileIdentity.publicKeyHex()!, uid: p.id.profileIdentity.userId()!, signerJson: d.secure.get(SIGNER)! };
}

describe('A5 r6 correction Hajj CR-2: a LIVE roster signer never serialises its private key', () => {
  it('CR-2 JSON.stringify, spread, Object.assign and Object.keys of the live signer carry only the public key; it still signs', async () => {
    const { p, signerJson } = await phoneWithSigner();
    const priv = JSON.parse(signerJson).privateKeyHex as string;
    const live = await p.roster.ensureRosterIdentity();
    const json = JSON.stringify(live);
    const spread = { ...live } as unknown as Record<string, unknown>;
    const assigned = Object.assign({}, live) as unknown as Record<string, unknown>;
    const keys = Object.keys(live);
    const nested = JSON.stringify({ ctx: { signer: live } });
    console.log(`CR-2 live: json=${json.includes(priv) ? 'HAS_PRIVATE' : 'public-only'} spread=${'privateKeyHex' in spread ? 'HAS_PRIVATE' : 'public-only'} assign=${'privateKeyHex' in assigned ? 'HAS_PRIVATE' : 'public-only'} keys=${keys.join(',')} nested=${nested.includes(priv) ? 'HAS_PRIVATE' : 'public-only'}`);
    expect(json).not.toContain(priv);
    expect(nested).not.toContain(priv);
    expect(spread).not.toHaveProperty('privateKeyHex');
    expect(assigned).not.toHaveProperty('privateKeyHex');
    expect(keys).toEqual(['publicKeyHex']);
    expect(JSON.parse(json)).toEqual({ publicKeyHex: live.publicKeyHex });
    // Positive control: the live signer still signs a roster event this phone accepts (owning-module use is unchanged).
    const bridge = p.rosterBridge.rosterSyncBridge;
    const { event, state } = bridge.createGroupRoster(GID, 'Group gA', { actorRole: 'group_leader', signer: live });
    expect(state.acceptedEvents.some((e: any) => e.sig === event.sig)).toBe(true);
    // The wrapper cannot be re-shaped to expose or replace the key.
    expect(Object.isFrozen(live)).toBe(true);
  }, 120000);
});

describe('A5 r6 correction Hajj CR-3: unavailable profile evidence is UNAVAILABLE for a marked seed (nothing written)', () => {
  type Case = 'absent' | 'unhydrated' | 'throwing';
  const install = (p: Phone, c: Case) => {
    if (c === 'absent') {
      p.id.registerProfileRecordSource(null);
      p.id.registerIdentityEvidence(null);
    } else if (c === 'unhydrated') {
      p.id.registerProfileRecordSource(() => ({ hydrated: false, profileKeyHex: '', userId: '' }));
      p.id.registerIdentityEvidence(async () => ({ hydrated: false, profileKeyHex: '', userId: '' }));
    } else {
      p.id.registerProfileRecordSource(() => { throw new Error('profile store read failed'); });
      p.id.registerIdentityEvidence(async () => { throw new Error('profile store read failed'); });
    }
  };
  const matching = (p: Phone, pk: string, uid: string) => {
    p.id.registerProfileRecordSource(() => ({ hydrated: true, profileKeyHex: pk, userId: uid }));
    p.id.registerIdentityEvidence(async () => ({ hydrated: true, profileKeyHex: pk, userId: uid }));
  };

  for (const c of ['absent', 'unhydrated', 'throwing'] as Case[]) {
    it(`CR-3 ${c}: ensure() and every persisted-seed reader report UNAVAILABLE; disk unchanged; a matching readable profile resumes`, async () => {
      const { d, pk, uid } = await phoneWithSigner();
      const p = await start(d); // a new process: nothing loaded yet
      install(p, c);
      const before = snapshot(d);
      const ensured = await errorOf(p.id.profileIdentity.ensure());
      const persisted = await errorOf(p.id.readPersistedProfilePublicKey());
      const exported = await errorOf((p.id as any).exportProfileSeedHex());
      const startup = await p.rec.checkIdentityStartup(8000);
      console.log(`CR-3 ${c}: ensure=${ensured.slice(0, 60)} persisted=${persisted.slice(0, 60)} export=${exported.slice(0, 60)} startup=${JSON.stringify(startup)} pk=${p.id.profileIdentity.publicKeyHex()}`);
      expect(ensured).toMatch(UNAVAILABLE);
      expect(persisted).toMatch(UNAVAILABLE);
      expect(exported).toMatch(UNAVAILABLE);
      expect(startup).not.toEqual({ kind: 'ok' });
      expect(p.id.profileIdentity.publicKeyHex()).toBeNull();
      expect(p.dk.directKeys.publicKey()).toBeNull();
      expect(snapshot(d)).toBe(before); // nothing deleted, overwritten or created
      // Positive control: readable, matching evidence restores ordinary availability (same key, nothing generated).
      matching(p, pk, uid);
      await expect(p.id.profileIdentity.ensure()).resolves.toEqual({ publicKeyHex: pk, userId: uid });
      // Negative control: a readable contradictory record never activates (strict A5-BIND-1).
      const p2 = await start(d);
      const other = edPair().publicKeyHex;
      p2.id.registerProfileRecordSource(() => ({ hydrated: true, profileKeyHex: other, userId: uid }));
      p2.id.registerIdentityEvidence(async () => ({ hydrated: true, profileKeyHex: other, userId: uid }));
      expect(await errorOf(p2.id.profileIdentity.ensure())).toMatch(/PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED/);
    }, 180000);
  }

  it('CR-3 live: a key loaded earlier is not live (no DM key, no roster signer) while the registered profile source is unavailable; it resumes when readable', async () => {
    const { d, pk, uid } = await phoneWithSigner();
    const p = await start(d);
    expect(await p.rec.checkIdentityStartup(8000)).toEqual({ kind: 'ok' });
    await p.roster.ensureRosterIdentity();
    expect(p.id.profileIdentity.publicKeyHex()).toBe(pk);
    p.id.registerProfileRecordSource(() => { throw new Error('profile store read failed'); });
    const during = {
      pk: p.id.profileIdentity.publicKeyHex(),
      sig: p.id.profileIdentity.signDetached('m'),
      dm: p.dk.directKeys.publicKey(),
      roster: p.roster.getCachedRosterSigner()?.publicKeyHex ?? null,
    };
    console.log(`CR-3 live while unavailable: ${JSON.stringify(during)}`);
    expect(during).toEqual({ pk: null, sig: null, dm: null, roster: null });
    p.id.registerProfileRecordSource(() => ({ hydrated: true, profileKeyHex: pk, userId: uid }));
    await expect(p.id.profileIdentity.ensure()).resolves.toEqual({ publicKeyHex: pk, userId: uid });
    await p.dk.directKeys.ensure();
    expect(p.dk.directKeys.publicKey()).not.toBeNull();
  }, 180000);
});

describe('A5 r6 correction Hajj CR-4 (SIGN-02): a stored roster signer pair is verified by deriving its public key', () => {
  it('CR-4 seed of B declared as public key A (marker of A): ensure and reload refuse; both records unchanged; the coherent pair works', async () => {
    const { d, signerJson } = await phoneWithSigner();
    const good = JSON.parse(signerJson) as { publicKeyHex: string; privateKeyHex: string };
    const tampered = JSON.stringify({ publicKeyHex: good.publicKeyHex, privateKeyHex: edPair().privateKeyHex });
    d.secure.set(SIGNER, tampered);
    const p = await start(d);
    expect(await p.rec.checkIdentityStartup(8000)).toEqual({ kind: 'ok' });
    const markerBefore = d.async.get(p.roster.ROSTER_SIGNER_MARKER);
    const ensured = await errorOf(p.roster.ensureRosterIdentity());
    const reloaded = await p.roster.reloadRosterSignerFromDisk();
    console.log(`CR-4 inconsistent pair: ensure=${ensured.slice(0, 70)} reload=${reloaded === null ? 'null' : 'SIGNER'} cached=${p.roster.getCachedRosterSigner() ? 'SIGNER' : 'null'}`);
    expect(ensured).toMatch(/ROSTER_SIGNER_UNAVAILABLE/);
    expect(reloaded).toBeNull();
    expect(p.roster.getCachedRosterSigner()).toBeNull();
    expect(p.rosterBridge.getDefaultRosterSigner()).toBeNull();
    expect(d.secure.get(SIGNER)).toBe(tampered); // kept for recovery, never overwritten
    expect(d.async.get(p.roster.ROSTER_SIGNER_MARKER)).toBe(markerBefore);
    // Positive control: the coherent stored pair loads and signs through the existing verifier.
    d.secure.set(SIGNER, signerJson);
    const p2 = await start(d);
    expect(await p2.rec.checkIdentityStartup(8000)).toEqual({ kind: 'ok' });
    const ok = await p2.roster.ensureRosterIdentity();
    expect(ok.publicKeyHex).toBe(good.publicKeyHex);
    const { event, state } = p2.rosterBridge.rosterSyncBridge.createGroupRoster(GID, 'g', { actorRole: 'group_leader', signer: ok });
    expect(state.acceptedEvents.some((e: any) => e.sig === event.sig)).toBe(true);
  }, 180000);
});

describe('A5 r6 correction Hajj CR-6 (VAULT-LEGACY): the shared legacy group-key slot never fills another group\'s slot', () => {
  it('CR-6 legacy slot holds group A\'s key; opening group B returns no key and writes nothing; B\'s own recorded key may migrate', async () => {
    let vault!: typeof import('../src/engines/SecureKeyVault');
    const slots = new Map<string, string>();
    jest.isolateModules(() => {
      jest.doMock('expo-secure-store', () => ({
        AFTER_FIRST_UNLOCK: 0,
        setItemAsync: async (k: string, v: string) => { slots.set(k, v); },
        getItemAsync: async (k: string) => slots.get(k) ?? null,
        deleteItemAsync: async (k: string) => { slots.delete(k); },
      }));
      vault = require('../src/engines/SecureKeyVault');
    });
    await vault.secureKeyVault.saveGroupKey('key-gA'); // an older build: legacy single slot only
    const before = JSON.stringify([...slots]);
    const forB = await (vault.secureKeyVault.loadGroupKey as any)('gB', 'key-gB');
    const forBNoRecord = await (vault.secureKeyVault.loadGroupKey as any)('gB');
    console.log(`CR-6 legacy=key-gA open gB(record key-gB)=${forB} open gB(no record)=${forBNoRecord} slotB=${slots.get(vault.groupKeySlot('gB')) ?? 'empty'}`);
    expect(forB).toBeNull();
    expect(forBNoRecord).toBeNull();
    expect(JSON.stringify([...slots])).toBe(before); // nothing copied, the legacy slot kept
    // Positive control: the legacy key IS group A's recorded key: migrated into A's slot and returned.
    expect(await (vault.secureKeyVault.loadGroupKey as any)('gA', 'key-gA')).toBe('key-gA');
    expect(slots.get(vault.groupKeySlot('gA'))).toBe('key-gA');
    // A group's own named slot is always returned as before.
    await vault.secureKeyVault.saveGroupKey('key-gB', 'gB');
    expect(await (vault.secureKeyVault.loadGroupKey as any)('gB', 'key-gB')).toBe('key-gB');
  });
});
