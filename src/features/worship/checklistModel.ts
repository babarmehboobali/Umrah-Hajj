/**
 * Directive §6C personal worship checklist: the user's own private items. Pure and unit-tested.
 * The app supplies no religious checklist text (no unreviewed content); items are whatever the user writes.
 */
import { fill, pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
  createdAtMs: number;
  doneAtMs: number | null;
}

export const MAX_CHECKLIST_ITEMS = 100;
export const MAX_ITEM_LENGTH = 200;

export function addChecklistItem(list: readonly ChecklistItem[], text: string, nowMs: number): ChecklistItem[] {
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, MAX_ITEM_LENGTH);
  if (!clean || list.length >= MAX_CHECKLIST_ITEMS) return list as ChecklistItem[];
  let n = list.length;
  let id = `${nowMs.toString(36)}-${n}`;
  while (list.some((i) => i.id === id)) id = `${nowMs.toString(36)}-${++n}`;
  return [...list, { id, text: clean, done: false, createdAtMs: nowMs, doneAtMs: null }];
}

export function toggleChecklistItem(list: readonly ChecklistItem[], id: string, nowMs: number): ChecklistItem[] {
  return list.map((i) => (i.id === id ? { ...i, done: !i.done, doneAtMs: i.done ? null : nowMs } : i));
}

export function removeChecklistItem(list: readonly ChecklistItem[], id: string): ChecklistItem[] {
  return list.filter((i) => i.id !== id);
}

export function clearCompletedItems(list: readonly ChecklistItem[]): ChecklistItem[] {
  return list.filter((i) => !i.done);
}

export function checklistProgress(list: readonly ChecklistItem[]): { done: number; total: number } {
  return { done: list.filter((i) => i.done).length, total: list.length };
}

export function checklistItemA11y(item: ChecklistItem, language: string): string {
  const s = pilgrimToolsStrings(language);
  return fill(item.done ? s.checklistDoneA11y : s.checklistNotDoneA11y, { item: item.text });
}

/**
 * ISL fix r1, owner policy (c): removing an item or clearing completed items can be undone. The snapshot keeps each
 * removed item with its original index, so undo puts it back in place.
 */
export interface ChecklistUndo {
  kind: 'remove' | 'clear';
  removed: ReadonlyArray<{ index: number; item: ChecklistItem }>;
}

export function removeItemsWithUndo(
  list: readonly ChecklistItem[],
  predicate: (item: ChecklistItem) => boolean,
  kind: ChecklistUndo['kind'],
): { list: ChecklistItem[]; undo: ChecklistUndo | null } {
  const removed: Array<{ index: number; item: ChecklistItem }> = [];
  const kept: ChecklistItem[] = [];
  list.forEach((item, index) => (predicate(item) ? removed.push({ index, item }) : kept.push(item)));
  return { list: kept, undo: removed.length ? { kind, removed } : null };
}

/**
 * ISL fix r2 (R2-7): true when undoing this removal keeps the list within MAX_CHECKLIST_ITEMS. When it does not (items
 * were added after the removal), Undo is disabled with an explanation and the store refuses the restore.
 */
export function undoFitsLimit(list: readonly ChecklistItem[], undo: ChecklistUndo): boolean {
  const stillThere = list.filter((i) => undo.removed.some((r) => r.item.id === i.id)).length;
  return list.length - stillThere + undo.removed.length <= MAX_CHECKLIST_ITEMS;
}

/**
 * ISL fix r4 (function D2): how many items the user must remove before this Undo fits within MAX_CHECKLIST_ITEMS
 * (0 when it already fits). The blocked message states this number instead of claiming the list is full.
 */
export function itemsToRemoveForUndo(list: readonly ChecklistItem[], undo: ChecklistUndo): number {
  const stillThere = list.filter((i) => undo.removed.some((r) => r.item.id === i.id)).length;
  return Math.max(0, list.length - stillThere + undo.removed.length - MAX_CHECKLIST_ITEMS);
}

/** ISL fix r4 (function D2): the blocked-Undo explanation shown, used as the button hint and announced. */
export function checklistUndoBlockedMessage(list: readonly ChecklistItem[], undo: ChecklistUndo, language: string): string {
  const s = pilgrimToolsStrings(language);
  return fill(s.checklistUndoFull, { max: MAX_CHECKLIST_ITEMS, count: itemsToRemoveForUndo(list, undo) });
}

/** Puts the removed items back in place; returns the list unchanged when that would exceed MAX_CHECKLIST_ITEMS. */
export function restoreRemoved(list: readonly ChecklistItem[], undo: ChecklistUndo): ChecklistItem[] {
  if (!undoFitsLimit(list, undo)) return [...list];
  const out = list.filter((i) => !undo.removed.some((r) => r.item.id === i.id));
  for (const { index, item } of [...undo.removed].sort((a, b) => a.index - b.index)) {
    out.splice(Math.min(index, out.length), 0, item);
  }
  return out;
}

/**
 * ISL fix r5: one removed item (a single remove, or "Remove completed items" that removed one) is named with the existing
 * singular message ("Removed: {item}"), so the plural "Removed 1 completed items" is never shown.
 */
export function checklistUndoMessage(undo: ChecklistUndo, language: string): string {
  const s = pilgrimToolsStrings(language);
  return undo.removed.length === 1
    ? fill(s.checklistRemovedOne, { item: undo.removed[0]!.item.text })
    : fill(s.checklistRemovedMany, { count: undo.removed.length });
}

/**
 * ISL fix r5 (function F-R5-F1): what the checklist screen announces to screen readers. The announcement is keyed on the
 * removal counter (`removalSeq`, one step per removal) and on the Undo state, not on the message text, so:
 * - every removal is announced, even when its text equals the previous one (a second "Water", two clears of 2);
 * - a removal made while Undo is blocked (the earlier Undo snapshot is kept) is announced with what it removed, followed
 *   by the blocked explanation with the new count, or, when that removal made room, by the Undo bar's message and "Undo"
 *   (Undo is available again);
 * - Undo becoming available again without a removal (after an Undo offers an earlier removal that fits) is announced
 *   the same way, and a newly blocked or changed explanation is announced.
 * Only existing strings are used (the bar's message, the Undo label, the blocked explanation).
 */
export interface ChecklistA11yState {
  removalSeq: number;
  undo: ChecklistUndo | null;
  blocked: boolean;
  blockedMessage: string | null;
}

export function checklistA11yState(
  list: readonly ChecklistItem[],
  undo: ChecklistUndo | null,
  removalSeq: number,
  language: string,
): ChecklistA11yState {
  const blocked = undo ? !undoFitsLimit(list, undo) : false;
  return { removalSeq, undo, blocked, blockedMessage: undo && blocked ? checklistUndoBlockedMessage(list, undo, language) : null };
}

export function checklistAnnouncement(
  prev: ChecklistA11yState | null,
  next: ChecklistA11yState,
  lastRemoved: ChecklistUndo | null,
  language: string,
): string | null {
  if (!prev) return null;
  const s = pilgrimToolsStrings(language);
  const offer = next.undo ? `${checklistUndoMessage(next.undo, language)}. ${s.checklistUndo}` : null;
  const parts: string[] = [];
  if (next.removalSeq !== prev.removalSeq && lastRemoved) {
    if (next.undo === lastRemoved) {
      if (offer) parts.push(offer);
      if (next.blockedMessage) parts.push(next.blockedMessage);
    } else {
      // The removal did not become the Undo snapshot: Undo was blocked and keeps the earlier removal.
      parts.push(checklistUndoMessage(lastRemoved, language));
      if (next.blocked && next.blockedMessage) parts.push(next.blockedMessage);
      else if (offer) parts.push(offer);
    }
  } else if (next.undo && !next.blocked && (prev.blocked || next.undo !== prev.undo)) {
    if (offer) parts.push(offer);
  } else if (next.blocked && next.blockedMessage && (next.blockedMessage !== prev.blockedMessage || next.undo !== prev.undo)) {
    parts.push(next.blockedMessage);
  }
  return parts.length ? parts.join('. ') : null;
}
