/**
 * B3.4 policy fixes (owner decisions of 2026-12-03): new user text. Small table, not the 26-locale tables: en complete,
 * ar/ur translated by Claude for owner review (marked in the commit messages), every other language falls back to
 * English (same convention as step3Strings / connectivityStrings).
 */
import type { SupportedLanguage } from '@/types';
import type { RelayControlStatus } from '@/features/connectivity/relayControlStatus';

export interface B34pStrings {
  /** LB: this phone's own communication below 15 % battery (not charging). */
  lowBatteryTitle: string;
  lowBatteryBody: string;
  lowBatteryResume: string;
  lowBatteryResumed: string;
  lowBatteryStopResume: string;
  /** RC: the operational status shown next to each volunteer control (separate from its On/Off preference). */
  status: Record<RelayControlStatus, string>;
  statusLabel: string;
  /** RC / UI3: why the internet bridge cannot run in this build (the release security hold), in plain words. */
  holdExplain: string;
  ownInternetOff: string;
  ledgerUnavailable: string;
  batteryFloor: string;
  powerSaver: string;
  /** RC: personal internet communication, separate from volunteering as an internet gateway. */
  personalInternetTitle: string;
  personalInternetDesc: string;
  personalInternetHold: string;
  ownSectionTitle: string;
  helpSectionTitle: string;
}

const en: B34pStrings = {
  lowBatteryTitle: 'Low battery: messages paused',
  lowBatteryBody:
    'Battery is below 15 % and not charging. To save power, your SOS still goes out, and SOS alerts, SOS cancellations and replies to your SOS still arrive. Your other messages wait on this phone and are sent when the battery recovers. Helping others stays off below 40 %.',
  lowBatteryResume: 'Send my messages anyway',
  lowBatteryResumed: 'Your messages are being sent at low battery, as you chose. This ends when the battery is back above 15 % or charging.',
  lowBatteryStopResume: 'Pause my messages again',
  status: {
    active: 'Active',
    disabled: 'Disabled',
    awaiting_consent: 'Awaiting consent',
    no_internet: 'No internet',
    battery_paused: 'Battery paused',
    data_limit: 'Data limit reached',
    stop_all: 'Stop All',
    temporarily_unavailable: 'Temporarily unavailable',
  },
  statusLabel: 'Status',
  holdExplain:
    'Internet relaying is switched off in this version until per-phone security keys are in service. Your choice is saved and applies when it is switched on.',
  ownInternetOff: 'Internet for your own messages is off, so this phone cannot help others over the internet either.',
  ledgerUnavailable: 'The usage record cannot be read or saved right now. Paused to be safe.',
  batteryFloor: 'Battery below 40 % (also while charging).',
  powerSaver: 'Power Saver is on.',
  personalInternetTitle: 'Internet for my own messages',
  personalInternetDesc:
    'Your own messages, receipts and SOS over the internet. Separate from helping others: it does not depend on the Internet gateway switch.',
  personalInternetHold:
    'Not running in this version: internet messaging is switched off until per-phone security keys are in service. Nearby phones (Bluetooth, Nearby, local Wi-Fi) still carry your messages.',
  ownSectionTitle: 'Your own messages',
  helpSectionTitle: 'Helping others (your choice)',
};

const ar: B34pStrings = {
  lowBatteryTitle: 'البطارية منخفضة: الرسائل متوقفة مؤقتًا',
  lowBatteryBody:
    'البطارية أقل من 15 % ولا تُشحن. لتوفير الطاقة يظل نداء الاستغاثة الخاص بك يُرسل، وتظل تصل نداءات الاستغاثة وإلغاؤها والردود على نداء استغاثتك. تنتظر رسائلك الأخرى على هذا الهاتف وتُرسل عند تعافي البطارية. تبقى مساعدة الآخرين متوقفة تحت 40 %.',
  lowBatteryResume: 'أرسل رسائلي على أي حال',
  lowBatteryResumed: 'تُرسل رسائلك والبطارية منخفضة كما اخترت. ينتهي ذلك عندما تعود البطارية فوق 15 % أو عند الشحن.',
  lowBatteryStopResume: 'أوقف رسائلي مؤقتًا مرة أخرى',
  status: {
    active: 'نشط',
    disabled: 'معطّل',
    awaiting_consent: 'بانتظار موافقتك',
    no_internet: 'لا يوجد إنترنت',
    battery_paused: 'متوقف بسبب البطارية',
    data_limit: 'تم بلوغ حد البيانات',
    stop_all: 'إيقاف الكل',
    temporarily_unavailable: 'غير متاح مؤقتًا',
  },
  statusLabel: 'الحالة',
  holdExplain:
    'الترحيل عبر الإنترنت متوقف في هذا الإصدار حتى تُفعَّل مفاتيح الأمان الخاصة بكل هاتف. اختيارك محفوظ ويُطبَّق عند تشغيله.',
  ownInternetOff: 'الإنترنت لرسائلك الخاصة متوقف، لذلك لا يستطيع هذا الهاتف مساعدة الآخرين عبر الإنترنت أيضًا.',
  ledgerUnavailable: 'تعذّرت قراءة سجل الاستخدام أو حفظه الآن. أُوقف احتياطًا.',
  batteryFloor: 'البطارية أقل من 40 % (حتى أثناء الشحن).',
  powerSaver: 'وضع توفير الطاقة مفعّل.',
  personalInternetTitle: 'الإنترنت لرسائلي الخاصة',
  personalInternetDesc:
    'رسائلك وإشعارات الاستلام ونداء الاستغاثة الخاص بك عبر الإنترنت. منفصل عن مساعدة الآخرين: لا يعتمد على مفتاح بوابة الإنترنت.',
  personalInternetHold:
    'لا يعمل في هذا الإصدار: المراسلة عبر الإنترنت متوقفة حتى تُفعَّل مفاتيح الأمان الخاصة بكل هاتف. ما زالت الهواتف القريبة (البلوتوث وNearby وشبكة Wi-Fi المحلية) تحمل رسائلك.',
  ownSectionTitle: 'رسائلك الخاصة',
  helpSectionTitle: 'مساعدة الآخرين (باختيارك)',
};

const ur: B34pStrings = {
  lowBatteryTitle: 'بیٹری کم ہے: پیغامات رکے ہوئے ہیں',
  lowBatteryBody:
    'بیٹری 15 % سے کم ہے اور چارج نہیں ہو رہی۔ بجلی بچانے کے لیے آپ کا SOS پھر بھی جاتا ہے، اور SOS الرٹس، SOS کی منسوخی اور آپ کے SOS کے جواب پھر بھی آتے ہیں۔ آپ کے دوسرے پیغامات اسی فون پر انتظار کرتے ہیں اور بیٹری بحال ہونے پر بھیجے جاتے ہیں۔ 40 % سے کم پر دوسروں کی مدد بند رہتی ہے۔',
  lowBatteryResume: 'میرے پیغامات پھر بھی بھیجیں',
  lowBatteryResumed: 'آپ کی پسند کے مطابق کم بیٹری پر آپ کے پیغامات بھیجے جا رہے ہیں۔ یہ بیٹری 15 % سے اوپر آنے یا چارجنگ پر ختم ہو جاتا ہے۔',
  lowBatteryStopResume: 'میرے پیغامات دوبارہ روک دیں',
  status: {
    active: 'فعال',
    disabled: 'غیر فعال',
    awaiting_consent: 'آپ کی رضامندی کا انتظار',
    no_internet: 'انٹرنیٹ نہیں ہے',
    battery_paused: 'بیٹری کی وجہ سے رکا ہوا',
    data_limit: 'ڈیٹا کی حد پوری ہو گئی',
    stop_all: 'سب روک دیا گیا',
    temporarily_unavailable: 'عارضی طور پر دستیاب نہیں',
  },
  statusLabel: 'حالت',
  holdExplain:
    'اس ورژن میں انٹرنیٹ ریلے بند ہے جب تک ہر فون کی اپنی سیکیورٹی کیز فعال نہ ہو جائیں۔ آپ کا انتخاب محفوظ ہے اور اس کے آن ہونے پر لاگو ہوگا۔',
  ownInternetOff: 'آپ کے اپنے پیغامات کے لیے انٹرنیٹ بند ہے، اس لیے یہ فون انٹرنیٹ پر دوسروں کی مدد بھی نہیں کر سکتا۔',
  ledgerUnavailable: 'استعمال کا ریکارڈ ابھی پڑھا یا محفوظ نہیں ہو سکا۔ احتیاطاً روک دیا گیا۔',
  batteryFloor: 'بیٹری 40 % سے کم ہے (چارجنگ کے دوران بھی)۔',
  powerSaver: 'پاور سیور آن ہے۔',
  personalInternetTitle: 'میرے اپنے پیغامات کے لیے انٹرنیٹ',
  personalInternetDesc:
    'انٹرنیٹ پر آپ کے اپنے پیغامات، رسیدیں اور SOS۔ دوسروں کی مدد سے الگ: یہ انٹرنیٹ گیٹ وے کے سوئچ پر منحصر نہیں۔',
  personalInternetHold:
    'اس ورژن میں نہیں چل رہا: ہر فون کی اپنی سیکیورٹی کیز فعال ہونے تک انٹرنیٹ پیغام رسانی بند ہے۔ قریبی فون (بلوٹوتھ، Nearby، مقامی Wi-Fi) اب بھی آپ کے پیغامات پہنچاتے ہیں۔',
  ownSectionTitle: 'آپ کے اپنے پیغامات',
  helpSectionTitle: 'دوسروں کی مدد (آپ کا انتخاب)',
};

export function b34pStrings(language: SupportedLanguage | string | null | undefined): B34pStrings {
  if (language === 'ar') return ar;
  if (language === 'ur') return ur;
  return en;
}
