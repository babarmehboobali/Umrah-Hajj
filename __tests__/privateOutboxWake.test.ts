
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

it('wakes private delivery at link settling even within a successful public beacon cooldown', async () => {
  jest.useFakeTimers();
  const stop = start();
  const flush = require('@/features/nearby/nearbyFriends').flushFriendOutbox;
  const channel = require('@/engines/P2PMeshBridge').p2pMeshController.setPublicChannel.mock.calls.at(-1)[0];
  try {
    mockPublic.mockResolvedValue({links:1});
    await expect(sendPresence()).resolves.toBe(true);
    channel.onLinkUp();
    await jest.advanceTimersByTimeAsync(1499);
    expect(flush).not.toHaveBeenCalledWith(expect.any(Number), true);
    await jest.advanceTimersByTimeAsync(1);
    expect(flush).toHaveBeenCalledWith(Date.now(), true);
    expect(mockPublic).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(3500);
    expect(mockPublic).toHaveBeenCalledTimes(2);
    expect(flush.mock.calls.filter((a: unknown[]) => a[1] === true)).toHaveLength(1);
    channel.onLinkUp();
    stop();
    flush.mockClear();
    await jest.advanceTimersByTimeAsync(6000);
    expect(flush).not.toHaveBeenCalled();
  } finally {
    stop();
    jest.useRealTimers();
  }
});
