/**
 * B3.2 consent flow: one orchestrator writes the store, the interop store and the ledger, and re-applies the engine
 * at once. Nothing volunteer before consent; declining keeps own messaging; withdraw / Stop All / resume persist.
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
jest.mock('expo-battery', () => ({}));
jest.mock('expo-network', () => ({}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
jest.mock('@/engines/MeshSession', () => ({ applyVolunteerSettingsToEngine: jest.fn(), setCommunityRelayFromSettings: jest.fn(async () => undefined) }));
jest.mock('@/engines/P2PMeshBridge', () => ({ p2pMeshController: { setInternetBridge: jest.fn(), setBridgeAllowCellular: jest.fn() } }));
import { useAppStore } from '@/store/useAppStore';
import { useInteropStore } from '@/interop/useInteropStore';
import { bitchatActive, networkActive } from '@/interop/flags';
import { applyVolunteerSettingsToEngine } from '@/engines/MeshSession';
import {
  agreeConnectivityConsent,
  currentConsentPreset,
  declineConnectivityConsent,
  reconcileConnectivityConsent,
  resumeVolunteerRelaying,
  stopAllVolunteerRelaying,
  withdrawConnectivityConsent,
} from '@/features/connectivity/connectivityConsent';
import { CONNECTIVITY_CONSENT_VERSION, LEDGER_STORAGE_KEY, allowVolunteerData, initVolunteerLedger, resetVolunteerLedgerForTests, setVolunteerEnvironment, volunteerLedger } from '@/mesh/relayAccounting/volunteerLedger';

const app0 = useAppStore.getState();
const interop0 = useInteropStore.getState();
const mem = () => {
  const m = new Map<string, string>();
  return { m, getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => void m.set(k, v) };
};

beforeEach(async () => {
  useAppStore.setState(app0, true);
  useInteropStore.setState(interop0, true);
  resetVolunteerLedgerForTests();
  (applyVolunteerSettingsToEngine as jest.Mock).mockClear();
});

describe('B3.2 consent flow', () => {
  it('the preset proposes all twelve toggles ON (B3.4: Offline group relay and Emergency relay added)', () => {
    expect(currentConsentPreset()).toEqual({ ownBridge: true, mobileData: true, groupRelay: true, helpGroups: true, community: true, emergency: true, courier: true, mailbox: true, station: true, bitchat: true, bitchatTunnel: true, nostr: true });
  });

  it('before consent nothing volunteer is allowed by the ledger', async () => {
    await initVolunteerLedger(mem());
    setVolunteerEnvironment({ netClass: 'unmetered_wifi', batteryPct: 90, charging: false });
    expect(allowVolunteerData(10, 'up', false).allow).toBe(false);
  });

  it('Agree & Continue: store, interop and ledger consent, applied to the engine at once', async () => {
    await initVolunteerLedger(mem());
    setVolunteerEnvironment({ netClass: 'unmetered_wifi', batteryPct: 90, charging: false });
    agreeConnectivityConsent({ ...currentConsentPreset(), nostr: false, courier: false }, 1000);
    const s = useAppStore.getState();
    expect([s.connectivityPrompt, s.helpMyGroupsEnabled, s.communityRelayEnabled, s.friendCourierRelayEnabled]).toEqual(['agreed', true, true, false]);
    const f = useInteropStore.getState().flags;
    expect(bitchatActive(f)).toBe(true);
    expect(f.bitchat.tunnel).toBe(true);
    expect(networkActive(f, 'nostr')).toBe(false);
    expect(volunteerLedger()!.consent()).toMatchObject({ given: true, version: CONNECTIVITY_CONSENT_VERSION });
    expect(allowVolunteerData(10, 'up', false).allow).toBe(true);
    expect(applyVolunteerSettingsToEngine).toHaveBeenCalled();
  });

  it('agreeing before the ledger loaded records the consent once it loads', async () => {
    agreeConnectivityConsent(currentConsentPreset(), 1000);
    const l = await initVolunteerLedger(mem());
    expect(l.consent().given).toBe(true);
  });

  it('Not now: nothing volunteer, no public network, own bridge still on, ledger without consent', async () => {
    await initVolunteerLedger(mem());
    declineConnectivityConsent();
    const s = useAppStore.getState();
    expect([s.connectivityPrompt, s.helpMyGroupsEnabled, s.communityRelayEnabled, s.internetBridgeEnabled]).toEqual(['declined', false, false, true]);
    expect(useInteropStore.getState().flags.enabled).toBe(false);
    expect(volunteerLedger()!.consent().given).toBe(false);
  });

  it('Stop All is immediate and persists across a restart; resume needs the explicit action', async () => {
    const kv = mem();
    await initVolunteerLedger(kv);
    setVolunteerEnvironment({ netClass: 'unmetered_wifi', batteryPct: 90, charging: false });
    agreeConnectivityConsent(currentConsentPreset(), 1000);
    stopAllVolunteerRelaying();
    expect(allowVolunteerData(10, 'up', true)).toEqual({ allow: false, reason: 'stopped_by_user' });
    expect(applyVolunteerSettingsToEngine).toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 0));
    expect(JSON.parse(kv.m.get(LEDGER_STORAGE_KEY)!).stopped).toBe(true);
    resetVolunteerLedgerForTests();
    await initVolunteerLedger(kv);
    setVolunteerEnvironment({ netClass: 'unmetered_wifi', batteryPct: 90, charging: false });
    expect(allowVolunteerData(10, 'up', false).reason).toBe('stopped_by_user');
    resumeVolunteerRelaying();
    expect(allowVolunteerData(10, 'up', false).allow).toBe(true);
  });

  it('withdraw: ledger withdrawal and every helping switch off', async () => {
    await initVolunteerLedger(mem());
    setVolunteerEnvironment({ netClass: 'unmetered_wifi', batteryPct: 90, charging: false });
    agreeConnectivityConsent(currentConsentPreset(), 1000);
    withdrawConnectivityConsent();
    expect(allowVolunteerData(10, 'up', false)).toEqual({ allow: false, reason: 'consent_withdrawn' });
    const s = useAppStore.getState();
    expect([s.helpMyGroupsEnabled, s.communityRelayEnabled, s.connectivityPrompt]).toEqual([false, false, 'declined']);
    expect(useInteropStore.getState().flags.bitchat.tunnel).toBe(false);
  });

  it('start-up: a consent to the current disclosure carried in the store is written to a fresh ledger', async () => {
    // B3.3: only for the current version (an older agreement is asked again: consentMigrationB33).
    useAppStore.setState({ connectivityPrompt: 'agreed', connectivityConsentAt: 7, relayConsentAt: 7, connectivityConsentVersion: CONNECTIVITY_CONSENT_VERSION });
    await initVolunteerLedger(mem());
    reconcileConnectivityConsent();
    expect(volunteerLedger()!.consent().given).toBe(true);
  });

  it('start-up: a withdrawal in the ledger wins over the store; a ledger consent without the store is withdrawn', async () => {
    const kv = mem();
    const l = await initVolunteerLedger(kv);
    l.giveConsent();
    l.withdrawConsent();
    useAppStore.setState({ connectivityPrompt: 'agreed', connectivityConsentAt: 7, relayConsentAt: 7, helpMyGroupsEnabled: true, connectivityConsentVersion: CONNECTIVITY_CONSENT_VERSION });
    reconcileConnectivityConsent();
    expect(useAppStore.getState().connectivityPrompt).toBe('declined');
    expect(useAppStore.getState().helpMyGroupsEnabled).toBe(false);
    l.giveConsent();
    useAppStore.setState({ connectivityPrompt: 'pending', connectivityConsentAt: null });
    reconcileConnectivityConsent();
    expect(l.consent().given).toBe(false);
  });

  it('start-up: unreadable ledger storage asks again (fail closed)', async () => {
    useAppStore.setState({ connectivityPrompt: 'agreed', connectivityConsentAt: 7, relayConsentAt: 7, helpMyGroupsEnabled: true, connectivityConsentVersion: CONNECTIVITY_CONSENT_VERSION });
    await initVolunteerLedger({ getItem: async () => { throw new Error('x'); }, setItem: async () => undefined });
    reconcileConnectivityConsent();
    expect(useAppStore.getState().connectivityPrompt).toBe('pending');
    expect(useAppStore.getState().helpMyGroupsEnabled).toBe(false);
    expect(volunteerLedger()!.consent().given).toBe(false);
  });
});
