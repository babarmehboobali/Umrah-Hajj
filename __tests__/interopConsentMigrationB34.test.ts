/**
 * B3.4 task A (B3.3 review finding useInteropStore.ts:98, device D4): a user who agreed on the B3.2 screen with BitChat
 * and Nostr OFF saw them (and Carry BitChat for others) proposed ON on the re-ask screen after the update, because
 * B3.2 did not record explicit OFFs and its blob already had consentModel 2. A B3.2 blob (no choice record) now keeps
 * its saved OFF switches as the user's choices; a blob written by this version is read as before.
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
import { useInteropStore, interopPreset } from '@/interop/useInteropStore';
import { ALL_OFF_INTEROP_FLAGS, parseInteropFlags, withNetwork, ALL_ON_INTEROP_FLAGS } from '@/interop/flags';

type Merge = (p: unknown, c: unknown) => any;
const opts = () => (useInteropStore as any).persist.getOptions() as { merge: Merge; partialize: (s: unknown) => any };
const initial = useInteropStore.getState();
afterEach(() => useInteropStore.setState(initial, true));

/** What B3.2 persisted after Agree with the given choices (applyConsentChoices, no explicitOff recorded). */
function b32Blob(c: { bitchat: boolean; bitchatTunnel: boolean; nostr: boolean }) {
  useInteropStore.setState(initial, true);
  useInteropStore.getState().applyConsentChoices(c);
  const s = useInteropStore.getState();
  return JSON.parse(JSON.stringify({ flags: s.flags, consentModel: 2, explicitOff: [] }));
}

describe('a B3.2 interop blob keeps the saved linked-network choices', () => {
  it('BitChat and Nostr OFF in B3.2: proposed OFF (tunnel too) on the re-ask screen', () => {
    const m = opts().merge(b32Blob({ bitchat: false, bitchatTunnel: false, nostr: false }), { ...initial });
    expect(interopPreset(m)).toEqual({ bitchat: false, bitchatTunnel: false, nostr: false });
  });

  it('BitChat ON without the tunnel, Nostr OFF: the tunnel and Nostr proposed OFF, BitChat ON', () => {
    const m = opts().merge(b32Blob({ bitchat: true, bitchatTunnel: false, nostr: false }), { ...initial });
    expect(interopPreset(m)).toEqual({ bitchat: true, bitchatTunnel: false, nostr: false });
  });

  it('everything ON in B3.2: proposed ON; the saved switches themselves are unchanged', () => {
    const blob = b32Blob({ bitchat: true, bitchatTunnel: true, nostr: true });
    const m = opts().merge(blob, { ...initial });
    expect(interopPreset(m)).toEqual({ bitchat: true, bitchatTunnel: true, nostr: true });
    expect(m.flags).toEqual(parseInteropFlags(blob.flags));
  });

  it('a blob written by this version is read as recorded (a never-chosen OFF stays proposed ON)', () => {
    useInteropStore.setState(initial, true);
    const saved = JSON.parse(JSON.stringify(opts().partialize(useInteropStore.getState())));
    expect(saved.flags.enabled).toBe(false);
    const m = opts().merge(saved, { ...initial });
    expect(interopPreset(m)).toEqual({ bitchat: true, bitchatTunnel: true, nostr: true });
  });

  it('after the migration the record is kept: an ON chosen later is not turned back into OFF on restart', () => {
    const m = opts().merge(b32Blob({ bitchat: false, bitchatTunnel: false, nostr: false }), { ...initial });
    useInteropStore.setState(m, true);
    useInteropStore.getState().setNetwork('nostr', true);
    useInteropStore.getState().applyConsentChoices({ bitchat: false, bitchatTunnel: false, nostr: false }); // decline later
    const saved = JSON.parse(JSON.stringify(opts().partialize(useInteropStore.getState())));
    const back = opts().merge(saved, { ...initial });
    expect(interopPreset(back).nostr).toBe(true);
    expect(interopPreset(back).bitchat).toBe(false);
  });

  it('older pre-H2 blobs keep their own rule (explicit OFF from the default-ON era)', () => {
    const userOff = { ...withNetwork(ALL_ON_INTEROP_FLAGS as never, 'bitchat', false) };
    const m = opts().merge({ flags: userOff }, { ...initial });
    expect(interopPreset(m)).toEqual({ bitchat: false, bitchatTunnel: false, nostr: true });
    expect(opts().merge({ flags: ALL_OFF_INTEROP_FLAGS }, { ...initial }).flags.enabled).toBe(false);
  });
});

/**
 * Review finding (useInteropStore.ts:106): the choice-record marker is new in B3.4, so a B3.3 blob has none either.
 * B3.3 already recorded every Agree in explicitOff, and its decline / Withdraw switched the flags OFF without changing
 * that record. Which build wrote an unmarked blob is decided once the ledger is loaded: the ledger keeps the version
 * the user last agreed to (also after a withdrawal). A B3.3 agreement means explicitOff is the record; otherwise the
 * blob is B3.2's and its saved OFF switches are added. Until then the screen proposes the privacy-safe union.
 */
describe('a B3.3 interop blob keeps its recorded choices', () => {
  const B32 = 'hajj-connectivity-2026-12-02';
  const B33 = 'hajj-connectivity-2026-12-03';
  /** What B3.3 persisted: Agree with `c` (applied and recorded), then optionally Withdraw or decline. */
  function b33Blob(c: { bitchat: boolean; bitchatTunnel: boolean; nostr: boolean }, after?: 'withdraw' | 'decline') {
    useInteropStore.setState(initial, true);
    const st = useInteropStore.getState();
    st.applyConsentChoices(c);
    st.recordConsentChoices(c);
    if (after === 'withdraw') useInteropStore.getState().stopBitchatTunnel();
    if (after === 'decline') useInteropStore.getState().applyConsentChoices({ bitchat: false, bitchatTunnel: false, nostr: false });
    const s = useInteropStore.getState();
    // B3.3 wrote no choiceRecord (and nothing else B3.4 adds).
    return JSON.parse(JSON.stringify({ flags: s.flags, consentModel: 2, explicitOff: s.explicitOff }));
  }
  const resolve = (blob: unknown, lastAgreed: string | null) => {
    useInteropStore.setState(opts().merge(blob, { ...initial }), true);
    useInteropStore.getState().resolveChoiceRecord(lastAgreed);
    return useInteropStore.getState();
  };

  it.each(['withdraw', 'decline'] as const)('everything ON in B3.3, then %s: proposed ON again after the update', (after) => {
    const s = resolve(b33Blob({ bitchat: true, bitchatTunnel: true, nostr: true }, after), B33);
    expect(interopPreset(s)).toEqual({ bitchat: true, bitchatTunnel: true, nostr: true });
    // Resolved once: the marker is written, so the next start reads the record as it is.
    const saved = JSON.parse(JSON.stringify(opts().partialize(s)));
    expect(interopPreset(opts().merge(saved, { ...initial }))).toEqual({ bitchat: true, bitchatTunnel: true, nostr: true });
  });

  it('a B3.3 Agree with Nostr OFF keeps exactly that choice', () => {
    const s = resolve(b33Blob({ bitchat: true, bitchatTunnel: true, nostr: false }, 'withdraw'), B33);
    expect(interopPreset(s)).toEqual({ bitchat: true, bitchatTunnel: true, nostr: false });
  });

  it('a B3.2 blob (last agreement B3.2, or none) still keeps its saved OFF switches', () => {
    for (const v of [B32, null]) {
      const s = resolve(b32Blob({ bitchat: true, bitchatTunnel: false, nostr: false }), v);
      expect(interopPreset(s)).toEqual({ bitchat: true, bitchatTunnel: false, nostr: false });
    }
  });

  it('before the ledger is read, the screen proposes the privacy-safe union and an early save keeps the question open', () => {
    useInteropStore.setState(opts().merge(b33Blob({ bitchat: true, bitchatTunnel: true, nostr: true }, 'withdraw'), { ...initial }), true);
    expect(interopPreset(useInteropStore.getState())).toEqual({ bitchat: true, bitchatTunnel: false, nostr: true });
    const early = JSON.parse(JSON.stringify(opts().partialize(useInteropStore.getState())));
    useInteropStore.setState(opts().merge(early, { ...initial }), true);
    useInteropStore.getState().resolveChoiceRecord(B33);
    expect(interopPreset(useInteropStore.getState())).toEqual({ bitchat: true, bitchatTunnel: true, nostr: true });
  });

  it('start-up reconciliation resolves it from the ledger\'s last agreed version', async () => {
    jest.resetModules();
    jest.doMock('@/engines/MeshSession', () => ({ applyVolunteerSettingsToEngine: jest.fn(), setCommunityRelayFromSettings: jest.fn(async () => undefined) }));
    jest.doMock('@/engines/P2PMeshBridge', () => ({ p2pMeshController: { setInternetBridge: jest.fn(), setBridgeAllowCellular: jest.fn() } }));
    const { useInteropStore: store, interopPreset: preset } = require('@/interop/useInteropStore');
    const { reconcileConnectivityConsent } = require('@/features/connectivity/connectivityConsent');
    const ledgerMod = require('@/mesh/relayAccounting/volunteerLedger');
    const m = new Map<string, string>();
    const l = await ledgerMod.initVolunteerLedger({ getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => void m.set(k, v) });
    l.giveConsent(B33);
    l.withdrawConsent();
    const merge = (store as any).persist.getOptions().merge as Merge;
    store.setState(merge(b33Blob({ bitchat: true, bitchatTunnel: true, nostr: true }, 'withdraw'), { ...store.getState() }), true);
    reconcileConnectivityConsent();
    expect(preset(store.getState())).toEqual({ bitchat: true, bitchatTunnel: true, nostr: true });
    expect(store.getState().choiceRecord).toBe(1);
  });
});

describe('an unreadable ledger leaves the interop question open', () => {
  it('a ledger recovered from corruption does not decide; the screen keeps the privacy-safe proposal', async () => {
    jest.resetModules();
    jest.doMock('@/engines/MeshSession', () => ({ applyVolunteerSettingsToEngine: jest.fn(), setCommunityRelayFromSettings: jest.fn(async () => undefined) }));
    jest.doMock('@/engines/P2PMeshBridge', () => ({ p2pMeshController: { setInternetBridge: jest.fn(), setBridgeAllowCellular: jest.fn() } }));
    const { useInteropStore: store, interopPreset: preset } = require('@/interop/useInteropStore');
    const { resolveInteropChoiceRecordFromLedger } = require('@/features/connectivity/connectivityConsent');
    const ledgerMod = require('@/mesh/relayAccounting/volunteerLedger');
    const m = new Map<string, string>([[ledgerMod.LEDGER_STORAGE_KEY, '{not json']]);
    const l = await ledgerMod.initVolunteerLedger({ getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => void m.set(k, v) });
    expect(l.state().storageStatus).toBe('recovered_from_corrupt');
    const merge = (store as any).persist.getOptions().merge as Merge;
    const blob = { flags: { ...ALL_OFF_INTEROP_FLAGS, enabled: true, bitchat: { ...ALL_OFF_INTEROP_FLAGS.bitchat, enabled: true, tunnel: false }, nostr: { enabled: true } }, consentModel: 2, explicitOff: [] };
    store.setState(merge(JSON.parse(JSON.stringify(blob)), { ...store.getState() }), true);
    resolveInteropChoiceRecordFromLedger();
    expect(store.getState().choiceRecord).toBe(0);
    expect(preset(store.getState())).toEqual({ bitchat: true, bitchatTunnel: false, nostr: true });
  });
});
