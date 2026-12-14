/**
 * §99 step 3 (common RoamMesh and Hajj communication): new user text. Small table, not the 26-locale tables: en
 * complete, ar/ur human-written, every other language falls back to English (same convention as qaPolish1201 /
 * advisorStrings / settingsTree140).
 */
import type { SupportedLanguage } from '@/types';

export interface Step3Strings {
  /** R5: DM header when the peer is reached only through the internet bridge (never "Connected" = nearby). */
  connectedOverInternet: string;
  /** B3.4 task A: a chat text over CHAT_TEXT_MAX_CHARS ({n} = its length, {max} = the limit); not sent, draft kept. */
  chatTooLong: string;
  /** R5: friend presence when the last hearing was not over a radio ("last seen nearby" only after a radio hearing). */
  friendLastSeen: string;
  /** B3.1 (U061/U068): consent sheet shown before community relay / Smart Courier can be switched on. */
  relayConsentTitle: string;
  relayConsentBody: string;
  relayConsentPoints: string[];
  relayConsentAgree: string;
  relayConsentNotNow: string;
  /** B3.1: one-time question for installs an older version had switched on silently. */
  relayKeepTitle: string;
  relayKeepBody: string;
  relayKeepYes: string;
  relayKeepNo: string;
  /** B3.1: the one-time range notice no longer says relaying is on by default. */
  rangeNoticeTitle: string;
  rangeNoticeIntro: string;
  /** A8 (U006): continuity mode toggle (Settings > Battery). */
  continuityTitle: string;
  continuityDesc: string;
  /** A10 (U054): powered relay station toggle (Settings > Connections). */
  stationTitle: string;
  stationDesc: string;
  stationNeedsRelay: string;
  stationConfirm: string;
  stationConfirmYes: string;
  /** A5 (U020): extra live-location durations (15 min / 1 h / 8 h stay in the chat table). */
  live30m: string;
  live4h: string;
  /** A4 (U013): live-location card whose updates stopped arriving ({ago} = connStatus*Ago). */
  liveLastUpdate: string;
  /** A19 (U027): receiver deferred a video/document, not enough free storage. */
  bulkNoStorage: string;
  /** A20 (U035): read a received message aloud from the long-press menu. */
  listen: string;
  listenUnavailable: string;
  listenQuiet: string;
  /** A23 (U041): kept verified state on the safety-number card (friends only). */
  markVerified: string;
  verifiedBadge: string;
  clearVerified: string;
  verifyConfirm: string;
  /** A2 (U019): replaces the SOS 'include close family' switch, which did not route anything. */
  sosCloseFamilyNote: string;
  /** A17 (U043): best-effort note under the Disappearing messages picker. */
  disappearingDisclaimer: string;
  /** A24 (U069): on-screen Google Play QR on the invite card (ported RoamMesh ShareQrPanel). */
  qrShowBtn: string;
  qrHideBtn: string;
  qrInstallHint: string;
  cancel: string;
  /** Round 2 P0 consent: Nearby is held back while Bluetooth or Wi-Fi is off (the app never turns them on itself). */
  nearbyWaitingRadios: string;
  /** Round 2 (honesty): person profile 'last seen' when that hearing was not over a radio (no "nearby"). */
  presenceMinAny: string;
  presenceHoursAny: string;
}

const en: Step3Strings = {
  connectedOverInternet: 'Connected over the internet',
  chatTooLong: 'Too long to send: {n} of {max} characters. Shorten it so it can also reach members over the internet.',
  friendLastSeen: 'last seen {ago}',
  relayConsentTitle: 'Help carry messages for others?',
  relayConsentBody: "If you agree, this phone also passes on other people's end-to-end encrypted messages: to nearby phones, and over the internet bridge when it is on. This stretches everyone's range in crowds.",
  relayConsentPoints: [
    'This phone cannot read the messages it carries.',
    'Your own messages and SOS always come first. Carrying for others stops when the battery is below 40 %, also while charging.',
    'Carrying uses a little battery, storage and data. Turn it off any time in Settings, under “Range & relay”; carried messages are deleted at once.',
  ],
  relayConsentAgree: 'I agree, help carry',
  relayConsentNotNow: 'Not now',
  relayKeepTitle: 'Keep helping carry messages?',
  relayKeepBody: "An earlier version had this on without asking. It is now off until you agree: this phone would pass on other people's encrypted messages, which it cannot read.",
  relayKeepYes: 'Keep helping',
  relayKeepNo: 'Keep it off',
  rangeNoticeTitle: 'Range and relay',
  rangeNoticeIntro: "The internet bridge is on for your own groups. Carrying other people's encrypted messages is off until you agree; turn it on below if you want to help.",
  continuityTitle: 'Continuity mode',
  continuityDesc: 'Pauses streaming big files (videos and documents) to nearby phones. Text, voice notes, photos, location and SOS are never paused. A paused file can be fetched again later.',
  stationTitle: 'Powered relay station',
  stationDesc: 'While this phone is charging, it uses the strongest radio setting to reach more phones. Works only with community relay and Smart Courier on. It does not turn relaying on or change its permissions.',
  stationNeedsRelay: 'Turn on community relay and Smart Courier first.',
  stationConfirm: 'Use the strongest radio setting while plugged in? This uses more power, but only while charging.',
  stationConfirmYes: 'Turn on',
  live30m: "30 minutes",
  live4h: "4 hours",
  liveLastUpdate: "Last update {ago}",
  bulkNoStorage: "Not enough storage. Free some space, then tap to try again.",
  listen: "Listen",
  listenUnavailable: "Read-aloud is not available on this phone. Check the text-to-speech voices in the phone settings.",
  listenQuiet: "Quiet mode is on. Turn it off to listen.",
  markVerified: "Mark as verified",
  verifiedBadge: "Verified",
  clearVerified: "Clear verified",
  verifyConfirm: "Mark {name} as verified only after you have compared this number with the number on {name}'s phone, in person.",
  sosCloseFamilyNote: "Close family ({count}) are not messaged separately. Your SOS goes to the group above; close family are shown first on the family screen.",
  disappearingDisclaimer: "People in this chat can still keep copies, for example with a screenshot. Phones that are off or out of range delete messages only when they reconnect, so deletion everywhere is not guaranteed.",
  qrShowBtn: "Show install QR code",
  qrHideBtn: "Hide QR code",
  qrInstallHint: "A friend without the app scans this with the phone camera to install it from Google Play.",
  cancel: 'Cancel',
  nearbyWaitingRadios: ' · paused until you turn on Bluetooth and Wi-Fi',
  presenceMinAny: 'Last seen {n} min ago',
  presenceHoursAny: 'Last seen {n} h ago',
};

const ar: Step3Strings = {
  connectedOverInternet: 'متصل عبر الإنترنت',
  chatTooLong: 'الرسالة أطول من أن تُرسل: {n} من {max} حرف. اختصرها لتصل أيضًا إلى الأعضاء عبر الإنترنت.',
  friendLastSeen: 'آخر ظهور {ago}',
  relayConsentTitle: 'هل تساعد في نقل رسائل الآخرين؟',
  relayConsentBody: 'إذا وافقت، ينقل هذا الهاتف أيضًا رسائل الآخرين المشفّرة من طرف إلى طرف: إلى الهواتف القريبة، وعبر جسر الإنترنت عندما يكون مفعّلًا. هذا يوسّع مدى الجميع في الزحام.',
  relayConsentPoints: [
    'لا يستطيع هذا الهاتف قراءة الرسائل التي ينقلها.',
    'رسائلك ونداء الاستغاثة SOS لهما الأولوية دائمًا. يتوقف النقل للآخرين عندما تقل البطارية عن 40٪، حتى أثناء الشحن.',
    'يستهلك النقل قليلًا من البطارية والتخزين والبيانات. أوقفه في أي وقت من الإعدادات ضمن «المدى والترحيل»، وتُحذف الرسائل المنقولة فورًا.',
  ],
  relayConsentAgree: 'أوافق، ساعد في النقل',
  relayConsentNotNow: 'ليس الآن',
  relayKeepTitle: 'هل تواصل المساعدة في نقل الرسائل؟',
  relayKeepBody: 'كان إصدار سابق قد فعّل هذا دون أن يسألك. وهو الآن متوقف حتى توافق: سينقل هذا الهاتف رسائل الآخرين المشفّرة، ولا يستطيع قراءتها.',
  relayKeepYes: 'واصل المساعدة',
  relayKeepNo: 'أبقِه متوقفًا',
  rangeNoticeTitle: 'المدى والترحيل',
  rangeNoticeIntro: 'جسر الإنترنت مفعّل لمجموعاتك. أما نقل رسائل الآخرين المشفّرة فمتوقف حتى توافق؛ فعّله أدناه إن أردت المساعدة.',
  continuityTitle: 'وضع استمرارية الاتصال',
  continuityDesc: 'يوقف بثّ الملفات الكبيرة (الفيديو والمستندات) إلى الهواتف القريبة. لا تتوقف الرسائل النصية والصوتية والصور والموقع ونداء SOS أبدًا. يمكن طلب الملف المتوقف لاحقًا.',
  stationTitle: 'محطة ترحيل أثناء الشحن',
  stationDesc: 'أثناء شحن هذا الهاتف، يستخدم أقوى إعداد للراديو للوصول إلى هواتف أكثر. يعمل فقط عند تفعيل الترحيل المجتمعي والترحيل الذكي. لا يشغّل الترحيل ولا يغيّر أذوناته.',
  stationNeedsRelay: 'فعّل الترحيل المجتمعي والترحيل الذكي أولًا.',
  stationConfirm: 'استخدام أقوى إعداد للراديو أثناء الشحن؟ يستهلك طاقة أكثر، لكن أثناء الشحن فقط.',
  stationConfirmYes: 'تشغيل',
  live30m: "30 دقيقة",
  live4h: "4 ساعات",
  liveLastUpdate: "آخر تحديث {ago}",
  bulkNoStorage: "لا توجد مساحة تخزين كافية. وفّر بعض المساحة ثم اضغط للمحاولة مرة أخرى.",
  listen: "استمع",
  listenUnavailable: "القراءة بصوت عالٍ غير متاحة على هذا الهاتف. تحقّق من أصوات تحويل النص إلى كلام في إعدادات الهاتف.",
  listenQuiet: "الوضع الصامت مفعّل. أوقفه للاستماع.",
  markVerified: "وضع علامة «تم التحقق»",
  verifiedBadge: "تم التحقق",
  clearVerified: "إزالة علامة التحقق",
  verifyConfirm: "ضع علامة التحقق على {name} فقط بعد أن تقارن هذا الرقم بالرقم الظاهر على هاتف {name} وجهًا لوجه.",
  sosCloseFamilyNote: "لا تُرسل رسالة منفصلة إلى أفراد العائلة المقرّبين ({count}). يذهب نداء SOS إلى المجموعة أعلاه، ويظهر أفراد العائلة المقرّبون أولًا في شاشة العائلة.",
  disappearingDisclaimer: "لا يزال بإمكان المشاركين في هذه المحادثة الاحتفاظ بنسخ، مثلًا بلقطة شاشة. الهواتف المغلقة أو البعيدة لا تحذف الرسائل إلا عند عودة الاتصال، لذلك لا يُضمن الحذف من كل الأجهزة.",
  qrShowBtn: "اعرض رمز QR للتثبيت",
  qrHideBtn: "إخفاء رمز QR",
  qrInstallHint: "يمسح صديقك الذي لا يملك التطبيق هذا الرمز بكاميرا الهاتف لتثبيته من Google Play.",
  cancel: 'إلغاء',
  nearbyWaitingRadios: ' · متوقف حتى تشغّل البلوتوث والواي فاي',
  presenceMinAny: 'آخر ظهور منذ {n} د',
  presenceHoursAny: 'آخر ظهور منذ {n} س',
};

const ur: Step3Strings = {
  connectedOverInternet: 'انٹرنیٹ کے ذریعے منسلک',
  chatTooLong: 'بھیجنے کے لیے بہت لمبا: {max} میں سے {n} حروف۔ اسے مختصر کریں تاکہ یہ انٹرنیٹ کے ذریعے بھی ارکان تک پہنچ سکے۔',
  friendLastSeen: 'آخری بار دیکھا گیا {ago}',
  relayConsentTitle: 'دوسروں کے پیغامات پہنچانے میں مدد کریں؟',
  relayConsentBody: 'اگر آپ متفق ہوں تو یہ فون دوسروں کے اینڈ ٹو اینڈ انکرپٹڈ پیغامات بھی آگے پہنچائے گا: قریبی فونز تک، اور انٹرنیٹ برج آن ہو تو اس کے ذریعے بھی۔ اس سے ہجوم میں سب کی رینج بڑھتی ہے۔',
  relayConsentPoints: [
    'یہ فون اپنے پہنچائے ہوئے پیغامات نہیں پڑھ سکتا۔',
    'آپ کے اپنے پیغامات اور SOS ہمیشہ پہلے جاتے ہیں۔ بیٹری 40٪ سے کم ہو تو دوسروں کے پیغامات پہنچانا رک جاتا ہے، چارجنگ کے دوران بھی۔',
    'اس میں تھوڑی بیٹری، اسٹوریج اور ڈیٹا لگتا ہے۔ اسے کسی بھی وقت سیٹنگز میں «رینج اور ریلے» کے تحت بند کریں؛ پہنچائے جانے والے پیغامات فوراً حذف ہو جاتے ہیں۔',
  ],
  relayConsentAgree: 'میں متفق ہوں، مدد کریں',
  relayConsentNotNow: 'ابھی نہیں',
  relayKeepTitle: 'پیغامات پہنچانے میں مدد جاری رکھیں؟',
  relayKeepBody: 'پچھلے ورژن نے یہ آپ سے پوچھے بغیر آن کر رکھا تھا۔ اب یہ آپ کی رضامندی تک بند ہے: یہ فون دوسروں کے انکرپٹڈ پیغامات آگے پہنچائے گا، جنہیں یہ پڑھ نہیں سکتا۔',
  relayKeepYes: 'مدد جاری رکھیں',
  relayKeepNo: 'بند رہنے دیں',
  rangeNoticeTitle: 'رینج اور ریلے',
  rangeNoticeIntro: 'انٹرنیٹ برج آپ کے اپنے گروپس کے لیے آن ہے۔ دوسروں کے انکرپٹڈ پیغامات پہنچانا آپ کی رضامندی تک بند ہے؛ مدد کرنا چاہیں تو نیچے آن کریں۔',
  continuityTitle: 'مسلسل رابطہ موڈ',
  continuityDesc: 'قریبی فونز کو بڑی فائلیں (ویڈیو اور دستاویزات) بھیجنا روک دیتا ہے۔ ٹیکسٹ، وائس نوٹ، تصاویر، لوکیشن اور SOS کبھی نہیں رکتے۔ رکی ہوئی فائل بعد میں دوبارہ منگوائی جا سکتی ہے۔',
  stationTitle: 'چارجنگ ریلے اسٹیشن',
  stationDesc: 'جب یہ فون چارج ہو رہا ہو تو زیادہ فونز تک پہنچنے کے لیے سب سے طاقتور ریڈیو سیٹنگ استعمال کرتا ہے۔ صرف کمیونٹی ریلے اور اسمارٹ کورئیر آن ہونے پر کام کرتا ہے۔ یہ ریلے آن نہیں کرتا اور نہ اس کی اجازتیں بدلتا ہے۔',
  stationNeedsRelay: 'پہلے کمیونٹی ریلے اور اسمارٹ کورئیر آن کریں۔',
  stationConfirm: 'چارجنگ کے دوران سب سے طاقتور ریڈیو سیٹنگ استعمال کریں؟ اس میں زیادہ بجلی لگتی ہے، مگر صرف چارجنگ کے دوران۔',
  stationConfirmYes: 'آن کریں',
  live30m: "30 منٹ",
  live4h: "4 گھنٹے",
  liveLastUpdate: "آخری اپڈیٹ {ago}",
  bulkNoStorage: "اسٹوریج کافی نہیں۔ کچھ جگہ خالی کریں، پھر دوبارہ کوشش کے لیے ٹیپ کریں۔",
  listen: "سنیں",
  listenUnavailable: "اس فون پر پڑھ کر سنانا دستیاب نہیں۔ فون کی سیٹنگز میں ٹیکسٹ ٹو اسپیچ آوازیں چیک کریں۔",
  listenQuiet: "خاموش موڈ آن ہے۔ سننے کے لیے اسے بند کریں۔",
  markVerified: "تصدیق شدہ نشان لگائیں",
  verifiedBadge: "تصدیق شدہ",
  clearVerified: "تصدیق کا نشان ہٹائیں",
  verifyConfirm: "{name} کو صرف تب تصدیق شدہ نشان دیں جب آپ نے یہ نمبر {name} کے فون پر موجود نمبر سے آمنے سامنے ملا لیا ہو۔",
  sosCloseFamilyNote: "قریبی خاندان ({count}) کو الگ سے پیغام نہیں جاتا۔ آپ کا SOS اوپر والے گروپ کو جاتا ہے؛ قریبی خاندان فیملی اسکرین پر سب سے پہلے دکھائی دیتا ہے۔",
  disappearingDisclaimer: "اس چیٹ کے لوگ پھر بھی کاپیاں رکھ سکتے ہیں، مثلاً اسکرین شاٹ سے۔ بند یا رینج سے باہر فون پیغامات صرف دوبارہ جڑنے پر حذف کرتے ہیں، اس لیے ہر جگہ سے حذف ہونے کی ضمانت نہیں۔",
  qrShowBtn: "انسٹال کا QR کوڈ دکھائیں",
  qrHideBtn: "QR کوڈ چھپائیں",
  qrInstallHint: "جس دوست کے پاس ایپ نہیں وہ فون کے کیمرے سے اسے اسکین کر کے Google Play سے انسٹال کرے۔",
  cancel: 'منسوخ',
  nearbyWaitingRadios: ' · بلوٹوتھ اور وائی فائی آن کرنے تک رکا ہوا',
  presenceMinAny: 'آخری بار {n} منٹ پہلے دیکھا گیا',
  presenceHoursAny: 'آخری بار {n} گھنٹے پہلے دیکھا گیا',
};

export function step3Strings(language: SupportedLanguage | string | null | undefined): Step3Strings {
  if (language === 'ar') return ar;
  if (language === 'ur') return ur;
  return en;
}
