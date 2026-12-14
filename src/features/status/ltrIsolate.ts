/** Wrap Latin letters and numerals so they stay LTR runs inside an RTL sentence. */
export function isolateLtrRuns(text: string): string {
  return text.replace(/[0-9A-Za-z+.:%/-]+/g, (chunk) => `\u2066${chunk}\u2069`);
}

const LRI = '⁦';
const PDI = '⁩';
const RLM = '‏';
const MARKS = /[‎‏⁦-⁩‪-‮]/g;

const ARABIC_SCRIPT = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const NUMBER_RUN = /[0-9\u0660-\u0669\u06F0-\u06F9]+(?:[:.\u066B][0-9\u0660-\u0669\u06F0-\u06F9]+)*/g;

/**
 * QA 2026-12-01 (Urdu "PM 6:13"): keep a whole Latin/number run such as "6:13 PM" together inside RTL text. Without
 * the isolate the digits and "PM" were laid out as separate runs and swapped. LTR languages get the text unchanged.
 * Follow-up (Arabic "آخر ظهور م 6:13"): when the day-period marker is an Arabic-script word ("6:13 م"), only the
 * number is isolated, so the marker stays in RTL order on the left of the time ("6:13 م" read right to left).
 */
export function isolateLtrRun(text: string, rtl: boolean): string {
  if (!rtl) return text;
  const clean = text.replace(MARKS, '').replace(/\u061C/g, '');
  if (ARABIC_SCRIPT.test(clean)) return clean.replace(NUMBER_RUN, (n) => `${LRI}${n}${PDI}`);
  return `${LRI}${clean}${PDI}`;
}

/**
 * QA 2026-12-01 ('.3 طواف'): a numbered step title. In RTL the number is NOT isolated (isolating "3." kept the
 * period on the far side of the digit); RLM marks force an RTL paragraph and keep the period between the number and
 * the title, as Arabic and Urdu readers expect.
 */
export function stepTitle(num: number | string, title: string, rtl: boolean): string {
  return rtl ? `${RLM}${num}.${RLM} ${title}` : `${num}. ${title}`;
}

/**
 * QA 2026-12-01 ('تراجع 1-' / 'واپس 1-'): a label that starts with a signed number ("−1 Undo"). In RTL the number
 * is isolated as one LTR unit so the minus stays before the digit, and the word follows in RTL order.
 */
export function signedNumberLabel(label: string, rtl: boolean): string {
  const clean = label.replace(MARKS, '').trim();
  if (!rtl) return clean;
  const m = /^([−\-+]\s?\d+)\s*(.*)$/u.exec(clean);
  if (!m) return clean;
  return `${RLM}${LRI}${m[1]}${PDI} ${m[2]}`.trimEnd();
}
