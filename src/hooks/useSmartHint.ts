import { useEffect, useState } from 'react';
import * as Battery from 'expo-battery';
import { UmrahP2PBridge, type RadioState } from '@modules/umrah-p2p-bridge';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { useFriendsStore } from '@/store/useFriendsStore';
import { useFriendChatStore } from '@/features/nearby/useFriendChatStore';
import { useAppStore } from '@/store/useAppStore';
import { useLiveSignals } from '@/hooks/useLivePhones';
import { friendLive } from '@/mesh/livePresence';
import { pickHint, hintText, type Hint } from '@/mesh/smartHints';
import { t } from '@/i18n/translations';

/**
 * 1.4.0 / 11.9.0: the ONE plain-words hint shown on Chats and on the Network screen (no AI, no cloud).
 * Polls the radio state and battery saver every 20 s; friends come from the live signals.
 */
export function useSmartHint(): { hint: Hint | null; text: string | null } {
  const language = useAppStore((s) => s.language);
  const signals = useLiveSignals();
  const friends = useFriendsStore((s) => s.friends);
  const friendOutbox = useFriendChatStore((s) => s.outbox);
  const [radio, setRadio] = useState<RadioState | null>(null);
  const [saver, setSaver] = useState(false);
  useEffect(() => {
    let alive = true;
    const check = () => {
      void UmrahP2PBridge.getRadioState().then((r) => { if (alive) setRadio(r); }).catch(() => undefined);
      void Battery.isLowPowerModeEnabledAsync().then((v) => { if (alive) setSaver(Boolean(v)); }).catch(() => undefined);
    };
    check();
    const id = setInterval(check, 20_000);
    return () => { alive = false; clearInterval(id); };
  }, []);
  const lives = friends.map((f) => ({ f, live: friendLive({ userId: f.userId, memberId: f.memberId, lastSeenMs: f.lastSeenMs }, signals) }));
  const waiting = lives.find(({ f, live }) => (!live.online || live.reach === 'relay') && Object.values(friendOutbox).some((o) => o.userId === f.userId));
  const silent = lives.find(({ live }) => !live.online && live.lastMs === 0);
  const hint = pickHint({
    bluetoothOn: radio?.bluetoothOn,
    locationOn: radio?.locationOn,
    deniedPermissions: p2pMeshController.lastDeniedPermissions,
    batterySaver: saver,
    waitingFriend: waiting?.f.displayName,
    silentFriend: silent?.f.displayName,
  });
  return { hint, text: hint ? hintText(hint, t(language)) : null };
}
