import { findLostMembers, lostAlertEnabled, LOST_ALERT_COOLDOWN_MS } from '../src/features/safety/lostMember';
import { resolveDutyCycleMode, batterySaverActive } from '../src/mesh/RelayPolicy';

describe('v11.3 lost-member alert', () => {
  const cfg = { distanceM: 300, silentMin: 10 };
  const now = 60 * 60_000;
  it('is on for leaders by default, off for others', () => {
    expect(lostAlertEnabled('auto', true)).toBe(true);
    expect(lostAlertEnabled('auto', false)).toBe(false);
    expect(lostAlertEnabled('on', false)).toBe(true);
    expect(lostAlertEnabled('off', true)).toBe(false);
  });
  it('flags far and silent members once per cooldown', () => {
    const peers = [
      { memberId: 2, name: 'Far', distanceMeters: 450, lastHeardMs: now - 5_000 },
      { memberId: 3, name: 'Quiet', distanceMeters: 20, lastHeardMs: now - 12 * 60_000 },
      { memberId: 4, name: 'Fine', distanceMeters: 40, lastHeardMs: now - 1_000 },
      { memberId: 1, name: 'Me', distanceMeters: 999, lastHeardMs: 0 },
    ];
    const seen = new Map<number, number>();
    const hits = findLostMembers(peers, cfg, now, seen, 0, 1);
    expect(hits.map((h) => `${h.memberId}:${h.reason}:${h.value}`)).toEqual(['2:distance:450', '3:silent:12']);
    expect(findLostMembers(peers, cfg, now + 60_000, seen, 0, 1)).toEqual([]);
    expect(findLostMembers(peers, cfg, now + LOST_ALERT_COOLDOWN_MS, seen, 0, 1).map((h) => h.memberId)).toEqual(expect.arrayContaining([2, 3]));
  });
  it('no silent alerts during warm-up', () => {
    const peers = [{ memberId: 3, name: 'Quiet', lastHeardMs: 0 }];
    expect(findLostMembers(peers, cfg, 11 * 60_000, new Map(), 5 * 60_000, 1)).toEqual([]);
  });
});

describe('v11.3 battery saver', () => {
  const base = { adaptive: 'high_alert_1s' as const, maxRangeEnabled: false, batteryPct: 80, sosActive: false, batterySaver: true };
  it('slows beacons under 20% or when still', () => {
    expect(resolveDutyCycleMode({ ...base, batteryPct: 19 })).toBe('eco_4s');
    expect(resolveDutyCycleMode({ ...base, stationary: true })).toBe('eco_4s');
    expect(resolveDutyCycleMode({ ...base })).toBe('high_alert_1s');
    expect(resolveDutyCycleMode({ ...base, maxRangeEnabled: true, batteryPct: 18 })).toBe('eco_4s');
  });
  it('never slows during SOS, charging or a group alarm, or when switched off', () => {
    expect(batterySaverActive({ ...base, batteryPct: 10, sosActive: true })).toBe(false);
    expect(batterySaverActive({ ...base, batteryPct: 10, charging: true })).toBe(false);
    expect(batterySaverActive({ ...base, stationary: true, groupAlarm: true })).toBe(false);
    expect(batterySaverActive({ ...base, batteryPct: 10, batterySaver: false })).toBe(false);
    expect(resolveDutyCycleMode({ ...base, maxRangeEnabled: true, batterySaver: false, batteryPct: 50 })).toBe('max_range');
  });
});
