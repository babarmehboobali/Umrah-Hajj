
const mockPublic = jest.fn();
const mockRunning = jest.fn(() => true);
let mockVisibility = 'everyone';
jest.mock('@/engines/P2PMeshBridge', () => ({p2pMeshController: {
  isRunning: mockRunning, getNearbySenderId: () => 12, sendPublic: mockPublic, setPublicChannel: jest.fn(),
}}));
jest.mock('@/store/useAppStore', () => ({useAppStore: {
  getState: () => ({visibility:mockVisibility,profile:{displayName:'QA stranger'}}),
  subscribe: () => () => {}, persist:{hasHydrated:() => true},
}}));
jest.mock('@/store/secureKv', () => ({secureStorageStatus:() => ({mode:'encrypted'})}));
jest.mock('@/features/nearby/friendRequestProof', () => ({
  enabled:true, beaconKeys:async () => ({rb:1}), resetReceiptSession:jest.fn(),
}));
jest.mock('@/features/nearby/friendRendezvous', () => ({enabled:true}));
jest.mock('@/features/nearby/friendSessions', () => ({ensureFriendSessions:jest.fn()}));
jest.mock('@/features/nearby/nearbyFriends', () => ({
  friendChatAllowed:() => true, clearFriendContinuations:jest.fn(), stopPrivateAcceptanceWake:jest.fn(),
  attachNativeAttachmentEvents:jest.fn(), flushPrivateFriendAcks:async () => false, retryFriendRequests:async () => false, flushFriendOutbox:jest.fn(),
}));

jest.mock('@/features/nearby/usePeopleNearbyStore', () => ({usePeopleNearbyStore:{
  getState:() => ({nick:'',visible:true,clearPeople:jest.fn()}),
  subscribe:() => () => {},persist:{hasHydrated:() => true},
}}));
import {sendPresence,startPeopleNearby as start} from '@/features/nearby/peopleNearbyService';

it('tries the first usable discovery handoff immediately after zero links and keeps the successful cooldown',async () => {
  jest.useFakeTimers();
  const stop = start();
  try {
    mockPublic.mockResolvedValueOnce({links:0}).mockResolvedValueOnce({links:1});
    await expect(sendPresence()).resolves.toBe(false);
    await expect(sendPresence()).resolves.toBe(true);
    await expect(sendPresence()).resolves.toBe(false);
    expect(mockPublic).toHaveBeenCalledTimes(2);
    expect(mockPublic.mock.calls[1]?.[0]).toMatchObject({nick:'QA stranger',rb:1});
    const stillAuthorized = mockPublic.mock.calls[1]?.[2];
    expect(stillAuthorized()).toBe(true);
    mockVisibility = 'hidden';
    expect(stillAuthorized()).toBe(false);
    await expect(sendPresence(true)).resolves.toBe(false);
    expect(mockPublic).toHaveBeenCalledTimes(2);
  } finally {
    stop();
    jest.useRealTimers();
  }
});

it('cancels startup and trailing link wake when the service stops', () => {
  jest.useFakeTimers();
  mockVisibility = 'hidden';
  const before = jest.getTimerCount();
  const stop = start();
  try {
    const bridge = require('@/engines/P2PMeshBridge').p2pMeshController;
    const channel = bridge.setPublicChannel.mock.calls.at(-1)[0];
    channel.onLinkUp();
    expect(jest.getTimerCount()).toBeGreaterThan(before);
    stop();
    expect(jest.getTimerCount()).toBe(before);
    channel.onLinkUp();
    expect(jest.getTimerCount()).toBe(before);
  } finally {
    stop();
    jest.useRealTimers();
  }
});
