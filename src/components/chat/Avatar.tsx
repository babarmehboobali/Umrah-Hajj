import React from 'react';
import { PresenceAvatar, type Presence } from '@/components/ui/PresenceAvatar';
import { useAvatarStore } from '@/store/useAvatarStore';
import { useAppStore } from '@/store/useAppStore';
import { avatarColor, initialsOf } from '@/mesh/ChatModel';

/**
 * v10.2 profile photo, or coloured initials when the member has none. `group` shows a group icon.
 * 1.1.3 Platinum: rendered by PresenceAvatar. `online` = direct link ring; pass `presence` for hop / linked / offline.
 */
export const Avatar: React.FC<{ memberId?: number; name: string; size?: number; group?: boolean; online?: boolean; presence?: Presence }> = ({ memberId, name, size = 40, group, online, presence }) => {
  const selfId = useAppStore((s) => s.profile.memberId);
  const uri = useAvatarStore((s) => (memberId === undefined ? undefined : memberId === selfId ? s.mine?.uri : s.members[memberId]?.uri));
  return (
    <PresenceAvatar
      name={`${name} photo`}
      size={size}
      uri={uri}
      isGroup={group}
      initials={initialsOf(name)}
      fallbackColor={avatarColor(memberId ?? name)}
      presence={presence ?? (online ? 'direct' : 'none')}
    />
  );
};
