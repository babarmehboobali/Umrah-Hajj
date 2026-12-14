/**
 * ISL-OD-2 (owner decision 2026-12-08): recitation player state with no bundled recordings. Pure.
 *
 * Public builds bundle no recitation (the three Husary MP3s are excluded, see scripts/releaseContentResolver.js), so
 * the Qur'anic du'as that used to play audio show an honest empty state and a disabled slot for a future licensed
 * recitation pack. The internal review build (or a licensed pack, once one exists) makes them playable again.
 */
export type RecitationSlotState = { kind: 'playable' } | { kind: 'empty'; pack: 'not_available' } | { kind: 'none' };

/** Du'as that are Qur'anic ayat and had a recitation slot (2:201, 2:125, 2:158). */
export const RECITATION_SLOT_DUA_IDS: readonly string[] = ['tawaf-yemeni', 'maqam-ibrahim-ayah', 'sai-safa'];

export function recitationSlotState(
  duaId: string,
  hasBundledAudio: (id: string) => boolean,
  licensedPackDuaIds: ReadonlySet<string> = new Set(),
): RecitationSlotState {
  if (hasBundledAudio(duaId) || licensedPackDuaIds.has(duaId)) return { kind: 'playable' };
  if (RECITATION_SLOT_DUA_IDS.includes(duaId)) return { kind: 'empty', pack: 'not_available' };
  return { kind: 'none' };
}

/** 'bundled' keeps the existing credit line; 'none' says no recitation is included (never names a reciter). */
export function recitationFooterKey(ids: readonly string[], hasBundledAudio: (id: string) => boolean): 'bundled' | 'none' {
  return ids.some((id) => hasBundledAudio(id)) ? 'bundled' : 'none';
}
