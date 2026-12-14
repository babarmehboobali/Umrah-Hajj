import { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useFriendChatStore } from '@/features/nearby/useFriendChatStore';
import { useHasRadioLink, useLivePhoneCount } from '@/hooks/useLivePhones';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { advise, type Advice } from './commEngine';
import { buildAdvisorInput, currentBridgeAdvisorState, queuedCount, readDeviceAdvisorState, type DeviceAdvisorState } from './commContext';

const EMPTY_DEVICE: DeviceAdvisorState = { radio: null, batteryPct: null, powerSaver: false, charging: false };

/**
 * Communication Advisor for the Network screen and the Chats mesh pill. Device state (radios, battery) is polled every
 * 20 s like useSmartHint; stores update it live. Read-only: actions are taken only when the user taps one.
 */
export function useCommAdvice(): Advice[] {
  const livePhoneCount = useLivePhoneCount();
  const hasRadioLink = useHasRadioLink();
  const livePhones = Math.max(livePhoneCount, Number(hasRadioLink));
  const relayOn = useAppStore((s) => s.communityRelayEnabled);
  const relayAdviceDismissed = useAppStore((s) => s.relayAdviceDismissed === true);
  const saverOn = useAppStore((s) => s.batterySaverEnabled);
  const meshOutbox = useMeshLinkStore((s) => s.outbox);
  const friendOutbox = useFriendChatStore((s) => s.outbox);
  // §99 step 3 (A12): bridge state for 'bridge_unavailable'.
  const bridgeStatus = useMeshLinkStore((s) => s.bridgeStats?.status);
  const bridgeUserOn = useAppStore((s) => s.internetBridgeEnabled);
  const [dev, setDev] = useState<DeviceAdvisorState>(EMPTY_DEVICE);
  useEffect(() => {
    let alive = true;
    const check = () => {
      void readDeviceAdvisorState().then((d) => {
        if (alive) setDev(d);
      });
    };
    check();
    const id = setInterval(check, 20_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);
  const denied = p2pMeshController.lastDeniedPermissions ?? [];
  const deniedKey = denied.join('|');
  return useMemo(
    () =>
      advise(
        buildAdvisorInput(dev, {
          deniedPermissions: denied,
          livePhones,
          relayEnabled: relayOn !== false,
          relayAdviceDismissed,
          batterySaver: saverOn !== false,
          queued: queuedCount(meshOutbox, friendOutbox),
          ...currentBridgeAdvisorState(bridgeStatus),
        }),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dev, deniedKey, livePhones, relayOn, relayAdviceDismissed, saverOn, meshOutbox, friendOutbox, bridgeStatus, bridgeUserOn],
  );
}
