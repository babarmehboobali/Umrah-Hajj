import * as Notifications from 'expo-notifications';
import { OfflinePrayerSchedule } from '@/engines/HaramGeoEngine';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';

export type PrayerKey = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';

export interface NextPrayerResult {
  prayer: PrayerKey;
  timeLabel: string;
  targetTimestampMs: number;
  countdownSeconds: number;
  isTomorrow: boolean;
}

export type NusukPermitType = 'umrah' | 'rawdah' | 'other';

export interface NusukPermit {
  id: string;
  type: NusukPermitType;
  label: string;
  windowStartMs: number;
  remind2h: boolean;
  remind15m: boolean;
  notificationIds: string[];
}

export interface NusukReminderTimes {
  twoHoursBeforeMs: number | null;
  fifteenMinutesBeforeMs: number | null;
}

const ORDERED_PRAYERS: readonly PrayerKey[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

function getStrings() {
  const language = useAppStore.getState().language;
  return t(language);
}

function getLocalizedPrayerName(prayer: PrayerKey): string {
  const strings = getStrings();
  switch (prayer) {
    case 'fajr':
      return strings.prayerFajr;
    case 'dhuhr':
      return strings.prayerDhuhr;
    case 'asr':
      return strings.prayerAsr;
    case 'maghrib':
      return strings.prayerMaghrib;
    case 'isha':
      return strings.prayerIsha;
  }
}

function getLocalizedNusukPermitType(type: NusukPermitType): string {
  const strings = getStrings();
  switch (type) {
    case 'umrah':
      return strings.nusukPermitTypeUmrah;
    case 'rawdah':
      return strings.nusukPermitTypeRawdah;
    case 'other':
    default:
      return strings.nusukPermitTypeOther;
  }
}

/**
 * Parses a 12-hour formatted string such as "5:14 AM" or "12:22 PM" into minutes since midnight.
 */
export function parse12HourTimeToMinutes(timeStr: string): number {
  const trimmed = timeStr.trim();
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(trimmed);
  if (!match) {
    return 0;
  }
  let hours = parseInt(match[1] ?? '0', 10);
  const minutes = parseInt(match[2] ?? '0', 10);
  const period = (match[3] ?? 'AM').toUpperCase();

  if (period === 'AM') {
    if (hours === 12) hours = 0;
  } else {
    if (hours !== 12) hours += 12;
  }
  return hours * 60 + minutes;
}

/**
 * Resolves the next obligatory prayer and countdown seconds from an OfflinePrayerSchedule and `now`.
 */
export function getNextPrayerFromSchedule(
  schedule: OfflinePrayerSchedule,
  now: Date = new Date()
): NextPrayerResult {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const nowMs = now.getTime();

  for (const key of ORDERED_PRAYERS) {
    const timeLabel = schedule[key];
    const mins = parse12HourTimeToMinutes(timeLabel);
    const targetMs = startOfToday.getTime() + mins * 60_000;
    if (targetMs > nowMs) {
      return {
        prayer: key,
        timeLabel,
        targetTimestampMs: targetMs,
        countdownSeconds: Math.max(0, Math.floor((targetMs - nowMs) / 1000)),
        isTomorrow: false,
      };
    }
  }

  // All prayers today have passed; wrap to tomorrow's Fajr using same schedule approximation
  const fajrMins = parse12HourTimeToMinutes(schedule.fajr);
  const tomorrowStartMs = startOfToday.getTime() + 24 * 60 * 60_000;
  const targetMs = tomorrowStartMs + fajrMins * 60_000;

  return {
    prayer: 'fajr',
    timeLabel: schedule.fajr,
    targetTimestampMs: targetMs,
    countdownSeconds: Math.max(0, Math.floor((targetMs - nowMs) / 1000)),
    isTomorrow: true,
  };
}

export function formatCountdownSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Computes local notification fire timestamps (2 hours before and 15 minutes before) for a Nusuk permit.
 * Returns null for any reminder that would fire at or before `nowMs`.
 */
export function computeNusukReminderFireTimes(
  windowStartMs: number,
  options: { remind2h: boolean; remind15m: boolean },
  nowMs: number = Date.now()
): NusukReminderTimes {
  const twoHoursMs = windowStartMs - 2 * 60 * 60_000;
  const fifteenMinsMs = windowStartMs - 15 * 60_000;

  return {
    twoHoursBeforeMs: options.remind2h && twoHoursMs > nowMs ? twoHoursMs : null,
    fifteenMinutesBeforeMs: options.remind15m && fifteenMinsMs > nowMs ? fifteenMinsMs : null,
  };
}

export async function scheduleNusukLocalNotifications(
  permit: Omit<NusukPermit, 'notificationIds'>,
  quietMode: boolean
): Promise<string[]> {
  const fireTimes = computeNusukReminderFireTimes(permit.windowStartMs, {
    remind2h: permit.remind2h,
    remind15m: permit.remind15m,
  });
  const ids: string[] = [];
  const strings = getStrings();
  const permitTypeLabel = getLocalizedNusukPermitType(permit.type);

  try {
    const perms = await Notifications.getPermissionsAsync();
    if (perms.status !== 'granted') {
      const req = await Notifications.requestPermissionsAsync();
      if (req.status !== 'granted') return ids;
    }

    if (fireTimes.twoHoursBeforeMs) {
      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title: strings.nusukNotify2hTitle.replace('{type}', permitTypeLabel),
          body: permit.label || strings.nusukNotify2hDefaultBody,
          sound: !quietMode,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(fireTimes.twoHoursBeforeMs),
        },
      });
      ids.push(id);
    }

    if (fireTimes.fifteenMinutesBeforeMs) {
      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title: strings.nusukNotify15mTitle.replace('{type}', permitTypeLabel),
          body: permit.label || strings.nusukNotify15mDefaultBody,
          sound: !quietMode,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(fireTimes.fifteenMinutesBeforeMs),
        },
      });
      ids.push(id);
    }
  } catch {
    // Graceful no-op when notifications are unavailable in simulator/headless mode
  }

  return ids;
}

export async function cancelScheduledNotificationIds(ids: readonly string[]): Promise<void> {
  for (const id of ids) {
    try {
      await Notifications.cancelScheduledNotificationAsync(id);
    } catch {
      // Ignore already fired or missing notifications
    }
  }
}

export async function scheduleNextPrayerPreAlert(
  nextPrayer: NextPrayerResult,
  leadMinutes: number,
  quietMode: boolean
): Promise<string | null> {
  const triggerMs = nextPrayer.targetTimestampMs - leadMinutes * 60_000;
  if (triggerMs <= Date.now()) return null;

  const strings = getStrings();

  try {
    const perms = await Notifications.getPermissionsAsync();
    if (perms.status !== 'granted') {
      const req = await Notifications.requestPermissionsAsync();
      if (req.status !== 'granted') return null;
    }

    const titleName = getLocalizedPrayerName(nextPrayer.prayer);
    return await Notifications.scheduleNotificationAsync({
      content: {
        title: strings.prayerPreAlertTitle
          .replace('{prayer}', titleName)
          .replace('{minutes}', String(leadMinutes))
          .replace('{time}', nextPrayer.timeLabel),
        body: strings.prayerPreAlertBody,
        sound: !quietMode,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(triggerMs),
      },
    });
  } catch {
    return null;
  }
}
