import type { AttachmentRow } from './attachmentTimeline';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useAppStore } from '@/store/useAppStore';
import { useChatStore } from '@/store/useChatStore';
import { sendPrivateReads } from './nearbyFriends';
import { canAcknowledgeRead } from './friendRead';
import type { FriendChatMessage } from './nearbyFriendsPolicy';

const viewabilityConfig = { itemVisiblePercentThreshold: 60, minimumViewTime: 350 };

export function usePrivateReads(peer: string | undefined, inView: boolean, messages: readonly FriendChatMessage[]) {
  const sharing = useAppStore(s => s.privacyReadReceipts === true);
  const [onScreen, setOnScreen] = useState<string[]>([]);
  const [visible, setVisible] = useState<string[]>([]);
  const [batch, setBatch] = useState(0);
  const done = useRef(new Set<string>());
  const onViewableItemsChanged = useCallback(({ viewableItems }: { viewableItems: { item: FriendChatMessage | AttachmentRow }[] }) => {
    const items = viewableItems.map(v => 'transfer' in v.item ? undefined : v.item);
    const incoming = items.filter((m): m is FriendChatMessage => !!m && !m.mine && !m.sys && !m.del).map(m => m.id);
    setOnScreen(prev => prev.join(',') === incoming.join(',') ? prev : incoming);
    const ids = items.filter((m): m is FriendChatMessage => !!m && canAcknowledgeRead(m)).map(m => m.id);
    setVisible(prev => prev.join(',') === ids.join(',') ? prev : ids);
  }, []);
  useEffect(() => { done.current.clear(); }, [peer]);
  useEffect(() => {
    if (!peer || !inView || !sharing) return;
    const ids = visible.filter(id => !done.current.has(id) &&
      messages.some(m => m.id === id && canAcknowledgeRead(m))).slice(0,8);
    if (!ids.length) return;
    let active = true;
    const allowed = () => active && AppState.currentState === 'active' && useChatStore.getState().appActive;
    const timer = setTimeout(() => {
      if (!allowed()) return;
      void sendPrivateReads(peer,ids,allowed).then(sent => {
        if (!active || !sent) return;
        for (const id of ids) done.current.add(id);
        setBatch(n => n+1);
      }).catch(() => { /* A read is optional. No delivery state changes on failure. */ });
    },350);
    return () => { active = false; clearTimeout(timer); };
  }, [peer,inView,sharing,visible,messages,batch]);
  return { viewabilityConfig, onViewableItemsChanged, onScreen };
}
