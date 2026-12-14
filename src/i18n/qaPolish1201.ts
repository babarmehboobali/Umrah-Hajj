/**
 * QA 2026-12-01 UI pass: strings that were hard-coded English (or shown as developer text) on screens the tester saw in
 * Arabic and Urdu. Small table, not the 26-locale tables: en complete, ar/ur human-written, every other language falls
 * back to English (same convention as advisorStrings / filesStrings / settingsTree140).
 */
import type { SupportedLanguage } from '@/types';

export type FriendlyPermission = 'location' | 'nearbyDevices' | 'notifications' | 'microphone' | 'camera' | 'other';

export interface QaPolishStrings {
  /** Thread overflow menu status line. */
  meshMenuActive: (n: number) => string;
  meshMenuOffline: string;
  /** Chats list preview for a private chat with no messages yet. */
  tapToMessage: string;
  inRangeTapToMessage: string;
  /** The first-run system notice in a thread (stored as English text in older installs). */
  welcomeNotice: string;
  /** Spoken after a thread title when the chat is muted (the mute icon moved into the overflow menu). */
  mutedA11y: string;
  /** Plain names for Android runtime permissions (never the raw ACCESS_FINE_LOCATION constants). */
  permission: Record<FriendlyPermission, string>;
  permissionsOff: (names: string) => string;
  listSeparator: string;
  /** Problems list: a radio failed because a permission is missing (instead of "8029: MISSING_PERMISSION_..."). */
  problemMissingPermission: string;
  /** Problems list: any other coded radio error (the raw code stays on the Radio diagnostics screen). */
  problemRadioCode: string;
}

const en: QaPolishStrings = {
  permissionsOff: (names) => `Permission off: ${names}`,
  meshMenuActive: (n) => (n === 1 ? 'Nearby chat on · 1 phone in range' : `Nearby chat on · ${n} phones in range`),
  meshMenuOffline: 'No phones in range · messages are saved and sent later',
  tapToMessage: 'Tap to message privately',
  inRangeTapToMessage: 'In range now — tap to message privately',
  welcomeNotice: 'Walkie-talkie and messages work phone-to-phone with no SIM or mobile data. Create or join a group, then hold the button to talk.',
  mutedA11y: 'Muted',
  permission: {
    location: 'Location',
    nearbyDevices: 'Nearby devices',
    notifications: 'Notifications',
    microphone: 'Microphone',
    camera: 'Camera',
    other: 'Other permissions',
  },
  listSeparator: ', ',
  problemMissingPermission: 'A permission is missing. Open app settings and allow Nearby devices and Location.',
  problemRadioCode: 'Could not start right now. The app keeps retrying; details are in Radio diagnostics.',
};

const ar: QaPolishStrings = {
  permissionsOff: (names) => `الإذن غير مفعّل: ${names}`,
  meshMenuActive: (n) => (n === 1 ? 'دردشة القرب تعمل · هاتف واحد في النطاق' : `دردشة القرب تعمل · ${n} هواتف في النطاق`),
  meshMenuOffline: 'لا هواتف في النطاق · تُحفظ الرسائل وتُرسل لاحقًا',
  tapToMessage: 'انقر لمراسلة خاصة',
  inRangeTapToMessage: 'في النطاق الآن — انقر لمراسلة خاصة',
  welcomeNotice: 'يعمل اللاسلكي والرسائل من هاتف إلى هاتف دون شريحة أو بيانات جوال. أنشئ مجموعة أو انضم إليها، ثم اضغط مطولًا على الزر للتحدث.',
  mutedA11y: 'مكتومة',
  permission: {
    location: 'الموقع',
    nearbyDevices: 'الأجهزة القريبة',
    notifications: 'الإشعارات',
    microphone: 'الميكروفون',
    camera: 'الكاميرا',
    other: 'أذونات أخرى',
  },
  listSeparator: '، ',
  problemMissingPermission: 'هناك إذن ناقص. افتح إعدادات التطبيق واسمح بـ«الأجهزة القريبة» و«الموقع».',
  problemRadioCode: 'تعذّر البدء الآن. يواصل التطبيق المحاولة؛ التفاصيل في تشخيص الراديو.',
};

const ur: QaPolishStrings = {
  permissionsOff: (names) => `اجازت بند ہے: ${names}`,
  meshMenuActive: (n) => (n === 1 ? 'قریبی چیٹ آن · 1 فون رینج میں' : `قریبی چیٹ آن · ${n} فون رینج میں`),
  meshMenuOffline: 'رینج میں کوئی فون نہیں · پیغامات محفوظ ہیں اور بعد میں بھیجے جائیں گے',
  tapToMessage: 'نجی پیغام کے لیے ٹیپ کریں',
  inRangeTapToMessage: 'ابھی رینج میں — نجی پیغام کے لیے ٹیپ کریں',
  welcomeNotice: 'واکی ٹاکی اور پیغامات بغیر سم یا موبائل ڈیٹا کے فون سے فون چلتے ہیں۔ گروپ بنائیں یا اس میں شامل ہوں، پھر بات کرنے کے لیے بٹن دبائے رکھیں۔',
  mutedA11y: 'خاموش',
  permission: {
    location: 'لوکیشن',
    nearbyDevices: 'قریبی آلات',
    notifications: 'اطلاعات',
    microphone: 'مائیکروفون',
    camera: 'کیمرہ',
    other: 'دیگر اجازتیں',
  },
  listSeparator: '، ',
  problemMissingPermission: 'ایک اجازت موجود نہیں۔ ایپ کی ترتیبات کھولیں اور "قریبی آلات" اور "لوکیشن" کی اجازت دیں۔',
  problemRadioCode: 'ابھی شروع نہیں ہو سکا۔ ایپ دوبارہ کوشش کرتی رہتی ہے؛ تفصیل ریڈیو تشخیص میں ہے۔',
};

export function qaPolish(language: SupportedLanguage | string | null | undefined): QaPolishStrings {
  if (language === 'ar') return ar;
  if (language === 'ur') return ur;
  return en;
}

/** Every English welcome text the app has stored, so it can be re-shown in the reader's language. */
export const EN_WELCOME_NOTICE = en.welcomeNotice;
