/**
 * B3.3 ledger glue (review findings on the B3.2 ledger):
 * - SDK 87cde5e semantics through the app glue: the 40 % battery minimum also while charging; the 5 MB emergency
 *   reserve is used only after the 100 MB allowance (an early SOS does not eat the reserve); app overrides that are now
 *   the SDK defaults are gone.
 * - reserve / settle / release wrappers (one serialized volunteer operation, actual bytes recorded once).
 * - storage errors reach RelayAccounting: a failed async write is reported as storage_write_failed (and clears when a
 *   write succeeds again); an unreadable key fails closed after a short retry (a single transient error does not).
 * - durability: an SOS record is persisted at once; other counted bytes are persisted by the short flush timer.
 */
jest.mock('@/store/secureKv', () => ({
  secureGetItem: jest.fn(async () => {
    throw new Error('SQLITE_BUSY');
  }),
  secureSetItem: jest.fn(async () => {
    throw new Error('disk full');
  }),
  secureRemoveItem: jest.fn(async () => undefined),
}));

import {
  APP_RELAY_LIMITS,
  LEDGER_STORAGE_KEY,
  allowVolunteerData,
  flushVolunteerLedgerIfDirty,
  initVolunteerLedger,
  recordVolunteerData,
  releaseVolunteerData,
  reserveVolunteerData,
  resetVolunteerLedgerForTests,
  setVolunteerEnvironment,
  settleVolunteerData,
  volunteerState,
} from '@/mesh/relayAccounting/volunteerLedger';
import { DEFAULT_LIMITS, MB } from '@/mesh/relayAccounting/relayAccounting';
import { LEDGER_KV } from '@/mesh/relayAccounting/ledgerKv';
import { volunteerLines } from '@/features/connectivity/volunteerDisplay';
import { connectivityStrings } from '@/i18n/connectivityStrings';

const flush = () => new Promise((r) => setTimeout(r, 0));
let t = Date.UTC(2026, 11, 3, 9, 0, 0);
const clock = { now: () => t };
const dayKeyOf = () => '2026-12-03';

function memKv() {
  const m = new Map<string, string>();
  const ctl = { failWrites: false, failReads: 0, writes: 0 };
  return {
    m,
    ctl,
    getItem: async (k: string) => {
      if (ctl.failReads > 0) {
        ctl.failReads -= 1;
        throw new Error('busy');
      }
      return m.has(k) ? (m.get(k) as string) : null;
    },
    setItem: async (k: string, v: string) => {
      ctl.writes += 1;
      if (ctl.failWrites) throw new Error('disk full');
      m.set(k, v);
    },
  };
}

beforeEach(() => {
  resetVolunteerLedgerForTests();
  t = Date.UTC(2026, 11, 3, 9, 0, 0);
});

describe('SDK 87cde5e through the glue', () => {
  it('no app overrides of values that are now SDK defaults; the owner values hold', async () => {
    expect(Object.keys(APP_RELAY_LIMITS)).toEqual([]);
    expect(DEFAULT_LIMITS.sosMeteredDailyBytes).toBe(5 * MB);
    expect(DEFAULT_LIMITS.allowBelowMinBatteryWhileCharging).toBe(false);
    const l = await initVolunteerLedger(memKv(), { clock, dayKeyOf });
    expect(l.limits()).toMatchObject({ meteredDailyBytes: 100 * MB, unmeteredDailyBytes: null, minBatteryPct: 40, sosMeteredDailyBytes: 5 * MB });
  });

  it('a phone at 12 % on a charger does not volunteer (battery minimum also while charging)', async () => {
    const l = await initVolunteerLedger(memKv(), { clock, dayKeyOf });
    l.giveConsent();
    setVolunteerEnvironment({ netClass: 'unmetered_wifi', batteryPct: 12, charging: true });
    expect(allowVolunteerData(10, 'up', false)).toEqual({ allow: false, reason: 'battery_low' });
    expect(allowVolunteerData(10, 'up', true)).toEqual({ allow: false, reason: 'battery_low' });
  });

  it('SOS carried under the allowance does not use the reserve; the reserve is still there after the 100 MB', async () => {
    const l = await initVolunteerLedger(memKv(), { clock, dayKeyOf });
    l.giveConsent();
    setVolunteerEnvironment({ netClass: 'cellular', batteryPct: 90, charging: false });
    recordVolunteerData(6 * MB, 'up', true, 'p1'); // 6 MB of others' SOS early in the day
    t += 3600_000;
    expect(volunteerState()!.sosReserveUsedBytes).toBe(0);
    // Settings shows the reserve as untouched (the SOS bytes are in the ordinary metered total).
    expect(volunteerLines(volunteerState(), connectivityStrings('en')).sos.startsWith('\u20680 KB\u2069')).toBe(true); // B3.4 UI1: amounts are bidi-isolated
    recordVolunteerData(94 * MB, 'down', false, 'p2'); // the ordinary allowance is now used up
    t += 3600_000;
    expect(allowVolunteerData(10, 'up', false, 'p3')).toEqual({ allow: false, reason: 'allowance_exhausted' });
    expect(allowVolunteerData(10, 'up', true, 'p3')).toEqual({ allow: true, reason: 'volunteer_sos_allowance_exempt' });
  });
});

describe('reserve / settle / release', () => {
  it('one operation at a time; settle records the actual bytes once; release records nothing', async () => {
    const l = await initVolunteerLedger(memKv(), { clock, dayKeyOf });
    l.giveConsent();
    setVolunteerEnvironment({ netClass: 'cellular', batteryPct: 90, charging: false });
    const p = reserveVolunteerData(1000, false, 'p1');
    expect(p).not.toBeNull();
    expect(reserveVolunteerData(10, false, 'p2')).toBeNull(); // serialized
    expect(settleVolunteerData(p!, 1200, 0)).toBe(true);
    expect(settleVolunteerData(p!, 1200, 0)).toBe(false); // once
    expect(volunteerState()!.meteredUsedBytes).toBe(1200);
    const q = reserveVolunteerData(10, false, 'p2');
    expect(releaseVolunteerData(q!)).toBe(true);
    expect(volunteerState()!.meteredUsedBytes).toBe(1200);
  });

  it('a reservation larger than what is left of the allowance is refused (hard cap)', async () => {
    const l = await initVolunteerLedger(memKv(), { clock, dayKeyOf });
    l.giveConsent();
    setVolunteerEnvironment({ netClass: 'cellular', batteryPct: 90, charging: false });
    recordVolunteerData(100 * MB - 100_000, 'down', false, 'p1');
    t += 3600_000;
    expect(reserveVolunteerData(200_000, false, 'p2')).toBeNull();
    expect(reserveVolunteerData(50_000, false, 'p2')).not.toBeNull();
  });

  it('before the ledger loads nothing can be reserved', () => {
    expect(reserveVolunteerData(10, false)).toBeNull();
  });
});

describe('storage errors reach the ledger (fail closed)', () => {
  it('a failed async write is reported as storage_write_failed and clears once a write succeeds', async () => {
    const kv = memKv();
    const l = await initVolunteerLedger(kv, { clock, dayKeyOf });
    l.giveConsent();
    setVolunteerEnvironment({ netClass: 'unmetered_wifi', batteryPct: 90, charging: false });
    await flush();
    kv.ctl.failWrites = true;
    l.stopAll();
    await flush();
    await flush();
    expect(volunteerState()!.storageStatus).toBe('write_failed');
    expect(allowVolunteerData(10, 'up', false).allow).toBe(false);
    kv.ctl.failWrites = false;
    l.resume();
    await flush();
    await flush();
    expect(volunteerState()!.storageStatus).toBe('ok');
    expect(JSON.parse(kv.m.get(LEDGER_STORAGE_KEY)!).stopped).toBe(false);
  });

  it('one transient read error is retried; a persistent one fails closed (storage_corrupt)', async () => {
    const kv = memKv();
    kv.m.set(LEDGER_STORAGE_KEY, 'placeholder');
    // seed a real blob
    const seed = memKv();
    const l0 = await initVolunteerLedger(seed, { clock, dayKeyOf });
    l0.giveConsent();
    l0.flush();
    await flush();
    kv.m.set(LEDGER_STORAGE_KEY, seed.m.get(LEDGER_STORAGE_KEY)!);
    resetVolunteerLedgerForTests();
    kv.ctl.failReads = 1;
    const l1 = await initVolunteerLedger(kv, { clock, dayKeyOf });
    expect(l1.consent().given).toBe(true);
    resetVolunteerLedgerForTests();
    kv.ctl.failReads = 99;
    const l2 = await initVolunteerLedger(kv, { clock, dayKeyOf });
    expect(l2.state().storageStatus).toBe('recovered_from_corrupt');
    expect(l2.consent().given).toBe(false);
  });

  it('the app wires the ledger to a store that does NOT swallow errors', async () => {
    await expect(LEDGER_KV.getItem(LEDGER_STORAGE_KEY)).rejects.toThrow('SQLITE_BUSY');
    await expect(LEDGER_KV.setItem(LEDGER_STORAGE_KEY, '{}')).rejects.toThrow('disk full');
  });
});

describe('durability across a force-stop', () => {
  it('an SOS record is written at once; other bytes are written by the short flush timer', async () => {
    const kv = memKv();
    const l = await initVolunteerLedger(kv, { clock, dayKeyOf });
    l.giveConsent();
    setVolunteerEnvironment({ netClass: 'cellular', batteryPct: 90, charging: false });
    await flush();
    recordVolunteerData(2000, 'up', true, 'p1');
    await flush();
    expect(JSON.parse(kv.m.get(LEDGER_STORAGE_KEY)!).usage.sosMetered).toBe(2000);
    recordVolunteerData(3000, 'up', false, 'p2');
    await flush();
    expect(JSON.parse(kv.m.get(LEDGER_STORAGE_KEY)!).usage.meteredUp).toBe(2000); // below the 64 KB batch
    expect(flushVolunteerLedgerIfDirty()).toBe(true);
    await flush();
    expect(JSON.parse(kv.m.get(LEDGER_STORAGE_KEY)!).usage.meteredUp).toBe(5000);
    const writes = kv.ctl.writes;
    expect(flushVolunteerLedgerIfDirty()).toBe(false); // nothing new: no write
    expect(kv.ctl.writes).toBe(writes);
  });
});
