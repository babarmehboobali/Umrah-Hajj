/**
 * §99 step 3, A21 (U047, port of RoamMesh chatLockCore.redactNotification and its lockStrings): "Hide notification
 * content". PURE (no React Native imports). Small string table: en complete, ar/ur human-written, every other language
 * falls back to English (same convention as advisorStrings / step3Strings).
 */
export interface NotifPrivacyStrings {
  /** Title of a hidden notification: the app name only. */
  newMessageTitle: string;
  newMessageBody: string;
  /** Settings > Notifications switch. */
  hideContent: string;
  hideContentDesc: string;
}

/** Notification content when hidden: generic title/body, no sender, no preview (thread id stays in `data`). */
export function redactNotification<T extends { title: string; body: string }>(content: T, hidden: boolean, s: Pick<NotifPrivacyStrings, 'newMessageTitle' | 'newMessageBody'>): T {
  if (!hidden) return content;
  return { ...content, title: s.newMessageTitle, body: s.newMessageBody };
}

const en: NotifPrivacyStrings = {
  newMessageTitle: 'Hajj & Umrah Offline Chat',
  newMessageBody: 'New message',
  hideContent: 'Hide notification content',
  hideContentDesc: 'Message, voice, photo and call notifications show only “New message”, without the sender or a preview. SOS alerts always show in full.',
};
const ar: NotifPrivacyStrings = {
  newMessageTitle: 'دردشة الحج والعمرة بدون إنترنت',
  newMessageBody: 'رسالة جديدة',
  hideContent: 'إخفاء محتوى الإشعارات',
  hideContentDesc: 'تعرض إشعارات الرسائل والرسائل الصوتية والصور والمكالمات «رسالة جديدة» فقط، دون اسم المرسل أو معاينة. تظهر تنبيهات SOS كاملة دائمًا.',
};
const ur: NotifPrivacyStrings = {
  newMessageTitle: 'حج و عمرہ آف لائن چیٹ',
  newMessageBody: 'نیا پیغام',
  hideContent: 'نوٹیفکیشن کا مواد چھپائیں',
  hideContentDesc: 'پیغام، وائس، تصویر اور کال کی نوٹیفکیشنز میں صرف “نیا پیغام” دکھے گا، بھیجنے والے کا نام یا جھلک نہیں۔ SOS الرٹس ہمیشہ پوری دکھائی دیتی ہیں۔',
};

export function notifPrivacyStrings(language: string | null | undefined): NotifPrivacyStrings {
  if (language === 'ar') return ar;
  if (language === 'ur') return ur;
  return en;
}
