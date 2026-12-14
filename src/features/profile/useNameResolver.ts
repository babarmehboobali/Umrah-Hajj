/** v11.3.0: React hook around sameNameTags — `nameOf(memberId, fallback)` with collision tags. */
import { useCallback } from 'react';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useAppStore } from '@/store/useAppStore';
import { displayNameFor } from './sameNameTags';

export function useNameResolver(): (memberId: number, fallback: string) => string {
  const members = useMeshLinkStore((s) => s.members);
  const selfName = useAppStore((s) => s.profile.displayName);
  return useCallback((memberId: number, fallback: string) => displayNameFor(memberId, members, fallback, selfName), [members, selfName]);
}
