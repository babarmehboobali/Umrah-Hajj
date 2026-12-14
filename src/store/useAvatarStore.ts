import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from './persistStorage';

export interface AvatarRef {
  /** version hash */
  h: string;
  /** local JPEG file */
  uri: string;
}

/** v10.2 profile photos: mine (with the small base64 we share) + a cache of group members' photos (files). */
interface AvatarState {
  mine: (AvatarRef & { b64: string }) | null;
  members: Record<number, AvatarRef>;
  lastSentHash: string | null;
  lastSentMs: number;
  setMine: (a: (AvatarRef & { b64: string }) | null) => void;
  setMember: (memberId: number, a: AvatarRef) => void;
  markSent: (h: string, ms: number) => void;
}

export const useAvatarStore = create<AvatarState>()(
  persist(
    (set) => ({
      mine: null,
      members: {},
      lastSentHash: null,
      lastSentMs: 0,
      setMine: (mine) => set({ mine, lastSentHash: null }),
      setMember: (memberId, a) => set((s) => ({ members: { ...s.members, [memberId]: a } })),
      markSent: (lastSentHash, lastSentMs) => set({ lastSentHash, lastSentMs }),
    }),
    { name: 'umrah-avatars-v10_2', storage: createJSONStorage(() => persistStateStorage) },
  ),
);

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useAvatarStore);
