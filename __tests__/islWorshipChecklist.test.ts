/**
 * Directive §6C personal worship checklist: persisted (encrypted store, secure-boot registered), accessible, private.
 * The checklist holds only the user's own items; the app ships no religious checklist text.
 */
import * as fs from 'fs';
import * as path from 'path';
import {
  addChecklistItem,
  toggleChecklistItem,
  removeChecklistItem,
  clearCompletedItems,
  checklistProgress,
  checklistItemA11y,
  MAX_CHECKLIST_ITEMS,
  MAX_ITEM_LENGTH,
} from '@/features/worship/checklistModel';
import { useWorshipToolsStore } from '@/store/useWorshipToolsStore';
import { GUIDE_ROUTES } from '@/features/guides/guideRoutes';

const root = path.join(__dirname, '..');

describe('checklist rules', () => {
  it('adds trimmed items, ignores empty text, caps length and count', () => {
    let l = addChecklistItem([], '  Read Talbiyah  ', 1000);
    expect(l).toHaveLength(1);
    expect(l[0]).toEqual(expect.objectContaining({ text: 'Read Talbiyah', done: false, createdAtMs: 1000 }));
    expect(addChecklistItem(l, '   ', 2000)).toBe(l);
    expect(addChecklistItem([], 'x'.repeat(500), 1)[0]!.text).toHaveLength(MAX_ITEM_LENGTH);
    let many: ReturnType<typeof addChecklistItem> = [];
    for (let i = 0; i < MAX_CHECKLIST_ITEMS + 5; i++) many = addChecklistItem(many, `item ${i}`, i);
    expect(many).toHaveLength(MAX_CHECKLIST_ITEMS);
    expect(new Set(many.map((i) => i.id)).size).toBe(MAX_CHECKLIST_ITEMS);
  });
  it('toggles, removes and clears completed items', () => {
    let l = addChecklistItem(addChecklistItem([], 'a', 1), 'b', 2);
    const idA = l[0]!.id;
    l = toggleChecklistItem(l, idA, 5);
    expect(l[0]).toEqual(expect.objectContaining({ done: true, doneAtMs: 5 }));
    expect(checklistProgress(l)).toEqual({ done: 1, total: 2 });
    l = toggleChecklistItem(l, idA, 6);
    expect(l[0]).toEqual(expect.objectContaining({ done: false, doneAtMs: null }));
    l = clearCompletedItems(toggleChecklistItem(l, idA, 7));
    expect(l.map((i) => i.text)).toEqual(['b']);
    expect(removeChecklistItem(l, l[0]!.id)).toEqual([]);
  });
  it('speaks the item and its state (en/ar/ur)', () => {
    const item = addChecklistItem([], 'Zamzam', 1)[0]!;
    expect(checklistItemA11y(item, 'en')).toBe('Zamzam, not done');
    expect(checklistItemA11y({ ...item, done: true }, 'en')).toBe('Zamzam, done');
    expect(checklistItemA11y(item, 'ar')).toContain('Zamzam');
    expect(checklistItemA11y(item, 'ur')).toContain('Zamzam');
  });
});

describe('checklist persistence and reachability', () => {
  it('persists the checklist in its own store and registers with the secure boot gate', () => {
    expect(useWorshipToolsStore.persist.getOptions().name).toBe('hajj-worship-tools-v1');
    useWorshipToolsStore.getState().addChecklist('Pray two rak’ahs', 10);
    const st = useWorshipToolsStore.getState();
    const persisted = (useWorshipToolsStore.persist.getOptions().partialize as (s: typeof st) => Record<string, unknown>)(st);
    expect((persisted.checklist as Array<{ text: string }>).map((i) => i.text)).toContain('Pray two rak’ahs');
    const src = fs.readFileSync(path.join(root, 'src/store/useWorshipToolsStore.ts'), 'utf8');
    expect(src).toMatch(/registerPersistedStore\(useWorshipToolsStore\)/);
    expect(src).toMatch(/persistStateStorage/);
  });
  it('has a screen reachable from the toolkit, registered in the Stack, with 48 dp targets and labels', () => {
    const route = GUIDE_ROUTES.find((r) => r.id === 'checklist');
    expect(route).toEqual(expect.objectContaining({ path: '/(modals)/checklist', inToolkit: true }));
    expect(fs.readFileSync(path.join(root, 'app/_layout.tsx'), 'utf8')).toContain('name="(modals)/checklist"');
    expect(fs.readFileSync(path.join(root, 'app/(tabs)/vault.tsx'), 'utf8')).toContain("router.push('/(modals)/checklist')");
    const screen = fs.readFileSync(path.join(root, 'app/(modals)/checklist.tsx'), 'utf8');
    expect(screen).toMatch(/minHeight: 48/);
    expect(screen).toMatch(/accessibilityRole="checkbox"/);
    expect(screen).toMatch(/accessibilityState=\{\{ checked: item\.done \}\}/);
  });
});
