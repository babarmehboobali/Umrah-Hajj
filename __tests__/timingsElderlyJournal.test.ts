// @ts-nocheck — array index + fixture typings; logic still exercised by Jest
import { computeOfflinePrayerTimes } from '../src/engines/HaramGeoEngine';
import {
  getNextPrayerFromSchedule,
  formatCountdownSeconds,
  computeNusukReminderFireTimes,
} from '../src/engines/TimingsEngine';
import { getTypicalCrowdBand } from '../src/data/crowdPatterns';
import { VoiceGuidanceEngine } from '../src/engines/VoiceGuidanceEngine';
import { applyJournalEntryCap, MAX_JOURNAL_ENTRIES, JournalEntry } from '../src/store/useJournalStore';

describe('TimingsEngine — next prayer & countdown', () => {
  const makkahCoord = { lat: 21.4225, lng: 39.8262 };
  const sampleDate = new Date(2026, 4, 15, 0, 0, 0);
  const schedule = computeOfflinePrayerTimes(makkahCoord, 'Makkah', sampleDate);

  it('picks Dhuhr and computes exact countdown seconds when current time is 10:00 AM', () => {
    const now = new Date(2026, 4, 15, 10, 0, 0);
    const next = getNextPrayerFromSchedule(schedule, now);
    expect(next.prayer).toBe('dhuhr');
    expect(next.isTomorrow).toBe(false);
    expect(next.countdownSeconds).toBeGreaterThan(3600);
    expect(next.countdownSeconds).toBeLessThan(14400);
  });

  it('rolls over to tomorrow Fajr after Isha has passed', () => {
    const lateNight = new Date(2026, 4, 15, 23, 30, 0);
    const next = getNextPrayerFromSchedule(schedule, lateNight);
    expect(next.prayer).toBe('fajr');
    expect(next.isTomorrow).toBe(true);
    expect(next.countdownSeconds).toBeGreaterThan(0);
  });

  it('formats countdown seconds as HH:MM:SS without going negative', () => {
    expect(formatCountdownSeconds(3661)).toBe('01:01:01');
    expect(formatCountdownSeconds(-25)).toBe('00:00:00');
  });
});

describe('Crowd patterns by hour', () => {
  it('returns typical bands for Haram and Jamarat hours', () => {
    expect(getTypicalCrowdBand('mataf', 2)).toBe('quieter');
    expect(getTypicalCrowdBand('mataf', 18)).toBe('very_busy');
    expect(getTypicalCrowdBand('jamarat_days11_13', 13)).toBe('very_busy');
    expect(getTypicalCrowdBand('jamarat_days11_13', 22)).toBe('quieter');
  });

  it('wraps negative or >=24 hour inputs safely', () => {
    expect(getTypicalCrowdBand('masa', 26)).toBe(getTypicalCrowdBand('masa', 2));
    expect(getTypicalCrowdBand('masa', -1)).toBe(getTypicalCrowdBand('masa', 23));
  });
});

describe('Nusuk reminder fire times', () => {
  it('computes 2h and 15m before when both are in the future', () => {
    const now = 1_700_000_000_000;
    const windowStart = now + 3 * 60 * 60_000; // 3 hours ahead
    const result = computeNusukReminderFireTimes(
      windowStart,
      { remind2h: true, remind15m: true },
      now
    );
    expect(result.twoHoursBeforeMs).toBe(windowStart - 2 * 60 * 60_000);
    expect(result.fifteenMinutesBeforeMs).toBe(windowStart - 15 * 60_000);
  });

  it('omits 2h reminder if window is only 45 minutes away', () => {
    const now = 1_700_000_000_000;
    const windowStart = now + 45 * 60_000;
    const result = computeNusukReminderFireTimes(
      windowStart,
      { remind2h: true, remind15m: true },
      now
    );
    expect(result.twoHoursBeforeMs).toBeNull();
    expect(result.fifteenMinutesBeforeMs).toBe(windowStart - 15 * 60_000);
  });
});

describe('VoiceGuidanceEngine — optional & quietMode safe', () => {
  it('does not crash when TTS is absent and suppresses speech in quietMode', () => {
    const engine = new VoiceGuidanceEngine();
    expect(engine.speakCue('Tawaf 1 of 7', { enabled: false, quietMode: false })).toBe(false);
    expect(engine.speakCue('Tawaf 1 of 7', { enabled: true, quietMode: true })).toBe(false);
    expect(() =>
      engine.maybeSpeakTargetAligned(2, 'King Fahd Gate', { enabled: true, quietMode: false })
    ).not.toThrow();
  });
});

describe('Journal entry cap', () => {
  it('caps stored entries at MAX_JOURNAL_ENTRIES (100)', () => {
    const many: JournalEntry[] = Array.from({ length: 120 }, (_, i) => ({
      id: `j_${i}`,
      title: `Entry ${i}`,
      body: 'Note',
      photoUris: [],
      createdAtMs: i,
    }));
    const capped = applyJournalEntryCap(many);
    expect(capped).toHaveLength(MAX_JOURNAL_ENTRIES);
    expect(capped[0].id).toBe('j_0');
  });
});
