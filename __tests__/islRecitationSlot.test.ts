/**
 * ISL-OD-2 (owner decision 2026-12-08): the audio player works with no bundled recordings, with an honest empty state
 * and a licensed-pack slot. The Husary credit is never shown when no recording is bundled.
 */
import { recitationSlotState, recitationFooterKey, RECITATION_SLOT_DUA_IDS } from '@/features/dua/recitationSlotState';
import { pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';

const none = () => false;
const all = () => true;

describe('ISL-OD-2 recitation slot', () => {
  it('shows the honest empty state with a disabled licensed-pack slot when nothing is bundled (release build)', () => {
    for (const id of RECITATION_SLOT_DUA_IDS) {
      expect(recitationSlotState(id, none)).toEqual({ kind: 'empty', pack: 'not_available' });
    }
  });
  it('plays when a recording is present (internal review build or a future licensed pack)', () => {
    expect(recitationSlotState('tawaf-yemeni', all)).toEqual({ kind: 'playable' });
    expect(recitationSlotState('tawaf-yemeni', none, new Set(['tawaf-yemeni']))).toEqual({ kind: 'playable' });
  });
  it('shows nothing for du’as that never had a recitation slot', () => {
    expect(recitationSlotState('talbiyah', none)).toEqual({ kind: 'none' });
  });
  it('the footer names no reciter when nothing is playable', () => {
    expect(recitationFooterKey(RECITATION_SLOT_DUA_IDS, none)).toBe('none');
    expect(recitationFooterKey(RECITATION_SLOT_DUA_IDS, all)).toBe('bundled');
  });
  it('has en, ar and ur text for the empty state', () => {
    for (const lang of ['en', 'ar', 'ur', 'fr']) {
      const s = pilgrimToolsStrings(lang);
      expect(s.recitationEmptyTitle.length).toBeGreaterThan(0);
      expect(s.recitationEmptyBody).not.toMatch(/Husary|everyayah/i);
      expect(s.recitationFooterNone).not.toMatch(/Husary|everyayah/i);
    }
  });
});
