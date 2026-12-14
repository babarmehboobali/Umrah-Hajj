export type CrowdBand = 'quieter' | 'busy' | 'very_busy';

export type CrowdLocationId = 'mataf' | 'masa' | 'jamarat_day10' | 'jamarat_days11_13';

export interface CrowdLocationMeta {
  id: CrowdLocationId;
  area: 'haram' | 'jamarat';
  hourly: readonly CrowdBand[]; // 24 entries, index 0 = 00:00–00:59 local Makkah time
}

/**
 * Typical offline crowd bands by local hour (0..23).
 * Static historical patterns only — never live sensor data.
 */
export const CROWD_PATTERNS: Record<CrowdLocationId, CrowdLocationMeta> = {
  mataf: {
    id: 'mataf',
    area: 'haram',
    hourly: [
      'quieter',   // 00:00
      'quieter',   // 01:00
      'quieter',   // 02:00
      'busy',      // 03:00 (pre-Fajr arrival)
      'very_busy', // 04:00 (Fajr)
      'busy',      // 05:00
      'quieter',   // 06:00
      'quieter',   // 07:00
      'quieter',   // 08:00
      'busy',      // 09:00
      'busy',      // 10:00
      'very_busy', // 11:00 (pre-Dhuhr)
      'very_busy', // 12:00 (Dhuhr)
      'busy',      // 13:00
      'busy',      // 14:00
      'very_busy', // 15:00 (Asr)
      'very_busy', // 16:00
      'very_busy', // 17:00 (pre-Maghrib)
      'very_busy', // 18:00 (Maghrib)
      'very_busy', // 19:00 (Isha)
      'very_busy', // 20:00
      'busy',      // 21:00
      'busy',      // 22:00
      'quieter',   // 23:00
    ],
  },
  masa: {
    id: 'masa',
    area: 'haram',
    hourly: [
      'quieter',   // 00:00
      'quieter',   // 01:00
      'quieter',   // 02:00
      'quieter',   // 03:00
      'busy',      // 04:00
      'busy',      // 05:00
      'quieter',   // 06:00
      'quieter',   // 07:00
      'quieter',   // 08:00
      'busy',      // 09:00
      'busy',      // 10:00
      'busy',      // 11:00
      'very_busy', // 12:00
      'busy',      // 13:00
      'busy',      // 14:00
      'busy',      // 15:00
      'very_busy', // 16:00
      'very_busy', // 17:00
      'very_busy', // 18:00
      'very_busy', // 19:00
      'busy',      // 20:00
      'busy',      // 21:00
      'quieter',   // 22:00
      'quieter',   // 23:00
    ],
  },
  jamarat_day10: {
    id: 'jamarat_day10',
    area: 'jamarat',
    hourly: [
      'quieter',   // 00:00
      'quieter',   // 01:00
      'quieter',   // 02:00
      'quieter',   // 03:00
      'busy',      // 04:00 (early walkers from Muzdalifah)
      'busy',      // 05:00
      'very_busy', // 06:00 (sunrise peak)
      'very_busy', // 07:00
      'very_busy', // 08:00
      'very_busy', // 09:00
      'very_busy', // 10:00
      'busy',      // 11:00
      'busy',      // 12:00
      'busy',      // 13:00
      'busy',      // 14:00
      'busy',      // 15:00
      'busy',      // 16:00
      'quieter',   // 17:00
      'quieter',   // 18:00
      'quieter',   // 19:00
      'quieter',   // 20:00
      'quieter',   // 21:00
      'quieter',   // 22:00
      'quieter',   // 23:00
    ],
  },
  jamarat_days11_13: {
    id: 'jamarat_days11_13',
    area: 'jamarat',
    hourly: [
      'quieter',   // 00:00
      'quieter',   // 01:00
      'quieter',   // 02:00
      'quieter',   // 03:00
      'quieter',   // 04:00
      'quieter',   // 05:00
      'quieter',   // 06:00
      'quieter',   // 07:00
      'quieter',   // 08:00
      'quieter',   // 09:00
      'quieter',   // 10:00
      'busy',      // 11:00 (staging before Zawal)
      'very_busy', // 12:00 (Zawal peak)
      'very_busy', // 13:00
      'very_busy', // 14:00
      'very_busy', // 15:00
      'busy',      // 16:00
      'busy',      // 17:00
      'busy',      // 18:00
      'quieter',   // 19:00
      'quieter',   // 20:00
      'quieter',   // 21:00
      'quieter',   // 22:00
      'quieter',   // 23:00
    ],
  },
};

export const CROWD_LOCATIONS: readonly CrowdLocationMeta[] = [
  CROWD_PATTERNS.mataf,
  CROWD_PATTERNS.masa,
  CROWD_PATTERNS.jamarat_day10,
  CROWD_PATTERNS.jamarat_days11_13,
];

export function getTypicalCrowdBand(locationId: CrowdLocationId, hour: number): CrowdBand {
  const normalizedHour = ((Math.floor(hour) % 24) + 24) % 24;
  return CROWD_PATTERNS[locationId].hourly[normalizedHour] ?? 'busy';
}
