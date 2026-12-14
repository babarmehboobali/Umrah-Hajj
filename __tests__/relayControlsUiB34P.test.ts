/**
 * B3.4 policy fixes, RC + GW (owner defect report RELAY_CONTROLS_DEFECT_REPORT_2026-12-03, INTERNET_BRIDGE_ENABLEMENT,
 * owner decision 'Global relay default': Proposed ON, hold stays).
 *
 * - ONE accessible relay section at the top of Settings > Connections & mesh: own internet messages (separate from
 *   volunteering) and the four volunteer controls, each switch showing the SAVED preference with its operational status
 *   next to it; the Advanced duplicates (community relay, internet bridge) are gone; the volunteer card keeps usage,
 *   limits, Stop All, review and withdrawal without duplicate switches.
 * - The Internet gateway control is never hidden; under INTERNET_BRIDGE_SECURITY_HOLD (stays true) its choice can be
 *   saved and the screens say plainly why it cannot operate (settings, Range features, the consent screen).
 * - GW: the first-time screen proposes the Internet gateway ON with zero forwarding before Agree; Agree enables it; a
 *   saved OFF survives an update. Upgrade from B3.3 and B3.4 stores keeps every saved combination; a restart keeps them.
 * - Smart Courier, the charging station, the group mailbox and BitChat carry are sub-options, not duplicates, and show
 *   Stop All through their parent control's status.
 * - The ad slot collapses to nothing while no ad is loaded, failed or suppressed.
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
jest.mock('expo-battery', () => ({}));
jest.mock('expo-network', () => ({}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
jest.mock('@/engines/MeshSession', () => ({ applyVolunteerSettingsToEngine: jest.fn(), setCommunityRelayFromSettings: jest.fn(async () => undefined) }));
jest.mock('@/engines/P2PMeshBridge', () => ({ p2pMeshController: { setInternetBridge: jest.fn(), setBridgeAllowCellular: jest.fn() } }));
import * as fs from 'fs';
import * as path from 'path';
import { useAppStore } from '@/store/useAppStore';
import { useInteropStore } from '@/interop/useInteropStore';
import { agreeConnectivityConsent, currentConsentPreset, declineConnectivityConsent } from '@/features/connectivity/connectivityConsent';
import { CONNECTIVITY_CONSENT_VERSION, initVolunteerLedger, resetVolunteerLedgerForTests, setVolunteerEnvironment, volunteerLedger } from '@/mesh/relayAccounting/volunteerLedger';
import { RELAY_CONTROLS, relayControlAllowed } from '@/mesh/relayControls';
import { INTERNET_BRIDGE_SECURITY_HOLD, meshInternetBridgePermitted } from '@/config/bridge';
import { relayStatusDetailText, relayUiOnline } from '@/features/connectivity/relayControlStatus';
import { b34pStrings } from '@/i18n/b34pStrings';
import { bannerSlotLayout } from '@/ads/bannerSlotLayout';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
type Persist = { merge: (p: unknown, c: unknown) => any; partialize: (s: unknown) => Record<string, unknown> };
const opts = (): Persist => (useAppStore as any).persist.getOptions();
const app0 = useAppStore.getState();
const interop0 = useInteropStore.getState();
const mem = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => void m.set(k, v) };
};
const B33_VERSION = 'hajj-connectivity-2026-12-03';
const noInterop = { station: false, bitchat: false, bitchatTunnel: false, nostr: false };

beforeEach(() => {
  useAppStore.setState(app0, true);
  useInteropStore.setState(interop0, true);
  resetVolunteerLedgerForTests();
});

describe('RC: one accessible relay section; no duplicate switches; saved preference separate from status', () => {
  const settings = read('app/(modals)/settings.tsx');
  const section = read('src/components/mesh/RelayControlsSection.tsx');
  const card = read('src/components/mesh/VolunteerRelayCard.tsx');
  const conn = settings.slice(settings.indexOf("{sec === 'connections' ? ("), settings.indexOf("{sec === 'notifications' ? ("));

  it('the section is the first thing in Connections & mesh, outside Advanced', () => {
    expect(conn).toMatch(/<RelayControlsSection onReviewConsent=/);
    expect(conn.indexOf('<RelayControlsSection')).toBeLessThan(conn.indexOf('<NetworkCenterCard'));
    expect(conn.indexOf('<RelayControlsSection')).toBeLessThan(conn.indexOf('advancedOpen ? ('));
  });

  it('Advanced no longer has the community relay or internet bridge switches (moved, not duplicated)', () => {
    const adv = conn.slice(conn.indexOf('advancedOpen ? ('));
    expect(adv).not.toMatch(/label=\{strings\.settingsCommunityRelay\}/);
    expect(adv).not.toMatch(/label=\{strings\.settingsInternetBridge\}/);
    expect(card).not.toMatch(/testID=\{`volunteer-\$\{row\.k\}`\}/);
  });

  it('the section shows all four controls and own internet, each switch the saved choice, with a status chip', () => {
    for (const c of ['groupRelay', 'communityRelay', 'internetGateway', 'emergencyRelay']) expect(section).toContain(`{ c: '${c}'`);
    expect(section).toMatch(/testID=\{`relay-switch-\$\{c\}`\} value=\{saved\}/);
    expect(section).toMatch(/chip\(status, `relay-status-\$\{c\}`\)/);
    expect(section).toMatch(/testID="relay-switch-personalInternet"\s+value=\{personalOn\}/);
    // never disabled or hidden by the hold: no `disabled=` on these switches
    const switches = section.match(/<Switch[\s\S]*?\/>/g) ?? [];
    for (const sw of switches) expect(sw).not.toMatch(/disabled=/);
  });

  it('the sub-options left in Advanced show their parent control status (Stop All included)', () => {
    expect(settings).toMatch(/subOptionStatus\('communityRelay'\)/);
    expect(settings).toMatch(/subOptionStatus\('groupRelay'\)/);
  });

  it('Range features: own internet and the Internet gateway are separate rows with real statuses', () => {
    const ncc = read('src/components/mesh/NetworkCenterCard.tsx');
    expect(ncc).not.toMatch(/\{ label: strings\.settingsInternetBridge, on: bridgeEffective/);
    expect(ncc).toMatch(/label: b34\.personalInternetTitle/);
    expect(ncc).toMatch(/toggleLabel\.helpGroups, on: gatewaySt === 'active'/);
  });

  it('helpers: online from the bridge status or the network class; detail texts', () => {
    expect(relayUiOnline('no_internet', 'cellular')).toBe(false);
    expect(relayUiOnline('online', 'unknown')).toBe(true);
    expect(relayUiOnline('not_configured', 'unmetered_wifi')).toBe(true);
    expect(relayUiOnline(null, 'unknown')).toBe(false);
    const s = b34pStrings('en');
    expect(relayStatusDetailText(s, 'security_hold')).toBe(s.holdExplain);
    expect(relayStatusDetailText(s, 'power_saver')).toBe(s.powerSaver);
    expect(relayStatusDetailText(s, null)).toBeNull();
  });
});

describe('RC / GW: the security hold stays; the Internet gateway stays visible and explains why it cannot run', () => {
  it('INTERNET_BRIDGE_SECURITY_HOLD is still true and the release build is not permitted to run the bridge', () => {
    expect(INTERNET_BRIDGE_SECURITY_HOLD).toBe(true);
    expect(meshInternetBridgePermitted()).toBe(false);
  });

  it('the consent screen says so under own internet and the Internet gateway when the hold applies', () => {
    const sheet = read('src/components/mesh/RelayConsentSheet.tsx');
    expect(sheet).toMatch(/const bridgeHeld = !meshInternetBridgePermitted\(\);/);
    expect(sheet).toMatch(/bridgeHeld && \(k === 'ownBridge' \|\| k === 'helpGroups'\)/);
    expect(sheet).toMatch(/b34pStrings\(language\)\.holdExplain/);
  });

  it('own internet messages do not depend on the Internet gateway switch (code path)', () => {
    const bridge = read('src/mesh/InternetBridge.ts');
    // The own-frame path (source 'own' without relayed) never asks the volunteer gate or its controls.
    expect(bridge).toMatch(/const volunteer = !isOwn \|\| opts\?\.relayed === true;/);
    expect(bridge).toMatch(/if \(volunteer && this\.volunteer\.controls && !this\.volunteer\.controls\(/);
    expect(bridge).toMatch(/if \(volunteer && !this\.volunteer\.allow\(frameBytes, 'up', isSos, origin\)\) return false;/);
  });
});

describe('GW: first-time screen proposes the Internet gateway ON; nothing forwards before Agree; saved OFF survives an update', () => {
  it('fresh install: proposed ON, zero forwarding before Agree', async () => {
    await initVolunteerLedger(mem());
    setVolunteerEnvironment({ netClass: 'unmetered_wifi', batteryPct: 90, charging: true });
    expect(currentConsentPreset().helpGroups).toBe(true);
    expect(useAppStore.getState().helpMyGroupsEnabled).toBe(false);
    for (const c of RELAY_CONTROLS) expect(relayControlAllowed(c)).toBe(false);
  });

  it('Agree enables it (and the gate opens)', async () => {
    const l = await initVolunteerLedger(mem());
    setVolunteerEnvironment({ netClass: 'unmetered_wifi', batteryPct: 90, charging: false });
    agreeConnectivityConsent({ ...currentConsentPreset(), ...noInterop }, 1);
    l.giveConsent(CONNECTIVITY_CONSENT_VERSION);
    expect(useAppStore.getState().helpMyGroupsEnabled).toBe(true);
    expect(relayControlAllowed('internetGateway')).toBe(true);
  });

  it('declining keeps it off with nothing forwarded', async () => {
    await initVolunteerLedger(mem());
    declineConnectivityConsent();
    expect(useAppStore.getState().helpMyGroupsEnabled).toBe(false);
    expect(relayControlAllowed('internetGateway')).toBe(false);
  });

  it('a saved explicit OFF survives an update (B3.4 store, current version)', () => {
    agreeConnectivityConsent({ ...currentConsentPreset(), ...noInterop, helpGroups: false }, 1);
    const saved = opts().partialize(useAppStore.getState());
    useAppStore.setState(app0, true);
    const m = opts().merge(JSON.parse(JSON.stringify(saved)), { ...useAppStore.getState() });
    expect(m.helpMyGroupsEnabled).toBe(false);
    expect(m.connectivityPrompt).toBe('agreed');
    expect(m.connectivityExplicitOff).toContain('helpGroups');
  });
});

describe('RC: upgrade and restart keep every saved combination', () => {
  for (let mask = 0; mask < 16; mask += 1) {
    const on = { groupRelay: (mask & 1) !== 0, community: (mask & 2) !== 0, helpGroups: (mask & 4) !== 0, emergency: (mask & 8) !== 0 };
    it(`B3.4 store (agreed, current version) ${mask.toString(2).padStart(4, '0')}: restart / update keeps the four choices`, () => {
      agreeConnectivityConsent({ ...currentConsentPreset(), ...noInterop, ...on }, 1);
      const saved = JSON.parse(JSON.stringify(opts().partialize(useAppStore.getState())));
      useAppStore.setState(app0, true);
      const m = opts().merge(saved, { ...useAppStore.getState() });
      expect([m.groupRelayEnabled, m.communityRelayEnabled, m.helpMyGroupsEnabled, m.emergencyRelayEnabled]).toEqual([on.groupRelay, on.community, on.helpGroups, on.emergency]);
      expect(m.connectivityPrompt).toBe('agreed');
    });
    it(`B3.3 store (older version) community=${on.community} gateway=${on.helpGroups}: choices kept as the proposal, nothing agreed`, () => {
      const off = [...(on.community ? [] : ['community', 'courier']), ...(on.helpGroups ? [] : ['helpGroups'])];
      const m = opts().merge(
        {
          connectivityPrompt: 'agreed', connectivityConsentAt: 9, relayConsentAt: 9, connectivityConsentVersion: B33_VERSION,
          connectivityExplicitOff: off, helpMyGroupsEnabled: on.helpGroups, communityRelayEnabled: on.community, friendCourierRelayEnabled: false,
          groupMailbox: true, stationMode: false, internetBridgeEnabled: true, bridgeAllowCellular: true,
        },
        { ...useAppStore.getState() },
      );
      expect(m.connectivityPrompt).toBe('pending');
      expect([m.groupRelayEnabled, m.communityRelayEnabled, m.helpMyGroupsEnabled, m.emergencyRelayEnabled]).toEqual([false, false, false, false]);
      useAppStore.setState(m, true);
      const p = currentConsentPreset();
      expect([p.community, p.helpGroups]).toEqual([on.community, on.helpGroups]);
      // The controls a B3.3 build never had are proposed, not assumed.
      expect([p.groupRelay, p.emergency]).toEqual([true, true]);
    });
  }

  it('the ledger consent and Stop All survive a restart (persisted by the ledger)', async () => {
    const store = mem();
    const l = await initVolunteerLedger(store);
    l.giveConsent(CONNECTIVITY_CONSENT_VERSION);
    l.stopAll();
    l.flush();
    await new Promise((r) => setTimeout(r, 0));
    resetVolunteerLedgerForTests();
    const again = await initVolunteerLedger(store);
    expect(again.state().stopped).toBe(true);
    expect(again.consent().given).toBe(true);
    expect(volunteerLedger()).toBe(again);
  });
});

describe('RC: the advertisement slot collapses when no ad is loaded', () => {
  const base = { ready: true, known: true, adFree: false, suppressed: false, failed: false, loaded: false };
  it('nothing while not ready, ad-free, suppressed (ad rules) or failed; no frame until an ad has loaded', () => {
    expect(bannerSlotLayout({ ...base, ready: false })).toBe('none');
    expect(bannerSlotLayout({ ...base, known: false })).toBe('none');
    expect(bannerSlotLayout({ ...base, adFree: true })).toBe('none');
    expect(bannerSlotLayout({ ...base, suppressed: true, loaded: true })).toBe('none');
    expect(bannerSlotLayout({ ...base, failed: true })).toBe('none');
    expect(bannerSlotLayout(base)).toBe('loading');
    expect(bannerSlotLayout({ ...base, loaded: true })).toBe('shown');
  });

  it('the frame (eyebrow, borders, padding) is drawn only for a loaded ad; the loading slot reserves no height', () => {
    const slot = read('src/components/ads/BannerAdSlot.tsx');
    const loading = slot.slice(slot.indexOf("if (layout === 'loading') {"), slot.indexOf("  return (\n    <View style={styles.wrap}"));
    expect(loading).not.toMatch(/PlatinumBannerFrame/);
    expect(slot).toMatch(/collapsed: \{ alignItems: 'center', width: '100%' \}/);
    expect(slot).not.toMatch(/opacity: 0/);
  });

  it('every screen with an ad slot keeps its content in a scroll view above it (settings stay reachable)', () => {
    for (const f of ['app/(modals)/settings.tsx', 'app/(modals)/pack-manager.tsx', 'app/(modals)/trip-pass.tsx', 'app/(tabs)/vault.tsx']) {
      const src = read(f);
      expect([f, src.indexOf('<ScrollView') >= 0 && src.indexOf('<ScrollView') < src.indexOf('<BannerAdSlot />')]).toEqual([f, true]);
    }
  });
});
