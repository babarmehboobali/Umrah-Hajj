import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from './persistStorage';

export const MAX_PINNED_CHATS = 3;
export const MAX_DRAFT_LEN = 4000;

export interface ChatReport {
  id: string;
  thread: string;
  memberId: number;
  name: string;
  /** Last few messages from them, as plain text, so the report is useful. Stays on this phone until sent. */
  sample: string;
  atMs: number;
}

/**
 * 1.1.3 chat-list and per-chat preferences (all LOCAL to this phone, nothing goes on the mesh):
 * pinned chats, archive, mark-unread, wallpaper, drafts, blocked people, saved reports, recent emoji.
 */
interface ChatPrefsState {
  pinnedChats: string[];
  archived: Record<string, true>;
  markedUnread: Record<string, true>;
  wallpaper: Record<string, string>;
  drafts: Record<string, string>;
  /** `${groupId}:${memberId}` → blocked */
  blocked: Record<string, true>;
  reports: ChatReport[];
  recentEmoji: string[];

  togglePinChat: (thread: string) => 'pinned' | 'unpinned' | 'full';
  setArchived: (thread: string, archived: boolean) => void;
  setMarkedUnread: (thread: string, unread: boolean) => void;
  setWallpaper: (thread: string, id: string | null) => void;
  setDraft: (thread: string, text: string) => void;
  setBlocked: (groupId: string, memberId: number, blocked: boolean) => void;
  addReport: (r: ChatReport) => void;
  clearReports: () => void;
  pushRecentEmoji: (e: string) => void;
}

export function blockKey(groupId: string | null | undefined, memberId: number): string {
  return `${groupId ?? '-'}:${memberId}`;
}

export function isBlocked(blocked: Record<string, true>, groupId: string | null | undefined, memberId: number): boolean {
  return !!blocked[blockKey(groupId, memberId)];
}

export const useChatPrefsStore = create<ChatPrefsState>()(
  persist(
    (set, get) => ({
      pinnedChats: [],
      archived: {},
      markedUnread: {},
      wallpaper: {},
      drafts: {},
      blocked: {},
      reports: [],
      recentEmoji: [],

      togglePinChat: (thread) => {
        const cur = get().pinnedChats;
        if (cur.includes(thread)) {
          set({ pinnedChats: cur.filter((t) => t !== thread) });
          return 'unpinned';
        }
        if (cur.length >= MAX_PINNED_CHATS) return 'full';
        set({ pinnedChats: [thread, ...cur] });
        return 'pinned';
      },
      setArchived: (thread, archived) =>
        set((s) => {
          const next = { ...s.archived };
          if (archived) next[thread] = true;
          else delete next[thread];
          // Archiving a chat unpins it (WhatsApp behaviour).
          return { archived: next, pinnedChats: archived ? s.pinnedChats.filter((t) => t !== thread) : s.pinnedChats };
        }),
      setMarkedUnread: (thread, unread) =>
        set((s) => {
          if (!!s.markedUnread[thread] === unread) return s;
          const next = { ...s.markedUnread };
          if (unread) next[thread] = true;
          else delete next[thread];
          return { markedUnread: next };
        }),
      setWallpaper: (thread, id) =>
        set((s) => {
          const next = { ...s.wallpaper };
          if (id && id !== 'none') next[thread] = id;
          else delete next[thread];
          return { wallpaper: next };
        }),
      setDraft: (thread, text) =>
        set((s) => {
          const clean = text.slice(0, MAX_DRAFT_LEN);
          if ((s.drafts[thread] ?? '') === clean) return s;
          const next = { ...s.drafts };
          if (clean.trim()) next[thread] = clean;
          else delete next[thread];
          return { drafts: next };
        }),
      setBlocked: (groupId, memberId, blocked) =>
        set((s) => {
          const next = { ...s.blocked };
          const k = blockKey(groupId, memberId);
          if (blocked) next[k] = true;
          else delete next[k];
          return { blocked: next };
        }),
      addReport: (r) => set((s) => ({ reports: [r, ...s.reports].slice(0, 50) })),
      clearReports: () => set({ reports: [] }),
      pushRecentEmoji: (e) => set((s) => ({ recentEmoji: [e, ...s.recentEmoji.filter((x) => x !== e)].slice(0, 24) })),
    }),
    {
      name: 'roam-chat-prefs-v1',
      storage: createJSONStorage(() => persistStateStorage),
    }
  )
);

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useChatPrefsStore);
