/**
 * B3.4 policy fixes, PS (owner decision OD-3, OWNER_DECISIONS_GEMINI_TRIAGE_2026-12-03 #1): while Android Power Saver
 * (PowerManager.isPowerSaveMode with its ACTION_POWER_SAVE_MODE_CHANGED broadcast, through expo-battery; iOS Low Power
 * Mode through the same API) is on, ALL volunteer forwarding (all four controls) pauses exactly like the battery-floor
 * pause, through the same app-layer gate (the vendored ledger stays byte-identical). Personal communication is never
 * blocked; frames already held for others are kept and forwarded when Power Saver turns off; the user sees why.
 */
jest.mock('expo-battery', () => ({ getBatteryLevelAsync: jest.fn(async () => 0.8), getBatteryStateAsync: jest.fn(async () => 1), isLowPowerModeEnabledAsync: jest.fn(async () => false), addLowPowerModeListener: jest.fn(() => ({ remove: jest.fn() })), BatteryState: { CHARGING: 2, FULL: 3 } }), { virtual: true });
import {
  allowVolunteerData,
  initVolunteerLedger,
  reserveVolunteerData,
  resetVolunteerLedgerForTests,
  setVolunteerEnvironment,
  setVolunteerPowerSaver,
  subscribeVolunteer,
  volunteerLedger,
  volunteerPowerSaver,
  volunteerRadioAllowed,
  volunteerConsentValid,
} from '@/mesh/relayAccounting/volunteerLedger';
import { relayControlKept, relayControlAllowed } from '@/mesh/relayControls';
import { startPowerSaverWatch } from '@/features/connectivity/systemBattery';
import { volunteerLines } from '@/features/connectivity/volunteerDisplay';
import { connectivityStrings } from '@/i18n/connectivityStrings';
import { useAppStore } from '@/store/useAppStore';

beforeEach(async () => {
  resetVolunteerLedgerForTests();
  const l = await initVolunteerLedger({ getItem: async () => null, setItem: async () => undefined });
  l.giveConsent();
  setVolunteerEnvironment({ netClass: 'unmetered_wifi', batteryPct: 90, charging: true });
  useAppStore.setState({ groupRelayEnabled: true, communityRelayEnabled: true, helpMyGroupsEnabled: true, emergencyRelayEnabled: true } as never);
});

describe('PS: Power Saver pauses all volunteer forwarding like the battery floor', () => {
  it('every volunteer gate refuses while Power Saver is on (SOS and charging included) and opens when it turns off', () => {
    setVolunteerPowerSaver(true);
    expect(volunteerPowerSaver()).toBe(true);
    expect(volunteerRadioAllowed()).toBe(false);
    expect(allowVolunteerData(100, 'up', false)).toEqual({ allow: false, reason: 'power_saver' });
    expect(allowVolunteerData(100, 'up', true)).toEqual({ allow: false, reason: 'power_saver' });
    expect(reserveVolunteerData(100, true)).toBeNull();
    for (const c of ['groupRelay', 'communityRelay', 'internetGateway', 'emergencyRelay'] as const) {
      expect(relayControlAllowed(c)).toBe(false);
      // custody: held frames are kept (switch + consent only)
      expect(relayControlKept(c)).toBe(true);
    }
    expect(volunteerConsentValid()).toBe(true);
    // personal traffic is never asked about
    expect(volunteerLedger()!.canForward({ kind: 'personal' } as never)).toEqual({ allow: true, reason: 'personal' });
    setVolunteerPowerSaver(false);
    expect(volunteerRadioAllowed()).toBe(true);
    expect(allowVolunteerData(100, 'up', true).allow).toBe(true);
    for (const c of ['groupRelay', 'communityRelay', 'internetGateway', 'emergencyRelay'] as const) expect(relayControlAllowed(c)).toBe(true);
  });

  it('subscribers (engine re-apply, the Settings card) hear the change', () => {
    const seen: number[] = [];
    const off = subscribeVolunteer(() => seen.push(1));
    setVolunteerPowerSaver(true);
    setVolunteerPowerSaver(true); // no change, no call
    setVolunteerPowerSaver(false);
    off();
    expect(seen.length).toBe(2);
  });

  it('the Settings card says forwarding is paused because Power Saver is on (en, ar, ur)', () => {
    setVolunteerPowerSaver(true);
    for (const lang of ['en', 'ar', 'ur'] as const) {
      const s = connectivityStrings(lang);
      const lines = volunteerLines(volunteerLedger()!.state(), s, { anyHelperOn: true, appPause: 'power_saver' });
      expect(lines.active).toBe(false);
      expect(lines.status).toContain(s.volReason.power_saver);
      expect(s.volReason.power_saver.length).toBeGreaterThan(5);
    }
    expect(connectivityStrings('ar').volReason.power_saver).not.toBe(connectivityStrings('en').volReason.power_saver);
    expect(connectivityStrings('ur').volReason.power_saver).not.toBe(connectivityStrings('en').volReason.power_saver);
  });

  it('the watch reads the system state at start, on the change event and on the timer', async () => {
    let state = false;
    let listener: ((e: { lowPowerMode: boolean }) => void) | null = null;
    const stop = startPowerSaverWatch({
      read: async () => state,
      subscribe: (fn) => {
        listener = fn;
        return () => {
          listener = null;
        };
      },
      intervalMs: 60_000,
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(volunteerPowerSaver()).toBe(false);
    listener!({ lowPowerMode: true });
    expect(volunteerPowerSaver()).toBe(true);
    state = false;
    listener!({ lowPowerMode: false });
    expect(volunteerPowerSaver()).toBe(false);
    stop();
    expect(listener).toBeNull();
  });
});
