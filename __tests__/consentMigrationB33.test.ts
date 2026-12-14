/**
 * B3.3 consent migration and seeding (device F1 on Hajj and RoamMesh; review: step-3 agreements carried over silently).
 * - The consent version is bumped: an agreement to an earlier disclosure (the step-3 relay sheet, which did not say
 *   100 MB metered / 5 MB SOS reserve / 40 % battery also while charging / mobile data, or the 2026-12-02 screen) is
 *   asked again once instead of carried over. Nothing volunteer runs meanwhile.
 * - The screen pre-fills each switch from the user's SAVED explicit choice where one exists and proposes ON only where
 *   the user never chose. Agree records every switch as a choice; Settings switches record theirs; decline and
 *   withdraw turn features off WITHOUT overwriting the choices.
 * - The Review sheet (Settings) seeds the same way; only a switch the user tapped to turn on is proposed ON.
 * - Help my groups shows as paused while Stop All is on.
 * - Withdraw rule (both apps): the group mailbox keeps other members' frames for them, so it is volunteer carriage:
 *   Withdraw switches it OFF (like every helping switch) and does not record that as the user's choice.
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
jest.mock('expo-battery', () => ({}));
jest.mock('expo-network', () => ({}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
jest.mock('@/engines/MeshSession', () => ({ applyVolunteerSettingsToEngine: jest.fn(), setCommunityRelayFromSettings: jest.fn(async () => undefined) }));
jest.mock('@/engines/P2PMeshBridge', () => ({ p2pMeshController: { setInternetBridge: jest.fn(), setBridgeAllowCellular: jest.fn() } }));
import { useAppStore } from '@/store/useAppStore';
import { useInteropStore } from '@/interop/useInteropStore';
import {
  agreeConnectivityConsent,
  consentSheetSeed,
  currentConsentPreset,
  reconcileConnectivityConsent,
  withdrawConnectivityConsent,
} from '@/features/connectivity/connectivityConsent';
import { CONNECTIVITY_CONSENT_VERSION, initVolunteerLedger, resetVolunteerLedgerForTests, volunteerLedger } from '@/mesh/relayAccounting/volunteerLedger';
import { helpGroupsDisplay } from '@/features/connectivity/volunteerDisplay';
import { connectivityStrings } from '@/i18n/connectivityStrings';

type Persist = { merge: (p: unknown, c: unknown) => any };
const opts = (): Persist => (useAppStore as any).persist.getOptions();
const iopts = (): Persist => (useInteropStore as any).persist.getOptions();
const app0 = useAppStore.getState();
const interop0 = useInteropStore.getState();
const mem = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => void m.set(k, v) };
};

beforeEach(() => {
  useAppStore.setState(app0, true);
  useInteropStore.setState(interop0, true);
  resetVolunteerLedgerForTests();
});

describe('the consent version is bumped', () => {
  it('the 2026-12-02 disclosure is no longer current', () => {
    expect(CONNECTIVITY_CONSENT_VERSION).not.toBe('hajj-connectivity-2026-12-02');
  });

  it('the disclosure states the B3.3 terms (40 % also while charging, 5 MB emergency reserve) in en/ar/ur', () => {
    const en = connectivityStrings('en').consentDisclosures.join(' ');
    expect(en).not.toMatch(/unless the phone is charging/);
    expect(en).toMatch(/also while charging/);
    expect(en).toMatch(/5 MB/);
    for (const lang of ['ar', 'ur']) {
      const d = connectivityStrings(lang).consentDisclosures.join(' ');
      expect(d).toMatch(/5/);
      expect(d).not.toBe(en);
    }
  });
});

describe('migration: an earlier agreement is asked again, with the saved choices', () => {
  it('a step-3 agreement (no B3.2 screen seen): the screen shows once; nothing volunteer runs meanwhile', () => {
    const m = opts().merge(
      { relayConsentAt: 7, relayKeepPending: null, communityRelayEnabled: true, friendCourierRelayEnabled: false, groupMailbox: false, bridgeAllowCellular: true },
      { ...useAppStore.getState() },
    );
    expect(m.connectivityPrompt).toBe('pending');
    expect(m.connectivityConsentAt).toBeNull();
    expect(m.relayConsentAt).toBeNull();
    expect([m.helpMyGroupsEnabled, m.communityRelayEnabled, m.friendCourierRelayEnabled]).toEqual([false, false, false]);
    useAppStore.setState(m, true);
    const p = currentConsentPreset();
    // saved explicit choices: community ON, courier OFF, mailbox OFF; never chose: help my groups, station -> ON
    expect([p.community, p.courier, p.mailbox, p.helpGroups, p.station, p.mobileData]).toEqual([true, false, false, true, true, true]);
  });

  it('a B3.2 agreement to the older version: asked again, and every switch it had saved is its choice', () => {
    const m = opts().merge(
      {
        connectivityPrompt: 'agreed', connectivityConsentAt: 9, relayConsentAt: 9, connectivityExplicitOff: [],
        helpMyGroupsEnabled: true, communityRelayEnabled: false, friendCourierRelayEnabled: true, groupMailbox: true, stationMode: false,
        internetBridgeEnabled: true, internetBridgeUserOff: false, bridgeAllowCellular: true,
      },
      { ...useAppStore.getState() },
    );
    expect(m.connectivityPrompt).toBe('pending');
    useAppStore.setState(m, true);
    const p = currentConsentPreset();
    expect([p.helpGroups, p.community, p.courier, p.mailbox, p.station]).toEqual([true, false, true, true, false]);
  });

  it('an agreement to the current version is kept', () => {
    const m = opts().merge(
      { connectivityPrompt: 'agreed', connectivityConsentAt: 9, relayConsentAt: 9, connectivityConsentVersion: CONNECTIVITY_CONSENT_VERSION, helpMyGroupsEnabled: true, communityRelayEnabled: true },
      { ...useAppStore.getState() },
    );
    expect(m.connectivityPrompt).toBe('agreed');
    expect(m.helpMyGroupsEnabled).toBe(true);
  });

  it('start-up: a ledger consent to the older version is not shown as a withdrawal while the screen is pending', async () => {
    const l = await initVolunteerLedger(mem());
    l.giveConsent('hajj-connectivity-2026-12-02');
    useAppStore.setState({ connectivityPrompt: 'pending', connectivityConsentAt: null, relayConsentAt: null });
    reconcileConnectivityConsent();
    expect(l.state().pausedReason).toBe('consent_outdated');
    expect(l.consent().withdrawnAt).toBeNull();
  });

  it('start-up: a store agreement is written to a fresh ledger only for the current version', async () => {
    useAppStore.setState({ connectivityPrompt: 'agreed', connectivityConsentAt: 7, relayConsentAt: 7, connectivityConsentVersion: 'hajj-connectivity-2026-12-02' });
    await initVolunteerLedger(mem());
    reconcileConnectivityConsent();
    expect(volunteerLedger()!.consent().given).toBe(false);
    expect(useAppStore.getState().connectivityPrompt).toBe('pending');
  });
});

describe('saved explicit choices', () => {
  it('Agree records every switch; Withdraw turns them off without overwriting; the screen then proposes the choices', () => {
    agreeConnectivityConsent({ ...currentConsentPreset(), mailbox: false, courier: false, nostr: false }, 1000);
    expect(useAppStore.getState().connectivityConsentVersion).toBe(CONNECTIVITY_CONSENT_VERSION);
    withdrawConnectivityConsent();
    const s = useAppStore.getState();
    expect([s.groupMailbox, s.communityRelayEnabled, s.helpMyGroupsEnabled]).toEqual([false, false, false]); // withdraw rule
    const p = consentSheetSeed();
    expect([p.mailbox, p.courier, p.nostr, p.community, p.helpGroups, p.bitchat]).toEqual([false, false, false, true, true, true]);
  });

  it('a Settings switch records the choice (OFF stays OFF on the next screen; ON again clears it)', () => {
    agreeConnectivityConsent(currentConsentPreset(), 1000);
    useAppStore.getState().setGroupMailbox(false);
    useAppStore.getState().setStationMode(false);
    expect([consentSheetSeed().mailbox, consentSheetSeed().station]).toEqual([false, false]);
    useAppStore.getState().setGroupMailbox(true);
    expect(consentSheetSeed().mailbox).toBe(true);
    useInteropStore.getState().setNetwork('nostr', false);
    expect(consentSheetSeed().nostr).toBe(false);
  });

  it('the interop explicit OFFs survive a restart', () => {
    agreeConnectivityConsent({ ...currentConsentPreset(), nostr: false }, 1000);
    const saved = JSON.parse(JSON.stringify({ flags: useInteropStore.getState().flags, consentModel: 2, explicitOff: useInteropStore.getState().explicitOff }));
    const m = iopts().merge(saved, { ...useInteropStore.getState() });
    expect(m.explicitOff).toContain('nostr');
  });
});

describe('the Review sheet seeds from the saved choices', () => {
  it('Review proposes community OFF when the user had it OFF; tapping the community switch proposes it ON', () => {
    agreeConnectivityConsent({ ...currentConsentPreset(), community: false, courier: false }, 1000);
    expect(consentSheetSeed().community).toBe(false);
    expect(consentSheetSeed('community').community).toBe(true);
    expect(consentSheetSeed('courier')).toMatchObject({ community: true, courier: true });
  });
});

describe('Help my groups under Stop All', () => {
  it('shows as paused (off, disabled, with the reason) while Stop All is on', () => {
    const s = connectivityStrings('en');
    expect(helpGroupsDisplay(true, false, s)).toEqual({ value: true, disabled: false, note: null });
    const d = helpGroupsDisplay(true, true, s);
    expect(d.value).toBe(false);
    expect(d.disabled).toBe(true);
    expect(d.note).toContain(s.volReason.stopped_by_user);
  });
});

describe('UI wiring', () => {
  const fs = require('fs') as typeof import('fs');
  const path = require('path') as typeof import('path');
  const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  it('both sheets seed with consentSheetSeed; the Review button passes no request; Stop All shows Help my groups paused', () => {
    const sheet = read('src/components/mesh/RelayConsentSheet.tsx');
    expect(sheet).toContain('consentSheetSeed(request)');
    expect(sheet).not.toContain('overrides');
    const card = read('src/components/mesh/VolunteerRelayCard.tsx');
    expect(card).toContain('onPress={() => onReviewConsent()}');
    expect(card).not.toContain('onPress={onReviewConsent}');
    // B3.4 RC (owner defect report): the four switches moved to the relay section; each shows the SAVED choice and,
    // next to it, its status (Stop All among them) instead of switching itself off (was helpGroupsDisplay here).
    const section = read('src/components/mesh/RelayControlsSection.tsx');
    expect(section).toMatch(/value=\{saved\}/);
    expect(section).toMatch(/liveRelayControlStatus\(c, /);
    expect(section).toMatch(/if \(v && st\.relayConsentAt === null\) return onReviewConsent\(k\);/);
    const settings = read('app/(modals)/settings.tsx');
    expect(settings).toContain('<RelayControlsSection onReviewConsent={(request) => openConsent(request)} />');
    expect(settings).toContain('request={consentRequest}');
  });
});
