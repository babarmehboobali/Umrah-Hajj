/**
 * B3.2 ledger glue: app defaults (100 MB metered, unlimited unmetered, 40 % battery, 5 MB emergency reserve), fail-closed
 * before load and without consent, persistence across a restart, unknown network counted as metered, radio carriage
 * gated by consent / Stop All / battery but not by the data allowance.
 */
import {
  APP_RELAY_LIMITS,
  CONNECTIVITY_CONSENT_VERSION,
  LEDGER_STORAGE_KEY,
  allowVolunteerData,
  classifyNetwork,
  initVolunteerLedger,
  recordVolunteerData,
  resetVolunteerLedgerForTests,
  setVolunteerEnvironment,
  volunteerConsentActive,
  volunteerLedger,
  volunteerRadioAllowed,
  volunteerState,
} from '@/mesh/relayAccounting/volunteerLedger';
import { MB } from '@/mesh/relayAccounting/relayAccounting';

function memKv(seed: Record<string, string> = {}) {
  const m = new Map(Object.entries(seed));
  return { m, getItem: async (k: string) => (m.has(k) ? (m.get(k) as string) : null), setItem: async (k: string, v: string) => void m.set(k, v) };
}
const flush = () => new Promise((r) => setTimeout(r, 0));
let t = Date.UTC(2026, 11, 2, 9, 0, 0);
const clock = { now: () => t };
const dayKeyOf = () => '2026-12-02';

beforeEach(() => {
  resetVolunteerLedgerForTests();
  t = Date.UTC(2026, 11, 2, 9, 0, 0);
});

describe('B3.2 volunteer ledger glue', () => {
  it('app defaults match the owner clarification and decision', async () => {
    const l = await initVolunteerLedger(memKv(), { clock, dayKeyOf });
    const lim = l.limits();
    expect(lim.meteredDailyBytes).toBe(100 * MB);
    expect(lim.unmeteredDailyBytes).toBeNull();
    expect(lim.minBatteryPct).toBe(40);
    expect(lim.sosMeteredDailyBytes).toBe(5 * MB);
    expect(APP_RELAY_LIMITS).toEqual({}); // B3.3: the owner values are the SDK defaults since 87cde5e
  });

  it('fails closed before the ledger is loaded and before consent', async () => {
    expect(allowVolunteerData(100, 'up', false)).toEqual({ allow: false, reason: 'ledger_not_ready' });
    expect(volunteerRadioAllowed()).toBe(false);
    await initVolunteerLedger(memKv(), { clock, dayKeyOf });
    setVolunteerEnvironment({ netClass: 'unmetered_wifi', batteryPct: 90, charging: false });
    expect(allowVolunteerData(100, 'up', false)).toEqual({ allow: false, reason: 'no_consent' });
    expect(volunteerRadioAllowed()).toBe(false);
    expect(volunteerConsentActive()).toBe(false);
  });

  it('after consent: allowed, counted, persisted across a restart, and Stop All closes every gate', async () => {
    const kv = memKv();
    const l = await initVolunteerLedger(kv, { clock, dayKeyOf });
    l.giveConsent();
    setVolunteerEnvironment({ netClass: 'cellular', batteryPct: 80, charging: false });
    expect(allowVolunteerData(1000, 'up', false).allow).toBe(true);
    expect(recordVolunteerData(1000, 'up', false, '7')).toBe(true);
    expect(volunteerRadioAllowed()).toBe(true);
    expect(volunteerConsentActive()).toBe(true);
    l.flush();
    await flush();
    expect(JSON.parse(kv.m.get(LEDGER_STORAGE_KEY)!).consent.version).toBe(CONNECTIVITY_CONSENT_VERSION);
    resetVolunteerLedgerForTests();
    const again = await initVolunteerLedger(kv, { clock, dayKeyOf });
    expect(again.usage().metered.total).toBe(1000);
    expect(again.consent().given).toBe(true);
    again.stopAll();
    setVolunteerEnvironment({ netClass: 'unmetered_wifi', batteryPct: 80, charging: false });
    expect(allowVolunteerData(10, 'up', false)).toEqual({ allow: false, reason: 'stopped_by_user' });
    expect(allowVolunteerData(10, 'up', true)).toEqual({ allow: false, reason: 'stopped_by_user' });
    expect(volunteerRadioAllowed()).toBe(false);
  });

  it('a missing battery reading fails closed; below 40 % volunteer stops (also for SOS)', async () => {
    const l = await initVolunteerLedger(memKv(), { clock, dayKeyOf });
    l.giveConsent();
    setVolunteerEnvironment({ netClass: 'unmetered_wifi' });
    expect(allowVolunteerData(10, 'up', false)).toEqual({ allow: false, reason: 'battery_unknown' });
    setVolunteerEnvironment({ batteryPct: 39, charging: false });
    expect(allowVolunteerData(10, 'up', true)).toEqual({ allow: false, reason: 'battery_low' });
    expect(volunteerRadioAllowed()).toBe(false);
  });

  it('allowance exhausted on mobile data pauses data carriage but not radio carriage; SOS uses the 5 MB reserve', async () => {
    const l = await initVolunteerLedger(memKv(), { clock, dayKeyOf });
    l.giveConsent();
    setVolunteerEnvironment({ netClass: 'cellular', batteryPct: 90, charging: false });
    recordVolunteerData(100 * MB, 'down', false, 'p1');
    t += 3600_000; // let the fairness buckets refill (they are not what this test is about)
    expect(allowVolunteerData(10, 'up', false, 'p2')).toEqual({ allow: false, reason: 'allowance_exhausted' });
    expect(volunteerRadioAllowed()).toBe(true);
    expect(allowVolunteerData(10, 'up', true, 'p2')).toEqual({ allow: true, reason: 'volunteer_sos_allowance_exempt' });
    recordVolunteerData(5 * MB, 'up', true, 'p3');
    t += 3600_000;
    expect(allowVolunteerData(10, 'up', true, 'p2')).toEqual({ allow: false, reason: 'sos_cap_reached' });
    setVolunteerEnvironment({ netClass: 'unmetered_wifi' });
    expect(allowVolunteerData(10, 'up', false, 'p2').allow).toBe(true);
    expect(volunteerState()!.meteredUsedBytes).toBe(105 * MB);
  });

  it('network classes: NOT_METERED Wi-Fi is unmetered; metered or unknown Wi-Fi and other types are metered', () => {
    expect(classifyNetwork('wifi', false)).toBe('unmetered_wifi');
    expect(classifyNetwork('wifi', true)).toBe('metered_wifi');
    expect(classifyNetwork('wifi', null)).toBe('unknown');
    expect(classifyNetwork('cellular', false)).toBe('cellular');
    expect(classifyNetwork('other', false)).toBe('unknown');
    expect(classifyNetwork('none', undefined)).toBe('unknown');
  });

  it('unreadable storage fails closed (storage_corrupt) until the user consents again', async () => {
    const kv = { getItem: async () => { throw new Error('locked'); }, setItem: async () => undefined };
    const l = await initVolunteerLedger(kv, { clock, dayKeyOf });
    setVolunteerEnvironment({ netClass: 'unmetered_wifi', batteryPct: 90, charging: false });
    expect(allowVolunteerData(10, 'up', false)).toEqual({ allow: false, reason: 'storage_corrupt' });
    l.giveConsent();
    expect(allowVolunteerData(10, 'up', false).allow).toBe(true);
    expect(volunteerLedger()).toBe(l);
  });
});
