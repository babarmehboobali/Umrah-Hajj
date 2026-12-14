import * as SQLite from 'expo-sqlite';
import { reviewedFiqhViews } from '@/content/reviewedFiqh';
import { getContentChannel, type ContentChannel } from '@/content/contentChannel';
import type { FiqhRuling, Madhhab } from '@/types';

export function buildSafeFtsQuery(rawQuery: string): string {
  const tokens = rawQuery.trim().toLowerCase().replace(/[^a-z0-9\s]/gi, ' ').split(/\s+/).filter((t) => t.length >= 2);
  if (tokens.length === 0) return '';
  return tokens.map((t) => `"${t}"*`).join(' OR ');
}

class OfflineFiqhEngine {
  private db: SQLite.SQLiteDatabase | null = null;
  private initialized = false;

  /**
   * ISL fix r1 (D1): the on-device database holds only the rulings this build may show. In a release build no ruling
   * is approved yet, so both tables are emptied (also removing rulings an older build had written) and nothing is
   * inserted. Re-seeded on every start: at most 15 rows, so this is cheap.
   *
   * ISL fix r2 (reviewer observation): the clean-up no longer depends on the full-text table. fts5 is created in its
   * own step; if that fails, fiqh_rulings is still emptied (search then falls back to plain matching).
   * `secure_delete` overwrites deleted rows with zeros instead of leaving them in free pages. When rows from an older
   * build were removed and nothing is written back, the file is compacted (VACUUM; the database is a few kilobytes,
   * so this is cheap) and the WAL is checkpointed and truncated, so no old ruling text stays in the file or the WAL.
   */
  async initialize(channel: ContentChannel = getContentChannel()): Promise<void> {
    if (this.initialized) return;
    try {
      this.db = await SQLite.openDatabaseAsync('umrah_platinum_fiqh.db');
      const db = this.db;
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        PRAGMA secure_delete = ON;
        CREATE TABLE IF NOT EXISTS fiqh_rulings (
          id TEXT PRIMARY KEY NOT NULL, category TEXT NOT NULL, urgent_pill TEXT,
          question TEXT NOT NULL, hanafi TEXT NOT NULL, shafii TEXT NOT NULL,
          maliki TEXT NOT NULL, hanbali TEXT NOT NULL, reference TEXT NOT NULL, keywords TEXT NOT NULL
        );
      `);
      let fts = true;
      try {
        await db.execAsync('CREATE VIRTUAL TABLE IF NOT EXISTS fiqh_fts USING fts5(id UNINDEXED, question, keywords, hanafi, shafii, maliki, hanbali);');
      } catch {
        fts = false;
      }
      let staleRows = 0;
      try {
        staleRows = (await db.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM fiqh_rulings'))?.cnt ?? 0;
      } catch {
        staleRows = 0;
      }
      await db.execAsync(fts ? 'DELETE FROM fiqh_rulings; DELETE FROM fiqh_fts;' : 'DELETE FROM fiqh_rulings;');
      // ISL fix r8 (R7-5): the database holds the approved English view only (the full-text index is English);
      // results are always returned from the per-language reviewed projection (search below).
      const visible = reviewedFiqhViews('en', channel);
      for (const r of visible) {
        const kw = r.keywords.join(' ');
        await db.runAsync(
          `INSERT INTO fiqh_rulings VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [r.id, r.category, r.urgentPill ?? null, r.question, r.rulings.hanafi, r.rulings.shafii, r.rulings.maliki, r.rulings.hanbali, r.reference, kw]
        );
        if (fts) {
          await db.runAsync(
            `INSERT INTO fiqh_fts VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [r.id, r.question, kw, r.rulings.hanafi, r.rulings.shafii, r.rulings.maliki, r.rulings.hanbali]
          );
        }
      }
      if (staleRows > 0 && visible.length === 0) {
        try { await db.execAsync('VACUUM;'); } catch { /* best effort: secure_delete already zeroed the rows */ }
        try { await db.execAsync('PRAGMA wal_checkpoint(TRUNCATE);'); } catch { /* best effort */ }
      }
      this.initialized = true;
    } catch { this.initialized = true; }
  }

  /**
   * ISL-OD-1: results come only from the rulings this build may show (none in release until reviewed). ISL fix r8
   * (R7-5): every result is the per-language reviewed view of `language` (own approved text, else approved English
   * marked "[English]", else nothing); the database only supplies matching ids.
   */
  async search(query: string, madhhab: Madhhab, channel: ContentChannel = getContentChannel(), language: string = 'en'): Promise<Array<{ ruling: FiqhRuling; answer: string }>> {
    const VISIBLE = reviewedFiqhViews(language, channel);
    if (VISIBLE.length === 0) return [];
    await this.initialize(channel);
    const cleaned = query.trim().toLowerCase();
    if (!cleaned) return VISIBLE.map((r) => ({ ruling: r, answer: r.rulings[madhhab] }));
    if (this.db) {
      try {
        const ftsToken = buildSafeFtsQuery(cleaned);
        if (ftsToken) {
          const rows = await this.db.getAllAsync<{ id: string }>(`SELECT id FROM fiqh_fts WHERE fiqh_fts MATCH ? LIMIT 15`, [ftsToken]);
          const idSet = new Set(rows.map((r) => r.id));
          if (idSet.size > 0) return VISIBLE.filter((r) => idSet.has(r.id)).map((r) => ({ ruling: r, answer: r.rulings[madhhab] }));
        }
      } catch {}
    }
    return VISIBLE.filter((r) => `${r.question} ${r.urgentPill ?? ''} ${r.keywords.join(' ')} ${r.rulings[madhhab]}`.toLowerCase().includes(cleaned)).map((r) => ({ ruling: r, answer: r.rulings[madhhab] }));
  }

  getUrgentPills(channel: ContentChannel = getContentChannel(), language: string = 'en'): FiqhRuling[] { return reviewedFiqhViews(language, channel).filter((r) => Boolean(r.urgentPill)); }
}
export const fiqhEngine = new OfflineFiqhEngine();
