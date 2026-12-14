/**
 * Communication Advisor strings (port of RoamMesh 5.1 `advisorStrings.ts`, Hajj wording: no RoamMesh name, battery
 * advice points to the mesh battery saver). en complete; ar/ur human-written; other locales fall back to English
 * (small table, not the 26-locale tables).
 */
import type { AdviceAction, AdviceId } from './commEngine';

export interface AdvisorStrings {
  title: string;
  /** Round 2: accessibility label of the close button on a dismissible tip (the relay tip). */
  dismiss: string;
  items: Record<AdviceId, { title: string; body: (n?: number) => string }>;
  actions: Record<Exclude<AdviceAction, 'none'>, string>;
}

const en: AdvisorStrings = {
  title: 'Communication advisor',
  dismiss: 'Dismiss this tip',
  items: {
    permissions: { title: 'Permissions needed', body: (n) => `${n ?? 1} permission${(n ?? 1) === 1 ? ' is' : 's are'} off, which can limit nearby connections.` },
    bluetooth_off: { title: 'Bluetooth is off', body: () => 'Turn it on so nearby phones can find you and carry your messages.' },
    location_off: { title: 'Location is off', body: () => 'Some Android versions need Location on to scan for Wi-Fi Direct and Bluetooth phones. Your location is not shared.' },
    survival: { title: 'Battery is critical', body: () => 'Turn on the mesh battery saver so nearby messaging keeps working for longer.' },
    nobody_in_range_queued: { title: 'Waiting for a phone in range', body: (n) => `${n ?? 0} message${(n ?? 0) === 1 ? ' is' : 's are'} saved and will send automatically when a phone comes in range.` },
    nobody_in_range: { title: 'No phones in range', body: () => 'Messages are saved and sent automatically when someone with this app comes near.' },
    bridge_unavailable: { title: 'Internet bridge not connected', body: (n) => `The internet bridge is on but cannot reach the server right now. ${n ?? 0} message${(n ?? 0) === 1 ? ' is' : 's are'} saved and will send automatically when it reconnects or a phone comes in range.` },
    relay_off: { title: 'Relay is off', body: () => 'Turning relay on helps everyone’s sealed messages travel further. You can never read them.' },
    all_good: { title: 'Everything is ready', body: () => 'Radios are on and phones are in range. Messages pick the best route automatically.' },
  },
  actions: {
    app_settings: 'Open app settings',
    bluetooth_settings: 'Bluetooth settings',
    location_settings: 'Location settings',
    battery_settings: 'Battery settings',
    relay_settings: 'Relay settings',
    bridge_settings: 'Internet bridge settings',
  },
};

const ar: AdvisorStrings = {
  title: 'مستشار الاتصال',
  dismiss: 'إخفاء هذه النصيحة',
  items: {
    permissions: { title: 'أذونات مطلوبة', body: (n) => `${n ?? 1} إذن متوقف، مما قد يحدّ من الاتصالات القريبة.` },
    bluetooth_off: { title: 'البلوتوث متوقف', body: () => 'شغّله لكي تجدك الهواتف القريبة وتنقل رسائلك.' },
    location_off: { title: 'الموقع متوقف', body: () => 'تحتاج بعض إصدارات أندرويد إلى تشغيل الموقع للبحث عن الهواتف عبر واي فاي المباشر والبلوتوث. لا تتم مشاركة موقعك.' },
    survival: { title: 'البطارية حرجة', body: () => 'شغّل موفّر البطارية للشبكة حتى تستمر المراسلة القريبة مدة أطول.' },
    nobody_in_range_queued: { title: 'بانتظار هاتف في النطاق', body: (n) => `${n ?? 0} رسالة محفوظة وستُرسل تلقائيًا عند وجود هاتف في النطاق.` },
    nobody_in_range: { title: 'لا هواتف في النطاق', body: () => 'تُحفظ الرسائل وتُرسل تلقائيًا عندما يقترب شخص لديه هذا التطبيق.' },
    bridge_unavailable: { title: 'جسر الإنترنت غير متصل', body: (n) => `جسر الإنترنت مفعّل لكنه لا يستطيع الوصول إلى الخادم الآن. ${n ?? 0} رسالة محفوظة وستُرسل تلقائيًا عند عودة الاتصال أو وجود هاتف في النطاق.` },
    relay_off: { title: 'الترحيل متوقف', body: () => 'تشغيل الترحيل يساعد رسائل الجميع المشفّرة على الوصول أبعد. لا يمكنك قراءتها أبدًا.' },
    all_good: { title: 'كل شيء جاهز', body: () => 'أجهزة الراديو تعمل والهواتف في النطاق. تختار الرسائل أفضل مسار تلقائيًا.' },
  },
  actions: {
    app_settings: 'إعدادات التطبيق',
    bluetooth_settings: 'إعدادات البلوتوث',
    location_settings: 'إعدادات الموقع',
    battery_settings: 'إعدادات البطارية',
    relay_settings: 'إعدادات الترحيل',
    bridge_settings: 'إعدادات جسر الإنترنت',
  },
};

const ur: AdvisorStrings = {
  title: 'رابطہ مشیر',
  dismiss: 'یہ مشورہ بند کریں',
  items: {
    permissions: { title: 'اجازتیں درکار ہیں', body: (n) => `${n ?? 1} اجازت بند ہے، جس سے قریبی رابطے محدود ہو سکتے ہیں۔` },
    bluetooth_off: { title: 'بلوٹوتھ بند ہے', body: () => 'اسے آن کریں تاکہ قریبی فون آپ کو ڈھونڈ سکیں اور پیغامات پہنچائیں۔' },
    location_off: { title: 'لوکیشن بند ہے', body: () => 'کچھ اینڈرائیڈ ورژنز میں وائی فائی ڈائریکٹ اور بلوٹوتھ اسکین کے لیے لوکیشن آن ہونا ضروری ہے۔ آپ کا مقام شیئر نہیں ہوتا۔' },
    survival: { title: 'بیٹری بہت کم ہے', body: () => 'میش کے لیے بیٹری سیور آن کریں تاکہ قریبی پیغام رسانی زیادہ دیر چلتی رہے۔' },
    nobody_in_range_queued: { title: 'رینج میں فون کا انتظار', body: (n) => `${n ?? 0} پیغامات محفوظ ہیں اور فون رینج میں آتے ہی خود بخود بھیجے جائیں گے۔` },
    nobody_in_range: { title: 'رینج میں کوئی فون نہیں', body: () => 'پیغامات محفوظ رہتے ہیں اور اس ایپ والا کوئی قریب آتے ہی بھیجے جاتے ہیں۔' },
    bridge_unavailable: { title: 'انٹرنیٹ برج منسلک نہیں', body: (n) => `انٹرنیٹ برج آن ہے لیکن ابھی سرور تک نہیں پہنچ پا رہا۔ ${n ?? 0} پیغامات محفوظ ہیں اور کنکشن بحال ہوتے ہی یا کوئی فون رینج میں آتے ہی خود بخود بھیجے جائیں گے۔` },
    relay_off: { title: 'ریلے بند ہے', body: () => 'ریلے آن کرنے سے سب کے خفیہ پیغامات دور تک پہنچتے ہیں۔ آپ انہیں کبھی نہیں پڑھ سکتے۔' },
    all_good: { title: 'سب تیار ہے', body: () => 'ریڈیو آن ہیں اور فون رینج میں ہیں۔ پیغامات خود بہترین راستہ چنتے ہیں۔' },
  },
  actions: {
    app_settings: 'ایپ کی ترتیبات',
    bluetooth_settings: 'بلوٹوتھ ترتیبات',
    location_settings: 'لوکیشن ترتیبات',
    battery_settings: 'بیٹری کی ترتیبات',
    relay_settings: 'ریلے ترتیبات',
    bridge_settings: 'انٹرنیٹ برج ترتیبات',
  },
};

export function advisorStrings(language: string | null | undefined): AdvisorStrings {
  if (language === 'ar') return ar;
  if (language === 'ur') return ur;
  return en;
}
