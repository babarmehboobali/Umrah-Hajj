/**
 * §99 step 3 round 2 [DEVICE FAIL] Hajj S2 R6: a group DM opened from its notification was marked read locally, but
 * the sender stayed 'Delivered' (80 s and 30 s). Opening the same DM from the chat list gave 'Read' within 4 s.
 *
 * The notification carried the legacy id from threadFor ('dm:<id>' / 'group'), so the notification path opened a
 * different thread id than the chat list ('g:<G>:dm:<id>'), and the receipt send in thread.tsx ran once, on focus,
 * and was skipped while the app was still resuming (appActive false), with nothing re-running it once the app was
 * active. Now:
 *  - the id is canonicalised (canonicalThreadId) before posting, opening, the read mark and the receipt path, so a
 *    notification-opened DM is the same thread as the chat-list one; mutes and the open-chat check accept both ids;
 *  - clearThread dismisses the canonical and the legacy notification (Hajj port of RoamMesh R7: a legacy
 *    'thread-group' / 'thread-dm:<id>' notification is cleared while that chat is open);
 *  - the receipt effect re-runs when the app becomes active, after a short settle so a chat that only flashed on
 *    resume before another notification's chat covered it sends nothing (RoamMesh R3 caveat).
 */
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('expo-notifications', () => ({
  scheduleNotificationAsync: jest.fn(),
  dismissNotificationAsync: jest.fn(async () => undefined),
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
  AndroidImportance: { HIGH: 4, DEFAULT: 3, MAX: 5 },
  AndroidNotificationVisibility: { PUBLIC: 1 },
}));
import * as fs from 'fs';
import * as path from 'path';
import * as Notifications from 'expo-notifications';
import { notificationEngine } from '../src/engines/NotificationEngine';
import { canonicalThreadId, threadAliases } from '../src/mesh/ChatModel';
import { useAppStore } from '../src/store/useAppStore';
import { useChatStore } from '../src/store/useChatStore';
import { useMeshStore } from '../src/store/useMeshStore';
import { ALERT_DEFAULTS } from '../src/settings/alertPrefs';

const N = Notifications as unknown as Record<string, jest.Mock>;
const schedule = Notifications.scheduleNotificationAsync as jest.Mock;
const G = 'G1abcdef';

beforeEach(() => {
  schedule.mockClear();
  N.dismissNotificationAsync!.mockClear();
  useAppStore.setState({ ...ALERT_DEFAULTS, quietMode: false, notifPrivate: false, language: 'en', elderlyMode: false } as never);
  useChatStore.setState({ appActive: false, activeThread: null, notificationsMuted: false, mutedThreads: {} } as never);
  useMeshStore.setState({ group: { groupId: G, groupName: 'Family' } } as never);
});

describe('canonicalThreadId / threadAliases', () => {
  it('a legacy id resolves to the active group, as the chat list opens it', () => {
    expect(canonicalThreadId('dm:7', G)).toBe(`g:${G}:dm:7`);
    expect(canonicalThreadId('group', G)).toBe(`g:${G}`);
    expect(canonicalThreadId(`g:${G}:dm:7`, G)).toBe(`g:${G}:dm:7`);
    expect(canonicalThreadId('g:other:dm:7', G)).toBe('g:other:dm:7');
    expect(canonicalThreadId('dm:7', undefined)).toBe('dm:7');
  });
  it('aliases cover the canonical and the legacy id of the active group only', () => {
    expect(threadAliases('dm:7', G).sort()).toEqual([`g:${G}:dm:7`, 'dm:7'].sort());
    expect(threadAliases(`g:${G}`, G).sort()).toEqual([`g:${G}`, 'group'].sort());
    expect(threadAliases('g:other:dm:7', G)).toEqual(['g:other:dm:7']);
  });
});

describe('notifications use the chat-list thread id', () => {
  it('a legacy DM notification is posted under the canonical id (identifier and tap data)', async () => {
    await notificationEngine.onIncoming({ thread: 'dm:7', isMine: false, kind: 'text', senderName: 'Ali', text: 'hi' });
    const req = schedule.mock.calls[0][0];
    expect(req.identifier).toBe(`thread-g:${G}:dm:7`);
    expect(req.content.data.thread).toBe(`g:${G}:dm:7`);
  });
  it('no notification while that DM is open under either id, and a mute under the legacy id still mutes', async () => {
    useChatStore.setState({ appActive: true, activeThread: `g:${G}:dm:7` } as never);
    await notificationEngine.onIncoming({ thread: 'dm:7', isMine: false, kind: 'text', senderName: 'Ali', text: 'hi' });
    useChatStore.setState({ appActive: true, activeThread: 'dm:7' } as never);
    await notificationEngine.onIncoming({ thread: 'dm:7', isMine: false, kind: 'text', senderName: 'Ali', text: 'hi' });
    useChatStore.setState({ appActive: false, activeThread: null, mutedThreads: { 'dm:7': true } } as never);
    await notificationEngine.onIncoming({ thread: 'dm:7', isMine: false, kind: 'text', senderName: 'Ali', text: 'hi' });
    expect(schedule).not.toHaveBeenCalled();
  });
  it('opening a chat clears its canonical AND legacy notification (R7 port, incl. thread-group)', async () => {
    await notificationEngine.clearThread(`g:${G}:dm:7`);
    expect(N.dismissNotificationAsync!.mock.calls.map((c) => c[0]).sort()).toEqual([`thread-dm:7`, `thread-g:${G}:dm:7`].sort());
    N.dismissNotificationAsync!.mockClear();
    await notificationEngine.clearThread(`g:${G}`);
    expect(N.dismissNotificationAsync!.mock.calls.map((c) => c[0]).sort()).toEqual(['thread-group', `thread-g:${G}`].sort());
  });
  it('a tap on an older (legacy-id) notification opens the canonical thread', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/engines/NotificationEngine.ts'), 'utf8');
    const fn = src.slice(src.indexOf('function openFromNotification'));
    expect(fn).toMatch(/params: \{ id: canonicalThreadId\(thread, useMeshStore\.getState\(\)\.group\?\.groupId\) \}/);
  });
});

describe('thread.tsx: the read and receipt path use the canonical id and wait for the app to be active', () => {
  const src = fs.readFileSync(path.join(__dirname, '../app/(modals)/thread.tsx'), 'utf8');
  it('canonicalises before marking read, clearing and setting the open chat', () => {
    expect(src).toMatch(/const readThread = canonicalThreadId\(thread, activeGroupId\);/);
    expect(src).toMatch(/setActiveThread\(readThread\)/);
    expect(src).toMatch(/markThreadRead\(readThread, Date\.now\(\)\)/);
    expect(src).toMatch(/notificationEngine\.clearThread\(readThread\)/);
  });
  it('receipts re-run when the app becomes active and are cancelled if the chat loses focus first', () => {
    expect(src).toMatch(/const appActive = useChatStore\(\(s\) => s\.appActive\);/);
    const eff = src.slice(src.indexOf('const ids = unreadReceiptIds('), src.indexOf('}, [msgs.length, readThread, isFocused, appActive]);'));
    expect(eff).toMatch(/if \(!appActive \|\| ids\.length === 0\) return undefined;/);
    expect(eff).toMatch(/setTimeout\(/);
    expect(eff).toMatch(/useChatStore\.getState\(\)\.appActive/);
    expect(eff).toMatch(/return \(\) => clearTimeout\(timer\);/);
    expect(src).toMatch(/\}, \[msgs\.length, readThread, isFocused, appActive\]\);/);
  });
});
