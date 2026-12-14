/** Direct personal links are separate from volunteer relay consent. Real controller, mocked native I/O. */
(globalThis as any).__DEV__ = false;
const native = {
  isAvailable: () => false,
  setCommunityRelayEnabled: jest.fn(async (_enabled: boolean) => undefined),
  broadcastPayload: jest.fn(async () => 0),
};
jest.mock('@modules/umrah-p2p-bridge', () => ({ UmrahP2PBridge: native }), { virtual: true });
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
jest.mock('expo-battery', () => ({}), { virtual: true });
jest.mock('expo-network', () => ({}), { virtual: true });
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }), { virtual: true });
jest.mock('@/mesh/relayControls', () => ({
  ...jest.requireActual('@/mesh/relayControls'),
  relayControlConsented: jest.fn(() => false),
}));
import { relayControlConsented } from '@/mesh/relayControls';

import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { announcesPresence, publicNickFor, onlineFlagFor } from '@/features/privacy/visibility';
const ctl = p2pMeshController as any;
const channel = () => ({ keyBase64: Buffer.alloc(32, 7).toString('base64'), onBody: jest.fn() });

beforeEach(() => {
  jest.useFakeTimers();
  ctl.running = false;
  ctl.publicChannel = null;
  ctl.nativeForeignLinksOn = null;
  ctl.communityRelayEnabled = false;
  ctl.emergencyRelayEnabled = false;
  ctl.group = null;
  (relayControlConsented as jest.Mock).mockReturnValue(false);
  native.setCommunityRelayEnabled.mockClear();
  native.broadcastPayload.mockClear();
});
afterEach(() => {
  ctl.running = false;
  p2pMeshController.setPublicChannel(null);
  jest.restoreAllMocks();
  jest.clearAllTimers();
  jest.useRealTimers();
});

test.each([null, { groupId: 'group-A' }, { groupId: 'group-B' }])(
  'an attached personal channel admits a physical foreign link with relay off in group %j', (group) => {
    ctl.running = true;
    ctl.group = group;
    p2pMeshController.setPublicChannel(channel());
    expect(native.setCommunityRelayEnabled).toHaveBeenLastCalledWith(true);
    expect(ctl.communityRelayEnabled).toBe(false);
    expect(ctl.emergencyRelayEnabled).toBe(false);
    expect(native.broadcastPayload).not.toHaveBeenCalled();
  },
);

test('detaching the personal channel removes its physical-link demand', () => {
  ctl.running = true;
  p2pMeshController.setPublicChannel(channel());
  p2pMeshController.setPublicChannel(null);
  expect(native.setCommunityRelayEnabled).toHaveBeenLastCalledWith(false);
});

test('stopped radio does not acquire links when the listener attaches', () => {
  p2pMeshController.setPublicChannel(channel());
  expect(native.setCommunityRelayEnabled).not.toHaveBeenCalled();
  expect(ctl.foreignRadioWanted()).toBe(true);
});

test('detaching a listener preserves separately authorized relay link demand', () => {
  ctl.running = true;
  ctl.communityRelayEnabled = true;
  p2pMeshController.setPublicChannel(channel());
  p2pMeshController.setPublicChannel(null);
  expect(native.setCommunityRelayEnabled).toHaveBeenLastCalledWith(true);
});

test.each(['friends', 'hidden'] as const)('physical link admission leaves %s presence policy private', (visibility) => {
  ctl.running = true;
  p2pMeshController.setPublicChannel(channel());
  expect(native.setCommunityRelayEnabled).toHaveBeenLastCalledWith(true);
  expect(announcesPresence(visibility)).toBe(false);
  expect(publicNickFor(visibility, 'Private name')).toBe('');
  if (visibility === 'hidden') expect(onlineFlagFor(visibility, true)).toBe(false);
  expect(native.broadcastPayload).not.toHaveBeenCalled();
});
