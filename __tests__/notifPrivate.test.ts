/**
 * §99 step 3, A21 (U047, port of RoamMesh 3a1e0dd): Hajj showed the sender and a preview in every chat notification,
 * on an insecure lock screen too, with no way to hide them. A persisted "Hide notification content" (notifPrivate,
 * default OFF) now redacts every message, voice, photo and in-app call notification at post time to the app name and
 * "New message" (no sender, no preview). The thread id stays in the data, so a tap still opens the chat. SOS is never
 * hidden. Redaction at post time needs no new Android channel ids (channel visibility is fixed after creation).
 */
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
import * as fs from 'fs';
import * as path from 'path';
import * as Notifications from 'expo-notifications';
import { notificationEngine } from '../src/engines/NotificationEngine';
import { useAppStore } from '../src/store/useAppStore';
import { useChatStore } from '../src/store/useChatStore';
import { ALERT_DEFAULTS } from '../src/settings/alertPrefs';
import { notifPrivacyStrings, redactNotification } from '../src/features/chat/notifPrivacy';

const schedule = Notifications.scheduleNotificationAsync as jest.Mock;
const base = { thread: 'g:G1:dm:7' as never, isMine: false, senderName: 'Ali', text: 'meet at gate 79' };
type Persist = { partialize: (s: any) => any; merge: (p: unknown, c: unknown) => any };
const opts = (): Persist => (useAppStore as any).persist.getOptions();

beforeEach(() => {
  schedule.mockClear();
  useAppStore.setState({ ...ALERT_DEFAULTS, quietMode: false, notifPrivate: false, language: 'en' });
  useChatStore.setState({ appActive: false, activeThread: null, notificationsMuted: false, mutedThreads: {} } as never);
});

describe('A21: Hide notification content', () => {
  it('is off by default and persisted', () => {
    expect(opts().merge({}, { ...useAppStore.getState(), notifPrivate: false }).notifPrivate).toBe(false);
    useAppStore.getState().setNotifPrivate(true);
    expect(opts().partialize(useAppStore.getState()).notifPrivate).toBe(true);
  });

  it('off: the sender and preview are shown, as before', async () => {
    await notificationEngine.onIncoming({ ...base, kind: 'text' });
    const c = schedule.mock.calls[0][0].content;
    expect(`${c.title} ${c.body}`).toMatch(/Ali|gate 79/);
  });

  it('on: text, voice and photo notifications show only the app name and "New message"; the tap still opens the chat', async () => {
    useAppStore.getState().setNotifPrivate(true);
    for (const kind of ['text', 'voice', 'photo'] as const) {
      schedule.mockClear();
      await notificationEngine.onIncoming({ ...base, kind, durationSec: 4 });
      const c = schedule.mock.calls[0][0].content;
      expect(c.title).toBe(notifPrivacyStrings('en').newMessageTitle);
      expect(c.body).toBe(notifPrivacyStrings('en').newMessageBody);
      expect(JSON.stringify({ t: c.title, b: c.body })).not.toMatch(/Ali|gate 79/);
      expect(c.data.thread).toBe('g:G1:dm:7');
    }
  });

  it('on: SOS is never hidden', async () => {
    useAppStore.getState().setNotifPrivate(true);
    await notificationEngine.onIncoming({ ...base, kind: 'sos', text: 'Ali needs help at gate 79' });
    const c = schedule.mock.calls[0][0].content;
    expect(c.title).toMatch(/Ali/);
    expect(c.body).toBe('Ali needs help at gate 79');
  });

  it('redactNotification is the RoamMesh rule (generic title/body only when hidden)', () => {
    const s = notifPrivacyStrings('ar');
    expect(redactNotification({ title: 'A', body: 'B', x: 1 }, false, s)).toEqual({ title: 'A', body: 'B', x: 1 });
    expect(redactNotification({ title: 'A', body: 'B', x: 1 }, true, s)).toEqual({ title: s.newMessageTitle, body: s.newMessageBody, x: 1 });
  });

  it('strings in en/ar/ur, other languages English; Settings > Notifications has the switch', () => {
    for (const l of ['en', 'ar', 'ur']) {
      const s = notifPrivacyStrings(l);
      for (const k of ['newMessageTitle', 'newMessageBody', 'hideContent', 'hideContentDesc'] as const) expect(s[k].length).toBeGreaterThan(3);
    }
    expect(notifPrivacyStrings('ar').hideContent).toMatch(/[؀-ۿ]/);
    expect(notifPrivacyStrings('ur').newMessageBody).toMatch(/[؀-ۿ]/);
    expect(notifPrivacyStrings('fr')).toBe(notifPrivacyStrings('en'));
    expect(notifPrivacyStrings('en').hideContentDesc).toMatch(/SOS/);
    const settings = fs.readFileSync(path.join(__dirname, '..', 'app/(modals)/settings.tsx'), 'utf8');
    const notifSection = settings.slice(settings.indexOf("sec === 'notifications'"));
    expect(notifSection).toMatch(/value=\{app\.notifPrivate === true\}/);
  });
});
