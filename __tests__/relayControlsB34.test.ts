/**
 * B3.4 owner decision 2026-12-03 (relay consent policy, CORRECTED): four independent volunteer controls, Offline group
 * relay, Offline community relay, Internet gateway and Emergency relay. They are proposed ON on the first-time screen,
 * but nothing is forwarded before the user's explicit agreement; a saved explicit choice is kept across updates; the
 * one ledger gate (consent, Stop All, 40 % battery also while charging, storage) applies to every one of them.
 *
 * Store and gate level: AT-RC1 (proposed ON, nothing agreed), AT-RC4 / AT-RC5 (Stop All and battery pause all four),
 * AT-RC6 (independent), AT-RC7 (migration keeps saved choices; the new controls are proposed, not assumed).
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
jest.mock('expo-battery', () => ({}));
jest.mock('expo-network', () => ({}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
jest.mock('@/engines/MeshSession', () => ({ applyVolunteerSettingsToEngine: jest.fn(), setCommunityRelayFromSettings: jest.fn(async () => undefined) }));
jest.mock('@/engines/P2PMeshBridge', () => ({ p2pMeshController: { setInternetBridge: jest.fn(), setBridgeAllowCellular: jest.fn() } }));
import { useAppStore } from '@/store/useAppStore';
import { useInteropStore } from '@/interop/useInteropStore';
import { agreeConnectivityConsent, currentConsentPreset, declineConnectivityConsent, withdrawConnectivityConsent } from '@/features/connectivity/connectivityConsent';
import { CONNECTIVITY_CONSENT_VERSION, initVolunteerLedger, resetVolunteerLedgerForTests, setVolunteerEnvironment, volunteerLedger } from '@/mesh/relayAccounting/volunteerLedger';
import { RELAY_CONTROLS, relayControlAllowed, relayControlsState, type RelayControl } from '@/mesh/relayControls';

type Persist = { merge: (p: unknown, c: unknown) => any };
const opts = (): Persist => (useAppStore as any).persist.getOptions();
const app0 = useAppStore.getState();
const interop0 = useInteropStore.getState();
const mem = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => void m.set(k, v) };
};
const B33_VERSION = 'hajj-connectivity-2026-12-03';
const allOn = { ownBridge: true, mobileData: true, groupRelay: true, community: true, helpGroups: true, emergency: true, courier: true, mailbox: true, station: false, bitchat: false, bitchatTunnel: false, nostr: false };

beforeEach(() => {
  useAppStore.setState(app0, true);
  useInteropStore.setState(interop0, true);
  resetVolunteerLedgerForTests();
});

describe('AT-RC1: first-time screen proposes the four controls ON; nothing is agreed', () => {
  it('fresh install: the four controls are proposed ON, every one is off in the store', () => {
    const p = currentConsentPreset();
    expect([p.groupRelay, p.community, p.helpGroups, p.emergency]).toEqual([true, true, true, true]);
    const s = useAppStore.getState();
    expect(s.connectivityPrompt).toBe('pending');
    expect([s.groupRelayEnabled, s.communityRelayEnabled, s.helpMyGroupsEnabled, s.emergencyRelayEnabled]).toEqual([false, false, false, false]);
  });

  it('before Agree no control is allowed, even with a full battery', async () => {
    await initVolunteerLedger(mem());
    setVolunteerEnvironment({ netClass: 'unmetered_wifi', batteryPct: 90, charging: true });
    for (const c of RELAY_CONTROLS) expect([c, relayControlAllowed(c)]).toEqual([c, false]);
  });

  it('the store refuses to switch a control ON without consent', () => {
    useAppStore.getState().setGroupRelayEnabled(true);
    useAppStore.getState().setEmergencyRelayEnabled(true);
    expect([useAppStore.getState().groupRelayEnabled, useAppStore.getState().emergencyRelayEnabled]).toEqual([false, false]);
  });

  it('Agree records the four choices; Not now leaves all four off and keeps the proposal', async () => {
    await initVolunteerLedger(mem());
    agreeConnectivityConsent({ ...allOn, groupRelay: false });
    const s = useAppStore.getState();
    expect([s.groupRelayEnabled, s.communityRelayEnabled, s.helpMyGroupsEnabled, s.emergencyRelayEnabled]).toEqual([false, true, true, true]);
    expect(s.connectivityExplicitOff).toContain('groupRelay');
    declineConnectivityConsent();
    const d = useAppStore.getState();
    expect([d.groupRelayEnabled, d.communityRelayEnabled, d.helpMyGroupsEnabled, d.emergencyRelayEnabled]).toEqual([false, false, false, false]);
    expect(currentConsentPreset().groupRelay).toBe(false);
    expect(currentConsentPreset().emergency).toBe(true);
  });

  it('Withdraw switches all four off without overwriting the saved choices', async () => {
    await initVolunteerLedger(mem());
    agreeConnectivityConsent({ ...allOn, emergency: false });
    withdrawConnectivityConsent();
    const s = useAppStore.getState();
    expect([s.groupRelayEnabled, s.communityRelayEnabled, s.helpMyGroupsEnabled, s.emergencyRelayEnabled]).toEqual([false, false, false, false]);
    const p = currentConsentPreset();
    expect([p.groupRelay, p.community, p.helpGroups, p.emergency]).toEqual([true, true, true, false]);
  });
});

describe('AT-RC4 / AT-RC5 / AT-RC6: one ledger gate for all four controls', () => {
  async function agreed(choices: Partial<Record<'groupRelay' | 'community' | 'helpGroups' | 'emergency', boolean>>) {
    const l = await initVolunteerLedger(mem());
    agreeConnectivityConsent({ ...allOn, ...choices });
    l.giveConsent(CONNECTIVITY_CONSENT_VERSION);
    setVolunteerEnvironment({ netClass: 'cellular', batteryPct: 80, charging: false });
    return l;
  }

  it('after Agree each switched-on control is allowed', async () => {
    await agreed({});
    for (const c of RELAY_CONTROLS) expect([c, relayControlAllowed(c)]).toEqual([c, true]);
  });

  it('Stop All pauses all four at once; Resume restores them', async () => {
    const l = await agreed({});
    l.stopAll();
    for (const c of RELAY_CONTROLS) expect([c, relayControlAllowed(c)]).toEqual([c, false]);
    l.resume();
    for (const c of RELAY_CONTROLS) expect([c, relayControlAllowed(c)]).toEqual([c, true]);
  });

  it.each([true, false])('battery 35 %% (charging %s) pauses all four; 80 %% resumes without a restart', async (charging) => {
    await agreed({});
    setVolunteerEnvironment({ batteryPct: 35, charging });
    for (const c of RELAY_CONTROLS) expect([c, relayControlAllowed(c)]).toEqual([c, false]);
    setVolunteerEnvironment({ batteryPct: 80, charging });
    for (const c of RELAY_CONTROLS) expect([c, relayControlAllowed(c)]).toEqual([c, true]);
  });

  const combos: Array<[string, Record<RelayControl, boolean>]> = [
    ['Emergency relay only', { groupRelay: false, communityRelay: false, internetGateway: false, emergencyRelay: true }],
    ['Offline group relay only', { groupRelay: true, communityRelay: false, internetGateway: false, emergencyRelay: false }],
    ['all but Offline group relay', { groupRelay: false, communityRelay: true, internetGateway: true, emergencyRelay: true }],
    ['Internet gateway and Offline community relay', { groupRelay: false, communityRelay: true, internetGateway: true, emergencyRelay: false }],
    ['all but Emergency relay', { groupRelay: true, communityRelay: true, internetGateway: true, emergencyRelay: false }],
  ];
  it.each(combos)('%s: exactly the chosen controls are allowed', async (_n, want) => {
    await agreed({ groupRelay: want.groupRelay, community: want.communityRelay, helpGroups: want.internetGateway, emergency: want.emergencyRelay });
    expect(relayControlsState()).toEqual(want);
    for (const c of RELAY_CONTROLS) expect([c, relayControlAllowed(c)]).toEqual([c, want[c]]);
  });

  it('turning one control off in Settings leaves the other three unchanged', async () => {
    await agreed({});
    useAppStore.getState().setGroupRelayEnabled(false);
    expect(relayControlsState()).toEqual({ groupRelay: false, communityRelay: true, internetGateway: true, emergencyRelay: true });
    useAppStore.getState().setEmergencyRelayEnabled(false);
    useAppStore.getState().setGroupRelayEnabled(true);
    expect(relayControlsState()).toEqual({ groupRelay: true, communityRelay: true, internetGateway: true, emergencyRelay: false });
    expect(useAppStore.getState().connectivityExplicitOff).toContain('emergency');
    expect(useAppStore.getState().connectivityExplicitOff).not.toContain('groupRelay');
  });
});

describe('AT-RC7: update from a build with saved choices', () => {
  it('the consent version is bumped from B3.3', () => {
    expect(CONNECTIVITY_CONSENT_VERSION).not.toBe(B33_VERSION);
  });

  it('a B3.3 agreement: the screen is shown once with the saved choices; the new controls are proposed ON; nothing runs', () => {
    const m = opts().merge(
      {
        connectivityPrompt: 'agreed', connectivityConsentAt: 9, relayConsentAt: 9, connectivityConsentVersion: B33_VERSION,
        connectivityExplicitOff: ['community', 'courier'], helpMyGroupsEnabled: true, communityRelayEnabled: false, friendCourierRelayEnabled: false,
        groupMailbox: true, stationMode: false, internetBridgeEnabled: true, bridgeAllowCellular: true,
      },
      { ...useAppStore.getState() },
    );
    expect(m.connectivityPrompt).toBe('pending');
    expect([m.groupRelayEnabled, m.communityRelayEnabled, m.helpMyGroupsEnabled, m.emergencyRelayEnabled]).toEqual([false, false, false, false]);
    useAppStore.setState(m, true);
    const p = currentConsentPreset();
    // Help my groups -> Internet gateway (saved ON); community relay -> Offline community relay (saved OFF); courier OFF.
    expect([p.helpGroups, p.community, p.courier, p.mailbox]).toEqual([true, false, false, true]);
    // NEW controls: proposed ON, not agreed.
    expect([p.groupRelay, p.emergency]).toEqual([true, true]);
  });

  it('a B3.3 refusal stays a refusal (not asked again, every control off)', () => {
    const m = opts().merge(
      { connectivityPrompt: 'declined', connectivityConsentAt: null, relayConsentAt: null, connectivityExplicitOff: ['helpGroups'], groupMailbox: false },
      { ...useAppStore.getState() },
    );
    expect(m.connectivityPrompt).toBe('declined');
    expect([m.groupRelayEnabled, m.communityRelayEnabled, m.helpMyGroupsEnabled, m.emergencyRelayEnabled]).toEqual([false, false, false, false]);
  });

  it('a B3.4 agreement is kept with its four choices', () => {
    const m = opts().merge(
      {
        connectivityPrompt: 'agreed', connectivityConsentAt: 9, relayConsentAt: 9, connectivityConsentVersion: CONNECTIVITY_CONSENT_VERSION,
        connectivityExplicitOff: ['groupRelay'], groupRelayEnabled: false, emergencyRelayEnabled: true, helpMyGroupsEnabled: false, communityRelayEnabled: true,
      },
      { ...useAppStore.getState() },
    );
    expect(m.connectivityPrompt).toBe('agreed');
    expect([m.groupRelayEnabled, m.communityRelayEnabled, m.helpMyGroupsEnabled, m.emergencyRelayEnabled]).toEqual([false, true, false, true]);
  });

  it('a B3.4 agreement to a later-bumped version keeps its OFF choices for the new controls', () => {
    const m = opts().merge(
      {
        connectivityPrompt: 'agreed', connectivityConsentAt: 9, relayConsentAt: 9, connectivityConsentVersion: CONNECTIVITY_CONSENT_VERSION,
        connectivityExplicitOff: [], groupRelayEnabled: false, emergencyRelayEnabled: true, helpMyGroupsEnabled: true, communityRelayEnabled: true, friendCourierRelayEnabled: true, stationMode: true,
      },
      { ...useAppStore.getState() },
    );
    // simulate the next bump by merging the same blob under another current version
    const { mergeConnectivityConsent, mergeRelayConsent } = jest.requireActual('@/store/useAppStore');
    const blob = { connectivityPrompt: 'agreed', connectivityConsentAt: 9, relayConsentAt: 9, connectivityConsentVersion: CONNECTIVITY_CONSENT_VERSION, connectivityExplicitOff: [], groupRelayEnabled: false, emergencyRelayEnabled: true, helpMyGroupsEnabled: true, communityRelayEnabled: true, friendCourierRelayEnabled: true, stationMode: true };
    const r = mergeConnectivityConsent(blob, mergeRelayConsent(blob), 'some-later-version');
    expect(m.connectivityPrompt).toBe('agreed');
    expect(r.connectivityPrompt).toBe('pending');
    expect(r.connectivityExplicitOff).toContain('groupRelay');
    expect(r.connectivityExplicitOff).not.toContain('emergency');
  });

  it('a pending blob with a control saved ON but no consent does not run it', () => {
    const m = opts().merge({ connectivityPrompt: 'pending', connectivityConsentAt: null, relayConsentAt: null, groupRelayEnabled: true, emergencyRelayEnabled: true }, { ...useAppStore.getState() });
    expect([m.groupRelayEnabled, m.emergencyRelayEnabled]).toEqual([false, false]);
  });

  it('after Agree on the update screen the ledger gate opens for the chosen controls only', async () => {
    const l = await initVolunteerLedger(mem());
    l.giveConsent(B33_VERSION);
    setVolunteerEnvironment({ netClass: 'cellular', batteryPct: 80, charging: false });
    useAppStore.setState({ helpMyGroupsEnabled: true });
    expect(relayControlAllowed('internetGateway')).toBe(false); // consent_outdated
    agreeConnectivityConsent({ ...allOn, groupRelay: false });
    volunteerLedger()!.giveConsent(CONNECTIVITY_CONSENT_VERSION);
    expect(relayControlsState()).toEqual({ groupRelay: false, communityRelay: true, internetGateway: true, emergencyRelay: true });
  });
});
