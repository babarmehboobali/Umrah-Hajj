/**
 * B3.4 policy fixes, RC (owner defect report RELAY_CONTROLS_DEFECT_REPORT_2026-12-03): every combination of the four
 * independent volunteer switches (16) crossed with Stop All, battery below 40 % (charging), Power Saver, no internet,
 * data limit reached and the release security hold, through the REAL vendored ledger and relay gates. Each control
 * shows exactly one operational status (precedence in relayControlStatus.ts), separate from its saved On/Off
 * preference, and forwarding is allowed exactly when the status is Active.
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
jest.mock('expo-battery', () => ({}));
jest.mock('expo-network', () => ({}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
jest.mock('@/engines/MeshSession', () => ({ applyVolunteerSettingsToEngine: jest.fn(), setCommunityRelayFromSettings: jest.fn(async () => undefined) }));
jest.mock('@/engines/P2PMeshBridge', () => ({ p2pMeshController: { setInternetBridge: jest.fn(), setBridgeAllowCellular: jest.fn() } }));
import { useAppStore } from '@/store/useAppStore';
import { agreeConnectivityConsent, currentConsentPreset } from '@/features/connectivity/connectivityConsent';
import { allowVolunteerData, CONNECTIVITY_CONSENT_VERSION, initVolunteerLedger, resetVolunteerLedgerForTests, setVolunteerEnvironment, setVolunteerPowerSaver, volunteerLedger } from '@/mesh/relayAccounting/volunteerLedger';
import { RELAY_CONTROLS, relayControlAllowed, type RelayControl } from '@/mesh/relayControls';
import { liveRelayControlStatus, personalInternetStatus, RELAY_STATUS_PRECEDENCE, relayControlStatus, type RelayControlStatus, type RelayStatusInput } from '@/features/connectivity/relayControlStatus';
import { b34pStrings } from '@/i18n/b34pStrings';
import { MB } from '@/mesh/relayAccounting/relayAccounting';

const app0 = useAppStore.getState();
const mem = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => void m.set(k, v) };
};

type Condition = 'none' | 'stopAll' | 'battery39' | 'powerSaver' | 'noInternet' | 'dataLimit' | 'hold';
const CONDITIONS: Condition[] = ['none', 'stopAll', 'battery39', 'powerSaver', 'noInternet', 'dataLimit', 'hold'];

/** The status each control must show for a switch state and one condition. */
function expected(c: RelayControl, on: boolean, cond: Condition): RelayControlStatus {
  if (!on) return 'disabled';
  const internet = c === 'internetGateway';
  switch (cond) {
    case 'stopAll':
      return 'stop_all';
    case 'battery39':
    case 'powerSaver':
      return 'battery_paused';
    case 'hold':
      return internet ? 'temporarily_unavailable' : 'active';
    case 'noInternet':
      return internet ? 'no_internet' : 'active';
    case 'dataLimit':
      return internet ? 'data_limit' : 'active';
    default:
      return 'active';
  }
}

async function setUp(mask: number, cond: Condition): Promise<{ online: boolean; securityHold: boolean }> {
  useAppStore.setState(app0, true);
  resetVolunteerLedgerForTests();
  const l = await initVolunteerLedger(mem());
  const on = { groupRelay: (mask & 1) !== 0, community: (mask & 2) !== 0, helpGroups: (mask & 4) !== 0, emergency: (mask & 8) !== 0 };
  agreeConnectivityConsent({ ...currentConsentPreset(), ...on, courier: false, mailbox: false, station: false, bitchat: false, bitchatTunnel: false, nostr: false }, 1);
  l.giveConsent(CONNECTIVITY_CONSENT_VERSION);
  setVolunteerEnvironment({ netClass: cond === 'dataLimit' ? 'cellular' : 'unmetered_wifi', batteryPct: cond === 'battery39' ? 39 : 90, charging: cond === 'battery39' });
  setVolunteerPowerSaver(cond === 'powerSaver');
  if (cond === 'stopAll') l.stopAll();
  if (cond === 'dataLimit') l.setLimits({ meteredDailyBytes: 0 });
  return { online: cond !== 'noInternet', securityHold: cond === 'hold' };
}

/** Is forwarding actually allowed by the real gates (the internet gateway also needs internet, no hold, allowance)? */
function forwarding(c: RelayControl, env: { online: boolean; securityHold: boolean }): boolean {
  if (c !== 'internetGateway') return relayControlAllowed(c);
  return relayControlAllowed(c) && env.online && !env.securityHold && allowVolunteerData(1_000, 'up', false).allow;
}

afterEach(() => setVolunteerPowerSaver(false));

describe('RC: the precedence when several conditions apply', () => {
  const base: RelayStatusInput = { switchOn: true, consentValid: true, stopped: false, ledgerUnavailable: false, batteryPaused: false, powerSaver: false, online: true, dataLimitReached: false, securityHold: false, personalInternetOn: true };
  it('is Disabled > Awaiting consent > Stop All > Temporarily unavailable > Battery paused > No internet > Data limit > Active', () => {
    expect(RELAY_STATUS_PRECEDENCE).toEqual(['disabled', 'awaiting_consent', 'stop_all', 'temporarily_unavailable', 'battery_paused', 'no_internet', 'data_limit', 'active']);
    const all: RelayStatusInput = { switchOn: false, consentValid: false, stopped: true, ledgerUnavailable: false, batteryPaused: true, powerSaver: true, online: false, dataLimitReached: true, securityHold: true, personalInternetOn: true };
    const g = (i: Partial<RelayStatusInput>) => relayControlStatus('internetGateway', { ...all, ...i }).status;
    expect(g({})).toBe('disabled');
    expect(g({ switchOn: true })).toBe('awaiting_consent');
    expect(g({ switchOn: true, consentValid: true })).toBe('stop_all');
    expect(g({ switchOn: true, consentValid: true, stopped: false })).toBe('temporarily_unavailable');
    expect(g({ switchOn: true, consentValid: true, stopped: false, securityHold: false })).toBe('battery_paused');
    expect(g({ switchOn: true, consentValid: true, stopped: false, securityHold: false, batteryPaused: false, powerSaver: false })).toBe('no_internet');
    expect(g({ switchOn: true, consentValid: true, stopped: false, securityHold: false, batteryPaused: false, powerSaver: false, online: true })).toBe('data_limit');
    expect(relayControlStatus('internetGateway', base).status).toBe('active');
  });

  it('Power Saver maps to Battery paused with its own detail; the hold names its reason', () => {
    expect(relayControlStatus('groupRelay', { ...base, powerSaver: true })).toEqual({ status: 'battery_paused', detail: 'power_saver' });
    expect(relayControlStatus('groupRelay', { ...base, batteryPaused: true })).toEqual({ status: 'battery_paused', detail: 'battery_floor' });
    expect(relayControlStatus('internetGateway', { ...base, securityHold: true })).toEqual({ status: 'temporarily_unavailable', detail: 'security_hold' });
    expect(relayControlStatus('internetGateway', { ...base, personalInternetOn: false })).toEqual({ status: 'temporarily_unavailable', detail: 'own_internet_off' });
    // The radio controls never depend on the internet, the hold or the data allowance.
    for (const c of ['groupRelay', 'communityRelay', 'emergencyRelay'] as const) {
      expect(relayControlStatus(c, { ...base, securityHold: true, online: false, dataLimitReached: true, personalInternetOn: false }).status).toBe('active');
    }
  });

  it('personal internet communication has its own status, independent of every volunteer control', () => {
    expect(personalInternetStatus({ switchOn: true, securityHold: true, online: true })).toBe('temporarily_unavailable');
    expect(personalInternetStatus({ switchOn: true, securityHold: false, online: false })).toBe('no_internet');
    expect(personalInternetStatus({ switchOn: true, securityHold: false, online: true })).toBe('active');
    expect(personalInternetStatus({ switchOn: false, securityHold: false, online: true })).toBe('disabled');
  });

  it('every status has text in en, ar and ur', () => {
    for (const lang of ['en', 'ar', 'ur'] as const) {
      const s = b34pStrings(lang);
      for (const st of RELAY_STATUS_PRECEDENCE) expect(s.status[st].length).toBeGreaterThan(1);
      expect(s.holdExplain.length).toBeGreaterThan(20);
    }
    expect(b34pStrings('en').holdExplain).toMatch(/switched off in this version until per-phone security keys are in service/);
  });
});

describe('RC: 16 switch combinations x Stop All, battery < 40 % (charging), Power Saver, no internet, data limit, hold', () => {
  for (let mask = 0; mask < 16; mask += 1) {
    for (const cond of CONDITIONS) {
      it(`switches ${mask.toString(2).padStart(4, '0')} under ${cond}: right status, and forwarding exactly when Active`, async () => {
        const env = await setUp(mask, cond);
        const ons: Record<RelayControl, boolean> = { groupRelay: (mask & 1) !== 0, communityRelay: (mask & 2) !== 0, internetGateway: (mask & 4) !== 0, emergencyRelay: (mask & 8) !== 0 };
        for (const c of RELAY_CONTROLS) {
          const { status } = liveRelayControlStatus(c, { ...env, personalInternetOn: true });
          expect([c, status]).toEqual([c, expected(c, ons[c], cond)]);
          expect([c, forwarding(c, env)]).toEqual([c, status === 'active']);
        }
      });
    }
  }
});

describe('RC: fresh install, consent given, consent declined', () => {
  beforeEach(async () => {
    useAppStore.setState(app0, true);
    resetVolunteerLedgerForTests();
    await initVolunteerLedger(mem());
    setVolunteerEnvironment({ netClass: 'unmetered_wifi', batteryPct: 90, charging: false });
  });

  it('fresh install: all four proposed ON on the screen; each shows Disabled (saved off) and nothing forwards', () => {
    const p = currentConsentPreset();
    expect([p.groupRelay, p.community, p.helpGroups, p.emergency]).toEqual([true, true, true, true]);
    for (const c of RELAY_CONTROLS) {
      expect(liveRelayControlStatus(c, { online: true, securityHold: false }).status).toBe('disabled');
      expect(relayControlAllowed(c)).toBe(false);
    }
  });

  it('consent given with all four: Active (the Internet gateway Temporarily unavailable under the hold)', () => {
    agreeConnectivityConsent({ ...currentConsentPreset(), station: false, bitchat: false, bitchatTunnel: false, nostr: false }, 1);
    volunteerLedger()!.giveConsent(CONNECTIVITY_CONSENT_VERSION);
    for (const c of RELAY_CONTROLS) expect(liveRelayControlStatus(c, { online: true, securityHold: false, personalInternetOn: true }).status).toBe('active');
    expect(liveRelayControlStatus('internetGateway', { online: true, securityHold: true, personalInternetOn: true })).toEqual({ status: 'temporarily_unavailable', detail: 'security_hold' });
  });

  it('a switch saved ON whose consent was withdrawn shows Awaiting consent and forwards nothing', () => {
    agreeConnectivityConsent({ ...currentConsentPreset(), station: false, bitchat: false, bitchatTunnel: false, nostr: false }, 1);
    volunteerLedger()!.giveConsent(CONNECTIVITY_CONSENT_VERSION);
    useAppStore.setState({ groupRelayEnabled: true });
    volunteerLedger()!.withdrawConsent();
    expect(liveRelayControlStatus('groupRelay', { online: true, securityHold: false }).status).toBe('awaiting_consent');
    expect(relayControlAllowed('groupRelay')).toBe(false);
  });

  it('a 100 MB allowance used up stops only the Internet gateway', () => {
    agreeConnectivityConsent({ ...currentConsentPreset(), station: false, bitchat: false, bitchatTunnel: false, nostr: false }, 1);
    volunteerLedger()!.giveConsent(CONNECTIVITY_CONSENT_VERSION);
    setVolunteerEnvironment({ netClass: 'cellular' });
    volunteerLedger()!.record(100 * MB, 'up', 'cellular', 'volunteer');
    expect(liveRelayControlStatus('internetGateway', { online: true, securityHold: false, personalInternetOn: true }).status).toBe('data_limit');
    expect(liveRelayControlStatus('groupRelay', { online: true, securityHold: false }).status).toBe('active');
  });
});
