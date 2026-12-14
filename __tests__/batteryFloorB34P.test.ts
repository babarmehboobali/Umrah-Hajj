/**
 * B3.4 policy fixes, DF-6 (owner decision 1, OWNER_DECISIONS_BATTERY_FLOOR_STOP_ALL_2026-12-03: "40% is a hard
 * floor"). Users may raise the volunteer battery minimum but never lower it, for all volunteer traffic including
 * emergency relay and while charging. Done in the app layer: the vendored ledger stays byte-identical.
 *
 * - Settings offers no choice below 40 %.
 * - The app API that sets the minimum clamps values below 40 to 40.
 * - A persisted lower value migrates to 40 on load; every other saved limit and the consent are preserved.
 * - Even if the ledger's own minimum were lowered (bypassing the app API), the app gate refuses below 40 %.
 * - The legacy RelayPolicy tiers can never let volunteer forwarding run below 40 % (charging, SOS, emergency).
 */
import * as fs from 'fs';
import * as path from 'path';
import { BATTERY_CHOICES_PCT } from '@/features/connectivity/volunteerDisplay';
import {
  allowVolunteerData,
  initVolunteerLedger,
  LEDGER_STORAGE_KEY,
  reserveVolunteerData,
  resetVolunteerLedgerForTests,
  setVolunteerEnvironment,
  setVolunteerLimits,
  VOLUNTEER_BATTERY_FLOOR_PCT,
  volunteerLedger,
  volunteerRadioAllowed,
} from '@/mesh/relayAccounting/volunteerLedger';
import { MB } from '@/mesh/relayAccounting/relayAccounting';
import { shouldRelayBeacon, shouldRelayChannel, shouldRelayForeignChannel } from '@/mesh/RelayPolicy';
import type { MeshChannel } from '@/mesh/MeshProtocol';

const CHANNELS: MeshChannel[] = ['chat', 'chat_ctrl', 'voice', 'anchor', 'rollcall', 'hajj_sync', 'chime', 'hello', 'ack', 'ping', 'sos', 'sos_cancel', 'beacon_relay', 'photo', 'read', 'typing', 'avatar', 'friend_carry', 'roster'] as MeshChannel[];

function memKv(seed: Record<string, string> = {}) {
  const m = new Map<string, string>(Object.entries(seed));
  return { m, kv: { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => void m.set(k, v) } };
}
const flushPromises = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => resetVolunteerLedgerForTests());

describe('DF-6: 40 % is a hard floor for all volunteer forwarding', () => {
  it('the floor is 40 and Settings offers no choice below it', () => {
    expect(VOLUNTEER_BATTERY_FLOOR_PCT).toBe(40);
    expect(Math.min(...BATTERY_CHOICES_PCT)).toBe(40);
    expect(BATTERY_CHOICES_PCT).not.toContain(20);
    expect(BATTERY_CHOICES_PCT).not.toContain(30);
  });

  it('the app API clamps a lower minimum to 40 and accepts a higher one', async () => {
    const { kv } = memKv();
    await initVolunteerLedger(kv);
    expect(setVolunteerLimits({ minBatteryPct: 20 })?.minBatteryPct).toBe(40);
    expect(setVolunteerLimits({ minBatteryPct: 0, meteredDailyBytes: 50 * MB })).toMatchObject({ minBatteryPct: 40, meteredDailyBytes: 50 * MB });
    expect(setVolunteerLimits({ minBatteryPct: 60 })?.minBatteryPct).toBe(60);
  });

  it('a persisted lower minimum migrates to 40 on load; other saved limits and consent are kept', async () => {
    const { m, kv } = memKv();
    const first = await initVolunteerLedger(kv);
    first.giveConsent();
    first.setLimits({ minBatteryPct: 20, meteredDailyBytes: 50 * MB, sosMeteredDailyBytes: 10 * MB }); // as an older build saved it
    await flushPromises();
    const saved = m.get(LEDGER_STORAGE_KEY)!;
    expect(JSON.parse(saved).userLimits.minBatteryPct).toBe(20);
    resetVolunteerLedgerForTests();
    const { kv: kv2 } = memKv({ [LEDGER_STORAGE_KEY]: saved });
    const l = await initVolunteerLedger(kv2);
    expect(l.limits()).toMatchObject({ minBatteryPct: 40, meteredDailyBytes: 50 * MB, sosMeteredDailyBytes: 10 * MB });
    expect(l.consent().given).toBe(true);
  });

  it('even with the ledger minimum lowered behind the app API, nothing volunteer runs below 40 % (charging, SOS)', async () => {
    const { kv } = memKv();
    const l = await initVolunteerLedger(kv);
    l.giveConsent();
    l.setLimits({ minBatteryPct: 0 }); // bypass, as a test of the app gate
    for (const charging of [false, true]) {
      setVolunteerEnvironment({ netClass: 'unmetered_wifi', batteryPct: 39, charging });
      expect(volunteerRadioAllowed()).toBe(false);
      expect(allowVolunteerData(100, 'up', false).allow).toBe(false);
      expect(allowVolunteerData(100, 'up', true).allow).toBe(false);
      expect(reserveVolunteerData(100, true)).toBeNull();
    }
    setVolunteerEnvironment({ batteryPct: 40, charging: false });
    expect(volunteerRadioAllowed()).toBe(true);
    expect(allowVolunteerData(100, 'up', true).allow).toBe(true);
    expect(volunteerLedger()).toBe(l);
  });

  it('the legacy RelayPolicy tiers never let a relay run below 40 % (charging, own SOS active, SOS channels)', () => {
    for (let pct = 0; pct < 40; pct += 1) {
      for (const charging of [false, true]) {
        for (const sosActive of [false, true]) {
          for (const ch of CHANNELS) {
            expect(shouldRelayChannel(ch, { batteryPct: pct, charging, sosActive })).toBe(false);
            expect(shouldRelayForeignChannel(ch, { communityRelayEnabled: true, batteryPct: pct, charging })).toBe(false);
          }
          for (const isSos of [false, true]) {
            expect(shouldRelayBeacon({ senderId: 5, selfId: 6, isSos, nowMs: 1, lastRelayedMs: undefined, ctx: { batteryPct: pct, charging, sosActive } })).toBe(false);
          }
        }
      }
    }
    // At or above the floor the tiers behave as before (SOS relayed).
    expect(shouldRelayChannel('sos', { batteryPct: 40 })).toBe(true);
    expect(shouldRelayForeignChannel('sos', { communityRelayEnabled: true, batteryPct: 40 })).toBe(true);
  });

  it('Settings sets the minimum through the app API (never the raw ledger setLimits)', () => {
    const card = fs.readFileSync(path.join(__dirname, '..', 'src/components/mesh/VolunteerRelayCard.tsx'), 'utf8');
    expect(card).toMatch(/setVolunteerLimits\(patch\)/);
    expect(card).not.toMatch(/l\.setLimits\(patch\)/);
  });
});
