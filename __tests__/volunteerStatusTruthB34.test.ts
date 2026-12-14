/**
 * B3.4 task A (device D3, B3.3 deviceDefects): the Settings card read 'Helping others now' while frames were being
 * refused (also at '1000 KB of 1.0 MB, 0 KB left today') and with every helping switch OFF; it was derived only from
 * the ledger's pause reason, which appears only at exactly 0 left. The status line is now derived from whether any
 * helping switch is on, from the last refusal of ordinary volunteer traffic today, and from what is left of the
 * metered allowance compared with the next frame.
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
import * as fs from 'fs';
import * as path from 'path';
import { volunteerLines } from '@/features/connectivity/volunteerDisplay';
import { connectivityStrings } from '@/i18n/connectivityStrings';
import {
  allowVolunteerData,
  initVolunteerLedger,
  lastVolunteerRefusal,
  recordVolunteerData,
  reserveVolunteerData,
  resetVolunteerLedgerForTests,
  setVolunteerEnvironment,
  volunteerLedger,
  volunteerState,
} from '@/mesh/relayAccounting/volunteerLedger';
import { MB } from '@/mesh/relayAccounting/relayAccounting';

const s = connectivityStrings('en');
let t = 1_780_000_000_000;

beforeEach(async () => {
  resetVolunteerLedgerForTests();
  t = 1_780_000_000_000;
  const l = await initVolunteerLedger({ getItem: async () => null, setItem: async () => undefined }, { clock: { now: () => t }, dayKeyOf: () => '2026-12-03' });
  l.giveConsent();
  setVolunteerEnvironment({ netClass: 'cellular', batteryPct: 90, charging: false });
});

describe('the status line tells the truth', () => {
  it('with every helping switch off it does not say "Helping others now"', () => {
    const lines = volunteerLines(volunteerState(), s, { anyHelperOn: false, refusal: null, now: t });
    expect(lines.status).not.toBe(s.volActive);
    expect(lines.status).toBe(s.volAllOff);
    expect(lines.active).toBe(false);
  });

  it('a frame refused because too little is left (20 KB left, 0 shown as rounded) shows paused, not helping', () => {
    recordVolunteerData(100 * MB - 20_000, 'up', false, 'earlier');
    t += 3600_000;
    expect(allowVolunteerData(32_000, 'up', false, '7').allow).toBe(false);
    const refusal = lastVolunteerRefusal();
    expect(refusal).not.toBeNull();
    const lines = volunteerLines(volunteerState(), s, { anyHelperOn: true, refusal, now: t });
    expect(lines.active).toBe(false);
    expect(lines.status).toContain(s.volPaused);
    expect(lines.status).toContain(s.volTooLittleLeft);
  });

  it('a refused reservation is a refusal too', () => {
    recordVolunteerData(100 * MB - 20_000, 'up', false, 'earlier');
    t += 3600_000;
    expect(reserveVolunteerData(200_000, false, 'tag:x', 'down')).toBeNull();
    expect(lastVolunteerRefusal()?.reason).toBe('allowance_exhausted');
  });

  it('less left than the smallest frame shows paused even before a refusal', () => {
    recordVolunteerData(100 * MB - 500, 'up', false, 'earlier');
    const lines = volunteerLines(volunteerState(), s, { anyHelperOn: true, refusal: null, now: t });
    expect(lines.active).toBe(false);
    expect(lines.status).toContain(s.volTooLittleLeft);
  });

  it('an allowed ordinary frame clears the refusal; a per-member fairness refusal does not pause the whole card', () => {
    recordVolunteerData(100 * MB - 20_000, 'up', false, 'earlier');
    t += 3600_000;
    allowVolunteerData(32_000, 'up', false, '7');
    expect(allowVolunteerData(1_000, 'up', false, '8').allow).toBe(true);
    expect(lastVolunteerRefusal()).toBeNull();
    const lines = volunteerLines(volunteerState(), s, { anyHelperOn: true, refusal: { reason: 'peer_rate_limited', bytes: 1, at: t, day: '2026-12-03' }, now: t });
    expect(lines.status).toBe(s.volActive);
  });

  it('an allowed SOS from the reserve does not clear an ordinary refusal', () => {
    recordVolunteerData(100 * MB, 'up', false, 'earlier');
    volunteerLedger(); // exhausted: pausedReason shows, but the refusal record is also kept
    allowVolunteerData(32_000, 'up', false, '7');
    allowVolunteerData(1_000, 'up', true, '9');
    expect(lastVolunteerRefusal()?.reason).toBe('allowance_exhausted');
  });

  it('a refusal from yesterday or long ago does not show', () => {
    const lines = volunteerLines(volunteerState(), s, { anyHelperOn: true, refusal: { reason: 'global_rate_limited', bytes: 1, at: t - 11 * 60_000, day: '2026-12-03' }, now: t });
    expect(lines.status).toBe(s.volActive);
    const y = volunteerLines(volunteerState(), s, { anyHelperOn: true, refusal: { reason: 'allowance_exhausted', bytes: 1, at: t, day: '2026-12-02' }, now: t });
    expect(y.status).toBe(s.volActive);
  });

  it('on unmetered Wi-Fi a metered refusal does not show', () => {
    setVolunteerEnvironment({ netClass: 'unmetered_wifi' });
    const lines = volunteerLines(volunteerState(), s, { anyHelperOn: true, refusal: { reason: 'allowance_exhausted', bytes: 32_000, at: t, day: '2026-12-03' }, now: t });
    expect(lines.status).toBe(s.volActive);
  });

  it('the new lines exist in en, ar and ur, translated', () => {
    for (const k of ['volAllOff', 'volTooLittleLeft'] as const) {
      const en = connectivityStrings('en')[k];
      expect(en.length).toBeGreaterThan(5);
      for (const lang of ['ar', 'ur']) {
        const v = connectivityStrings(lang)[k];
        expect(v).not.toBe(en);
        expect(v).not.toMatch(/[A-Za-z]{3,}/);
      }
    }
  });

  it('the card passes the helping switches and the last refusal', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src/components/mesh/VolunteerRelayCard.tsx'), 'utf8');
    expect(src).toMatch(/volunteerLines\(st, s, \{ anyHelperOn/);
    expect(src).toContain('lastVolunteerRefusal()');
  });
});

/**
 * B3.4 review finding (volunteerDisplay.ts:51): the data allowance never applies to Offline group relay, Offline
 * community relay or Emergency relay (the radio paths; RADIO_PAUSE_REASONS has no allowance reason). The card said
 * 'Paused: not enough of today's mobile data limit is left' while the phone kept forwarding over Bluetooth, Nearby and
 * local Wi-Fi. A data-only pause now says that only internet helping is paused while a radio control is on.
 */
describe('a data-only pause does not claim that radio relaying stopped', () => {
  const radioAndInternet = { anyHelperOn: true, radioHelperOn: true, internetHelperOn: true };

  it('99.99 MB used on cellular with Offline group relay and Internet gateway on: radio helping, internet paused', () => {
    recordVolunteerData(100 * MB - 500, 'up', false, 'earlier');
    const lines = volunteerLines(volunteerState(), s, { ...radioAndInternet, refusal: null, now: t });
    expect(lines.active).toBe(true);
    expect(lines.status.startsWith(`${s.volPaused}:`)).toBe(false);
    expect(lines.status).toBe(s.volRadioOnly.replace('{reason}', s.volTooLittleLeft));
  });

  it('the ledger\'s own allowance pause and an allowance refusal are data-only too', () => {
    recordVolunteerData(100 * MB, 'up', false, 'earlier');
    expect(volunteerState()?.pausedReason).toBe('allowance_exhausted');
    const lines = volunteerLines(volunteerState(), s, { ...radioAndInternet, refusal: null, now: t });
    expect(lines.active).toBe(true);
    expect(lines.status).toBe(s.volRadioOnly.replace('{reason}', s.volReason.allowance_exhausted));
    const r = volunteerLines(volunteerState(), s, { ...radioAndInternet, refusal: { reason: 'global_rate_limited', bytes: 1, at: t, day: '2026-12-03' }, now: t });
    expect(r.active).toBe(true);
  });

  it('with only radio controls on, the data limit does not change the line at all', () => {
    recordVolunteerData(100 * MB - 500, 'up', false, 'earlier');
    const lines = volunteerLines(volunteerState(), s, { anyHelperOn: true, radioHelperOn: true, internetHelperOn: false, refusal: null, now: t });
    expect(lines).toMatchObject({ active: true, status: s.volActive });
  });

  it('with only Internet gateway on, a data pause still shows paused', () => {
    recordVolunteerData(100 * MB - 500, 'up', false, 'earlier');
    const lines = volunteerLines(volunteerState(), s, { anyHelperOn: true, radioHelperOn: false, internetHelperOn: true, refusal: null, now: t });
    expect(lines.active).toBe(false);
    expect(lines.status).toContain(s.volTooLittleLeft);
  });

  it('a pause that stops the radio too (battery minimum, Stop All) still shows paused', () => {
    setVolunteerEnvironment({ batteryPct: 30, charging: true });
    const lines = volunteerLines(volunteerState(), s, { ...radioAndInternet, refusal: null, now: t });
    expect(lines.active).toBe(false);
    expect(lines.status).toBe(`${s.volPaused}: ${s.volReason.battery_low}`);
    setVolunteerEnvironment({ batteryPct: 90, charging: false });
    volunteerLedger()!.stopAll();
    expect(volunteerLines(volunteerState(), s, { ...radioAndInternet, refusal: null, now: t }).active).toBe(false);
  });

  it('the new line exists in en, ar and ur, translated, with the reason slot', () => {
    const en = connectivityStrings('en').volRadioOnly;
    expect(en).toContain('{reason}');
    for (const lang of ['ar', 'ur']) {
      const v = connectivityStrings(lang).volRadioOnly;
      expect(v).toContain('{reason}');
      expect(v).not.toBe(en);
      expect(v).toMatch(/[؀-ۿ]{3,}/);
    }
  });

  it('the card tells the status which radio and internet controls are on', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src/components/mesh/VolunteerRelayCard.tsx'), 'utf8');
    expect(src).toMatch(/volunteerLines\(st, s, \{[^}]*radioHelperOn[^}]*internetHelperOn/);
  });
});
