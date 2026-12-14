/** v11.5.0: NotificationEngine respects Settings → Alerts; SOS always uses the vibrating, sounding channel. */
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
import * as Notifications from 'expo-notifications';
import { notificationEngine } from '../src/engines/NotificationEngine';
import { useAppStore } from '../src/store/useAppStore';
import { useChatStore } from '../src/store/useChatStore';
import { ALERT_DEFAULTS } from '../src/settings/alertPrefs';

const schedule = Notifications.scheduleNotificationAsync as jest.Mock;
const base = { thread: 'group' as never, isMine: false, senderName: 'Ali', text: 'hi' };

beforeEach(() => {
  schedule.mockClear();
  useAppStore.setState({ ...ALERT_DEFAULTS, quietMode: false });
  useChatStore.setState({ appActive: false, activeThread: null, notificationsMuted: false, mutedThreads: {} } as never);
});

it('message notification uses the full channel by default', async () => {
  await notificationEngine.onIncoming({ ...base, kind: 'text' });
  expect(schedule).toHaveBeenCalledTimes(1);
  expect(schedule.mock.calls[0][0].trigger).toEqual({ channelId: 'messages' });
});
it('Vibration off → no-vibration twin; Sound off too → silent twin', async () => {
  useAppStore.getState().setAlertPrefs({ vibrationEnabled: false });
  await notificationEngine.onIncoming({ ...base, kind: 'text' });
  expect(schedule.mock.calls[0][0].trigger).toEqual({ channelId: 'messages_novib' });
  useAppStore.getState().setAlertPrefs({ soundEnabled: false });
  await notificationEngine.onIncoming({ ...base, kind: 'voice' });
  expect(schedule.mock.calls[1][0].trigger).toEqual({ channelId: 'voice_silent' });
  expect(schedule.mock.calls[1][0].content.sound).toBe(false);
});
it('Message notifications off → no chat notification', async () => {
  useAppStore.getState().setAlertPrefs({ messageNotificationsEnabled: false });
  await notificationEngine.onIncoming({ ...base, kind: 'text' });
  expect(schedule).not.toHaveBeenCalled();
});
it('SOS still vibrates and sounds with every switch off', async () => {
  useAppStore.getState().setAlertPrefs({ vibrationEnabled: false, soundEnabled: false, messageNotificationsEnabled: false, presenceAlertsEnabled: false });
  await notificationEngine.onIncoming({ ...base, kind: 'sos' });
  expect(schedule).toHaveBeenCalledTimes(1);
  expect(schedule.mock.calls[0][0].trigger).toEqual({ channelId: 'sos' });
  expect(schedule.mock.calls[0][0].content.sound).toBe('default');
});
