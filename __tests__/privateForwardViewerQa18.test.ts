/**
 * QA18: Forward from the private photo viewer starts the EXISTING private forward flow (usePrivateForward, the logic
 * behind the ForwardPrivate button): trusted picker without the current friend, confirmation, identity re-check and a
 * re-read of the completed bytes of that exact file before staging.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from 'react';
import { render } from './helpers/miniRender';

const mockStage = jest.fn(async () => true);
const mockFriends = [
  { userId: 'friend-a', displayName: 'Aisha', memberId: 1, ed25519PublicKeyHex: 'aa' },
  { userId: 'friend-b', displayName: 'Bilal', memberId: 2, ed25519PublicKeyHex: 'bb' },
];
jest.mock('react-native', () => ({ Alert: { alert: jest.fn() }, Pressable: 'Pressable', Text: 'Text' }));
jest.mock('../src/components/chat/ThreadModals', () => ({ ForwardPickerModal: 'ForwardPickerModal' }));
jest.mock('@/store/useFriendsStore', () => ({
  useFriendsStore: { getState: () => ({ friends: mockFriends, isBlocked: () => false, isSessionBlocked: () => false }) },
}));
jest.mock('@/features/nearby/useFriendChatStore', () => ({ useFriendChatStore: { getState: () => ({ chats: {} }) } }));
jest.mock('@/features/nearby/nearbyFriends', () => ({
  prepareNativeAttachment: jest.fn(() => mockStage),
  readNativeAttachment: jest.fn(async () => ({ name: 'Photo.jpg', data: new Uint8Array([1, 2, 3, 4]), media: { kind: 'image' } })),
  sendFriendDm: jest.fn(),
}));
jest.mock('@/engines/FriendCallOrigin', () => ({ captureOperationOrigin: () => ({ pk: 'owner' }), operationOriginCurrent: () => true }));
jest.mock('@/engines/PrivateTransmissionAuthority', () => ({ privateTransmissionBlocked: () => false }));

import { Alert } from 'react-native';
import { prepareNativeAttachment, readNativeAttachment } from '@/features/nearby/nearbyFriends';
import { privatePeerTrusted, usePrivateForward } from '../src/components/chat/ForwardPrivate';

const file = { id: 'a1', hash: 'h', name: 'Photo.jpg', size: 4, peer: 'friend-a', mine: false, complete: true, media: { kind: 'image' } } as any;
let hook: ReturnType<typeof usePrivateForward>;
function Harness(props: { file: any }) {
  hook = usePrivateForward({ peer: 'friend-a', file: props.file });
  return React.createElement('root', null, hook.picker || null);
}

test('Forward opens the trusted picker and forwards a fresh copy of that exact file', async () => {
  const view = render(React.createElement(Harness, { file }));
  expect(hook.available).toBe(true);
  expect(privatePeerTrusted('friend-a')).toBe(true);
  view.act(() => hook.open());
  const picker = view.all().find((n) => n.type === 'ForwardPickerModal')!;
  expect(picker.props.targets.map((t: any) => t.id)).toEqual(['friend-b']);
  picker.props.onSelect(picker.props.targets[0]);
  const confirm = jest.mocked(Alert.alert).mock.calls.at(-1)!;
  expect(confirm[0]).toBe('Forward to Bilal?');
  const forwardButton = (confirm[2] as any[]).find((b) => b.text === 'Forward');
  await (async () => { forwardButton.onPress(); for (let i = 0; i < 5; i++) await Promise.resolve(); })();
  expect(readNativeAttachment).toHaveBeenCalledWith('friend-a', 'a1', false);
  expect(prepareNativeAttachment).toHaveBeenCalledWith('friend-b', true);
  expect(mockStage).toHaveBeenCalledWith('Photo.jpg', new Uint8Array([1, 2, 3, 4]), { kind: 'image' });
});

test('an incomplete or foreign file cannot open the forward flow', () => {
  for (const f of [{ ...file, complete: false }, { ...file, peer: 'friend-b' }]) {
    const view = render(React.createElement(Harness, { file: f }));
    expect(hook.available).toBe(false);
    view.act(() => hook.open());
    expect(view.all().some((n) => n.type === 'ForwardPickerModal')).toBe(false);
  }
  expect(privatePeerTrusted('stranger')).toBe(false);
});
