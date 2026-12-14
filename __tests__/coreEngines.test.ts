import { encodeBeaconFrame, decodeBeaconFrame } from '@/engines/BeaconProtocol';
import { smazCompress, smazDecompress } from '@/engines/SmazCodec';
import { EkfRadarEngine, CROWD_PROFILES } from '@/engines/kalmanRadar';
import { computeQiblaBearing, findNearestGate, computeOfflinePrayerTimes, formatFractionalHours, estimateWalkingMinutes } from '@/engines/HaramGeoEngine';
import { translateHaramArabicSign } from '@/engines/ArabicSignOcrEngine';
import { buildSafeFtsQuery } from '@/engines/FiqhEngine';
import { wrapPcm16AsWav, stripWavHeaderIfPresent } from '@/engines/AudioVoiceEngine';
import { updateSignedTawafAngle } from '@/engines/RitualSensorEngine';
import { KAABA_COORD, MASJID_NABAWI_COORD } from '@/data/haramGates';

describe('Platinum Core Engines (v6/v7 Zero-Regression)', () => {
  test('16-byte v2 BLE BeaconProtocol preserves Madinah Gate 338 (9-bit) & MAC integrity', () => {
    const key = new Uint8Array(32).fill(42);
    const frame = encodeBeaconFrame({
      packetType: 1, ttl: 4, sequence: 17, groupHashHex: 'a1b2c3d4', senderId: 102,
      pressureDeltaHpa: -0.55, batteryPct: 4, isSos: false, isStillnessAlert: true, lastGateId: 338, groupKeyBytes: key,
    });
    expect(frame.length).toBe(16);
    const decoded = decodeBeaconFrame(frame, key);
    expect(decoded?.macValid).toBe(true);
    expect(decoded?.lastGateId).toBe(338);
    expect(decoded?.batteryPct).toBe(4);
  });

  test('Crowd-Aware Kalman enforces 12s Peak Tawaf hysteresis & honest proximity zones', () => {
    const engine = new EkfRadarEngine();
    engine.setCrowdProfile('peak_tawaf');
    expect(CROWD_PROFILES.peak_tawaf.hysteresisMs).toBe(12000);
    const t0 = 1_000_000;
    const p1 = engine.updatePeerMeasurement(undefined, {
      memberId: 201, peerId: 'p1', displayName: 'Ammi', role: 'elderly', rawRssi: -102,
      localPressureDeltaHpa: 0, peerPressureDeltaHpa: 0, batteryPct: 80, isSos: false, isStillnessAlert: false, lastGateId: 79, hopCount: 0, nowMs: t0,
    });
    expect(p1.alarmState).toBe('warning');
    const p2 = engine.updatePeerMeasurement(p1, {
      memberId: 201, peerId: 'p1', displayName: 'Ammi', role: 'elderly', rawRssi: -102,
      localPressureDeltaHpa: 0, peerPressureDeltaHpa: 0, batteryPct: 80, isSos: false, isStillnessAlert: false, lastGateId: 79, hopCount: 0, nowMs: t0 + 12500,
    });
    expect(p2.alarmState).toBe('separated');
    expect(p2.proximityZone).toBe('drifting');
  });

  test('Prayer rollover, Walking estimate, Signed Tawaf, FTS5 quoting, WAV header, Smaz & OCR', () => {
    expect(formatFractionalHours(5.998)).toBe('6:00 AM');
    expect(estimateWalkingMinutes(340)).toBe(5);
    expect(updateSignedTawafAngle(20, 70, 90)).toBe(0);
    expect(buildSafeFtsQuery('wudu not valid')).toBe('"wudu"* OR "not"* OR "valid"*');
    const pcm = new Uint8Array([1, 2, 3, 4]);
    expect(Array.from(stripWavHeaderIfPresent(wrapPcm16AsWav(pcm)))).toEqual([1, 2, 3, 4]);
    const msg = 'Meet at King Fahd Gate 79 Floor 1 after Tawaf';
    expect(smazDecompress(smazCompress(msg))).toBe(msg);
    expect(computeQiblaBearing(MASJID_NABAWI_COORD)).toBeGreaterThan(170);
    expect(findNearestGate({ lat: 21.4219, lng: 39.8245 }).landmark.gateNumber).toBe(79);
    expect(computeOfflinePrayerTimes(KAABA_COORD, 'Makkah').fajr).toMatch(/AM/);
    expect(translateHaramArabicSign('بَابُ المَلِك فَهْد ٧٩').detectedGateNumbers).toContain('79');
  });
});
