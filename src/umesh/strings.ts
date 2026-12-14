/**
 * Texts of the two unified-mesh screens. Kept here (not in the main translation table) so the integration does not
 * touch existing localisation; languages without an entry fall back to English.
 */
export interface UmeshStrings {
  title: string;
  intro: string;
  localForwarding: string;
  localForwardingHint: string;
  internetBridging: string;
  internetBridgingHint: string;
  unmeteredWifi: string;
  metered: string;
  meteredHint: string;
  scope: string;
  scopeFriends: string;
  scopeCommunity: string;
  dailyLimit: string;
  monthlyLimit: string;
  storageLimit: string;
  minBattery: string;
  pauseSaver: string;
  pauseHot: string;
  stopNow: string;
  stopped: string;
  resume: string;
  statsTitle: string;
  carried: string;
  forwarded: string;
  confirmed: string;
  storageUsed: string;
  dataToday: string;
  dataMonth: string;
  remaining: string;
  battery: string;
  status: string;
  active: string;
  idle: string;
  paused: string;
  privacy: string;
  diagTitle: string;
  notEnabled: string;
  reasons: Record<string, string>;
}

const en: UmeshStrings = {
  title: 'Network participation',
  intro: 'Your own messages never need these switches. They decide whether this phone also helps other people: by carrying their sealed messages, or by passing them on through your internet connection. Everything is off until you turn it on.',
  localForwarding: 'Carry messages for others nearby',
  localForwardingHint: 'Uses Bluetooth and Wi-Fi only. No mobile data.',
  internetBridging: 'Pass messages on through my internet',
  internetBridgingHint: 'Helps people who have no connection right now.',
  unmeteredWifi: 'Allow over Wi-Fi',
  metered: 'Allow over mobile data',
  meteredHint: 'May use your data plan. Off unless you choose it.',
  scope: 'Whose messages',
  scopeFriends: 'Friends only',
  scopeCommunity: 'Anyone',
  dailyLimit: 'Daily data limit',
  monthlyLimit: 'Monthly data limit',
  storageLimit: 'Storage for carried messages',
  minBattery: 'Pause below battery level',
  pauseSaver: 'Pause in battery saver',
  pauseHot: 'Pause when the phone is hot',
  stopNow: 'Stop participation now',
  stopped: 'Participation is stopped',
  resume: 'Resume',
  statsTitle: 'What this phone has done for others',
  carried: 'Messages carried',
  forwarded: 'Passed on',
  confirmed: 'Confirmed delivered',
  storageUsed: 'Storage in use',
  dataToday: 'Internet data today',
  dataMonth: 'Internet data this month',
  remaining: 'Remaining today',
  battery: 'Battery protection',
  status: 'Status',
  active: 'Active',
  idle: 'Ready',
  paused: 'Paused',
  privacy: 'Carried messages are sealed. This phone cannot read them and does not know who wrote them.',
  diagTitle: 'Mesh diagnostics',
  notEnabled: 'The unified mesh is not enabled in this version.',
  reasons: {
    ok: 'Ready',
    stopped: 'Stopped by you',
    not_enabled: 'Switched off',
    scope_off: 'Switched off',
    not_a_friend: 'Friends only',
    battery_low: 'Battery low',
    battery_saver: 'Battery saver is on',
    overheating: 'Phone is hot',
    no_internet: 'No internet',
    wifi_not_allowed: 'Wi-Fi not allowed',
    metered_not_allowed: 'Mobile data not allowed',
    daily_limit: 'Daily limit reached',
    monthly_limit: 'Monthly limit reached',
    storage_full: 'Storage limit reached',
  },
};

const ar: UmeshStrings = {
  ...en,
  title: 'المشاركة في الشبكة',
  intro: 'رسائلك أنت لا تحتاج إلى هذه الإعدادات. هي تحدد هل يساعد هذا الهاتف الآخرين أيضًا: بحمل رسائلهم المختومة، أو بتمريرها عبر اتصالك بالإنترنت. كل شيء متوقف إلى أن تفعّله.',
  localForwarding: 'حمل رسائل الآخرين القريبين',
  localForwardingHint: 'يستخدم البلوتوث وWi-Fi فقط. لا يستهلك بيانات الجوال.',
  internetBridging: 'تمرير الرسائل عبر الإنترنت لديّ',
  internetBridgingHint: 'يساعد من لا يملك اتصالًا الآن.',
  unmeteredWifi: 'السماح عبر Wi-Fi',
  metered: 'السماح عبر بيانات الجوال',
  meteredHint: 'قد يستهلك من باقتك. متوقف ما لم تختره.',
  scope: 'رسائل مَن',
  scopeFriends: 'الأصدقاء فقط',
  scopeCommunity: 'أي شخص',
  dailyLimit: 'حد البيانات اليومي',
  monthlyLimit: 'حد البيانات الشهري',
  storageLimit: 'مساحة الرسائل المحمولة',
  minBattery: 'إيقاف مؤقت تحت نسبة البطارية',
  pauseSaver: 'إيقاف مؤقت في وضع توفير البطارية',
  pauseHot: 'إيقاف مؤقت عند سخونة الهاتف',
  stopNow: 'إيقاف المشاركة الآن',
  stopped: 'المشاركة متوقفة',
  resume: 'استئناف',
  statsTitle: 'ما قدّمه هذا الهاتف للآخرين',
  carried: 'رسائل محمولة',
  forwarded: 'تم تمريرها',
  confirmed: 'تأكد تسليمها',
  storageUsed: 'المساحة المستخدمة',
  dataToday: 'بيانات الإنترنت اليوم',
  dataMonth: 'بيانات الإنترنت هذا الشهر',
  remaining: 'المتبقي اليوم',
  battery: 'حماية البطارية',
  status: 'الحالة',
  active: 'نشط',
  idle: 'جاهز',
  paused: 'متوقف مؤقتًا',
  privacy: 'الرسائل المحمولة مختومة. هذا الهاتف لا يستطيع قراءتها ولا يعرف كاتبها.',
  diagTitle: 'تشخيص الشبكة',
  notEnabled: 'الشبكة الموحّدة غير مفعّلة في هذا الإصدار.',
  reasons: {
    ok: 'جاهز', stopped: 'أوقفتها أنت', not_enabled: 'متوقف', scope_off: 'متوقف', not_a_friend: 'الأصدقاء فقط', battery_low: 'البطارية منخفضة',
    battery_saver: 'وضع توفير البطارية مفعّل', overheating: 'الهاتف ساخن', no_internet: 'لا يوجد إنترنت', wifi_not_allowed: 'Wi-Fi غير مسموح',
    metered_not_allowed: 'بيانات الجوال غير مسموحة', daily_limit: 'بلغ الحد اليومي', monthly_limit: 'بلغ الحد الشهري', storage_full: 'بلغ حد المساحة',
  },
};

const ur: UmeshStrings = {
  ...en,
  title: 'نیٹ ورک میں شرکت',
  intro: 'آپ کے اپنے پیغامات کو ان سوئچز کی ضرورت نہیں۔ یہ طے کرتے ہیں کہ آیا یہ فون دوسروں کی مدد بھی کرے: ان کے مہر بند پیغامات اٹھا کر، یا انہیں آپ کے انٹرنیٹ کے ذریعے آگے بھیج کر۔ جب تک آپ آن نہ کریں سب کچھ بند ہے۔',
  localForwarding: 'قریبی لوگوں کے پیغامات اٹھانا',
  localForwardingHint: 'صرف بلوٹوتھ اور وائی فائی استعمال ہوتا ہے۔ موبائل ڈیٹا نہیں۔',
  internetBridging: 'میرے انٹرنیٹ کے ذریعے پیغامات آگے بھیجنا',
  internetBridgingHint: 'ان لوگوں کی مدد جن کے پاس ابھی کنکشن نہیں۔',
  unmeteredWifi: 'وائی فائی پر اجازت',
  metered: 'موبائل ڈیٹا پر اجازت',
  meteredHint: 'آپ کا ڈیٹا پلان استعمال ہو سکتا ہے۔ جب تک آپ نہ چنیں بند ہے۔',
  scope: 'کس کے پیغامات',
  scopeFriends: 'صرف دوست',
  scopeCommunity: 'کوئی بھی',
  dailyLimit: 'روزانہ ڈیٹا کی حد',
  monthlyLimit: 'ماہانہ ڈیٹا کی حد',
  storageLimit: 'اٹھائے گئے پیغامات کے لیے جگہ',
  minBattery: 'اس بیٹری سطح سے نیچے روک دیں',
  pauseSaver: 'بیٹری سیور میں روک دیں',
  pauseHot: 'فون گرم ہونے پر روک دیں',
  stopNow: 'شرکت ابھی بند کریں',
  stopped: 'شرکت بند ہے',
  resume: 'دوبارہ شروع کریں',
  statsTitle: 'اس فون نے دوسروں کے لیے کیا کیا',
  carried: 'اٹھائے گئے پیغامات',
  forwarded: 'آگے بھیجے گئے',
  confirmed: 'پہنچنے کی تصدیق',
  storageUsed: 'استعمال شدہ جگہ',
  dataToday: 'آج کا انٹرنیٹ ڈیٹا',
  dataMonth: 'اس ماہ کا انٹرنیٹ ڈیٹا',
  remaining: 'آج باقی',
  battery: 'بیٹری کا تحفظ',
  status: 'حالت',
  active: 'فعال',
  idle: 'تیار',
  paused: 'رکا ہوا',
  privacy: 'اٹھائے گئے پیغامات مہر بند ہیں۔ یہ فون انہیں پڑھ نہیں سکتا اور نہیں جانتا کہ کس نے لکھے۔',
  diagTitle: 'میش کی تشخیص',
  notEnabled: 'اس ورژن میں متحدہ میش فعال نہیں ہے۔',
  reasons: {
    ok: 'تیار', stopped: 'آپ نے بند کیا', not_enabled: 'بند', scope_off: 'بند', not_a_friend: 'صرف دوست', battery_low: 'بیٹری کم ہے',
    battery_saver: 'بیٹری سیور آن ہے', overheating: 'فون گرم ہے', no_internet: 'انٹرنیٹ نہیں', wifi_not_allowed: 'وائی فائی کی اجازت نہیں',
    metered_not_allowed: 'موبائل ڈیٹا کی اجازت نہیں', daily_limit: 'روزانہ حد پوری', monthly_limit: 'ماہانہ حد پوری', storage_full: 'جگہ کی حد پوری',
  },
};

const TABLE: Record<string, UmeshStrings> = { en, ar, ur };

export function umeshStrings(language: unknown): UmeshStrings {
  return TABLE[typeof language === 'string' ? language.slice(0, 2).toLowerCase() : 'en'] ?? en;
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 MB';
  if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (n >= 1024 * 1024) return `${Math.round(n / (1024 * 1024))} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}
