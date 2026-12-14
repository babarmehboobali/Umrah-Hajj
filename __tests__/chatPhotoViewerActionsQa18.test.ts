/**
 * QA18: tapping a chat photo opens the viewer with its actions inside it (bottom action bar). Renders the real
 * ChatPhotoViewer with react-native primitives mocked as host strings (see helpers/miniRender).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from 'react';
import { render, textOf, type HostNode } from './helpers/miniRender';

let mockLanguage = 'en';
jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
  Image: 'Image', Modal: 'Modal', Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', View: 'View',
  PanResponder: { create: () => ({ panHandlers: {} }) },
  Platform: { OS: 'android', Version: 33 },
  useWindowDimensions: () => ({ width: 360, height: 760 }),
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('expo-file-system/legacy', () => ({ documentDirectory: 'file:///doc/', EncodingType: { Base64: 'base64' }, readAsStringAsync: jest.fn(async () => 'QUJD') }));
jest.mock('@modules/umrah-p2p-bridge', () => ({ UmrahP2PBridge: { saveChatPhoto: jest.fn(async () => true) } }));
jest.mock('@/components/ui/Icon', () => ({ Ionicons: 'Icon' }));
jest.mock('@/store/useAppStore', () => ({ useAppStore: (pick: (s: any) => any) => pick({ language: mockLanguage }) }));

import { Alert } from 'react-native';
import { ChatPhotoViewer } from '../src/components/chat/ChatPhotoViewer';
import { groupPhotoViewerActions, privatePhotoViewerActions, type ViewerAction } from '../src/features/chat/photoViewerActions';

const alert = jest.mocked(Alert.alert);
const PRIVATE_URI = 'data:image/jpeg;base64,/9j/AAAA';
const GROUP_URI = 'file:///doc/mesh-media/photo-1.jpg';

function open(props: Partial<React.ComponentProps<typeof ChatPhotoViewer>> & { uri: string }) {
  const view = render(React.createElement(ChatPhotoViewer, { onClose: () => {}, ...props }));
  const image = view.all().find((n) => n.type === 'Image')!;
  view.act(() => image.props.onLoad({ nativeEvent: { source: { width: 1200, height: 900 } } }));
  return view;
}
const bar = (view: ReturnType<typeof render>) => {
  const row = view.byTestId('photoViewerActions');
  if (!row) return [] as string[];
  const out: string[] = [];
  const walk = (n: HostNode) => { if (n.props.testID?.startsWith('photoViewerAction-')) out.push(n.props.testID.slice(18)); n.children.forEach((c) => 'type' in c && walk(c)); };
  walk(row);
  return out;
};
const press = (view: ReturnType<typeof render>, key: string) => view.act(() => view.byTestId('photoViewerAction-' + key)!.props.onPress());

beforeEach(() => { alert.mockClear(); mockLanguage = 'en'; });

test('an eligible received private photo shows Forward, Save, Info and Delete inside the viewer', () => {
  const item = { id: 'f1', hash: 'h', peer: 'friend-a', mine: false, complete: true, offset: 10, created: Date.now(), media: { kind: 'image' } };
  const forward = jest.fn();
  const actions = privatePhotoViewerActions({
    current: () => item, copyAllowed: () => true, recallAllowed: () => false,
    labels: { forward: 'Forward', deleteMe: 'Delete for me', deleteAll: 'Delete for everyone' },
    forward, deleteForMe: jest.fn(), deleteForAll: jest.fn(),
  });
  const view = open({ uri: PRIVATE_URI, actions, allowCopy: () => true, info: { sender: 'Aisha', time: 1, bytes: 2048 } });
  // Received photo, not mine: no "Delete for everyone" (the existing recall rule).
  expect(bar(view)).toEqual(['forward', 'saveGallery', 'saveDownloads', 'info', 'deleteMe']);
  const labels = bar(view).map((k) => textOf(view.byTestId('photoViewerAction-' + k)!));
  expect(labels).toEqual(['Forward', 'Save to gallery', 'Save to Downloads', 'Info', 'Delete for me']);
  for (const k of bar(view)) {
    const b = view.byTestId('photoViewerAction-' + k)!;
    expect(b.props.accessibilityRole).toBe('button');
    expect(b.props.accessibilityLabel).toBeTruthy();
    expect(b.props.style({ pressed: false })).toMatchObject({ minWidth: 64, minHeight: 56 });
  }
  press(view, 'forward');
  expect(forward).toHaveBeenCalledWith(item);
  press(view, 'info');
  expect(alert.mock.calls.at(-1)?.[0]).toBe('Photo info');
  expect(alert.mock.calls.at(-1)?.[1]).toContain('Aisha');
  expect(alert.mock.calls.at(-1)?.[1]).toContain('2.0 KiB');
  expect(alert.mock.calls.at(-1)?.[1]).toContain('1200 × 900');
  press(view, 'saveGallery');
  expect(alert.mock.calls.at(-1)?.[0]).toBe('Save to gallery?');
});

test('an eligible group photo shows Forward and Forward opens the forward flow for that exact message id', () => {
  const msg = { id: 'm-7', senderId: 4, type: 'photo', imageUri: GROUP_URI, verifiedSignature: true, timestampMs: 1 };
  const forward = jest.fn();
  const actions = groupPhotoViewerActions({
    bind: { id: 'm-7', senderId: 4, uri: GROUP_URI }, live: (id) => (id === msg.id ? msg : undefined),
    copyAllowed: () => true, deleteAllAllowed: () => true,
    labels: { forward: 'Forward', deleteMe: 'Delete for me', deleteAll: 'Delete for everyone' },
    forward, deleteForMe: jest.fn(), deleteForAll: jest.fn(),
  });
  const view = open({ uri: GROUP_URI, actions, allowCopy: () => true, info: { sender: 'Bilal' } });
  expect(bar(view)).toEqual(['forward', 'saveGallery', 'saveDownloads', 'info', 'deleteMe', 'deleteAll']);
  press(view, 'forward');
  expect(forward).toHaveBeenCalledTimes(1);
  expect(forward).toHaveBeenCalledWith('m-7');
});

test('ineligible media shows no Forward, Save or Share', () => {
  const blocked: ViewerAction = { key: 'forward', label: 'Forward', icon: 'arrow-redo', allowed: () => false, run: jest.fn() };
  const view = open({ uri: PRIVATE_URI, actions: [blocked], allowCopy: () => false, onShare: jest.fn() });
  expect(bar(view)).toEqual([]);
  expect(view.all().some((n) => /Forward|Save|Share/.test(String(n.props.accessibilityLabel)))).toBe(false);
});

test('eligibility is re-checked when an action is pressed', () => {
  let eligible = true;
  const run = jest.fn();
  const share = jest.fn();
  const fwd: ViewerAction = { key: 'forward', label: 'Forward', icon: 'arrow-redo', allowed: () => eligible, run };
  const view = open({ uri: PRIVATE_URI, actions: [fwd], allowCopy: () => eligible, onShare: share });
  expect(bar(view)).toEqual(['forward', 'saveGallery', 'saveDownloads', 'share']);
  eligible = false; // e.g. deleted, blocked or recalled while the viewer stays open; no re-render yet
  press(view, 'forward');
  press(view, 'share');
  press(view, 'saveGallery');
  expect(run).not.toHaveBeenCalled();
  expect(share).not.toHaveBeenCalled();
  expect(alert.mock.calls.map((c) => c[0])).toEqual(['Not available', 'Not available', 'Not available']);
});

test('labels are localized and RTL languages get their own strings', () => {
  mockLanguage = 'ar';
  const view = open({ uri: PRIVATE_URI, allowCopy: () => true, info: {} });
  expect(textOf(view.byTestId('photoViewerAction-saveGallery')!)).toBe('حفظ في المعرض');
  expect(view.byLabel('إغلاق الصورة')).toBeTruthy();
  mockLanguage = 'kk'; // partial table: missing keys fall back to English
  const kk = open({ uri: PRIVATE_URI, allowCopy: () => true, info: {} });
  expect(textOf(kk.byTestId('photoViewerAction-saveGallery')!)).toBe('Галереяға сақтау');
  expect(kk.byLabel('Zoom in')).toBeTruthy();
});
