import { useEffect, useMemo, useState } from 'react';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useAppStore } from '@/store/useAppStore';
import { membersInRange, type MemberInfo } from '@/mesh/MeshProtocol';
import { nearbyMembersByRadio } from '@/mesh/livePresence';

/** Members heard in the last 45 s over any transport (re-evaluated every 5 s). */
export function useReachableMembers(): MemberInfo[] {
  const members = useMeshLinkStore((s) => s.members);
  const selfId = useAppStore((s) => s.profile.memberId);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);
  return useMemo(() => membersInRange(members, now, selfId), [members, now, selfId]);
}

/** Step 3 (R5): members heard over a radio in the last 45 s (a peer the internet bridge reaches is not "nearby"). */
export function useNearbyMembers(): MemberInfo[] {
  const members = useMeshLinkStore((s) => s.members);
  const selfId = useAppStore((s) => s.profile.memberId);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);
  return useMemo(() => nearbyMembersByRadio(members, now, selfId), [members, now, selfId]);
}
