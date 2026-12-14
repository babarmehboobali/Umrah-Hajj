// @ts-nocheck — array index + fixture typings; logic still exercised by Jest
import {
  assessHeatRisk,
  bearingDegrees,
  formatDistanceMeters,
  haversineMeters,
  sortByDistance,
} from '../src/engines/HeatSafetyEngine';
import {
  expandNextMedicineFires,
  nextWaterReminderTime,
  resolveHealthNotifyPolicy,
} from '../src/engines/HealthReminders';
import { OFFLINE_MEDICAL_CLINICS, SHADE_ZAMZAM_POINTS } from '../src/data/medicalClinics';
import type { MedicineReminder } from '../src/store/useHealthStore';

describe('HeatSafetyEngine', () => {
  it('flags May-October midday hours as extreme heat risk without fake temperatures', () => {
    const julyMidday = new Date(2026, 6, 15, 13, 30, 0); // July 15, 13:30
    const res = assessHeatRisk(julyMidday);
    expect(res.level).toBe('extreme');
    expect(res.isPeakSeason).toBe(true);
    expect(res.ambientCelsius).toBeUndefined();
    expect(res.recommendedIntervalMin).toBe(20);
  });

  it('flags May-October evening/early-morning as caution and deep night as ok', () => {
    const augustEvening = new Date(2026, 7, 10, 18, 0, 0);
    expect(assessHeatRisk(augustEvening).level).toBe('caution');

    const augustNight = new Date(2026, 7, 10, 2, 0, 0);
    expect(assessHeatRisk(augustNight).level).toBe('ok');
  });

  it('uses genuine ambient sensor temperature when provided', () => {
    const janNight = new Date(2026, 0, 10, 2, 0, 0);
    expect(assessHeatRisk(janNight).level).toBe('ok');
    expect(assessHeatRisk(janNight, 42.5).level).toBe('extreme');
    expect(assessHeatRisk(janNight, 35.0).level).toBe('caution');
  });

  it('sorts offline clinics and Zamzam points nearest-first with distance and bearing', () => {
    // Near Ajyad / King Abdulaziz Gate in Makkah
    const origin = { latitude: 21.4192, longitude: 39.8264 };
    const sortedClinics = sortByDistance(OFFLINE_MEDICAL_CLINICS, origin);
    expect(sortedClinics[0].item.id).toBe('clinic-ajyad-hospital');
    expect(sortedClinics[0].distanceMeters).toBeLessThan(200);
    expect(sortedClinics[0].bearingDeg).toBeGreaterThanOrEqual(0);
    expect(sortedClinics[0].bearingDeg).toBeLessThan(360);

    const sortedShade = sortByDistance(SHADE_ZAMZAM_POINTS, origin);
    expect(sortedShade[0].item.id).toBe('sz-ajyad-shaded-ramp');
    expect(formatDistanceMeters(sortedShade[0].distanceMeters)).toMatch(/m$/);
    expect(haversineMeters(origin, origin)).toBe(0);
    expect(bearingDegrees(origin, { latitude: 22.4192, longitude: 39.8264 })).toBe(0);
  });
});

describe('HealthReminders schedule & quiet policy', () => {
  it('suppresses loud chimes during Salah / quietMode', () => {
    expect(resolveHealthNotifyPolicy(true)).toEqual({
      silent: true,
      channelId: 'health-reminders-silent',
    });
    expect(resolveHealthNotifyPolicy(false)).toEqual({
      silent: false,
      channelId: 'health-reminders',
    });
  });

  it('expands upcoming medicine fire slots chronologically and skips disabled meds', () => {
    const meds: MedicineReminder[] = [
      {
        id: 'm1',
        name: 'Metformin',
        dose: '500 mg',
        times: ['08:00', '20:00'],
        enabled: true,
        createdAt: 1000,
      },
      {
        id: 'm2',
        name: 'Disabled Vitamin',
        dose: '1 tab',
        times: ['09:00'],
        enabled: false,
        createdAt: 1000,
      },
    ];

    const from = new Date(2026, 4, 10, 10, 0, 0); // 10:00 AM
    const slots = expandNextMedicineFires(meds, from, 3);
    expect(slots).toHaveLength(2);
    expect(slots[0].medicineId).toBe('m1');
    expect(slots[0].timeStr).toBe('20:00');
    expect(slots[0].fireAt.getHours()).toBe(20);
    expect(slots[1].timeStr).toBe('08:00');
    expect(slots[1].fireAt.getDate()).toBe(11);
  });

  it('computes next water reminder time from last drink or current clock', () => {
    const now = Date.UTC(2026, 5, 1, 12, 0, 0);
    const tenMinAgo = now - 10 * 60 * 1000;
    const next = nextWaterReminderTime(30, tenMinAgo, now);
    expect(next.getTime()).toBe(tenMinAgo + 30 * 60 * 1000);
  });
});
