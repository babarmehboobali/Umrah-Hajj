import { useEffect, useMemo, useState } from 'react';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useAppStore } from '@/store/useAppStore';
import { useFriendChatStore } from '@/features/nearby/useFriendChatStore';
import { useLivePresenceStore } from '@/features/nearby/useLivePresenceStore';
import { usePeopleNearbyStore } from '@/features/nearby/usePeopleNearbyStore';
import { friendLive, livePhoneCount, type FriendLike, type FriendLive, type LiveSignals } from '@/mesh/livePresence';

/** Live signals from every transport, re-evaluated every 5 s (see livePresence.ts for why). */
export function useLiveSignals(): LiveSignals {
  const members = useMeshLinkStore((s) => s.members);
  const selfId = useAppStore((s) => s.profile.memberId);
  const senders = useLivePresenceStore((s) => s.senders);
  const neighbours = useLivePresenceStore((s) => s.neighbours);
  const friendHeard = useLivePresenceStore((s) => s.friendHeard);
  const nearbyToUser = useFriendChatStore((s) => s.nearbyToUser);
  const radioLinks = usePeopleNearbyStore((s) => s.radioLinks);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);
  return useMemo(
    () => ({ now, selfId, members, senders, neighbours, friendHeard, nearbyToUser, radioLinks }),
    [now, selfId, members, senders, neighbours, friendHeard, nearbyToUser, radioLinks],
  );
}

/** An active native route can exist before an app peer is identified. */
export function useHasRadioLink(): boolean {
  return usePeopleNearbyStore((s) => s.radioLinks > 0);
}

/** Identified peers heard recently, including friends outside the active group. */
export function useLivePhoneCount(): number {
  const s = useLiveSignals();
  return useMemo(() => livePhoneCount(s), [s]);
}

/** Online state of one friend: green dot, "nearby now" / "via relay", last seen. */
export function useFriendLiveFn(): (f: FriendLike) => FriendLive {
  const s = useLiveSignals();
  return useMemo(() => (f: FriendLike) => friendLive(f, s), [s]);
}
