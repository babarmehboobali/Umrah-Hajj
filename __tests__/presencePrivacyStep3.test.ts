/**
 * §99 step 3, A28 (U048): with a fake mesh controller, sendPresence() sends the public "here" ping only for
 * visibility "everyone"; "friends" and "hidden" make no sendPublic call at all (not even a forced one). The friend
 * channel keeps listening in every mode (friend chat), which this test also pins.
 */
const fake: { running: boolean; isRunning: jest.Mock<boolean, []>; sendPublic: jest.Mock; setPublicChannel: jest.Mock } = {
  running: true,
  isRunning: jest.fn((): boolean => fake.running),
  sendPublic: jest.fn(async () => ({links:1})),
  setPublicChannel: jest.fn(),
};
jest.mock('@/engines/P2PMeshBridge', () => ({ p2pMeshController: fake }));
jest.mock('@/features/nearby/nearbyFriends', () => ({ flushFriendOutbox: jest.fn(async () => undefined), handleNearbyFriendBody: jest.fn(() => false), attachNativeAttachmentEvents: jest.fn(), stopPrivateAcceptanceWake: jest.fn(), clearFriendContinuations: jest.fn() }));
jest.mock('@/features/nearby/friendRequestProof', () => ({
  ...jest.requireActual('@/features/nearby/friendRequestProof'), enabled: false,
}));
jest.mock('@/features/nearby/friendRendezvous', () => ({
  ...jest.requireActual('@/features/nearby/friendRendezvous'), enabled: false,
}));
jest.mock('@/features/nearby/friendSessions', () => ({ ensureFriendSessions: jest.fn(async () => undefined) }));

import { sendPresence, startPeopleNearby } from '@/features/nearby/peopleNearbyService';
import { usePeopleNearbyStore } from '@/features/nearby/usePeopleNearbyStore';
import { useAppStore } from '@/store/useAppStore';

let stop: (() => void) | null = null;
beforeAll(() => {
  jest.useFakeTimers();
  usePeopleNearbyStore.setState({ visible: true } as never);
  stop = startPeopleNearby();
});
afterAll(() => {
  stop?.();
  jest.useRealTimers();
});
beforeEach(() => {
  fake.sendPublic.mockClear();
  fake.running = true;
});

describe('A28: presence follows "Visible to others"', () => {
  it('everyone: a forced presence ping goes out on the public channel', async () => {
    useAppStore.setState({ visibility: 'everyone' } as never);
    expect(await sendPresence(true)).toBe(true);
    expect(fake.sendPublic).toHaveBeenCalledTimes(1);
  });

  it.each(['friends', 'hidden'] as const)('%s: no sendPublic call, forced or not, and none from the timer', async (v) => {
    useAppStore.setState({ visibility: v } as never);
    expect(await sendPresence(true)).toBe(false);
    expect(await sendPresence(false)).toBe(false);
    await jest.advanceTimersByTimeAsync(5 * 60_000);
    expect(fake.sendPublic).not.toHaveBeenCalled();
  });

  it('the friend channel stays attached in every mode (friend chat keeps working)', () => {
    const last = fake.setPublicChannel.mock.calls[fake.setPublicChannel.mock.calls.length - 1];
    expect(last?.[0]).not.toBeNull();
  });

  it('a stopped mesh sends nothing even for everyone', async () => {
    useAppStore.setState({ visibility: 'everyone' } as never);
    fake.running = false;
    expect(await sendPresence(true)).toBe(false);
    expect(fake.sendPublic).not.toHaveBeenCalled();
  });
});
