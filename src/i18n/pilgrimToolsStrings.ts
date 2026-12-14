/**
 * ISL isolated stage (2026-12-08): strings for the release-content gate, recitation slot, worship counters, Qibla
 * states, prayer settings, Hijri date, checklist and school selector.
 *
 * Small table, not the 26-locale tables (same convention as bridgeChipStatus / qaPolish1201 / settingsTree140): en is
 * complete; ar and ur are drafted by the developer agent and are NOT reviewed by a native speaker; every other
 * language falls back to English. All of this is tracked in LOCALIZATION_BACKLOG_PILGRIM_TOOLS.md, and a test keeps
 * the backlog in step with this table. No religious quotation is in this table.
 */
import type { SupportedLanguage } from '@/types';

const en = {
  // ISL-OD-1 review labels
  reviewAwaitingBanner: 'AWAITING RELIGIOUS REVIEW — for orientation only. Follow your scholar or group guide.',
  fiqhHiddenInRelease:
    'Rulings of the schools are awaiting review by a qualified scholar and are not shown in this version. Ask your scholar or group guide about your own case.',
  duaMeaningFallbackNote: 'Meaning shown in English: the translation into your language is awaiting review.',
  contentHiddenUntilReviewed: 'This content is awaiting religious review. It is hidden until a qualified scholar has reviewed it. Please ask your scholar or group guide.',
  // ISL-OD-2 recitation slot
  recitationEmptyTitle: 'No recitation installed',
  recitationEmptyBody:
    'This version includes no recitation audio. A recitation pack will be offered here only after a licence for the recording is confirmed. Please read the Arabic text.',
  recitationPackSlot: 'Recitation pack (not available yet)',
  recitationPackSlotA11y: 'Recitation pack, not available yet',
  recitationFooterNone: 'Du’as are shown as text. No recitation audio is included in this version.',
  // ISL-OD-6 Raml / green lights
  // Counters
  counterLimitManual:
    'This counter only records the taps you make. It does not know where you are and cannot check your Tawaf or Sa’i.',
  counterLimitSensor:
    'The sensor estimate is advisory only. Compass and step detection are unreliable in crowds, in a wheelchair, on upper floors and with the phone in a pocket.',
  counterA11yTawaf: 'Tawaf, circuit {done} of 7 recorded',
  counterA11ySai: 'Sa’i, length {done} of 7 recorded',
  counterRemaining: '{left} left',
  counterLastTap: 'Last tap at {time}',
  counterResumeTitle: 'Saved count found',
  counterResumeBody: 'The app was closed during {ritual}. Saved count: {count} of 7. Is this still correct?',
  counterResumeKeep: 'Yes, continue',
  counterResumeReset: 'Start again from 0',
  counterDuplicateIgnored: 'Already counted. Wait a moment before the next tap.',
  sensorEstimateLine: 'Sensor estimate: about {laps} (advisory)',
  sensorEstimateUse: 'Use estimate',
  sensorEstimateUseA11y: 'Add one round from the sensor estimate. You confirm it.',
  // Qibla
  qiblaStateUncalibrated: 'Compass not calibrated. Move the phone in a figure-of-eight.',
  qiblaStateCalibrating: 'Calibrating… keep moving the phone in a figure-of-eight.',
  qiblaStateLowAccuracy: 'Low compass accuracy.',
  qiblaStateAccuracyUnknown: 'Compass accuracy unknown: this phone does not report it. Treat the direction as approximate and check it against a known direction.',
  qiblaStateInterference: 'Magnetic interference nearby (metal, magnets, vehicles or other phones). Move away and try again.',
  qiblaStateOk: 'Compass ready.',
  qiblaStateUnavailable: 'No compass on this phone. Use the bearing in degrees with a known direction.',
  qiblaUncertainty: 'Uncertainty about ±{deg}°',
  qiblaUncertaintyUnknown: 'Uncertainty unknown',
  qiblaCalibrateBtn: 'Calibrate compass',
  qiblaLimitMagnetic:
    'Direction is calculated from your location; the compass shows magnetic north and can be wrong near metal, magnets, vehicles or other phones. Hold the phone flat.',
  qiblaLimitTrueNorth:
    'Direction is calculated from your location; this phone reports a true-north heading, which can still be wrong near metal, magnets, vehicles or other phones. Hold the phone flat.',
  qiblaFaceKaaba: 'You are at Masjid al-Haram: face the Kaaba.',
  qiblaNoLocation: 'No location yet. The direction below is from Masjid an-Nabawi, not from where you are.',
  // Prayer settings
  prayerMethodUmmAlQura: 'Umm al-Qura (Makkah)',
  prayerAsrStandard: 'Asr: Shafi’i, Maliki, Hanbali',
  prayerAsrHanafi: 'Asr: Hanafi',
  prayerRamadanIsha: 'Ramadan: Isha 120 minutes after Maghrib (Umm al-Qura)',
  prayerCalculatedNote: 'Calculated times — follow the adhan of the Haram or your local mosque.',
  prayerRamadanAuto: 'Auto (Hijri calendar)',
  prayerRamadanOn: 'Always on',
  prayerRamadanOff: 'Off',
  // Hijri
  hijriUmmAlQuraLabel: 'Hijri (Umm al-Qura): {date}',
  hijriApproxLabel: 'Hijri (approximate): {date}',
  hijriAdjust: 'Adjust Hijri date: {offset} day',
  hijriAdjustMinus: 'Hijri date minus 1 day',
  hijriAdjustPlus: 'Hijri date plus 1 day',
  hijriLimitation:
    'Calculated date. Official dates, including the Hajj days, are announced by the Saudi authorities after moon sighting and can differ by a day.',
  // Checklist
  checklistTitle: 'My worship checklist',
  checklistSubtitle: 'Your own private list. Stored only on this phone.',
  checklistAddPlaceholder: 'Add an item',
  checklistAddBtn: 'Add',
  checklistRemove: 'Remove {item}',
  checklistDoneA11y: '{item}, done',
  checklistNotDoneA11y: '{item}, not done',
  checklistEmpty: 'No items yet. Add your own reminders, for example intentions, du’as to read or people to pray for.',
  checklistProgress: '{done} of {total} done',
  checklistClearDone: 'Remove completed items',
  checklistRemovedOne: 'Removed: {item}',
  checklistRemovedMany: 'Removed {count} completed items',
  checklistUndo: 'Undo',
  checklistUndoA11y: 'Undo the removal and put the items back',
  checklistUndoFull: 'Undo is not available: putting these items back would go over the limit of {max} items. Items to remove first: {count}.',
  // School selector (Ja'fari)
  schoolSelectorTitle: 'School of fiqh',
  schoolSunniFour: 'Sunni (Hanafi, Shafi’i, Maliki, Hanbali)',
  schoolJafari: 'Ja’fari (Shia)',
  schoolJafariPending:
    'Ja’fari guidance will be added only from properly sourced material after review by a qualified Ja’fari scholar. Not available yet.',
};

export type PilgrimToolsStrings = typeof en;
export type PilgrimToolsKey = keyof PilgrimToolsStrings;

const ar: Partial<PilgrimToolsStrings> = {
  reviewAwaitingBanner: 'بانتظار المراجعة الشرعية — للاسترشاد فقط. اتبع عالمك أو مرشد مجموعتك.',
  fiqhHiddenInRelease:
    'أحكام المذاهب بانتظار مراجعة عالم مؤهل، ولا تُعرض في هذا الإصدار. اسأل عالمك أو مرشد مجموعتك عن حالتك.',
  duaMeaningFallbackNote: 'المعنى معروض بالإنجليزية: الترجمة إلى لغتك بانتظار المراجعة.',
  contentHiddenUntilReviewed: 'هذا المحتوى بانتظار المراجعة الشرعية، وهو مخفي حتى يراجعه عالم مؤهل. يُرجى سؤال عالمك أو مرشد مجموعتك.',
  recitationEmptyTitle: 'لا توجد تلاوة مثبتة',
  recitationEmptyBody:
    'لا يتضمن هذا الإصدار أي تلاوة صوتية. ستُتاح حزمة تلاوة هنا فقط بعد التأكد من ترخيص التسجيل. يُرجى قراءة النص العربي.',
  recitationPackSlot: 'حزمة التلاوة (غير متاحة بعد)',
  recitationPackSlotA11y: 'حزمة التلاوة، غير متاحة بعد',
  recitationFooterNone: 'تُعرض الأدعية نصاً. لا يتضمن هذا الإصدار أي تلاوة صوتية.',
  counterLimitManual: 'هذا العدّاد يسجّل نقراتك فقط. لا يعرف مكانك ولا يستطيع التحقق من طوافك أو سعيك.',
  counterLimitSensor:
    'تقدير المستشعر للاسترشاد فقط. البوصلة وعدّ الخطوات غير موثوقين في الزحام، وعلى الكرسي المتحرك، وفي الأدوار العليا، ومع وجود الهاتف في الجيب.',
  counterA11yTawaf: 'الطواف، تم تسجيل الشوط {done} من 7',
  counterA11ySai: 'السعي، تم تسجيل الشوط {done} من 7',
  counterRemaining: 'متبقٍ {left}',
  counterLastTap: 'آخر نقرة الساعة {time}',
  counterResumeTitle: 'تم العثور على عدد محفوظ',
  counterResumeBody: 'أُغلق التطبيق أثناء {ritual}. العدد المحفوظ: {count} من 7. هل ما زال صحيحاً؟',
  counterResumeKeep: 'نعم، تابع',
  counterResumeReset: 'ابدأ من جديد من 0',
  counterDuplicateIgnored: 'تم العدّ بالفعل. انتظر لحظة قبل النقرة التالية.',
  sensorEstimateLine: 'تقدير المستشعر: نحو {laps} (للاسترشاد)',
  sensorEstimateUse: 'استخدم التقدير',
  sensorEstimateUseA11y: 'أضف شوطاً واحداً من تقدير المستشعر. أنت من يؤكد.',
  qiblaStateUncalibrated: 'البوصلة غير معايرة. حرّك الهاتف على شكل الرقم 8.',
  qiblaStateCalibrating: 'جارٍ المعايرة… استمر في تحريك الهاتف على شكل الرقم 8.',
  qiblaStateLowAccuracy: 'دقة البوصلة منخفضة.',
  qiblaStateAccuracyUnknown: 'دقة البوصلة غير معروفة: هذا الهاتف لا يبلّغ عنها. اعتبر الاتجاه تقريبياً وتحقق منه باتجاه معروف.',
  qiblaStateInterference: 'تداخل مغناطيسي قريب (معادن أو مغناطيس أو مركبات أو هواتف أخرى). ابتعد وحاول مرة أخرى.',
  qiblaStateOk: 'البوصلة جاهزة.',
  qiblaStateUnavailable: 'لا توجد بوصلة في هذا الهاتف. استخدم الاتجاه بالدرجات مع اتجاه معروف.',
  qiblaUncertainty: 'هامش الخطأ نحو ±{deg}°',
  qiblaUncertaintyUnknown: 'هامش الخطأ غير معروف',
  qiblaCalibrateBtn: 'معايرة البوصلة',
  qiblaLimitMagnetic:
    'يُحسب الاتجاه من موقعك؛ والبوصلة تشير إلى الشمال المغناطيسي وقد تخطئ قرب المعادن أو المغناطيس أو المركبات أو الهواتف الأخرى. أمسك الهاتف مستوياً.',
  qiblaLimitTrueNorth:
    'يُحسب الاتجاه من موقعك؛ ويُبلغ هذا الهاتف عن اتجاه بالنسبة إلى الشمال الحقيقي، وقد يخطئ مع ذلك قرب المعادن أو المغناطيس أو المركبات أو الهواتف الأخرى. أمسك الهاتف مستوياً.',
  qiblaFaceKaaba: 'أنت في المسجد الحرام: استقبل الكعبة.',
  qiblaNoLocation: 'لا يوجد موقع بعد. الاتجاه أدناه محسوب من المسجد النبوي، وليس من مكانك.',
  prayerMethodUmmAlQura: 'أم القرى (مكة)',
  prayerAsrStandard: 'العصر: الشافعي والمالكي والحنبلي',
  prayerAsrHanafi: 'العصر: الحنفي',
  prayerRamadanIsha: 'رمضان: العشاء بعد المغرب بـ120 دقيقة (أم القرى)',
  prayerCalculatedNote: 'أوقات محسوبة — اتبع أذان الحرم أو مسجدك المحلي.',
  prayerRamadanAuto: 'تلقائي (التقويم الهجري)',
  prayerRamadanOn: 'مفعّل دائماً',
  prayerRamadanOff: 'إيقاف',
  hijriUmmAlQuraLabel: 'التاريخ الهجري (أم القرى): {date}',
  hijriApproxLabel: 'التاريخ الهجري (تقريبي): {date}',
  hijriAdjust: 'تعديل التاريخ الهجري: {offset} يوم',
  hijriAdjustMinus: 'التاريخ الهجري ناقص يوم',
  hijriAdjustPlus: 'التاريخ الهجري زائد يوم',
  hijriLimitation:
    'تاريخ محسوب. التواريخ الرسمية، ومنها أيام الحج، تعلنها الجهات السعودية بعد رؤية الهلال وقد تختلف بيوم.',
  checklistTitle: 'قائمة عباداتي',
  checklistSubtitle: 'قائمتك الخاصة. محفوظة على هذا الهاتف فقط.',
  checklistAddPlaceholder: 'أضف عنصراً',
  checklistAddBtn: 'إضافة',
  checklistRemove: 'إزالة {item}',
  checklistDoneA11y: '{item}، تم',
  checklistNotDoneA11y: '{item}، لم يتم',
  checklistEmpty: 'لا توجد عناصر بعد. أضف تذكيراتك الخاصة، مثل النيات أو الأدعية التي تقرؤها أو من تدعو لهم.',
  checklistProgress: 'تم {done} من {total}',
  checklistClearDone: 'إزالة العناصر المكتملة',
  checklistRemovedOne: 'تمت الإزالة: {item}',
  checklistRemovedMany: 'تمت إزالة {count} من العناصر المكتملة',
  checklistUndo: 'تراجع',
  checklistUndoA11y: 'تراجع عن الإزالة وأعد العناصر',
  checklistUndoFull: 'التراجع غير متاح: إعادة هذه العناصر ستتجاوز الحد الأقصى ({max}) من العناصر. عدد العناصر التي يجب حذفها أولاً: {count}.',
  schoolSelectorTitle: 'المذهب الفقهي',
  schoolSunniFour: 'أهل السنة (الحنفي، الشافعي، المالكي، الحنبلي)',
  schoolJafari: 'الجعفري (الشيعة)',
  schoolJafariPending:
    'سيُضاف إرشاد المذهب الجعفري فقط من مصادر موثقة بعد مراجعة عالم جعفري مؤهل. غير متاح بعد.',
};

const ur: Partial<PilgrimToolsStrings> = {
  reviewAwaitingBanner: 'دینی جائزے کا منتظر — صرف رہنمائی کے لیے۔ اپنے عالم یا گروپ گائیڈ کی پیروی کریں۔',
  fiqhHiddenInRelease:
    'مسالک کے احکام کسی مستند عالم کے جائزے کے منتظر ہیں اور اس ورژن میں نہیں دکھائے جاتے۔ اپنی صورتِ حال کے بارے میں اپنے عالم یا گروپ گائیڈ سے پوچھیں۔',
  duaMeaningFallbackNote: 'مطلب انگریزی میں دکھایا گیا ہے: آپ کی زبان میں ترجمہ جائزے کا منتظر ہے۔',
  contentHiddenUntilReviewed: 'یہ مواد دینی جائزے کا منتظر ہے۔ کسی مستند عالم کے جائزے تک یہ چھپا رہے گا۔ براہِ کرم اپنے عالم یا گروپ گائیڈ سے پوچھیں۔',
  recitationEmptyTitle: 'کوئی تلاوت انسٹال نہیں',
  recitationEmptyBody:
    'اس ورژن میں کوئی تلاوت آڈیو شامل نہیں۔ ریکارڈنگ کا لائسنس تصدیق ہونے کے بعد ہی یہاں تلاوت پیک پیش کیا جائے گا۔ براہِ کرم عربی متن پڑھیں۔',
  recitationPackSlot: 'تلاوت پیک (ابھی دستیاب نہیں)',
  recitationPackSlotA11y: 'تلاوت پیک، ابھی دستیاب نہیں',
  recitationFooterNone: 'دعائیں تحریری صورت میں ہیں۔ اس ورژن میں کوئی تلاوت آڈیو شامل نہیں۔',
  counterLimitManual: 'یہ کاؤنٹر صرف آپ کے ٹیپ ریکارڈ کرتا ہے۔ یہ نہیں جانتا کہ آپ کہاں ہیں اور آپ کے طواف یا سعی کی جانچ نہیں کر سکتا۔',
  counterLimitSensor:
    'سینسر کا اندازہ صرف مشورہ ہے۔ ہجوم، وہیل چیئر، اوپر کی منزلوں اور جیب میں فون ہونے کی صورت میں کمپاس اور قدموں کی گنتی قابلِ بھروسا نہیں۔',
  counterA11yTawaf: 'طواف، 7 میں سے چکر {done} ریکارڈ ہوا',
  counterA11ySai: 'سعی، 7 میں سے چکر {done} ریکارڈ ہوا',
  counterRemaining: '{left} باقی',
  counterLastTap: 'آخری ٹیپ {time} پر',
  counterResumeTitle: 'محفوظ گنتی ملی',
  counterResumeBody: '{ritual} کے دوران ایپ بند ہو گئی تھی۔ محفوظ گنتی: 7 میں سے {count}۔ کیا یہ اب بھی درست ہے؟',
  counterResumeKeep: 'ہاں، جاری رکھیں',
  counterResumeReset: '0 سے دوبارہ شروع کریں',
  counterDuplicateIgnored: 'پہلے ہی گنا جا چکا ہے۔ اگلے ٹیپ سے پہلے ذرا انتظار کریں۔',
  sensorEstimateLine: 'سینسر کا اندازہ: تقریباً {laps} (صرف مشورہ)',
  sensorEstimateUse: 'اندازہ استعمال کریں',
  sensorEstimateUseA11y: 'سینسر کے اندازے سے ایک چکر شامل کریں۔ تصدیق آپ کریں گے۔',
  qiblaStateUncalibrated: 'کمپاس کیلیبریٹ نہیں۔ فون کو 8 کی شکل میں گھمائیں۔',
  qiblaStateCalibrating: 'کیلیبریشن جاری ہے… فون کو 8 کی شکل میں گھماتے رہیں۔',
  qiblaStateLowAccuracy: 'کمپاس کی درستی کم ہے۔',
  qiblaStateAccuracyUnknown: 'کمپاس کی درستگی معلوم نہیں: یہ فون اسے نہیں بتاتا۔ سمت کو تقریبی سمجھیں اور کسی معلوم سمت سے اس کی جانچ کریں۔',
  qiblaStateInterference: 'قریب مقناطیسی مداخلت ہے (دھات، مقناطیس، گاڑیاں یا دوسرے فون)۔ ہٹ کر دوبارہ کوشش کریں۔',
  qiblaStateOk: 'کمپاس تیار ہے۔',
  qiblaStateUnavailable: 'اس فون میں کمپاس نہیں۔ ڈگری والی سمت کسی معلوم سمت کے ساتھ استعمال کریں۔',
  qiblaUncertainty: 'غلطی کا امکان تقریباً ±{deg}°',
  qiblaUncertaintyUnknown: 'غلطی کا امکان معلوم نہیں',
  qiblaCalibrateBtn: 'کمپاس کیلیبریٹ کریں',
  qiblaLimitMagnetic:
    'سمت آپ کے مقام سے حساب کی جاتی ہے؛ کمپاس مقناطیسی شمال دکھاتا ہے اور دھات، مقناطیس، گاڑیوں یا دوسرے فونز کے قریب غلط ہو سکتا ہے۔ فون کو سیدھا رکھیں۔',
  qiblaLimitTrueNorth:
    'سمت آپ کے مقام سے حساب کی جاتی ہے؛ یہ فون حقیقی شمال کے لحاظ سے سمت بتاتا ہے، پھر بھی دھات، مقناطیس، گاڑیوں یا دوسرے فونز کے قریب غلط ہو سکتا ہے۔ فون کو سیدھا رکھیں۔',
  qiblaFaceKaaba: 'آپ مسجد الحرام میں ہیں: کعبہ کی طرف رخ کریں۔',
  qiblaNoLocation: 'ابھی مقام معلوم نہیں۔ نیچے دی گئی سمت مسجد نبوی سے ہے، آپ کے مقام سے نہیں۔',
  prayerMethodUmmAlQura: 'ام القریٰ (مکہ)',
  prayerAsrStandard: 'عصر: شافعی، مالکی، حنبلی',
  prayerAsrHanafi: 'عصر: حنفی',
  prayerRamadanIsha: 'رمضان: عشاء مغرب کے 120 منٹ بعد (ام القریٰ)',
  prayerCalculatedNote: 'حساب شدہ اوقات — حرم یا اپنی مقامی مسجد کی اذان کی پیروی کریں۔',
  prayerRamadanAuto: 'خودکار (ہجری کیلنڈر)',
  prayerRamadanOn: 'ہمیشہ آن',
  prayerRamadanOff: 'بند',
  hijriUmmAlQuraLabel: 'ہجری تاریخ (ام القریٰ): {date}',
  hijriApproxLabel: 'ہجری تاریخ (تقریبی): {date}',
  hijriAdjust: 'ہجری تاریخ میں ترمیم: {offset} دن',
  hijriAdjustMinus: 'ہجری تاریخ ایک دن کم',
  hijriAdjustPlus: 'ہجری تاریخ ایک دن زیادہ',
  hijriLimitation:
    'حساب شدہ تاریخ۔ سرکاری تاریخیں، بشمول حج کے دن، سعودی حکام چاند دیکھنے کے بعد اعلان کرتے ہیں اور ایک دن کا فرق ہو سکتا ہے۔',
  checklistTitle: 'میری عبادات کی فہرست',
  checklistSubtitle: 'آپ کی ذاتی فہرست۔ صرف اسی فون پر محفوظ۔',
  checklistAddPlaceholder: 'آئٹم شامل کریں',
  checklistAddBtn: 'شامل کریں',
  checklistRemove: '{item} ہٹائیں',
  checklistDoneA11y: '{item}، مکمل',
  checklistNotDoneA11y: '{item}، مکمل نہیں',
  checklistEmpty: 'ابھی کوئی آئٹم نہیں۔ اپنی یاد دہانیاں شامل کریں، مثلاً نیتیں، پڑھنے کی دعائیں یا جن کے لیے دعا کرنی ہے۔',
  checklistProgress: '{total} میں سے {done} مکمل',
  checklistClearDone: 'مکمل آئٹمز ہٹائیں',
  checklistRemovedOne: 'ہٹا دیا گیا: {item}',
  checklistRemovedMany: '{count} مکمل آئٹمز ہٹا دیے گئے',
  checklistUndo: 'واپس لائیں',
  checklistUndoA11y: 'ہٹانا واپس لیں اور آئٹمز دوبارہ رکھیں',
  checklistUndoFull: 'واپس لینا دستیاب نہیں: یہ آئٹمز واپس لانے سے {max} آئٹمز کی حد سے تجاوز ہو جائے گا۔ پہلے ہٹانے والے آئٹمز کی تعداد: {count}۔',
  schoolSelectorTitle: 'فقہی مسلک',
  schoolSunniFour: 'اہلِ سنت (حنفی، شافعی، مالکی، حنبلی)',
  schoolJafari: 'جعفری (شیعہ)',
  schoolJafariPending:
    'جعفری رہنمائی صرف مستند ذرائع سے، کسی مستند جعفری عالم کے جائزے کے بعد شامل کی جائے گی۔ ابھی دستیاب نہیں۔',
};

export const PILGRIM_TOOLS_TABLES: Readonly<Record<'en' | 'ar' | 'ur', Partial<PilgrimToolsStrings>>> = { en, ar, ur };
export const PILGRIM_TOOLS_KEYS = Object.keys(en) as PilgrimToolsKey[];

/** English fallback for any key or language without a drafted string. */
export function pilgrimToolsStrings(language: SupportedLanguage | string | null | undefined): PilgrimToolsStrings {
  const table = language === 'ar' ? ar : language === 'ur' ? ur : null;
  if (!table) return en;
  return { ...en, ...table };
}

/** Fills {placeholders}; no sentence is built by concatenating translated fragments. */
export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
