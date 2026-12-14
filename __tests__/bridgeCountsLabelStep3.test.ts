/**
 * §99 step 3, A15 (U063): the radio-diagnostics bridge counter {inj} counts frames handed to the local mesh, not
 * confirmed deliveries. Every locale says "passed to nearby phones" (or the closest wording), never "delivered".
 */
import { ALL_SUPPORTED_LANGUAGES as SUPPORTED_LANGUAGES, t } from '@/i18n/translations';

describe('A15: bridge counts label', () => {
  it('English says "passed to nearby phones", not "delivered"', () => {
    expect(t('en').radioDiagBridgeCounts).toBe('Sent {up} · received {down} · passed to nearby phones {inj}');
  });
  it('Arabic and Urdu use the "passed to nearby phones" wording', () => {
    expect(t('ar').radioDiagBridgeCounts).toBe('أُرسل {up} · استُلم {down} · مُرِّر إلى الهواتف القريبة {inj}');
    expect(t('ur').radioDiagBridgeCounts).toBe('بھیجے {up} · موصول {down} · قریبی فونز کو دیے گئے {inj}');
  });
  it('every locale keeps the three counters and none uses the old delivery wording', () => {
    const old = [/delivered/i, /zugestellt/, /entregados/, /dostavljeno/, /доставлен/, /送达/, /تحویل/, /وُصّل/, /پہنچے/, /жеткізілді/];
    for (const lang of SUPPORTED_LANGUAGES) {
      const s = t(lang).radioDiagBridgeCounts;
      for (const ph of ['{up}', '{down}', '{inj}']) expect(s).toContain(ph);
      for (const re of old) expect(s).not.toMatch(re);
    }
  });
});
