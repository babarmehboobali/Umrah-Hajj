import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from './persistStorage';

export interface BroadcastList {
  id: string;
  name: string;
  memberIds: number[];
}

/** v11.3 multi-group chat state: unread markers, mutes, read receipts + timestamps, pins, disappearing timers, broadcast lists. */
interface ChatState {
  /** thread (e.g. `g:<groupId>` or `g:<groupId>:dm:<id>`) → local ms when last opened */
  lastReadMs: Record<string, number>;
  /** thread (`g:<groupId>` for whole-group mute, or DM thread) → true if muted */
  mutedThreads: Record<string, boolean>;
  notificationsMuted: boolean;
  /** voice message ids already played (no unread dot) */
  played: Record<string, boolean>;
  /** received message ids we already sent a read receipt for */
  readSent: Record<string, boolean>;
  /** my message id → members who read it */
  readBy: Record<string, number[]>;
  /** my message id → memberId → timestampMs when read */
  readAtBy: Record<string, Record<number, number>>;
  /** thread → pinned messageId */
  pinnedByThread: Record<string, string>;
  /** thread → disappearing timer in seconds (0 or absent = off) */
  disappearingSecByThread: Record<string, number>;
  /** saved 1:1 broadcast lists */
  broadcastLists: BroadcastList[];
  // live only
  activeThread: string | null;
  appActive: boolean;
  /** memberId → { thread, untilMs } */
  typing: Record<number, { thread: string; untilMs: number }>;

  markThreadRead: (thread: string, now: number) => void;
  toggleMuteThread: (thread: string) => void;
  setThreadMuted: (thread: string, muted: boolean) => void;
  setNotificationsMuted: (v: boolean) => void;
  markPlayed: (id: string) => void;
  markReadSent: (ids: string[]) => void;
  addReadBy: (ids: string[], member: number, readAtMs?: number) => void;
  pinMessage: (thread: string, msgId: string) => void;
  unpinMessage: (thread: string) => void;
  setDisappearingSec: (thread: string, sec: number) => void;
  saveBroadcastList: (list: BroadcastList) => void;
  deleteBroadcastList: (id: string) => void;
  setActiveThread: (t: string | null) => void;
  setAppActive: (v: boolean) => void;
  setTyping: (member: number, thread: string, untilMs: number) => void;
  clearTyping: (member: number) => void;
  /** Clears live typing indicators when switching active group without wiping other groups' read/mute state. */
  resetLiveForGroupSwitch: () => void;
  /** Removes persisted read/mute/pin/timer entries belonging to a specific left/deleted group. */
  purgeGroupState: (groupId: string) => void;
  /** Full reset (kept for compatibility). */
  resetForNewGroup: () => void;
}

function capKeys<T>(rec: Record<string, T>, max: number): Record<string, T> {
  const keys = Object.keys(rec);
  if (keys.length <= max) return rec;
  const next = { ...rec };
  for (const k of keys.slice(0, keys.length - max)) delete next[k];
  return next;
}

export const useChatStore = create<ChatState>()(
  persist(
    (set) => ({
      lastReadMs: {},
      mutedThreads: {},
      notificationsMuted: false,
      played: {},
      readSent: {},
      readBy: {},
      readAtBy: {},
      pinnedByThread: {},
      disappearingSecByThread: {},
      broadcastLists: [],
      activeThread: null,
      appActive: true,
      typing: {},

      markThreadRead: (thread, now) =>
        set((s) => ({
          lastReadMs: { ...s.lastReadMs, [thread]: Math.max(s.lastReadMs[thread] ?? 0, now) },
        })),

      toggleMuteThread: (thread) =>
        set((s) => {
          const next = { ...s.mutedThreads };
          if (next[thread]) delete next[thread];
          else next[thread] = true;
          return { mutedThreads: next };
        }),

      setThreadMuted: (thread, muted) =>
        set((s) => {
          const next = { ...s.mutedThreads };
          if (muted) next[thread] = true;
          else delete next[thread];
          return { mutedThreads: next };
        }),

      setNotificationsMuted: (notificationsMuted) => set({ notificationsMuted }),

      markPlayed: (id) =>
        set((s) => ({
          played: capKeys({ ...s.played, [id]: true }, 500),
        })),

      markReadSent: (ids) =>
        set((s) => {
          if (ids.length === 0) return s;
          const next = { ...s.readSent };
          for (const id of ids) next[id] = true;
          return { readSent: capKeys(next, 800) };
        }),

      addReadBy: (ids, member, readAtMs = Date.now()) =>
        set((s) => {
          if (ids.length === 0) return s;
          const nextReadBy = { ...s.readBy };
          const nextReadAtBy = { ...s.readAtBy };
          for (const id of ids) {
            const cur = nextReadBy[id] ?? [];
            if (!cur.includes(member)) {
              nextReadBy[id] = [...cur, member];
            }
            const curAt = nextReadAtBy[id] ?? {};
            if (curAt[member] === undefined) {
              nextReadAtBy[id] = { ...curAt, [member]: readAtMs };
            }
          }
          return {
            readBy: capKeys(nextReadBy, 500),
            readAtBy: capKeys(nextReadAtBy, 500),
          };
        }),

      pinMessage: (thread, msgId) =>
        set((s) => ({
          pinnedByThread: { ...s.pinnedByThread, [thread]: msgId },
        })),

      unpinMessage: (thread) =>
        set((s) => {
          if (!(thread in s.pinnedByThread)) return s;
          const next = { ...s.pinnedByThread };
          delete next[thread];
          return { pinnedByThread: next };
        }),

      setDisappearingSec: (thread, sec) =>
        set((s) => {
          const next = { ...s.disappearingSecByThread };
          if (sec > 0) next[thread] = sec;
          else delete next[thread];
          return { disappearingSecByThread: next };
        }),

      saveBroadcastList: (list) =>
        set((s) => {
          const uniqueMembers = Array.from(new Set(list.memberIds));
          const normalized: BroadcastList = { id: list.id, name: list.name.trim(), memberIds: uniqueMembers };
          const exists = s.broadcastLists.some((b) => b.id === normalized.id);
          return {
            broadcastLists: exists
              ? s.broadcastLists.map((b) => (b.id === normalized.id ? normalized : b))
              : [...s.broadcastLists, normalized],
          };
        }),

      deleteBroadcastList: (id) =>
        set((s) => ({
          broadcastLists: s.broadcastLists.filter((b) => b.id !== id),
        })),

      setActiveThread: (activeThread) => set({ activeThread }),
      setAppActive: (appActive) => set({ appActive }),

      setTyping: (member, thread, untilMs) =>
        set((s) => ({
          typing: { ...s.typing, [member]: { thread, untilMs } },
        })),

      clearTyping: (member) =>
        set((s) => {
          if (!(member in s.typing)) return s;
          const next = { ...s.typing };
          delete next[member];
          return { typing: next };
        }),

      resetLiveForGroupSwitch: () => set({ typing: {} }),

      purgeGroupState: (groupId) =>
        set((s) => {
          const prefix = `g:${groupId}`;
          const matchesGroup = (k: string) => k === prefix || k.startsWith(`${prefix}:`);
          const filterRecord = <T>(rec: Record<string, T>): Record<string, T> => {
            const next: Record<string, T> = {};
            for (const [k, v] of Object.entries(rec)) {
              if (!matchesGroup(k)) next[k] = v;
            }
            return next;
          };
          return {
            lastReadMs: filterRecord(s.lastReadMs),
            mutedThreads: filterRecord(s.mutedThreads),
            pinnedByThread: filterRecord(s.pinnedByThread),
            disappearingSecByThread: filterRecord(s.disappearingSecByThread),
            typing: {},
          };
        }),

      resetForNewGroup: () =>
        set({
          lastReadMs: {},
          mutedThreads: {},
          played: {},
          readSent: {},
          readBy: {},
          readAtBy: {},
          pinnedByThread: {},
          disappearingSecByThread: {},
          activeThread: null,
          typing: {},
        }),
    }),
    {
      name: 'umrah-chat-v10_2',
      storage: createJSONStorage(() => persistStateStorage),
      partialize: (s) => ({
        lastReadMs: s.lastReadMs,
        mutedThreads: s.mutedThreads,
        notificationsMuted: s.notificationsMuted,
        played: s.played,
        readSent: s.readSent,
        readBy: s.readBy,
        readAtBy: s.readAtBy,
        pinnedByThread: s.pinnedByThread,
        disappearingSecByThread: s.disappearingSecByThread,
        broadcastLists: s.broadcastLists,
      }),
    }
  )
);

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useChatStore);
