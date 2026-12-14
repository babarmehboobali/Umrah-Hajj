import { create } from 'zustand';
import { putHeard, type Heard } from '@/mesh/livePresence';

/** Memory only (never persisted): who was heard recently, over which transport. See livePresence.ts. */
interface LivePresenceState {
  senders: Record<string, Heard>;
  neighbours: Record<string, Heard>;
  friendHeard: Record<string, Heard>;
  noteSender: (id: number, at: number, hops: number, transport?: string) => void;
  noteNeighbour: (peerId: string, at: number, transport?: string) => void;
  noteFriend: (userId: string, at: number, hops: number, transport?: string) => void;
  clear: () => void;
}

export const useLivePresenceStore = create<LivePresenceState>()((set, get) => ({
  senders: {},
  neighbours: {},
  friendHeard: {},
  noteSender: (id, at, hops, transport) => {
    const prev = get().senders[String(id)];
    if (prev && at - prev.at < 2_000 && prev.hops === hops && prev.transport === transport) return; // no re-render storm
    set((s) => ({ senders: putHeard(s.senders, String(id), { at, hops, transport }) }));
  },
  noteNeighbour: (peerId, at, transport) => {
    const prev = get().neighbours[peerId];
    if (prev && at - prev.at < 2_000) return;
    set((s) => ({ neighbours: putHeard(s.neighbours, peerId, { at, hops: 1, transport }, 100) }));
  },
  noteFriend: (userId, at, hops, transport) => set((s) => ({ friendHeard: putHeard(s.friendHeard, userId, { at, hops, transport }, 200) })),
  clear: () => set({ senders: {}, neighbours: {}, friendHeard: {} }),
}));
