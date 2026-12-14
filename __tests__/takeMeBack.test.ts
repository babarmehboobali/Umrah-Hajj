import { HARAM_LANDMARKS, KAABA_COORD } from '../src/data/haramGates';
import {
  computeCompassGuidance,
  computeRelativeArrowDegrees,
  isFacingTarget,
  resolveTakeMeBackDestination,
  searchHaramLandmarks,
  signedAngleDelta,
} from '../src/engines/TakeMeBackEngine';

describe('TakeMeBackEngine — destination resolution', () => {
  it('returns null coord and hotel_not_set when hotel is missing (never defaults to Kaaba)', () => {
    const resolved = resolveTakeMeBackDestination({
      mode: 'hotel',
      hotelCoord: null,
      anchors: [],
    });
    expect(resolved.coord).toBeNull();
    expect(resolved.missingReason).toBe('hotel_not_set');
    expect(resolved.coord).not.toEqual(KAABA_COORD);
  });

  it('resolves hotel coord from profile or hotel anchor when set', () => {
    const hotelCoord = { lat: 21.4185, lng: 39.8255 };
    const resolved = resolveTakeMeBackDestination({
      mode: 'hotel',
      hotelCoord,
      hotelName: 'Clock Tower Hotel',
    });
    expect(resolved.coord).toEqual(hotelCoord);
    expect(resolved.label).toBe('Clock Tower Hotel');
    expect(resolved.missingReason).toBe('none');
  });

  it('resolves active group member coord when in range, and falls back to last known gate when out of range', () => {
    const peerCoord = { lat: 21.422, lng: 39.825 };
    const inRange = resolveTakeMeBackDestination({
      mode: 'group',
      peers: [
        {
          id: 'p1',
          name: 'Uncle Yusuf',
          lastSeenCoord: peerCoord,
          isInRange: true,
        },
      ],
    });
    expect(inRange.coord).toEqual(peerCoord);
    expect(inRange.fallbackUsed).toBe(false);

    const gateFallback = resolveTakeMeBackDestination({
      mode: 'group',
      peers: [
        {
          id: 'p2',
          name: 'Auntie Fatima',
          lastSeenCoord: null,
          lastGateId: 79,
          isInRange: false,
        },
      ],
    });
    expect(gateFallback.coord).toEqual({ lat: 21.42188, lng: 39.82448 });
    expect(gateFallback.fallbackUsed).toBe(true);
    expect(gateFallback.approx).toBe(true);
  });

  it('reports no_group_signal when no peers have coordinates or gates', () => {
    const emptyGroup = resolveTakeMeBackDestination({
      mode: 'group',
      peers: [],
    });
    expect(emptyGroup.coord).toBeNull();
    expect(emptyGroup.missingReason).toBe('no_group_signal');
  });
});

describe('TakeMeBackEngine — arrow angle, facing threshold & sensor honesty', () => {
  it('computes relative arrow degrees across 0/360 wrap-around', () => {
    expect(computeRelativeArrowDegrees(350, 10)).toBe(20);
    expect(computeRelativeArrowDegrees(10, 350)).toBe(340);
    expect(signedAngleDelta(350, 10)).toBe(20);
    expect(signedAngleDelta(10, 350)).toBe(-20);
  });

  it('detects facing target within ±15 degrees', () => {
    expect(isFacingTarget(90, 104)).toBe(true);
    expect(isFacingTarget(90, 75)).toBe(true);
    expect(isFacingTarget(90, 106)).toBe(false);
  });

  it('disables arrow and returns waiting_for_gps when GPS lock is absent', () => {
    const guidance = computeCompassGuidance(
      null,
      { lat: 21.42188, lng: 39.82448 },
      { hasGpsLock: false, gpsAccuracyMeters: null, headingDeg: 45 }
    );
    expect(guidance.state).toBe('waiting_for_gps');
    expect(guidance.arrowDegrees).toBeNull();
    expect(guidance.distanceMeters).toBeNull();
  });

  it('flags low_confidence when GPS accuracy is poor (> 80m) while still providing bearing', () => {
    const guidance = computeCompassGuidance(
      { lat: 21.421, lng: 39.825 },
      { lat: 21.42188, lng: 39.82448 },
      { hasGpsLock: true, gpsAccuracyMeters: 140, headingDeg: 0 }
    );
    expect(guidance.state).toBe('low_confidence');
    expect(guidance.gpsAccurate).toBe(false);
    expect(guidance.arrowDegrees).not.toBeNull();
  });
});

describe('Haram landmark catalogue & search', () => {
  it('finds gates by Western digits, Arabic-Indic digits, English name, and Arabic name', () => {
    expect(searchHaramLandmarks('79').some((l) => l.gateNumber === 79)).toBe(true);
    expect(searchHaramLandmarks('٧٩').some((l) => l.gateNumber === 79)).toBe(true);
    expect(searchHaramLandmarks('King Fahd').some((l) => l.gateNumber === 79)).toBe(true);
    expect(searchHaramLandmarks('باب الفتح').some((l) => l.gateNumber === 45)).toBe(true);
  });

  it('includes Green Light Sa’i area, Maqam Ibrahim, Zamzam, and wheelchair ramps with honest approx/crowded flags', () => {
    const greenLight = HARAM_LANDMARKS.find((l) => l.id === 101);
    expect(greenLight).toBeDefined();
    expect(greenLight?.approx).toBe(true);

    const maqam = HARAM_LANDMARKS.find((l) => l.id === 102);
    expect(maqam).toBeDefined();
    expect(maqam?.crowded).toBe(true);

    const zamzamCount = HARAM_LANDMARKS.filter((l) => l.kind === 'zamzam').length;
    expect(zamzamCount).toBeGreaterThanOrEqual(3);

    const rampCount = HARAM_LANDMARKS.filter((l) => l.kind === 'ramp').length;
    expect(rampCount).toBeGreaterThanOrEqual(3);
  });
});
