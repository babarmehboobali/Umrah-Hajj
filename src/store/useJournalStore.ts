import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import * as FileSystem from 'expo-file-system/legacy';
import { persistStateStorage, registerPersistedStore } from '@/store/persistStorage';

export const MAX_JOURNAL_ENTRIES = 100;

export interface JournalEntry {
  id: string;
  title: string;
  body: string;
  photoUris: string[];
  createdAtMs: number;
  placeLabel?: string;
}

export interface JournalEntryDraft {
  title: string;
  body: string;
  photoUris: string[];
  placeLabel?: string;
}

/**
 * Copies selected photo URIs into the app's persistent documentDirectory/journal_photos/
 * so temporary picker cache URIs survive app restarts and offline use.
 */
export async function persistJournalPhotosToDocuments(sourceUris: readonly string[]): Promise<string[]> {
  const docDir = FileSystem.documentDirectory;
  if (!docDir) {
    return [...sourceUris];
  }

  const folderUri = `${docDir}journal_photos/`;
  try {
    const info = await FileSystem.getInfoAsync(folderUri);
    if (!info.exists) {
      await FileSystem.makeDirectoryAsync(folderUri, { intermediates: true });
    }
  } catch {
    return [...sourceUris];
  }

  const persisted: string[] = [];
  for (const src of sourceUris) {
    if (!src) continue;
    if (src.startsWith(folderUri)) {
      persisted.push(src);
      continue;
    }
    const extMatch = /\.([a-zA-Z0-9]{2,5})(?:\?|$)/.exec(src);
    const ext = extMatch ? extMatch[1] : 'jpg';
    const dest = `${folderUri}jphoto_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
    try {
      await FileSystem.copyAsync({ from: src, to: dest });
      persisted.push(dest);
    } catch {
      persisted.push(src);
    }
  }
  return persisted;
}

export function applyJournalEntryCap(entries: readonly JournalEntry[]): JournalEntry[] {
  return entries.slice(0, MAX_JOURNAL_ENTRIES);
}

interface JournalState {
  entries: JournalEntry[];
  addEntry: (draft: JournalEntryDraft) => Promise<JournalEntry>;
  updateEntry: (id: string, patch: Partial<JournalEntryDraft>) => Promise<void>;
  deleteEntry: (id: string) => Promise<void>;
}

export const useJournalStore = create<JournalState>()(
  persist(
    (set, get) => ({
      entries: [],

      addEntry: async (draft) => {
        const storedPhotos = await persistJournalPhotosToDocuments(draft.photoUris);
        const entry: JournalEntry = {
          id: `journal_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          title: draft.title.trim(),
          body: draft.body.trim(),
          photoUris: storedPhotos,
          createdAtMs: Date.now(),
          placeLabel: draft.placeLabel?.trim() || undefined,
        };

        const next = applyJournalEntryCap([entry, ...get().entries]);
        set({ entries: next });
        return entry;
      },

      updateEntry: async (id, patch) => {
        const existing = get().entries.find((e) => e.id === id);
        if (!existing) return;

        const nextPhotos = patch.photoUris
          ? await persistJournalPhotosToDocuments(patch.photoUris)
          : existing.photoUris;

        const updated: JournalEntry = {
          ...existing,
          title: patch.title !== undefined ? patch.title.trim() : existing.title,
          body: patch.body !== undefined ? patch.body.trim() : existing.body,
          photoUris: nextPhotos,
          placeLabel:
            patch.placeLabel !== undefined
              ? patch.placeLabel.trim() || undefined
              : existing.placeLabel,
        };

        set({
          entries: get().entries.map((e) => (e.id === id ? updated : e)),
        });
      },

      deleteEntry: async (id) => {
        const existing = get().entries.find((e) => e.id === id);
        if (existing) {
          for (const uri of existing.photoUris) {
            try {
              await FileSystem.deleteAsync(uri, { idempotent: true });
            } catch {
              // Ignore missing file on disk
            }
          }
        }
        set({ entries: get().entries.filter((e) => e.id !== id) });
      },
    }),
    {
      name: 'umrah_offline_journal_v1',
      storage: createJSONStorage(() => persistStateStorage),
    }
  )
);

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useJournalStore);
