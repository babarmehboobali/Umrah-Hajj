/**
 * 11.6.0 (t470u): "People nearby" across SmartPath apps (this app + RoamMesh). Anonymous presence only: a random
 * guest nickname and a rotating radio id, never the profile name. People / link counts live in memory only.
 */
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from '@/store/persistStorage';
import { noteLinkedPerson, type LinkedPerson } from './linkedPeople';
import { notePresence, sanitizeNick, type NearbyPerson } from './nearbyPolicy';
import { migrateNickOrigin, type NickOrigin } from './nearbyFriendsPolicy';

interface PeopleNearbyState {
  /** Show me to people nearby + receive requests (default on). */
  visible: boolean;
  nick: string;
  /**
   * 11.7.1: only a 'custom' nickname is announced. Up to 11.7.0 a random "Guest-####" was stored here as if the user
   * had chosen it; it is migrated to 'generated' and never announced (others show their own Guest-#### for us).
   */
  nickOrigin: NickOrigin;
  blocked: string[];
  people: Record<string, NearbyPerson>;
  radioLinks: number;
  /** t476u/t477u: people from linked networks (BitChat-compatible apps, Nostr). Memory only. */
  linked: Record<string, LinkedPerson>;
  noteLinked: (p: LinkedPerson) => void;
  clearLinked: () => void;
  setVisible: (on: boolean) => void;
  setNick: (n: string) => void;
  block: (senderKey: string) => void;
  notePerson: (p: NearbyPerson) => void;
  retireSample: (senderKey: string, asOf: number) => void;
  setRadioLinks: (n: number) => void;
  clearPeople: () => void;
}

export const usePeopleNearbyStore = create<PeopleNearbyState>()(
  persist(
    (set) => ({
      visible: true,
      nick: '',
      nickOrigin: 'unset',
      blocked: [],
      people: {},
      radioLinks: 0,
      linked: {},
      noteLinked: (p) => set((s) => ({ linked: noteLinkedPerson(s.linked, p, Date.now()) })),
      clearLinked: () => set({ linked: {} }),
      setVisible: (on) => set({ visible: on }),
      setNick: (n) => {
        const nick = n.trim() ? sanitizeNick(n) : '';
        set({ nick, nickOrigin: migrateNickOrigin(nick, nick ? 'custom' : 'unset').origin });
      },
      block: (k) => set((s) => ({ blocked: s.blocked.includes(k) ? s.blocked : [...s.blocked, k].slice(-250) })),
      notePerson: (p) => set((s) => ({ people: notePresence(s.people, p, Date.now()) })),
      retireSample: (senderKey, asOf) => set((state) => {
        const cached = state.people[senderKey];
        if (!cached || cached.lastSeen > asOf) return state;
        const people = {...state.people};
        delete people[senderKey];
        return { people };
      }),
      setRadioLinks: (n) => set({ radioLinks: n }),
      clearPeople: () => set({ people: {} }),
    }),
    {
      name: 'hajj-people-nearby-v1',
      storage: createJSONStorage(() => persistStateStorage),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<PeopleNearbyState>;
        const m = migrateNickOrigin(p.nick, p.nickOrigin);
        return { ...current, ...p, nick: m.nick, nickOrigin: m.origin };
      },
      partialize: (s) => ({ visible: s.visible, nick: s.nick, nickOrigin: s.nickOrigin, blocked: s.blocked }),
    },
  ),
);

export function nearbyAllowed(): boolean {
  return usePeopleNearbyStore.getState().visible;
}

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(usePeopleNearbyStore);
