/**
 * Gathers the Communication Advisor input from live stores and device state (port of RoamMesh 5.1 `commContext.ts`).
 * Every native read has a short timeout and a neutral fallback, so a slow or failing call can never block the screen
 * or raise a false alarm (unknown battery = no survival advice; unknown radio = no radio advice).
 */
import * as Battery from 'expo-battery';
import { UmrahP2PBridge, type RadioState } from '@modules/umrah-p2p-bridge';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { useAppStore } from '@/store/useAppStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useFriendChatStore } from '@/features/nearby/useFriendChatStore';
import { survivalMode, type AdvisorInput } from './commEngine';
import type { BridgeStatus } from '@/mesh/InternetBridge';

/**
 * §99 step 3 (A12): the bridge state the advisor reads. "On" = the user's switch and a bridge that is trying to run.
 * A build under the security hold gives the bridge no key, so it reports 'not_configured' and never counts as on
 * (release builds never show the advice); a deliberate pause (no mobile data allowed, low battery) has its own UI.
 */
export function bridgeAdvisorState(status: BridgeStatus | undefined, userOn: boolean): { bridgeEnabled: boolean; bridgeOnline: boolean } {
  const running = status === 'online' || status === 'connecting' || status === 'no_internet' || status === 'needs_upgrade';
  return { bridgeEnabled: userOn && running, bridgeOnline: status === 'online' };
}

/** A12: the live bridge state for the advisor (store snapshot). */
export function currentBridgeAdvisorState(status: BridgeStatus | undefined): { bridgeEnabled: boolean; bridgeOnline: boolean } {
  return bridgeAdvisorState(status, useAppStore.getState().internetBridgeEnabled !== false);
}

const TIMEOUT_MS = 700;

/** Runs `make` (which may throw synchronously) with a timeout; any failure resolves to `fallback`. */
export function safe<T>(make: () => Promise<T>, fallback: T, timeoutMs = TIMEOUT_MS): Promise<T> {
  let p: Promise<T>;
  try {
    p = make();
  } catch {
    return Promise.resolve(fallback);
  }
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(fallback), timeoutMs);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      () => {
        clearTimeout(t);
        resolve(fallback);
      },
    );
  });
}

export interface DeviceAdvisorState {
  radio: RadioState | null;
  batteryPct: number | null;
  powerSaver: boolean;
  charging: boolean;
}

export async function readDeviceAdvisorState(): Promise<DeviceAdvisorState> {
  const [radio, level, state, saver] = await Promise.all([
    safe(() => UmrahP2PBridge.getRadioState(), null as RadioState | null),
    safe(() => Battery.getBatteryLevelAsync(), -1),
    safe(() => Battery.getBatteryStateAsync(), Battery.BatteryState.UNKNOWN),
    safe(() => Battery.isLowPowerModeEnabledAsync(), false),
  ]);
  return {
    radio: radio ?? null,
    batteryPct: typeof level === 'number' && level >= 0 ? Math.round(level * 100) : null,
    powerSaver: Boolean(saver),
    charging: state === Battery.BatteryState.CHARGING || state === Battery.BatteryState.FULL,
  };
}

/** Messages still waiting: group outbox (pings excluded) plus the friend outbox. */
export function queuedCount(meshOutbox: ReadonlyArray<{ ch?: string }>, friendOutbox: Readonly<Record<string, unknown>>): number {
  return meshOutbox.filter((i) => i.ch !== 'ping').length + Object.keys(friendOutbox ?? {}).length;
}

/** Pure: device state + store snapshot → advisor input. */
export function buildAdvisorInput(
  dev: DeviceAdvisorState,
  s: { deniedPermissions: readonly string[]; livePhones: number; relayEnabled: boolean; relayAdviceDismissed?: boolean; batterySaver: boolean; queued: number; bridgeEnabled?: boolean; bridgeOnline?: boolean },
): AdvisorInput {
  return {
    bluetoothOn: dev.radio ? dev.radio.bluetoothOn : null,
    bluetoothPresent: dev.radio ? dev.radio.bluetoothPresent : null,
    locationOn: dev.radio ? dev.radio.locationOn : null,
    deniedPermissions: s.deniedPermissions,
    livePhones: s.livePhones,
    relayEnabled: s.relayEnabled,
    relayAdviceDismissed: s.relayAdviceDismissed === true,
    queued: s.queued,
    survival: survivalMode(dev),
    batterySaver: s.batterySaver,
    bridgeEnabled: s.bridgeEnabled === true,
    bridgeOnline: s.bridgeOnline === true,
  };
}

/** Snapshot of the stores the advisor reads (outside React). */
export function advisorStoreSnapshot(livePhones: number) {
  const app = useAppStore.getState();
  return {
    deniedPermissions: p2pMeshController.lastDeniedPermissions ?? [],
    livePhones,
    relayEnabled: app.communityRelayEnabled === true,
    batterySaver: app.batterySaverEnabled !== false,
    queued: queuedCount(useMeshLinkStore.getState().outbox, useFriendChatStore.getState().outbox),
    ...currentBridgeAdvisorState(useMeshLinkStore.getState().bridgeStats?.status),
  };
}
