/**
 * Read-only SmartPath engine status for QA builds (UI_FEATURE_REGISTER item 7, Hajj part) and the strings of the QA
 * self-test screen. Pure: it only formats the sidecar counters P2PMeshBridge.engineCounters() already exposes and the
 * engine memory totals a QA caller passes in; it never imports the engine module, so the flag-off app path is unchanged. Callers render it only when
 * SMARTPATH_ENGINE_ENABLED is set (QA builds); release builds never show it.
 *
 * Hajj stage H1 is receive-only (SMARTPATH_ENGINE_SEND_MODE is fixed 'off'), so the line reports receiving only. The
 * register's "compact delivery" send line waits for the owner's H2 decision and is not built here.
 *
 * Small table with English fallback: en complete, ar and ur human-written.
 */
function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

export interface EngineStatusStrings {
  title: string;
  close: string;
  intro: string;
  run: string;
  resultA11y: string;
  statusPass: string;
  statusFail: string;
  statusUnavailable: string;
  detailsNote: string;
  rxOff: string;
  rxOn: string;
  rxMismatch: string;
  memOn: string;
  memUnavailable: string;
}

const en: EngineStatusStrings = {
  title: 'SmartPath engine self-test',
  close: 'Close',
  intro: 'Experimental, off in release builds. Runs on this device only with test data; no message is sent and no chat, key or setting is used.',
  run: 'Run self-test',
  resultA11y: 'Result: {status}',
  statusPass: 'passed',
  statusFail: 'failed',
  statusUnavailable: 'unavailable',
  detailsNote: 'Technical details (English)',
  rxOff: 'Compact receive (QA): not running',
  rxOn: 'Compact receive (QA, receive only): {matched} matched · {shown} shown · {refused} refused',
  rxMismatch: ' · {n} mismatched',
  memOn: 'Engine memory (QA): {total} held now · peak {peak}',
  memUnavailable: 'Engine memory (QA): memory accounting unavailable',
};

const T: Record<string, Partial<EngineStatusStrings>> = {
  ar: {
    title: 'الفحص الذاتي لمحرك SmartPath',
    close: 'إغلاق',
    intro: 'تجريبي، ومتوقف في إصدارات النشر. يعمل على هذا الجهاز فقط ببيانات اختبار؛ لا تُرسل أي رسالة ولا تُستخدم أي محادثة أو مفتاح أو إعداد.',
    run: 'تشغيل الفحص الذاتي',
    resultA11y: 'النتيجة: {status}',
    statusPass: 'نجح',
    statusFail: 'فشل',
    statusUnavailable: 'غير متاح',
    detailsNote: 'تفاصيل تقنية (بالإنجليزية)',
    rxOff: 'الاستلام المضغوط (اختبار): لا يعمل',
    rxOn: 'الاستلام المضغوط (اختبار، استلام فقط): {matched} مطابقة · {shown} معروضة · {refused} مرفوضة',
    rxMismatch: ' · {n} غير مطابقة',
    memOn: 'ذاكرة المحرك (اختبار): {total} مستخدمة الآن · الذروة {peak}',
    memUnavailable: 'ذاكرة المحرك (اختبار): حساب الذاكرة غير متاح',
  },
  ur: {
    title: 'SmartPath انجن کا خود جائزہ',
    close: 'بند کریں',
    intro: 'تجرباتی، ریلیز بلڈز میں بند۔ صرف اس ڈیوائس پر ٹیسٹ ڈیٹا کے ساتھ چلتا ہے؛ کوئی پیغام نہیں بھیجا جاتا اور کوئی چیٹ، کلید یا ترتیب استعمال نہیں ہوتی۔',
    run: 'خود جائزہ چلائیں',
    resultA11y: 'نتیجہ: {status}',
    statusPass: 'کامیاب',
    statusFail: 'ناکام',
    statusUnavailable: 'دستیاب نہیں',
    detailsNote: 'تکنیکی تفصیلات (انگریزی میں)',
    rxOff: 'کمپیکٹ وصولی (QA): نہیں چل رہی',
    rxOn: 'کمپیکٹ وصولی (QA، صرف وصولی): {matched} مماثل · {shown} دکھائے گئے · {refused} مسترد',
    rxMismatch: ' · {n} غیر مماثل',
    memOn: 'انجن میموری (QA): اس وقت {total} زیرِ استعمال · زیادہ سے زیادہ {peak}',
    memUnavailable: 'انجن میموری (QA): میموری کا حساب دستیاب نہیں',
  },
};

export function engineStatusStrings(lang: string | null | undefined): EngineStatusStrings {
  return { ...en, ...(T[lang ?? ''] ?? {}) };
}

/** Receiver refusals reported by the group text receiver (rm-ie-v1): replay, authentication, decode and shape. */
const REFUSED = ['replay', 'auth', 'decode', 'malformed', 'unexpected-frame'] as const;

export interface EngineReceiveStatus {
  running: boolean;
  matched: number;
  mismatched: number;
  shown: number;
  refused: number;
}

export function engineReceiveStatus(counters: Readonly<Record<string, number>> | null | undefined): EngineReceiveStatus {
  if (!counters) return { running: false, matched: 0, mismatched: 0, shown: 0, refused: 0 };
  const n = (k: string) => (Number.isFinite(counters[k]) ? Math.max(0, Math.floor(counters[k]!)) : 0);
  return {
    running: true,
    matched: n('match'),
    mismatched: n('mismatch'),
    shown: n('engine-display'),
    refused: REFUSED.reduce((s, k) => s + n(k), 0),
  };
}

export function engineReceiveStatusLine(counters: Readonly<Record<string, number>> | null | undefined, lang: string | null | undefined): string {
  const s = engineStatusStrings(lang);
  const r = engineReceiveStatus(counters);
  if (!r.running) return s.rxOff;
  return fill(s.rxOn, { matched: r.matched, shown: r.shown, refused: r.refused }) + (r.mismatched > 0 ? fill(s.rxMismatch, { n: r.mismatched }) : '');
}

/** The two totals of the engine's memory accounting the status line shows (EngineMemoryStats has more; only these are read). */
export interface EngineMemoryTotals {
  totalBytes: bigint;
  peakTotalBytes: bigint;
}

/** Exact bytes with digit grouping (byte counts stay Latin digits so QA can compare them across languages). */
function bytesText(n: bigint): string {
  return `${n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')} B`;
}

/**
 * Engine memory now and its peak (since start-up or the last self-test, which restarts the peak), read-only. null or
 * undefined: the library or bridge predates the accounting (or the module is not linked).
 */
export function engineMemoryStatusLine(m: EngineMemoryTotals | null | undefined, lang: string | null | undefined): string {
  const s = engineStatusStrings(lang);
  if (!m) return s.memUnavailable;
  return fill(s.memOn, { total: bytesText(m.totalBytes), peak: bytesText(m.peakTotalBytes) });
}
