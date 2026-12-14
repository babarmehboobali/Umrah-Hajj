/**
 * B3.3 (device G3: forwarding continued at 35 % for 80 s, and after a restart at 35 % stayed paused at 80 % until the
 * next restart). expo-battery's level listener fires on Android only on ACTION_BATTERY_LOW / OKAY, so the volunteer
 * battery minimum must come from a level read on a short timer: forwarding pauses within seconds below the minimum and
 * resumes when the level is back, with no restart. The engine follows the same readings (bridge tier, duty cycle).
 */
jest.mock('expo-battery', () => ({ BatteryState: { UNKNOWN: 0, UNPLUGGED: 1, CHARGING: 2, FULL: 3 } }), { virtual: true });
import * as fs from 'fs';
import * as path from 'path';
import { BATTERY_POLL_MS, startSystemBatteryWatch, subscribeSystemBattery, resetSystemBatteryForTests } from '@/features/connectivity/systemBattery';
import { allowVolunteerData, initVolunteerLedger, resetVolunteerLedgerForTests, setVolunteerEnvironment, volunteerRadioAllowed } from '@/mesh/relayAccounting/volunteerLedger';

function memKv() {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => void m.set(k, v) };
}

beforeEach(() => {
  resetVolunteerLedgerForTests();
  resetSystemBatteryForTests();
});
afterEach(() => jest.useRealTimers());

describe('live battery minimum', () => {
  it('pauses within one poll below 40 % and resumes when the level rises, without a restart', async () => {
    jest.useFakeTimers();
    const l = await initVolunteerLedger(memKv(), { dayKeyOf: () => '2026-12-03' });
    l.giveConsent();
    setVolunteerEnvironment({ netClass: 'unmetered_wifi' });
    let level = { pct: 80, charging: false };
    const stop = startSystemBatteryWatch(async () => level);
    await jest.advanceTimersByTimeAsync(0);
    expect(allowVolunteerData(10, 'up', false).allow).toBe(true);
    level = { pct: 35, charging: false };
    await jest.advanceTimersByTimeAsync(BATTERY_POLL_MS);
    expect(allowVolunteerData(10, 'up', false)).toEqual({ allow: false, reason: 'battery_low' });
    expect(volunteerRadioAllowed()).toBe(false);
    level = { pct: 35, charging: true }; // charging does not lift the minimum (SDK 87cde5e)
    await jest.advanceTimersByTimeAsync(BATTERY_POLL_MS);
    expect(allowVolunteerData(10, 'up', false).allow).toBe(false);
    level = { pct: 80, charging: false };
    await jest.advanceTimersByTimeAsync(BATTERY_POLL_MS);
    expect(allowVolunteerData(10, 'up', false).allow).toBe(true);
    stop();
    expect(BATTERY_POLL_MS).toBeLessThanOrEqual(15_000);
  });

  it('subscribers hear only changes; a failed read keeps the last known reading; stop clears the timer', async () => {
    jest.useFakeTimers();
    const seen: number[] = [];
    const off = subscribeSystemBattery((r) => seen.push(r.pct));
    let level: { pct: number; charging: boolean } | null = { pct: 70, charging: false };
    const stop = startSystemBatteryWatch(async () => {
      if (level === null) throw new Error('no battery service');
      return level;
    });
    await jest.advanceTimersByTimeAsync(0);
    await jest.advanceTimersByTimeAsync(BATTERY_POLL_MS); // same value: no second call
    level = null;
    await jest.advanceTimersByTimeAsync(BATTERY_POLL_MS);
    level = { pct: 50, charging: false };
    await jest.advanceTimersByTimeAsync(BATTERY_POLL_MS);
    expect(seen).toEqual([70, 50]);
    stop();
    off();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('with JS timers paused (background), a volunteer decision refreshes a stale reading', async () => {
    jest.useFakeTimers();
    const l = await initVolunteerLedger(memKv(), { dayKeyOf: () => '2026-12-03' });
    l.giveConsent();
    setVolunteerEnvironment({ netClass: 'unmetered_wifi' });
    let level = { pct: 80, charging: false };
    const reads: number[] = [];
    const stop = startSystemBatteryWatch(async () => {
      reads.push(level.pct);
      return level;
    });
    await jest.advanceTimersByTimeAsync(0);
    level = { pct: 30, charging: false };
    jest.setSystemTime(Date.now() + 60_000); // time passes, but no timer runs
    expect(allowVolunteerData(10, 'up', false).allow).toBe(true); // last reading; triggers a refresh
    await Promise.resolve();
    await Promise.resolve();
    expect(allowVolunteerData(10, 'up', false)).toEqual({ allow: false, reason: 'battery_low' });
    expect(reads).toEqual([80, 30]);
    stop();
  });

  it('wiring: the app starts the watch with the ledger and the engine follows its readings', () => {
    const root = path.join(__dirname, '..');
    const boot = fs.readFileSync(path.join(root, 'src/features/connectivity/volunteerBootstrap.ts'), 'utf8');
    expect(boot).toContain('startSystemBatteryWatch(');
    const engine = fs.readFileSync(path.join(root, 'src/engines/P2PMeshBridge.ts'), 'utf8');
    expect(engine).toContain('subscribeSystemBattery(');
  });
});
