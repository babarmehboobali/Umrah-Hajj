/** Tracks a launch from a local notification so app-open ads can stay off. */
export const APP_OPEN_NOTIFICATION_SKIP_MS = 15_000;

let notificationOpenAt = 0;

export function noteOpenedFromNotification(now = Date.now()): void {
  notificationOpenAt = now;
}

export function shouldSkipAppOpenForNotification(now = Date.now()): boolean {
  return notificationOpenAt > 0 && now - notificationOpenAt < APP_OPEN_NOTIFICATION_SKIP_MS;
}
