/**
 * ISL-OD-6 mandatory correction: Raml (brisk short steps in the first three Tawaf circuits) appeared in the Sa'i
 * green-light note. Raml now appears only under Tawaf, with a neutral explanation; the Sa'i note does not use the word.
 * Fix r1, owner policy (a): the notes are ritual instruction notes, so they are read through the internal review
 * channel here; a release build shows them only once approved (islFixR1ReligiousTextGate).
 */
import * as fs from 'fs';
import * as path from 'path';
import { ritualPhaseNotes } from '@/features/worship/ritualNotes';

const RAML = /raml|رمل|رَمَل|رَّمَل|الرمل/i;

describe('ISL-OD-6 Raml placement', () => {
  for (const lang of ['en', 'ar', 'ur', 'fr']) {
    it(`${lang}: Raml only under Tawaf`, () => {
      const tawaf = ritualPhaseNotes('tawaf', lang, 'internal-review').map((n) => n.text).join(' ');
      const sai = ritualPhaseNotes('sai', lang, 'internal-review').map((n) => n.text).join(' ');
      expect(tawaf).toMatch(RAML);
      expect(sai).not.toMatch(RAML);
      expect(sai.length).toBeGreaterThan(0);
      for (const phase of ['ihram_miqat', 'enter_haram', 'maqam_ibrahim', 'zamzam', 'halq_taqsir'] as const) {
        expect(ritualPhaseNotes(phase, lang, 'internal-review').map((n) => n.text).join(' ')).not.toMatch(RAML);
      }
    });
  }
  it('explains Raml neutrally: first three circuits, men, Tawaf followed by Sa’i, schools differ', () => {
    const t = ritualPhaseNotes('tawaf', 'en', 'internal-review')[0]!;
    expect(t.text).toMatch(/first three circuits/);
    expect(t.text).toMatch(/followed by Sa’i/);
    expect(t.text).toMatch(/Schools differ/);
    expect(t.reviewStatus).toBe('AWAITING RELIGIOUS REVIEW');
  });
  it('the Tawaf/Sa’i screen no longer shows the old green-light note that put Raml under Sa’i', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'app', '(tabs)', 'tawaf.tsx'), 'utf8');
    expect(src).not.toMatch(/strings\.tawafGreenLightNote/);
    expect(src).toMatch(/ritualPhaseNotes\(/);
  });
});
