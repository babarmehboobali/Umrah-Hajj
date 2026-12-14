import * as ExpoHaptics from 'expo-haptics';
import { Platform, Vibration as RNVibration } from 'react-native';
import { useAppStore } from '@/store/useAppStore';
import { alertPolicy, type AlertPolicy } from '@/settings/alertPrefs';

/**
 * v11.5.0: the ONE place the app vibrates. Every screen and engine imports this instead of expo-haptics or
 * react-native's Vibration, so Settings → Alerts → Vibration (and Quiet hours) is respected everywhere.
 *  - SOS ALWAYS vibrates (sosAlertAsync / Vibration.vibrateSos ignore every switch and quiet hours).
 *  - Radio-driven alerts (new message, member separated, …) are rate-limited to one buzz per ALERT_GAP_MS, so a
 *    burst of frames or beacons can never become continuous vibration.
 *  - A repeating SOS pattern stops by itself after SOS_VIBRATION_MAX_MS (the alert stays on screen).
 */
export const ImpactFeedbackStyle = ExpoHaptics.ImpactFeedbackStyle;
export const NotificationFeedbackType = ExpoHaptics.NotificationFeedbackType;
export type ImpactFeedbackStyle = ExpoHaptics.ImpactFeedbackStyle;
export type NotificationFeedbackType = ExpoHaptics.NotificationFeedbackType;

export const ALERT_GAP_MS = 2500;
export const SOS_VIBRATION_MAX_MS = 60_000;

export function currentAlertPolicy(): AlertPolicy {
  try {
    return alertPolicy(useAppStore.getState());
  } catch {
    return alertPolicy({});
  }
}
export function vibrationAllowed(): boolean {
  return currentAlertPolicy().vibrate;
}

let lastAlertAt = 0;
/** Throttle used for radio-driven alerts (exported for tests). */
export function takeAlertSlot(now: number = Date.now()): boolean {
  if (now - lastAlertAt < ALERT_GAP_MS) return false;
  lastAlertAt = now;
  return true;
}
let sosStopTimer: ReturnType<typeof setTimeout> | null = null;
export function __resetHapticsForTests(): void {
  lastAlertAt = 0;
  if (sosStopTimer) clearTimeout(sosStopTimer);
  sosStopTimer = null;
}

const done = Promise.resolve();
/** Calls a haptics function synchronously and never lets it throw or reject. */
function safe(fn: () => unknown): Promise<void> {
  try {
    return Promise.resolve(fn()).then(() => undefined, () => undefined);
  } catch {
    return done;
  }
}

/** Tap feedback (user pressed something). */
export function selectionAsync(): Promise<void> {
  if (!vibrationAllowed()) return done;
  return safe(() => ExpoHaptics.selectionAsync());
}
export function impactAsync(style?: ExpoHaptics.ImpactFeedbackStyle): Promise<void> {
  if (!vibrationAllowed()) return done;
  return safe(() => ExpoHaptics.impactAsync(style));
}
/** Success / warning / error buzz. Rate-limited so repeated radio events give one buzz, not a continuous one. */
export function notificationAsync(type?: ExpoHaptics.NotificationFeedbackType): Promise<void> {
  if (!vibrationAllowed() || !takeAlertSlot()) return done;
  return safe(() => ExpoHaptics.notificationAsync(type));
}
/** SOS buzz: ALWAYS (ignores Vibration, Quiet hours and the throttle). Callers only call it for a NEW SOS. */
export function sosAlertAsync(): Promise<void> {
  return safe(() => ExpoHaptics.notificationAsync(ExpoHaptics.NotificationFeedbackType.Error));
}

export const Vibration = {
  /** General vibration (call ring, compass cue). Respects Vibration + Quiet hours. */
  vibrate(pattern: number | number[], repeat?: boolean): void {
    if (Platform.OS === 'web' || !vibrationAllowed()) return;
    RNVibration.vibrate(pattern as number[], repeat);
  },
  /** SOS alarm: ALWAYS vibrates; a repeating pattern stops by itself after SOS_VIBRATION_MAX_MS. */
  vibrateSos(pattern: number[], repeat = true): void {
    if (Platform.OS === 'web') return;
    RNVibration.vibrate(pattern, repeat);
    if (sosStopTimer) clearTimeout(sosStopTimer);
    if (repeat) sosStopTimer = setTimeout(() => { sosStopTimer = null; RNVibration.cancel(); }, SOS_VIBRATION_MAX_MS);
  },
  cancel(): void {
    if (sosStopTimer) clearTimeout(sosStopTimer);
    sosStopTimer = null;
    RNVibration.cancel();
  },
};
