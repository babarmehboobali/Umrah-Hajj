import { HARAM_LANDMARKS, type ExtendedHaramLandmark } from '@/data/haramGates';
import { bearingDegrees, estimateWalkingMinutes, haversineMeters } from '@/engines/HaramGeoEngine';
import type { GeoCoord, PinnedAnchor } from '@/types';

export type TakeMeBackMode = 'hotel' | 'group' | 'anchor' | 'landmark';

export interface GroupPeerSnapshot {
  id: string;
  name: string;
  lastSeenCoord?: GeoCoord | null;
  lastSeenLandmark?: string | null;
  lastGateId?: number | null;
  lastSeenAtMs?: number | null;
  isInRange?: boolean;
}

export interface TakeMeBackInput {
  mode: TakeMeBackMode;
  hotelCoord?: GeoCoord | null;
  hotelName?: string | null;
  anchors?: PinnedAnchor[];
  selectedAnchorId?: string | null;
  selectedLandmarkId?: number | null;
  peers?: GroupPeerSnapshot[];
  nowMs?: number;
}

export interface ResolvedDestination {
  mode: TakeMeBackMode;
  coord: GeoCoord | null;
  label: string;
  sublabel?: string;
  approx: boolean;
  crowded: boolean;
  missingReason:
    | 'none'
    | 'hotel_not_set'
    | 'no_group_signal'
    | 'no_anchor_selected'
    | 'no_landmark_selected';
  fallbackUsed: boolean;
}

export interface CompassSensorInput {
  hasGpsLock: boolean;
  gpsAccuracyMeters: number | null;
  headingDeg: number | null;
  headingJitterDeg?: number | null;
}

export type CompassReadinessState =
  | 'waiting_for_gps'
  | 'waiting_for_target'
  | 'low_confidence'
  | 'ready';

export interface CompassGuidance {
  state: CompassReadinessState;
  arrowDegrees: number | null;
  targetBearingDeg: number | null;
  distanceMeters: number | null;
  walkingMinutes: number | null;
  isFacingTarget: boolean;
  angleDeltaDeg: number | null;
  headingStable: boolean;
  gpsAccurate: boolean;
}

const FACING_TOLERANCE_DEG = 15;
const MAX_RELIABLE_GPS_ACCURACY_M = 80;
const MAX_STABLE_HEADING_JITTER_DEG = 25;
const ACTIVE_PEER_WINDOW_MS = 15 * 60 * 1000;

export function normalizeDegrees(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/**
 * Signed shortest angular difference in [-180, 180] from currentHeading to targetBearing.
 * Positive means turn right (clockwise); negative means turn left.
 */
export function signedAngleDelta(currentHeadingDeg: number, targetBearingDeg: number): number {
  const diff = normalizeDegrees(targetBearingDeg) - normalizeDegrees(currentHeadingDeg);
  if (diff > 180) return diff - 360;
  if (diff < -180) return diff + 360;
  return diff;
}

/**
 * Relative rotation (0..359) to apply to an upward-pointing compass arrow
 * so it points toward `targetBearingDeg` when the phone is held at `deviceHeadingDeg`.
 */
export function computeRelativeArrowDegrees(
  deviceHeadingDeg: number,
  targetBearingDeg: number
): number {
  return Math.round(normalizeDegrees(targetBearingDeg - deviceHeadingDeg));
}

export function isFacingTarget(
  deviceHeadingDeg: number,
  targetBearingDeg: number,
  toleranceDeg = FACING_TOLERANCE_DEG
): boolean {
  return Math.abs(signedAngleDelta(deviceHeadingDeg, targetBearingDeg)) <= toleranceDeg;
}

function findLandmarkById(id?: number | null): ExtendedHaramLandmark | undefined {
  if (id == null) return undefined;
  return HARAM_LANDMARKS.find((item) => item.id === id);
}

/**
 * Resolves the active "Take me back" target coordinate and metadata.
 * Never substitutes the Kaaba when the user's hotel is unset.
 */
export function resolveTakeMeBackDestination(input: TakeMeBackInput): ResolvedDestination {
  const anchors = input.anchors ?? [];
  const peers = input.peers ?? [];
  const nowMs = input.nowMs ?? Date.now();

  if (input.mode === 'hotel') {
    const hotelAnchor = anchors.find((a) => a.kind === 'hotel');
    const coord = input.hotelCoord ?? hotelAnchor?.coord ?? null;
    if (!coord) {
      return {
        mode: 'hotel',
        coord: null,
        label: input.hotelName?.trim() || '',
        approx: false,
        crowded: false,
        missingReason: 'hotel_not_set',
        fallbackUsed: false,
      };
    }
    return {
      mode: 'hotel',
      coord,
      label: input.hotelName?.trim() || hotelAnchor?.label || 'Hotel',
      approx: false,
      crowded: false,
      missingReason: 'none',
      fallbackUsed: false,
    };
  }

  if (input.mode === 'group') {
    const peersWithCoords = peers
      .filter((p): p is GroupPeerSnapshot & { lastSeenCoord: GeoCoord } => Boolean(p.lastSeenCoord))
      .sort((a, b) => (b.lastSeenAtMs ?? 0) - (a.lastSeenAtMs ?? 0));

    const activePeer = peersWithCoords.find(
      (p) => p.isInRange || (p.lastSeenAtMs != null && nowMs - p.lastSeenAtMs <= ACTIVE_PEER_WINDOW_MS)
    );

    if (activePeer) {
      return {
        mode: 'group',
        coord: activePeer.lastSeenCoord,
        label: activePeer.name,
        sublabel: activePeer.lastSeenLandmark ?? undefined,
        approx: false,
        crowded: false,
        missingReason: 'none',
        fallbackUsed: false,
      };
    }

    const lastKnownPeer = peersWithCoords[0];
    if (lastKnownPeer) {
      return {
        mode: 'group',
        coord: lastKnownPeer.lastSeenCoord,
        label: lastKnownPeer.name,
        sublabel: lastKnownPeer.lastSeenLandmark ?? undefined,
        approx: true,
        crowded: false,
        missingReason: 'none',
        fallbackUsed: true,
      };
    }

    const peerWithGate = peers.find((p) => p.lastGateId != null);
    const fallbackGate = findLandmarkById(peerWithGate?.lastGateId);
    if (fallbackGate) {
      return {
        mode: 'group',
        coord: fallbackGate.coord,
        label: fallbackGate.nameEn,
        sublabel: peerWithGate?.name,
        approx: true,
        crowded: Boolean(fallbackGate.crowded),
        missingReason: 'none',
        fallbackUsed: true,
      };
    }

    return {
      mode: 'group',
      coord: null,
      label: '',
      approx: false,
      crowded: false,
      missingReason: 'no_group_signal',
      fallbackUsed: false,
    };
  }

  if (input.mode === 'anchor') {
    const anchor =
      anchors.find((a) => a.id === input.selectedAnchorId) ?? anchors[0] ?? null;
    if (!anchor) {
      return {
        mode: 'anchor',
        coord: null,
        label: '',
        approx: false,
        crowded: false,
        missingReason: 'no_anchor_selected',
        fallbackUsed: false,
      };
    }
    return {
      mode: 'anchor',
      coord: anchor.coord,
      label: anchor.label,
      sublabel: anchor.note,
      approx: false,
      crowded: false,
      missingReason: 'none',
      fallbackUsed: false,
    };
  }

  const landmark = findLandmarkById(input.selectedLandmarkId);
  if (!landmark) {
    return {
      mode: 'landmark',
      coord: null,
      label: '',
      approx: false,
      crowded: false,
      missingReason: 'no_landmark_selected',
      fallbackUsed: false,
    };
  }

  return {
    mode: 'landmark',
    coord: landmark.coord,
    label: landmark.nameEn,
    sublabel: landmark.nameAr,
    approx: Boolean(landmark.approx),
    crowded: Boolean(landmark.crowded),
    missingReason: 'none',
    fallbackUsed: false,
  };
}

export function computeCompassGuidance(
  currentCoord: GeoCoord | null,
  targetCoord: GeoCoord | null,
  sensors: CompassSensorInput
): CompassGuidance {
  const gpsAccurate =
    sensors.gpsAccuracyMeters == null ||
    sensors.gpsAccuracyMeters <= MAX_RELIABLE_GPS_ACCURACY_M;
  const headingStable =
    sensors.headingJitterDeg == null ||
    sensors.headingJitterDeg <= MAX_STABLE_HEADING_JITTER_DEG;

  if (!sensors.hasGpsLock || !currentCoord) {
    return {
      state: 'waiting_for_gps',
      arrowDegrees: null,
      targetBearingDeg: null,
      distanceMeters: null,
      walkingMinutes: null,
      isFacingTarget: false,
      angleDeltaDeg: null,
      headingStable,
      gpsAccurate: false,
    };
  }

  if (!targetCoord) {
    return {
      state: 'waiting_for_target',
      arrowDegrees: null,
      targetBearingDeg: null,
      distanceMeters: null,
      walkingMinutes: null,
      isFacingTarget: false,
      angleDeltaDeg: null,
      headingStable,
      gpsAccurate,
    };
  }

  const distanceMeters = Math.round(haversineMeters(currentCoord, targetCoord));
  const walkingMinutes = estimateWalkingMinutes(distanceMeters);
  const targetBearingDeg = Math.round(bearingDegrees(currentCoord, targetCoord));
  const heading = sensors.headingDeg ?? 0;
  const arrowDegrees = computeRelativeArrowDegrees(heading, targetBearingDeg);
  const delta = Math.round(signedAngleDelta(heading, targetBearingDeg));
  const facing = isFacingTarget(heading, targetBearingDeg);

  const state: CompassReadinessState =
    !gpsAccurate || !headingStable || sensors.headingDeg == null
      ? 'low_confidence'
      : 'ready';

  return {
    state,
    arrowDegrees,
    targetBearingDeg,
    distanceMeters,
    walkingMinutes,
    isFacingTarget: facing,
    angleDeltaDeg: delta,
    headingStable,
    gpsAccurate,
  };
}

const ARABIC_INDIC_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

export function normalizeSearchText(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (ch) => ARABIC_INDIC_MAP[ch] ?? ch)
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .toLowerCase()
    .trim();
}

export interface LandmarkSearchOptions {
  city?: 'Makkah' | 'Madinah' | 'Mashair' | 'all';
  kind?: ExtendedHaramLandmark['kind'] | 'all';
}

export function searchHaramLandmarks(
  query: string,
  options: LandmarkSearchOptions = {},
  source: ExtendedHaramLandmark[] = HARAM_LANDMARKS
): ExtendedHaramLandmark[] {
  const q = normalizeSearchText(query);
  const city = options.city ?? 'all';
  const kind = options.kind ?? 'all';

  return source.filter((item) => {
    if (city !== 'all' && item.city !== city) return false;
    if (kind !== 'all' && item.kind !== kind) return false;
    if (!q) return true;

    const gateStr = item.gateNumber != null ? String(item.gateNumber) : '';
    const haystack = normalizeSearchText(
      `${gateStr} ${item.nameEn} ${item.nameAr} ${item.description}`
    );
    return haystack.includes(q);
  });
}
