jest.mock('@modules/umrah-p2p-bridge', () => ({
  UmrahP2PBridge: Object.fromEntries([
    'isAvailable', 'startMesh', 'stopMesh', 'addBeaconListener', 'addPayloadListener',
    'addPeerStateListener', 'addRadioErrorListener', 'addRadioStateListener',
  ].map((method) => [method, jest.fn()])),
}));
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
jest.mock('expo-battery', () => ({
  getBatteryLevelAsync: jest.fn(async () => 0.8),
  getBatteryStateAsync: jest.fn(async () => 1),
  addBatteryLevelListener: () => ({ remove: jest.fn() }),
  addBatteryStateListener: () => ({ remove: jest.fn() }),
  BatteryState: { CHARGING: 2, FULL: 3 },
}));
jest.mock('expo-network', () => ({
  getNetworkStateAsync: jest.fn(async () => ({ isConnected: false })),
  addNetworkStateListener: () => ({ remove: jest.fn() }),
}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

import { Platform } from 'react-native';
import { Barometer } from 'expo-sensors';
import { UmrahP2PBridge, type NativePayloadEvent } from '@modules/umrah-p2p-bridge';
import { P2PMeshController } from '@/engines/P2PMeshBridge';
import { useAppStore } from '@/store/useAppStore';
import type { MeshGroup } from '@/types';

const group = {
  groupId: 'mesh-start-fixture',
  groupName: 'Start fixture',
  groupHashHex: '12345678',
  groupKeyBase64: 'a2V5Zml4dHVyZQ==',
} as MeshGroup;
const callbacks = {
  onPeerUpdated: jest.fn(),
  onMessageReceived: jest.fn(),
  onAnchorReceived: jest.fn(),
  onDutyCycleChanged: jest.fn(),
  onLocalTelemetry: jest.fn(),
};
const noopListener = () => ({ remove: jest.fn() });

function checkpoint<T>() {
  let reached!: () => void;
  let release!: (value: T) => void;
  const entered = new Promise<void>((resolve) => { reached = resolve; });
  const reply = new Promise<T>((resolve) => { release = resolve; });
  return { entered, release, wait: () => { reached(); return reply; } };
}

describe('Mesh startup ownership', () => {
  let controller: P2PMeshController;
  let listeners: Set<(event: NativePayloadEvent) => void>;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.replaceProperty(Platform, 'OS', 'ios'); // The deferred native result is independent of the Android permission prompt.
    controller = new P2PMeshController();
    listeners = new Set();
    jest.spyOn(UmrahP2PBridge, 'isAvailable').mockReturnValue(true);
    jest.spyOn(UmrahP2PBridge, 'startMesh').mockResolvedValue({ ok: true, errors: {} });
    jest.spyOn(UmrahP2PBridge, 'stopMesh').mockResolvedValue(undefined);
    jest.spyOn(UmrahP2PBridge, 'addBeaconListener').mockImplementation(noopListener);
    jest.spyOn(UmrahP2PBridge, 'addPeerStateListener').mockImplementation(noopListener);
    jest.spyOn(UmrahP2PBridge, 'addRadioErrorListener').mockImplementation(noopListener);
    jest.spyOn(UmrahP2PBridge, 'addRadioStateListener').mockImplementation(noopListener);
    jest.spyOn(UmrahP2PBridge, 'addPayloadListener').mockImplementation((listener) => {
      listeners.add(listener);
      return { remove: () => { listeners.delete(listener); } };
    });
    jest.spyOn(Barometer, 'isAvailableAsync').mockResolvedValue(false);
  });

  afterEach(() => {
    controller.stop();
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('keeps only the current payload listener when two starts overlap', async () => {
    const sensor = checkpoint<boolean>();
    jest.mocked(Barometer.isAvailableAsync).mockImplementationOnce(sensor.wait);
    const old = controller.start(group, useAppStore.getState().profile, callbacks);
    await sensor.entered;
    await controller.start({ ...group, groupName: 'Replacement' }, useAppStore.getState().profile, callbacks);
    sensor.release(false);
    await old;

    expect(UmrahP2PBridge.startMesh).toHaveBeenCalledTimes(1);
    expect(listeners.size).toBe(1);
  });

  it('does not start native radios or subscribe after Stop interrupts startup', async () => {
    const sensor = checkpoint<boolean>();
    jest.mocked(Barometer.isAvailableAsync).mockImplementationOnce(sensor.wait);
    const pending = controller.start(group, useAppStore.getState().profile, callbacks);
    await sensor.entered;
    controller.stop();
    sensor.release(false);
    await pending;

    expect(UmrahP2PBridge.startMesh).not.toHaveBeenCalled();
    expect(listeners.size).toBe(0);
    expect(controller.isRunning()).toBe(false);
  });

  it('ignores a late native result after a replacement has taken ownership', async () => {
    const native = checkpoint<Awaited<ReturnType<typeof UmrahP2PBridge.startMesh>>>();
    jest.mocked(UmrahP2PBridge.startMesh).mockImplementationOnce(native.wait);
    const old = controller.start(group, useAppStore.getState().profile, callbacks);
    await native.entered;
    await controller.start({ ...group, groupName: 'Replacement' }, useAppStore.getState().profile, callbacks);
    expect(controller.lastStartIssue).toBeNull();
    native.release({ ok: false, errors: {} });

    await expect(old).resolves.toBe(false);
    expect(UmrahP2PBridge.startMesh).toHaveBeenCalledTimes(2);
    expect(controller.lastStartIssue).toBeNull();
    expect(listeners.size).toBe(1);
  });
});
