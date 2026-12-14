export type HeatRiskLevel = 'ok' | 'caution' | 'extreme';

export interface HeatAssessment {
  level: HeatRiskLevel;
  month: number; // 1-12
  hour: number; // 0-23
  isPeakSeason: boolean;
  ambientCelsius?: number;
  recommendedIntervalMin: number;
  titleKey: string;
  guidanceKey: string;
}

export interface GeoCoord {
  latitude: number;
  longitude: number;
}

export interface DistanceSortedItem<T> {
  item: T;
  distanceMeters: number;
  bearingDeg: number;
}

/**
 * Pure offline heat risk heuristic for Makkah / Madinah.
 * Uses local clock + seasonal climate table (May-October northern-hemisphere summer)
 * and optional hardware ambient sensor reading when genuinely available.
 * Never fabricates thermometer readings.
 */
export function assessHeatRisk(
  date: Date = new Date(),
  ambientCelsius?: number | null
): HeatAssessment {
  const month = date.getMonth() + 1; // 1..12
  const hour = date.getHours(); // 0..23
  const isPeakSeason = month >= 5 && month <= 10;

  // If genuine hardware ambient temperature is provided, factor it conservatively
  if (typeof ambientCelsius === 'number' && Number.isFinite(ambientCelsius)) {
    if (ambientCelsius >= 41) {
      return {
        level: 'extreme',
        month,
        hour,
        isPeakSeason,
        ambientCelsius,
        recommendedIntervalMin: 20,
        titleKey: 'heatLevelExtreme',
        guidanceKey: 'heatGuidanceExtreme',
      };
    }
    if (ambientCelsius >= 34) {
      return {
        level: 'caution',
        month,
        hour,
        isPeakSeason,
        ambientCelsius,
        recommendedIntervalMin: 30,
        titleKey: 'heatLevelCaution',
        guidanceKey: 'heatGuidanceCaution',
      };
    }
  }

  if (isPeakSeason) {
    // May-October: 10:00 - 16:59 is extreme solar/heat risk in Makkah & Madinah
    if (hour >= 10 && hour < 17) {
      return {
        level: 'extreme',
        month,
        hour,
        isPeakSeason,
        ambientCelsius: typeof ambientCelsius === 'number' ? ambientCelsius : undefined,
        recommendedIntervalMin: 20,
        titleKey: 'heatLevelExtreme',
        guidanceKey: 'heatGuidanceExtreme',
      };
    }
    // Early morning (07:00-09:59) or evening (17:00-20:59) in summer remains warm
    if ((hour >= 7 && hour < 10) || (hour >= 17 && hour < 21)) {
      return {
        level: 'caution',
        month,
        hour,
        isPeakSeason,
        ambientCelsius: typeof ambientCelsius === 'number' ? ambientCelsius : undefined,
        recommendedIntervalMin: 30,
        titleKey: 'heatLevelCaution',
        guidanceKey: 'heatGuidanceCaution',
      };
    }
    return {
      level: 'ok',
      month,
      hour,
      isPeakSeason,
      ambientCelsius: typeof ambientCelsius === 'number' ? ambientCelsius : undefined,
      recommendedIntervalMin: 45,
      titleKey: 'heatLevelOk',
      guidanceKey: 'heatGuidanceOk',
    };
  }

  // Cooler months (Nov - Apr): midday sun (11:00 - 15:59) still warrants hydration caution
  if (hour >= 11 && hour < 16) {
    return {
      level: 'caution',
      month,
      hour,
      isPeakSeason: false,
      ambientCelsius: typeof ambientCelsius === 'number' ? ambientCelsius : undefined,
      recommendedIntervalMin: 30,
      titleKey: 'heatLevelCaution',
      guidanceKey: 'heatGuidanceCaution',
    };
  }

  return {
    level: 'ok',
    month,
    hour,
    isPeakSeason: false,
    ambientCelsius: typeof ambientCelsius === 'number' ? ambientCelsius : undefined,
    recommendedIntervalMin: 45,
    titleKey: 'heatLevelOk',
    guidanceKey: 'heatGuidanceOk',
  };
}

/**
 * Great-circle Haversine distance in meters between two WGS84 coordinates.
 */
export function haversineMeters(a: GeoCoord, b: GeoCoord): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  return Math.round(R * c);
}

/**
 * Initial compass bearing in degrees [0, 360) from point `from` to point `to`.
 */
export function bearingDegrees(from: GeoCoord, to: GeoCoord): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const lat1 = toRad(from.latitude);
  const lat2 = toRad(to.latitude);
  const dLon = toRad(to.longitude - from.longitude);

  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return Math.round((toDeg(Math.atan2(y, x)) + 360) % 360);
}

/**
 * Formats distance cleanly for elderly-friendly display (e.g. "120 m" or "1.4 km").
 */
export function formatDistanceMeters(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

/**
 * Sorts any list of geo-located items nearest-first relative to `origin`.
 */
export function sortByDistance<T extends GeoCoord>(
  items: readonly T[],
  origin: GeoCoord
): DistanceSortedItem<T>[] {
  return items
    .map((item) => ({
      item,
      distanceMeters: haversineMeters(origin, item),
      bearingDeg: bearingDegrees(origin, item),
    }))
    .sort((a, b) => a.distanceMeters - b.distanceMeters);
}
