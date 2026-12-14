/** v11.2.0: an avatar that opens the member profile sheet (48dp touch area via hitSlop). */
import React, { memo } from 'react';
import { Pressable } from 'react-native';
import { Avatar } from '@/components/chat/Avatar';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';
import { openMemberProfile } from './useMemberSheetStore';

function ProfileAvatarImpl({ memberId, name, size = 40, groupId }: { memberId: number; name: string; size?: number; groupId?: string }) {
  const language = useAppStore((s) => s.language);
  const selfId = useAppStore((s) => s.profile.memberId);
  const pad = Math.max(0, Math.ceil((48 - size) / 2));
  return (
    <Pressable
      onPress={() => openMemberProfile(memberId === selfId ? 'self' : memberId, groupId)}
      hitSlop={{ top: pad, bottom: pad, left: pad, right: pad }}
      accessibilityRole="button"
      accessibilityLabel={t(language).profileOpenA11y.replace('{name}', name)}
    >
      <Avatar memberId={memberId} name={name} size={size} />
    </Pressable>
  );
}

export const ProfileAvatar = memo(ProfileAvatarImpl);
