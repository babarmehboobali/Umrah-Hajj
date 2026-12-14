/**
 * 1.4.0 / 11.9.0: one global "Network" view (not only the active group). PURE (no React Native imports).
 * Answers: how many phones am I connected to, which friends are in range and how (Bluetooth / Nearby / Wi-Fi / relay),
 * which other SmartPath phones are around, and how many more are hidden or only passing messages on.
 */
import { friendLive, livePhoneCount, type FriendLike, type FriendLive, type LiveSignals } from './livePresence';

export type LinkKind = 'bluetooth' | 'nearby' | 'wifi' | 'relay' | 'unknown';

/** How a phone is linked. Anything more than one hop away, or over the internet, is "relay". */
export function linkKind(transport: string | undefined, hops: number): LinkKind {
  if (hops > 1 || transport === 'internet') return 'relay';
  switch (transport) {
    case 'ble':
      return 'bluetooth';
    case 'nearby':
    case 'multipeer':
      return 'nearby';
    case 'lan_udp':
      return 'wifi';
    default:
      return 'unknown';
  }
}

export interface NetworkFriend {
  userId: string;
  name: string;
  live: FriendLive;
  kind: LinkKind | null;
}
export interface NetworkView {
  total: number;
  friends: NetworkFriend[];
  friendsInRange: number;
  /** A radio link can be usable before a stable application identity is known. */
  hasRadioLink: boolean;
}

export interface FriendInput extends FriendLike {
  name: string;
}

export function buildNetwork(signals: LiveSignals, friends: FriendInput[]): NetworkView {
  const total = livePhoneCount(signals);
  const fl: NetworkFriend[] = friends.map((f) => {
    const live = friendLive(f, signals);
    return { userId: f.userId, name: f.name, live, kind: live.online ? linkKind(live.transport, live.reach === 'relay' ? 2 : 1) : null };
  });
  fl.sort((a, b) => Number(b.live.online) - Number(a.live.online) || b.live.lastMs - a.live.lastMs);
  const friendsInRange = fl.filter((f) => f.live.online && f.live.reach === 'direct').length;
  return { total, friends: fl, friendsInRange, hasRadioLink: signals.radioLinks > 0 };
}
