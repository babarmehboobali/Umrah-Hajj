/**
 * QA 2026-12-01 (Connection status): the permission card listed raw Android constants (ACCESS_FINE_LOCATION,
 * BLUETOOTH_SCAN ...) and Problems showed "Nearby discovery failed: 8029: MISSING_PERMISSION_NEARBY_WIFI_DEVICES".
 * These helpers turn them into the names the user sees in Android settings, in the app language. The raw values stay
 * on the Radio diagnostics screen for support.
 */
import { qaPolish, type FriendlyPermission } from '@/i18n/qaPolish1201';

const GROUPS: Record<string, FriendlyPermission> = {
  ACCESS_FINE_LOCATION: 'location',
  ACCESS_COARSE_LOCATION: 'location',
  ACCESS_BACKGROUND_LOCATION: 'location',
  BLUETOOTH: 'nearbyDevices',
  BLUETOOTH_ADMIN: 'nearbyDevices',
  BLUETOOTH_SCAN: 'nearbyDevices',
  BLUETOOTH_ADVERTISE: 'nearbyDevices',
  BLUETOOTH_CONNECT: 'nearbyDevices',
  NEARBY_WIFI_DEVICES: 'nearbyDevices',
  POST_NOTIFICATIONS: 'notifications',
  RECORD_AUDIO: 'microphone',
  CAMERA: 'camera',
};

export function permissionGroup(raw: string): FriendlyPermission {
  const name = String(raw).trim().replace(/^android\.permission\./i, '').toUpperCase();
  return GROUPS[name] ?? 'other';
}

/** De-duplicated, in first-seen order, translated: "Location, Nearby devices, Notifications". */
export function friendlyPermissionList(raw: readonly string[], language: string): string {
  const s = qaPolish(language);
  const seen: FriendlyPermission[] = [];
  for (const p of raw) {
    const g = permissionGroup(p);
    if (!seen.includes(g)) seen.push(g);
  }
  // "Other" goes last so the named groups come first.
  seen.sort((a, b) => (a === 'other' ? 1 : 0) - (b === 'other' ? 1 : 0));
  return seen.map((g) => s.permission[g]).join(s.listSeparator);
}

const PERMISSION_ERROR = /MISSING_PERMISSION|SecurityException|permission denied|\bpermission\b/i;
/** Status-code or SCREAMING_CASE tokens that only make sense to developers. */
const CODED_ERROR = /\b\d{3,5}\b\s*:|\b[A-Z]{2,}(?:_[A-Z0-9]+){1,}\b/;

/**
 * User-facing detail for one Problems row. Already friendly text (no code, no constant) passes through unchanged.
 */
export function friendlyProblemDetail(detail: string, language: string): string {
  const s = qaPolish(language);
  const text = String(detail ?? '');
  if (PERMISSION_ERROR.test(text)) return s.problemMissingPermission;
  if (CODED_ERROR.test(text)) return s.problemRadioCode;
  return text;
}
