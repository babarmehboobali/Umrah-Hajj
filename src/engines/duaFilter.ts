import type { DuaCategory, RitualDua } from '@/data/ritualDuas';

/** Pure: filter du'as by category and a search query (title, transliteration, translations, source, Arabic). */
export function filterDuas(all: RitualDua[], cat: DuaCategory | 'all', query: string): RitualDua[] {
  const q = query.trim().toLowerCase();
  return all.filter((d) => {
    if (cat !== 'all' && d.phase !== cat) return false;
    if (!q) return true;
    return [d.title, d.transliteration, d.translationEn, d.translationUr, d.source ?? '', d.arabic, d.phase].some((s) => s.toLowerCase().includes(q));
  });
}
