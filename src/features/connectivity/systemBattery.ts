/**
 * B3.3 (device G3): the live battery reading for the volunteer battery minimum. expo-battery's level listener only
 * fires on Android's ACTION_BATTERY_LOW / ACTION_BATTERY_OKAY broadcasts, so a level crossing 40 % went unnoticed until
 * a restart. This reads the level and charging state on a short timer (and once at start), feeds the volunteer ledger
 * (setVolunteerEnvironment) on every change, and tells subscribers (the mesh engine: bridge tier, duty cycle,
 * telemetry). A failed read keeps the last known value; before the first good read the ledger stays battery_unknown
 * (fail closed).
 */
import * as Battery from 'expo-battery';
import { setVolunteerBatteryRefreshHook, setVolunteerEnvironment, setVolunteerPowerSaver } from '@/mesh/relayAccounting/volunteerLedger';

export interface BatteryReading {
  pct: number;
  charging: boolean;
}
export type BatteryReader = () => Promise<BatteryReading | null>;

/** Forwarding pauses within this many milliseconds of the level dropping below the minimum. */
export const BATTERY_POLL_MS = 10_000;

let last: BatteryReading | null = null;
const subscribers = new Set<(r: BatteryReading) => void>();

export async function readExpoBattery(): Promise<BatteryReading | null> {
  const lvl = await Battery.getBatteryLevelAsync();
  if (typeof lvl !== 'number' || !Number.isFinite(lvl) || lvl < 0) return null;
  const st = await Battery.getBatteryStateAsync();
  return { pct: Math.round(lvl * 100), charging: st === Battery.BatteryState.CHARGING || st === Battery.BatteryState.FULL };
}

/** Applies one reading (also used by the engine's own battery listeners). Returns whether it changed anything. */
export function noteSystemBattery(r: BatteryReading): boolean {
  if (!Number.isFinite(r.pct) || r.pct < 0 || r.pct > 100) return false;
  if (last && last.pct === r.pct && last.charging === r.charging) return false;
  last = { pct: r.pct, charging: r.charging };
  setVolunteerEnvironment({ batteryPct: r.pct, charging: r.charging });
  for (const fn of [...subscribers]) {
    try {
      fn({ ...last });
    } catch {
      /* a subscriber must not stop the watch */
    }
  }
  return true;
}

export function lastSystemBattery(): BatteryReading | null {
  return last ? { ...last } : null;
}

export function subscribeSystemBattery(fn: (r: BatteryReading) => void): () => void {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
}

/** Starts the timer (read now, then every BATTERY_POLL_MS). Returns stop. */
export function startSystemBatteryWatch(read: BatteryReader = readExpoBattery, intervalMs: number = BATTERY_POLL_MS): () => void {
  let stopped = false;
  let inFlight = false;
  let lastReadAt = 0;
  const once = async () => {
    if (stopped || inFlight) return;
    inFlight = true;
    lastReadAt = Date.now();
    try {
      const r = await read();
      if (!stopped && r) noteSystemBattery(r);
    } catch {
      /* keep the last known reading */
    } finally {
      inFlight = false;
    }
  };
  void once();
  const timer = setInterval(() => void once(), intervalMs);
  // B3.3: JS timers pause in the background on Android, but a volunteer decision still runs (a WebSocket or radio
  // event): a reading older than the interval is refreshed then (the decision after it uses the fresh value).
  setVolunteerBatteryRefreshHook(() => {
    const age = Date.now() - lastReadAt;
    if (age >= intervalMs || age < 0) void once();
  });
  return () => {
    stopped = true;
    clearInterval(timer);
    setVolunteerBatteryRefreshHook(null);
  };
}

/**
 * B3.4 PS (owner decision OD-3): Power Saver. On Android expo-battery reads PowerManager.isPowerSaveMode and listens to
 * the android.os.action.POWER_SAVE_MODE_CHANGED broadcast; on iOS it reads Low Power Mode and its change notification.
 * The state is read at start, on every change event, and on the battery timer (an event missed while JS was paused is
 * caught up), and fed to the volunteer gate (setVolunteerPowerSaver). A failed read keeps the last state.
 */
export interface PowerSaverSource {
  read: () => Promise<boolean>;
  subscribe: (fn: (e: { lowPowerMode: boolean }) => void) => () => void;
  intervalMs?: number;
}

const expoPowerSaver: PowerSaverSource = {
  read: () => Battery.isLowPowerModeEnabledAsync(),
  subscribe: (fn) => {
    const sub = Battery.addLowPowerModeListener((e) => fn({ lowPowerMode: e.lowPowerMode === true }));
    return () => sub.remove();
  },
};

export function startPowerSaverWatch(src: PowerSaverSource = expoPowerSaver): () => void {
  let stopped = false;
  const read = async () => {
    try {
      const on = await src.read();
      if (!stopped) setVolunteerPowerSaver(on === true);
    } catch {
      /* keep the last state */
    }
  };
  void read();
  let unsub: () => void = () => undefined;
  try {
    unsub = src.subscribe((e) => {
      if (!stopped) setVolunteerPowerSaver(e.lowPowerMode === true);
    });
  } catch {
    /* the timer still reads it */
  }
  const timer = setInterval(() => void read(), src.intervalMs ?? BATTERY_POLL_MS);
  return () => {
    stopped = true;
    clearInterval(timer);
    unsub();
  };
}

/** Tests only. */
export function resetSystemBatteryForTests(): void {
  last = null;
  subscribers.clear();
}
