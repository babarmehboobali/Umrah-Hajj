import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';
import { alertPolicy } from '@/settings/alertPrefs';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import type { MedicineReminder } from '@/store/useHealthStore';
import { PlatinumTheme } from '@/theme/platinumTheme';

export interface ScheduledFireSlot {
  medicineId: string;
  medicineName: string;
  dose: string;
  timeStr: string;
  fireAt: Date;
}

export interface HealthNotifyPolicy {
  silent: boolean;
  channelId: 'health-reminders' | 'health-reminders-silent' | 'health-reminders-novib';
}

const WATER_NOTIFICATION_ID = 'health-water-periodic';
const MED_PREFIX = 'health-med-';
const SNOOZE_PREFIX = 'health-med-snooze-';

/**
 * Pure policy helper: during Salah / quietMode, reminders still deliver silently
 * without playing loud chimes, while leaving SOS alerts untouched.
 */
export function resolveHealthNotifyPolicy(quietMode: boolean, vibrationEnabled: boolean = true): HealthNotifyPolicy {
  if (quietMode) return { silent: true, channelId: 'health-reminders-silent' };
  // v11.5.0: Settings → Vibration off → same sound, no vibration.
  return { silent: false, channelId: vibrationEnabled ? 'health-reminders' : 'health-reminders-novib' };
}

/**
 * Pure schedule expansion: computes the next `horizonCount` upcoming fire timestamps
 * for enabled medicines starting from `fromDate`.
 */
export function expandNextMedicineFires(
  medicines: readonly MedicineReminder[],
  fromDate: Date = new Date(),
  horizonCount: number = 10
): ScheduledFireSlot[] {
  const slots: ScheduledFireSlot[] = [];
  const startMs = fromDate.getTime();

  for (const med of medicines) {
    if (!med.enabled || med.times.length === 0) continue;

    for (const timeStr of med.times) {
      const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeStr);
      if (!match) continue;
      const hour = Number(match[1]);
      const minute = Number(match[2]);

      // Search up to 8 days ahead to find the next valid occurrence matching optional daysOfWeek
      for (let dayOffset = 0; dayOffset <= 7; dayOffset++) {
        const candidate = new Date(fromDate);
        candidate.setDate(fromDate.getDate() + dayOffset);
        candidate.setHours(hour, minute, 0, 0);

        if (candidate.getTime() <= startMs) continue;
        if (
          med.daysOfWeek &&
          med.daysOfWeek.length > 0 &&
          !med.daysOfWeek.includes(candidate.getDay())
        ) {
          continue;
        }

        slots.push({
          medicineId: med.id,
          medicineName: med.name,
          dose: med.dose,
          timeStr,
          fireAt: candidate,
        });
        break;
      }
    }
  }

  slots.sort((a, b) => a.fireAt.getTime() - b.fireAt.getTime());
  return slots.slice(0, Math.max(0, horizonCount));
}

/**
 * Pure water reminder interval calculator: computes next reminder Date from last drink or now.
 */
export function nextWaterReminderTime(
  intervalMin: number,
  lastDrinkAt: number | null,
  nowMs: number = Date.now()
): Date {
  const safeIntervalMs = Math.max(15, Math.min(180, Math.round(intervalMin))) * 60 * 1000;
  if (typeof lastDrinkAt === 'number' && lastDrinkAt > 0 && lastDrinkAt <= nowMs) {
    const candidate = lastDrinkAt + safeIntervalMs;
    if (candidate > nowMs + 10_000) {
      return new Date(candidate);
    }
  }
  return new Date(nowMs + safeIntervalMs);
}

let channelsReady: string | null = null;

async function ensureHealthChannels(): Promise<void> {
  const lang = useAppStore.getState().language;
  // Re-label the channels whenever the app language changes (names show in Android notification settings).
  if (channelsReady === lang || Platform.OS !== 'android') return;
  channelsReady = lang;
  const tr = t(lang);
  try {
    await Notifications.setNotificationChannelAsync('health-reminders', {
      name: tr.healthChanName,
      importance: Notifications.AndroidImportance.DEFAULT,
      vibrationPattern: [0, 200],
      lightColor: PlatinumTheme.colors.cyan,
      showBadge: false,
    });
    await Notifications.setNotificationChannelAsync('health-reminders-novib', {
      name: tr.healthChanNovibName,
      importance: Notifications.AndroidImportance.DEFAULT,
      enableVibrate: false,
      vibrationPattern: [0],
      lightColor: PlatinumTheme.colors.cyan,
      showBadge: false,
    });
    await Notifications.setNotificationChannelAsync('health-reminders-silent', {
      name: tr.healthChanSilentName,
      importance: Notifications.AndroidImportance.LOW,
      sound: null,
      enableVibrate: false,
      showBadge: false,
    });
  } catch {
    /* ignore if notification permissions/channels unavailable */
  }
}

export const healthRemindersEngine = {
  async syncWaterReminder(opts: {
    enabled: boolean;
    intervalMin: number;
    quietMode: boolean;
    title: string;
    body: string;
  }): Promise<void> {
    try {
      await Notifications.cancelScheduledNotificationAsync(WATER_NOTIFICATION_ID);
    } catch {
      /* ignore */
    }
    if (!opts.enabled) return;

    await ensureHealthChannels();
    const policy = resolveHealthNotifyPolicy(opts.quietMode || !alertPolicy(useAppStore.getState()).sound, alertPolicy(useAppStore.getState()).vibrate);
    const seconds = Math.max(15, Math.min(180, Math.round(opts.intervalMin))) * 60;

    try {
      await Notifications.scheduleNotificationAsync({
        identifier: WATER_NOTIFICATION_ID,
        content: {
          title: opts.title,
          body: opts.body,
          sound: policy.silent ? false : 'default',
          data: { screen: 'heat-medical', kind: 'water' },
          color: PlatinumTheme.colors.cyan,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
          seconds,
          repeats: true,
          ...(Platform.OS === 'android' ? { channelId: policy.channelId } : {}),
        },
      });
    } catch {
      /* ignore when notifications are denied */
    }
  },

  async syncMedicineReminders(opts: {
    medicines: readonly MedicineReminder[];
    quietMode: boolean;
    titlePrefix: string;
  }): Promise<void> {
    await ensureHealthChannels();
    const policy = resolveHealthNotifyPolicy(opts.quietMode || !alertPolicy(useAppStore.getState()).sound, alertPolicy(useAppStore.getState()).vibrate);

    try {
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      for (const item of scheduled) {
        if (item.identifier.startsWith(MED_PREFIX) && !item.identifier.startsWith(SNOOZE_PREFIX)) {
          await Notifications.cancelScheduledNotificationAsync(item.identifier);
        }
      }
    } catch {
      /* ignore */
    }

    for (const med of opts.medicines) {
      if (!med.enabled) continue;
      for (const timeStr of med.times) {
        const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeStr);
        if (!match) continue;
        const hour = Number(match[1]);
        const minute = Number(match[2]);
        const days = med.daysOfWeek && med.daysOfWeek.length > 0 ? med.daysOfWeek : [undefined];

        for (const day of days) {
          // Expo CalendarTrigger weekday uses 1=Sunday .. 7=Saturday
          const weekday = typeof day === 'number' ? day + 1 : undefined;
          const id = `${MED_PREFIX}${med.id}-${timeStr.replace(':', '')}-${weekday ?? 'daily'}`;
          const body = med.dose ? `${med.name} • ${med.dose} (${timeStr})` : `${med.name} (${timeStr})`;
          try {
            await Notifications.scheduleNotificationAsync({
              identifier: id,
              content: {
                title: opts.titlePrefix,
                body,
                sound: policy.silent ? false : 'default',
                data: { screen: 'heat-medical', kind: 'medicine', medicineId: med.id },
                color: '#D4AF37',
              },
              trigger: {
                type: Notifications.SchedulableTriggerInputTypes.CALENDAR,
                hour,
                minute,
                ...(typeof weekday === 'number' ? { weekday } : {}),
                repeats: true,
                ...(Platform.OS === 'android' ? { channelId: policy.channelId } : {}),
              },
            });
          } catch {
            /* ignore */
          }
        }
      }
    }
  },

  async snoozeMedicine(opts: {
    medicine: MedicineReminder;
    snoozeMinutes?: number;
    quietMode: boolean;
    titlePrefix: string;
  }): Promise<void> {
    await ensureHealthChannels();
    const policy = resolveHealthNotifyPolicy(opts.quietMode || !alertPolicy(useAppStore.getState()).sound, alertPolicy(useAppStore.getState()).vibrate);
    const delaySec = Math.max(5, Math.min(60, opts.snoozeMinutes ?? 10)) * 60;
    const id = `${SNOOZE_PREFIX}${opts.medicine.id}-${Date.now()}`;
    const body = opts.medicine.dose
      ? `${opts.medicine.name} • ${opts.medicine.dose}`
      : opts.medicine.name;
    try {
      await Notifications.scheduleNotificationAsync({
        identifier: id,
        content: {
          title: opts.titlePrefix,
          body,
          sound: policy.silent ? false : 'default',
          data: { screen: 'heat-medical', kind: 'medicine_snooze', medicineId: opts.medicine.id },
          color: '#D4AF37',
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
          seconds: delaySec,
          repeats: false,
          ...(Platform.OS === 'android' ? { channelId: policy.channelId } : {}),
        },
      });
    } catch {
      /* ignore */
    }
  },
};
