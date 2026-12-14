/**
 * B3.2 (owner clarification 2026-12-02), store side. Replaces the step-3 default-off model:
 * - a first-time consent screen proposes every connectivity / relay toggle ON; the user can switch any off before
 *   'Agree & Continue'; nothing volunteer runs before that consent; declining or closing keeps the user's own
 *   messaging working and forwards nothing for others;
 * - 'help my groups' (gateway forwarding for own-group members) is volunteer forwarding and needs the consent;
 * - migration: earlier explicit choices are kept (a step-3 agreement, a step-3 refusal, an explicit OFF from an older
 *   version); installs that never chose see the new screen.
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
jest.mock('expo-battery', () => ({}));
jest.mock('expo-network', () => ({}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
import { useAppStore, connectivityPreset, APP_CONNECTIVITY_TOGGLES } from '@/store/useAppStore';

type Persist = { merge: (p: unknown, c: unknown) => any; partialize: (s: any) => any };
const opts = (): Persist => (useAppStore as any).persist.getOptions();
const current = () => ({ ...useAppStore.getState() });
const initial = useAppStore.getState();
// B3.4: Offline group relay (groupRelay) and Emergency relay (emergency) are the two new controls.
const ALL_ON = { ownBridge: true, mobileData: true, groupRelay: true, community: true, helpGroups: true, emergency: true, courier: true, mailbox: true, station: true };

afterEach(() => useAppStore.setState(initial, true));

describe('B3.2 fresh install', () => {
  it('asks once; nothing volunteer is on; the own internet bridge works', () => {
    const s = useAppStore.getState();
    expect(s.connectivityPrompt).toBe('pending');
    expect(s.connectivityConsentAt).toBeNull();
    expect(s.helpMyGroupsEnabled).toBe(false);
    expect(s.communityRelayEnabled).toBe(false);
    expect(s.friendCourierRelayEnabled).toBe(false);
    expect(s.internetBridgeEnabled).toBe(true);
    expect(opts().merge(undefined, current()).connectivityPrompt).toBe('pending');
  });

  it('the screen proposes every toggle ON', () => {
    expect(connectivityPreset(useAppStore.getState())).toEqual(ALL_ON);
    expect(APP_CONNECTIVITY_TOGGLES).toEqual(Object.keys(ALL_ON));
  });

  it('volunteer toggles cannot be switched on before consent', () => {
    const s = useAppStore.getState();
    s.setHelpMyGroupsEnabled(true);
    s.setCommunityRelayEnabled(true);
    s.setFriendCourierRelayEnabled(true);
    const n = useAppStore.getState();
    expect([n.helpMyGroupsEnabled, n.communityRelayEnabled, n.friendCourierRelayEnabled]).toEqual([false, false, false]);
  });
});

describe('B3.2 answers', () => {
  it('Agree & Continue applies exactly the chosen toggles and records consent', () => {
    useAppStore.getState().agreeConnectivity({ ...ALL_ON, courier: false, station: false, mobileData: false }, 1_800_000_000_000);
    const s = useAppStore.getState();
    expect(s.connectivityPrompt).toBe('agreed');
    expect(s.connectivityConsentAt).toBe(1_800_000_000_000);
    expect(s.relayConsentAt).toBe(1_800_000_000_000);
    expect([s.helpMyGroupsEnabled, s.communityRelayEnabled, s.friendCourierRelayEnabled, s.groupMailbox, s.stationMode, s.bridgeAllowCellular, s.internetBridgeEnabled])
      .toEqual([true, true, false, true, false, false, true]);
    expect(s.relayKeepPending).toBeNull();
    // Settings may switch a feature back on later without asking again.
    s.setFriendCourierRelayEnabled(true);
    expect(useAppStore.getState().friendCourierRelayEnabled).toBe(true);
    const saved = opts().partialize(useAppStore.getState());
    expect(saved.connectivityPrompt).toBe('agreed');
    expect(saved.helpMyGroupsEnabled).toBe(true);
    expect(saved.connectivityConsentAt).toBe(1_800_000_000_000);
  });

  it('switching the own bridge off on the screen is an explicit user choice', () => {
    useAppStore.getState().agreeConnectivity({ ...ALL_ON, ownBridge: false }, 5);
    expect(useAppStore.getState().internetBridgeEnabled).toBe(false);
    expect(useAppStore.getState().internetBridgeUserOff).toBe(true);
  });

  it('declining or closing: nothing volunteer, own messaging untouched, not asked again', () => {
    useAppStore.setState({ groupMailbox: true, stationMode: true });
    useAppStore.getState().declineConnectivity();
    const s = useAppStore.getState();
    expect(s.connectivityPrompt).toBe('declined');
    expect(s.connectivityConsentAt).toBeNull();
    expect(s.relayConsentAt).toBeNull();
    expect([s.helpMyGroupsEnabled, s.communityRelayEnabled, s.friendCourierRelayEnabled, s.stationMode, s.groupMailbox]).toEqual([false, false, false, false, false]);
    expect(s.internetBridgeEnabled).toBe(true);
    expect(s.relayAdviceDismissed).toBe(true);
  });

  it('withdrawing consent in Settings switches every volunteer feature off', () => {
    useAppStore.getState().agreeConnectivity(ALL_ON, 9);
    useAppStore.getState().withdrawConnectivity();
    const s = useAppStore.getState();
    expect(s.connectivityPrompt).toBe('declined');
    expect(s.connectivityConsentAt).toBeNull();
    expect(s.relayConsentAt).toBeNull();
    expect([s.helpMyGroupsEnabled, s.communityRelayEnabled, s.friendCourierRelayEnabled, s.stationMode]).toEqual([false, false, false, false]);
    expect(s.internetBridgeEnabled).toBe(true);
  });
});

describe('B3.2 migration keeps explicit choices', () => {
  it('B3.3: a step-3 agreement is asked again once (it predates the disclosure); its switches are the proposal', () => {
    // Replaced B3.2 behaviour ('consent carried over, help my groups on, no new screen'): the step-3 sheet did not
    // disclose 100 MB metered, the 5 MB reserve, the 40 % battery minimum or mobile data.
    const m = opts().merge({ relayConsentAt: 7, communityRelayEnabled: true, friendCourierRelayEnabled: false, relayKeepPending: null }, current());
    expect(m.connectivityPrompt).toBe('pending');
    expect(m.connectivityConsentAt).toBeNull();
    expect([m.helpMyGroupsEnabled, m.communityRelayEnabled, m.friendCourierRelayEnabled]).toEqual([false, false, false]);
    expect(connectivityPreset(m)).toMatchObject({ helpGroups: true, community: true, courier: false });
  });

  it('a step-3 refusal is kept: no new screen, nothing volunteer', () => {
    const m = opts().merge({ relayConsentAt: null, relayKeepPending: null, relayAdviceDismissed: true, communityRelayEnabled: false }, current());
    expect(m.connectivityPrompt).toBe('declined');
    expect(m.helpMyGroupsEnabled).toBe(false);
  });

  it('a silent default-ON install parked by step 3 never chose: it sees the new screen with everything proposed ON', () => {
    const m = opts().merge({ communityRelayEnabled: true, friendCourierRelayEnabled: true, onboardingComplete: true }, current());
    expect(m.connectivityPrompt).toBe('pending');
    expect(m.communityRelayEnabled).toBe(false);
    expect(connectivityPreset(m)).toEqual(ALL_ON);
    const b31 = opts().merge({ relayConsentAt: null, relayKeepPending: { community: true, courier: true } }, current());
    expect(b31.connectivityPrompt).toBe('pending');
  });

  it('an explicit OFF from an older version is kept as the proposed value', () => {
    const m = opts().merge({ communityRelayEnabled: false, friendCourierRelayEnabled: false, groupMailbox: false, bridgeAllowCellular: false, internetBridgeEnabled: false, internetBridgeUserOff: true }, current());
    expect(m.connectivityPrompt).toBe('pending');
    expect(connectivityPreset(m)).toEqual({ ...ALL_ON, community: false, courier: false, mailbox: false, mobileData: false, ownBridge: false });
  });

  it('a B3.2 store keeps its answer; volunteer values without consent are fail-closed', () => {
    const kept = opts().merge({ connectivityPrompt: 'declined', connectivityConsentAt: null, relayConsentAt: null, helpMyGroupsEnabled: false }, current());
    expect(kept.connectivityPrompt).toBe('declined');
    const forged = opts().merge({ connectivityPrompt: 'agreed', connectivityConsentAt: null, relayConsentAt: null, helpMyGroupsEnabled: true, communityRelayEnabled: true }, current());
    expect(forged.helpMyGroupsEnabled).toBe(false);
    expect(forged.communityRelayEnabled).toBe(false);
    expect(forged.connectivityPrompt).toBe('pending');
    const bogus = opts().merge({ connectivityPrompt: 'yes please', relayConsentAt: null }, current());
    expect(bogus.connectivityPrompt).toBe('pending');
  });
});
