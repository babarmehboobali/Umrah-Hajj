// Protocol fixture only: production group live voice remains disabled unless independently qualified.
jest.mock('@/config/liveVoice', () => ({ groupLiveVoiceEnabled: () => true }));
/** Real sendLiveSegment seam; native I/O and asynchronous sealing are controlled. No radio result is asserted. */
(globalThis as any).__DEV__ = false;
const native = {
  isAvailable: () => true,
  broadcastPayload: jest.fn(async (_channel: string, _payload: string) => 1),
};
jest.mock('@modules/umrah-p2p-bridge', () => ({ UmrahP2PBridge: native }), { virtual: true });
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
jest.mock('expo-battery', () => ({}), { virtual: true });
jest.mock('expo-network', () => ({}), { virtual: true });
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }), { virtual: true });

import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { zeroTrustSecurity } from '@/engines/ZeroTrustSecurity';
const ctl = p2pMeshController as any;
const body = { k: 'calla', cid: 'call123', to: 2002, seq: 1, op: 'b3B1cw==', at: 100 };
const group = () => ({ groupId: 'group-A', groupKeyBase64: Buffer.alloc(32, 7).toString('base64') });
let resolveSeal: (value: any) => void;
let seal: jest.SpyInstance;
beforeEach(() => {
  jest.useFakeTimers();
  native.broadcastPayload.mockClear();
  ctl.group = group();
  ctl.profile = { memberId: 1001, displayName: 'Local' };
  ctl.startGeneration = 20;
  seal = jest.spyOn(zeroTrustSecurity, 'sealPayload').mockImplementation(() => new Promise((resolve) => { resolveSeal = resolve; }));
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllTimers();
  jest.useRealTimers();
});

test('a revoked capture does not start sealing', async () => {
  const result = ctl.sendLiveSegment(body, () => false);
  if (seal.mock.calls.length) resolveSeal({ ciphertextBase64: 'opaque' });
  await expect(result).resolves.toBe(0);
  expect(seal).not.toHaveBeenCalled();
  expect(native.broadcastPayload).not.toHaveBeenCalled();
});

test('mute/cancellation while sealing prevents native submission', async () => {
  let authorized = true;
  const result = ctl.sendLiveSegment(body, () => authorized);
  expect(seal).toHaveBeenCalledTimes(1);
  authorized = false;
  resolveSeal({ ciphertextBase64: 'opaque' });
  await expect(result).resolves.toBe(0);
  expect(native.broadcastPayload).not.toHaveBeenCalled();
});

test.each(['group', 'profile', 'generation'])('a %s replacement while sealing prevents native submission', async (change) => {
  const result = ctl.sendLiveSegment(body, () => true);
  if (change === 'group') ctl.group = group();
  if (change === 'profile') ctl.profile = { ...ctl.profile };
  if (change === 'generation') ctl.startGeneration++;
  resolveSeal({ ciphertextBase64: 'opaque' });
  await expect(result).resolves.toBe(0);
  expect(native.broadcastPayload).not.toHaveBeenCalled();
});

test('current authorized audio reaches native exactly once', async () => {
  const result = ctl.sendLiveSegment(body, () => true);
  resolveSeal({ ciphertextBase64: 'opaque' });
  await expect(result).resolves.toBe(1);
  expect(native.broadcastPayload).toHaveBeenCalledTimes(1);
  expect(native.broadcastPayload.mock.calls[0]![0]).toBe('live');
});
