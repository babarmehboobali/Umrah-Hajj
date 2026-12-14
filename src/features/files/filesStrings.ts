/**
 * Strings for the "Files" transfer list and the bulk-card progress (UI_FEATURE_REGISTER item 4). Small table with
 * English fallback (not the 26-locale tables): en complete, ar and ur human-written. The list is called "Files" in
 * Hajj (never MeshDrop, a RoamMesh name).
 */
import type { SupportedLanguage } from '@/types';

export interface FilesStrings {
  title: string;
  subtitle: string;
  openEntry: string;
  emptyTitle: string;
  emptyBody: string;
  parts: string;
  progressLabel: string;
  sent: string;
  received: string;
  available: string;
  you: string;
  from: string;
  close: string;
  openChatA11y: string;
}

const en: FilesStrings = {
  title: 'Files',
  subtitle: 'Videos and documents sent or received in your chats on this phone.',
  openEntry: 'Files',
  emptyTitle: 'No files yet',
  emptyBody: 'Videos and documents you send or receive in chats appear here.',
  parts: '{got} of {n} parts',
  progressLabel: 'Transfer progress',
  sent: 'Sent',
  received: 'Received',
  available: 'Not downloaded yet',
  you: 'You',
  from: 'From {name}',
  close: 'Done',
  openChatA11y: '{name}. Opens the chat',
};

const T: Partial<Record<SupportedLanguage, Partial<FilesStrings>>> = {
  ar: {
    title: 'الملفات',
    subtitle: 'مقاطع الفيديو والمستندات المرسلة أو المستلمة في محادثاتك على هذا الهاتف.',
    openEntry: 'الملفات',
    emptyTitle: 'لا توجد ملفات بعد',
    emptyBody: 'تظهر هنا مقاطع الفيديو والمستندات التي ترسلها أو تستلمها في المحادثات.',
    parts: '{got} من {n} أجزاء',
    progressLabel: 'تقدّم النقل',
    sent: 'تم الإرسال',
    received: 'تم الاستلام',
    available: 'لم يُنزَّل بعد',
    you: 'أنت',
    from: 'من {name}',
    close: 'تم',
    openChatA11y: '{name}. يفتح المحادثة',
  },
  ur: {
    title: 'فائلیں',
    subtitle: 'اس فون پر آپ کی چیٹس میں بھیجی یا موصول ہونے والی ویڈیوز اور دستاویزات۔',
    openEntry: 'فائلیں',
    emptyTitle: 'ابھی کوئی فائل نہیں',
    emptyBody: 'چیٹس میں بھیجی یا موصول ہونے والی ویڈیوز اور دستاویزات یہاں نظر آتی ہیں۔',
    parts: '{n} میں سے {got} حصے',
    progressLabel: 'منتقلی کی پیش رفت',
    sent: 'بھیج دیا گیا',
    received: 'موصول ہو گیا',
    available: 'ابھی ڈاؤن لوڈ نہیں ہوا',
    you: 'آپ',
    from: '{name} سے',
    close: 'ٹھیک ہے',
    openChatA11y: '{name}۔ چیٹ کھولتا ہے',
  },
};

export function filesStrings(lang: SupportedLanguage | string | null | undefined): FilesStrings {
  return { ...en, ...(T[lang as SupportedLanguage] ?? {}) };
}
