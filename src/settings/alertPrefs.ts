/**
 * v11.5.0 Settings → Alerts. Pure rules (no React Native imports) so every engine and the tests share them.
 *
 * The user can switch off everything that disturbs: Vibration, Sound, Nearby-person (presence) alerts, Message
 * notifications, plus optional Quiet hours. SOS is NOT switchable: an incoming SOS always vibrates and sounds,
 * even with Vibration / Sound off and during quiet hours (owner's rule, 25 Nov 2026).
 */
export interface AlertPrefs {
  vibrationEnabled?: boolean;
  soundEnabled?: boolean;
  presenceAlertsEnabled?: boolean;
  messageNotificationsEnabled?: boolean;
  quietHoursEnabled?: boolean;
  /** Minutes after local midnight. */
  quietHoursStartMin?: number;
  quietHoursEndMin?: number;
}

export interface AlertPolicy {
  /** Non-SOS vibration (taps, new message, separated, call ring). */
  vibrate: boolean;
  /** Non-SOS sounds (chimes, call ring tone, notification sound). */
  sound: boolean;
  /** "Member separated / lost / nearby" alerts. */
  presence: boolean;
  /** Message notifications in the status bar. During quiet hours they still arrive, silently. */
  messages: boolean;
  inQuietHours: boolean;
}

export const ALERT_DEFAULTS: Required<AlertPrefs> = {
  vibrationEnabled: true,
  soundEnabled: true,
  presenceAlertsEnabled: true,
  messageNotificationsEnabled: true,
  quietHoursEnabled: false,
  quietHoursStartMin: 22 * 60,
  quietHoursEndMin: 6 * 60,
};

/** SOS always vibrates and sounds. Deliberately not derived from any preference. */
export const SOS_POLICY = Object.freeze({ vibrate: true, sound: true });

export function clampMinuteOfDay(m: unknown, fallback: number): number {
  const n = typeof m === 'number' && Number.isFinite(m) ? Math.round(m) : fallback;
  return ((n % 1440) + 1440) % 1440;
}

/** True when `date` (local time) falls inside quiet hours. Handles ranges that cross midnight (22:00 → 06:00). */
export function inQuietHours(p: AlertPrefs, date: Date = new Date()): boolean {
  if (!p.quietHoursEnabled) return false;
  const start = clampMinuteOfDay(p.quietHoursStartMin, ALERT_DEFAULTS.quietHoursStartMin);
  const end = clampMinuteOfDay(p.quietHoursEndMin, ALERT_DEFAULTS.quietHoursEndMin);
  if (start === end) return false;
  const now = date.getHours() * 60 + date.getMinutes();
  return start < end ? now >= start && now < end : now >= start || now < end;
}

export function alertPolicy(p: AlertPrefs, date: Date = new Date()): AlertPolicy {
  const quiet = inQuietHours(p, date);
  return {
    vibrate: p.vibrationEnabled !== false && !quiet,
    sound: p.soundEnabled !== false && !quiet,
    presence: p.presenceAlertsEnabled !== false && !quiet,
    messages: p.messageNotificationsEnabled !== false,
    inQuietHours: quiet,
  };
}

/** "22:00" style label for a minute of day. */
export function formatMinuteOfDay(m: number): string {
  const v = clampMinuteOfDay(m, 0);
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
}

/** Android notification channel for a kind, given the policy. SOS always uses the full (vibrate + sound) channel. */
export function channelFor(channel: string, policy: Pick<AlertPolicy, 'vibrate' | 'sound'>): string {
  if (channel === 'sos') return 'sos';
  if (policy.vibrate && policy.sound) return channel;
  if (policy.sound) return `${channel}_novib`;
  if (policy.vibrate) return `${channel}_nosound`;
  return `${channel}_silent`;
}
