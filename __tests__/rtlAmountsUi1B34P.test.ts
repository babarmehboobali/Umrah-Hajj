/**
 * B3.4 part 2, UI1 (owner phone findings TESTS_UI_2026-12-03 row U3):
 * - Arabic and Urdu split the allowance amounts from their units ('0 KB من 100 MB' showed as '0 KB 100 من MB'; the
 *   same for the 5 MB emergency reserve line). Every number+unit in the allowance lines is now wrapped in Unicode bidi
 *   isolation (FSI U+2068 ... PDI U+2069), so each amount is laid out as one left-to-right unit inside right-to-left text.
 * - The Group mailbox text keeps 'for up to 12 hours' in every language, like English (Arabic dropped it).
 * - Urdu uses one word for relay (ریلے), not 'ریلی' in some places.
 *
 * Rendering note: jest runs in node without a text shaper, so the RTL check here is structural (the Unicode Bidirectional
 * Algorithm resolves an FSI...PDI isolate as one unit at its own level, rule X5c/X6a): every digit and Latin unit letter
 * in an RTL line sits inside an isolate, and each isolate holds exactly one amount.
 */
import * as fs from 'fs';
import * as path from 'path';
import { volunteerLines } from '@/features/connectivity/volunteerDisplay';
import { connectivityStrings } from '@/i18n/connectivityStrings';
import { RelayAccounting, MB } from '@/mesh/relayAccounting/relayAccounting';
import { V116_LOCALES } from '@/i18n/v116';
import { ALL_SUPPORTED_LANGUAGES, RTL_LANGUAGES, t } from '@/i18n/translations';

const FSI = '⁨';
const PDI = '⁩';
const AMOUNT = /^\d+(\.\d)? (KB|MB|GB)$/;

function ledger() {
  const m = new Map<string, string>();
  return new RelayAccounting({ storage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }, consentVersion: 'v1', limits: { sosMeteredDailyBytes: 5 * MB }, dayKeyOf: () => '2026-12-02' });
}
function state() {
  const l = ledger();
  l.giveConsent();
  l.setEnvironment({ netClass: 'cellular', batteryPct: 80, charging: false });
  l.record(40 * MB, 'up', 'cellular', 'volunteer');
  l.record(3 * MB, 'down', 'unmetered_wifi', 'volunteer');
  return l.state();
}
/** The isolates in a line, and the line with them removed. */
function isolates(line: string): { inner: string[]; outside: string } {
  const inner: string[] = [];
  let outside = '';
  let i = 0;
  while (i < line.length) {
    const ch = line[i]!;
    if (ch === FSI) {
      const end = line.indexOf(PDI, i + 1);
      expect(end).toBeGreaterThan(i);
      inner.push(line.slice(i + 1, end));
      i = end + 1;
    } else {
      expect(ch).not.toBe(PDI);
      outside += ch;
      i += 1;
    }
  }
  return { inner, outside };
}

describe('UI1: allowance amounts are bidi-isolated in every language', () => {
  for (const lang of ['en', 'ar', 'ur', 'fa', 'ps', 'sd']) {
    it(`${lang}: each amount in the metered, unmetered, remaining and emergency reserve lines is one isolate`, () => {
      const s = connectivityStrings(lang);
      const lines = volunteerLines(state(), s);
      for (const line of [lines.metered, lines.meteredRemaining, lines.unmetered, lines.sos]) {
        const { inner, outside } = isolates(line);
        expect(inner.length).toBeGreaterThan(0);
        for (const a of inner) expect(a).toMatch(AMOUNT);
        // Nothing of an amount is left outside an isolate: no digit and no unit.
        expect(outside).not.toMatch(/\d|KB|MB|GB/);
      }
      // The word order around the amounts is the language's own (Urdu puts the limit first).
      expect(isolates(lines.metered).inner.sort()).toEqual(['100 MB', '40 MB']);
      expect(isolates(lines.sos).inner.sort()).toEqual(['0 KB', '5.0 MB']);
      expect(isolates(lines.meteredRemaining).inner).toEqual(['60 MB']);
      expect(isolates(lines.unmetered).inner).toEqual(['3.0 MB']);
    });
  }

  it('the words around the amounts are unchanged (the isolates are invisible)', () => {
    const strip = (x: string) => x.replace(/[⁨⁩]/g, '');
    const en = volunteerLines(state(), connectivityStrings('en'));
    expect(strip(en.metered)).toBe('40 MB of 100 MB');
    expect(strip(en.sos)).toBe('0 KB of 5.0 MB');
    const ar = volunteerLines(state(), connectivityStrings('ar'));
    expect(strip(ar.metered)).toBe('40 MB من 100 MB');
    const ur = volunteerLines(state(), connectivityStrings('ur'));
    expect(strip(ur.metered)).toBe('100 MB میں سے 40 MB');
  });

  it('the RTL language list still covers Arabic, Urdu, Persian, Pashto and Sindhi', () => {
    expect([...RTL_LANGUAGES].sort()).toEqual(['ar', 'fa', 'ps', 'sd', 'ur']);
  });
});

describe('UI1: Group mailbox says "for up to 12 hours" in every language', () => {
  it('every locale names the 12-hour limit (Western, Arabic-Indic or Persian digits)', () => {
    expect(ALL_SUPPORTED_LANGUAGES.length).toBe(26);
    for (const lang of ALL_SUPPORTED_LANGUAGES) {
      const sub = V116_LOCALES[lang].mailboxSub;
      expect([lang, /12|١٢|۱۲|১২/.test(sub)]).toEqual([lang, true]);
    }
  });
});

describe('UI1: Urdu uses one word for relay', () => {
  it('no Urdu relay text uses ریلی (ریلے everywhere)', () => {
    const files = ['src/i18n/locales/ur.ts', 'src/i18n/connectivityStrings.ts', 'src/i18n/b34pStrings.ts', 'src/i18n/v116/ur.ts'];
    for (const f of files) {
      const txt = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
      // 'ریلیز' (release) is a different word; only the bare 'ریلی' is the inconsistent spelling of relay.
      expect([f, /ریلی(?!ز)/.test(txt)]).toEqual([f, false]);
    }
    expect(t('ur').settingsCommunityRelay).toContain('ریلے');
    expect(t('ur').radioDiagCommunityRelayed).toContain('ریلے');
  });
});
