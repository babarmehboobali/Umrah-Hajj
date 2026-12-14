import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from './persistStorage';
import { STATUS_TTL_MS } from '@/mesh/ChatRich';

export interface StatusItem {
  sid: string;
  from: number;
  name: string;
  txt: string;
  bg: number;
  at: number;
  groupId?: string;
}

/** 1.1.3 24-hour text statuses (mine + my groups'). Old statuses are pruned on every write and on open. */
interface StatusState {
  items: StatusItem[];
  seenByMe: Record<string, true>;
  /** my status sid → members who viewed it */
  seenBy: Record<string, number[]>;
  upsert: (s: StatusItem, now: number) => void;
  remove: (sid: string, from?: number) => void;
  markSeen: (sid: string) => void;
  addSeenBy: (sid: string, member: number) => void;
  prune: (now: number) => void;
}

export const MAX_STATUSES = 200;

export function freshStatuses(items: StatusItem[], now: number): StatusItem[] {
  return items.filter((s) => now - s.at < STATUS_TTL_MS && s.at <= now + 2 * 60_000);
}

export const useStatusStore = create<StatusState>()(
  persist(
    (set) => ({
      items: [],
      seenByMe: {},
      seenBy: {},
      upsert: (st, now) =>
        set((s) => {
          const rest = s.items.filter((x) => !(x.sid === st.sid && x.from === st.from));
          return { items: freshStatuses([st, ...rest], now).slice(0, MAX_STATUSES) };
        }),
      remove: (sid, from) =>
        set((s) => ({ items: s.items.filter((x) => !(x.sid === sid && (from === undefined || x.from === from))) })),
      markSeen: (sid) => set((s) => (s.seenByMe[sid] ? s : { seenByMe: { ...s.seenByMe, [sid]: true } })),
      addSeenBy: (sid, member) =>
        set((s) => {
          const cur = s.seenBy[sid] ?? [];
          if (cur.includes(member)) return s;
          return { seenBy: { ...s.seenBy, [sid]: [...cur, member].slice(0, 500) } };
        }),
      prune: (now) =>
        set((s) => {
          const items = freshStatuses(s.items, now);
          const live = new Set(items.map((i) => i.sid));
          const seenByMe: Record<string, true> = {};
          for (const k of Object.keys(s.seenByMe)) if (live.has(k)) seenByMe[k] = true;
          const seenBy: Record<string, number[]> = {};
          for (const [k, v] of Object.entries(s.seenBy)) if (live.has(k)) seenBy[k] = v;
          return { items, seenByMe, seenBy };
        }),
    }),
    { name: 'roam-status-v1', storage: createJSONStorage(() => persistStateStorage) }
  )
);

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useStatusStore);
