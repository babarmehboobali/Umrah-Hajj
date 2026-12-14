import {
  DEFAULT_RANGE_M,
  MAX_RANGE_M,
  MIN_RANGE_M,
  autoFitRange,
  clampRange,
  formatRange,
  metersToPx,
  rangeFromPinch,
  ringStepsFor,
  stepZoom,
  tweenRange,
} from '../src/features/radarZoom/radarZoom';
import { formatDistance, helloMedicalField, lastSeen, parseHelloMedical, relativeBearing, resolveRole } from '../src/features/profile/memberProfile';
import { upsertMember } from '../src/mesh/MeshProtocol';

describe('v11.2.0 radar zoom range → scale mapping', () => {
  it('maps metres to pixels linearly and pins out-of-range members to the edge', () => {
    expect(metersToPx(0, 25, 100)).toEqual({ r: 0, clipped: false });
    expect(metersToPx(12.5, 25, 100)).toEqual({ r: 50, clipped: false });
    expect(metersToPx(25, 25, 100)).toEqual({ r: 100, clipped: false });
    expect(metersToPx(80, 25, 100)).toEqual({ r: 100, clipped: true });
    expect(metersToPx(10, 10, 140).r).toBe(140);
    expect(metersToPx(50, 250, 100).r).toBeCloseTo(20);
  });
  it('auto-fits to the smallest preset that shows everyone (with margin)', () => {
    expect(autoFitRange([])).toBe(DEFAULT_RANGE_M);
    expect(autoFitRange([3, 7])).toBe(10);
    expect(autoFitRange([9])).toBe(25);
    expect(autoFitRange([40])).toBe(50);
    expect(autoFitRange([180])).toBe(250);
    expect(autoFitRange([900])).toBe(250);
    expect(autoFitRange([NaN, -1, 20])).toBe(25);
  });
  it('pinch and +/- step through presets and clamp', () => {
    expect(rangeFromPinch(50, 2)).toBe(25);
    expect(rangeFromPinch(50, 0.5)).toBe(100);
    expect(rangeFromPinch(10, 10)).toBe(MIN_RANGE_M);
    expect(rangeFromPinch(250, 0.1)).toBe(MAX_RANGE_M);
    expect(rangeFromPinch(25, 0)).toBe(25);
    expect(stepZoom(25, 'in')).toBe(10);
    expect(stepZoom(10, 'in')).toBe(10);
    expect(stepZoom(37, 'out')).toBe(50);
    expect(stepZoom(37, 'in')).toBe(25);
    expect(stepZoom(250, 'out')).toBe(250);
    expect(clampRange(Infinity)).toBe(DEFAULT_RANGE_M);
  });
  it('relabels rings with the range and formats labels', () => {
    expect(ringStepsFor(25)).toEqual([10, 20]);
    expect(ringStepsFor(100)).toEqual([50]);
    expect(ringStepsFor(10)).toEqual([5]);
    expect(ringStepsFor(250).every((d) => d < 250)).toBe(true);
    expect(formatRange(25)).toBe('25 m');
    expect(formatRange(1500)).toBe('1.5 km');
    expect(tweenRange(10, 20, 0)).toBe(10);
    expect(tweenRange(10, 20, 1)).toBe(20);
  });
});

describe('v11.2.0 member profile', () => {
  it('shares a medical note only when opted in, and parses it safely', () => {
    expect(helloMedicalField({ shareMedical: false, bloodType: 'O+', medicalNotes: 'diabetic' })).toBe('');
    expect(helloMedicalField({ shareMedical: true, bloodType: 'O+', medicalNotes: 'diabetic' })).toBe('O+ · diabetic');
    expect(helloMedicalField({ shareMedical: true, bloodType: '', medicalNotes: 'x'.repeat(300) }).length).toBe(120);
    expect(parseHelloMedical('')).toBeNull();
    expect(parseHelloMedical(42)).toBeUndefined();
    expect(parseHelloMedical('  A-\n insulin ')).toBe('A- insulin');
  });
  it('member record keeps, sets and clears the medical note like the phone', () => {
    let m = upsertMember({}, { memberId: 5, lastHeardMs: 1, name: 'Ahmed', med: 'O+', role: 'elderly' });
    expect(m[5]).toMatchObject({ med: 'O+', role: 'elderly' });
    m = upsertMember(m, { memberId: 5, lastHeardMs: 2 });
    expect(m[5]!.med).toBe('O+');
    m = upsertMember(m, { memberId: 5, lastHeardMs: 3, med: null });
    expect(m[5]!.med).toBeUndefined();
  });
  it('last seen, distance, direction and role', () => {
    expect(lastSeen(undefined, 10)).toEqual({ kind: 'never' });
    expect(lastSeen(1000, 30_000)).toEqual({ kind: 'now' });
    expect(lastSeen(0 + 1, 5 * 60_000)).toEqual({ kind: 'min', n: 4 });
    expect(lastSeen(1, 3 * 3_600_000 + 5)).toEqual({ kind: 'hours', n: 3 });
    expect(formatDistance(12.4)).toBe('12 m');
    expect(formatDistance(2300)).toBe('2.3 km');
    expect(formatDistance(undefined)).toBeNull();
    expect(relativeBearing(10, 350)).toBe(20);
    expect(relativeBearing(350, 10)).toBe(340);
    expect(resolveRole(7, [7], 'member')).toBe('leader');
    expect(resolveRole(8, [7], 'elderly')).toBe('elderly');
    expect(resolveRole(8, undefined)).toBe('member');
  });
});
