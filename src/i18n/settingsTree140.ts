/**
 * t615u: copy for the Settings tree, People tab, chat filters and header actions. English plus ar/ur (all keys since
 * QA 2026-12-01); other languages fall back to English like ui140.
 */
import type { SupportedLanguage } from '@/types';
import type { SettingsSectionId } from '@/settings/settingsTree';

export interface Tree140 {
  settingsTab: string;
  secTitle: Record<SettingsSectionId, string>;
  secSub: Record<SettingsSectionId, string>;
  advanced: string;
  advancedHint: string;
  editProfile: string;
  myQr: string;
  emergencyCard: string;
  medicalCard: string;
  backupKeys: string;
  familyMode: string;
  blockedAndFriends: string;
  connectionStatus: string;
  radioDiagnostics: string;
  permissionsGuide: string;
  linkedNetworks: string;
  storageInfo: string;
  helpStart: string;
  rateApp: string;
  tabPeople: string;
  tabGuides: string;
  segNearby: string;
  segFriends: string;
  segRequests: string;
  filterAll: string;
  filterUnread: string;
  filterFriends: string;
  filterGroups: string;
  scanQr: string;
  myProfile: string;
  noMatches: string;
  scanningNearby: string;
  qaMessage: string;
  qaWalkie: string;
  qaSearch: string;
  qaAdd: string;
  walkieOpen: string;
  radiosLabel: string;
  peersVisible: string;
  noPendingRequests: string;
}

const en: Tree140 = {
  settingsTab: 'Settings',
  secTitle: {
    profile: 'My profile', privacy: 'Privacy & security', connections: 'Connections & mesh', notifications: 'Notifications',
    walkie: 'Walkie-talkie', appearance: 'Appearance', language: 'Language', battery: 'Battery & data', storage: 'Storage',
    ads: 'Remove ads', help: 'Help & support', about: 'About',
  },
  secSub: {
    profile: 'Name, photo, status, QR', privacy: 'Visibility, receipts, blocked users', connections: 'Bluetooth, Wi-Fi, Smart Courier',
    notifications: 'Messages, groups, SOS alerts', walkie: 'Speaker and audio preferences', appearance: 'Theme, text size, easy mode',
    language: 'Choose your language', battery: 'Power and background limits', storage: 'Backup and local data',
    ads: 'Rewarded access and purchase', help: 'Safety, troubleshooting, policies', about: 'Version and licences',
  },
  advanced: 'Advanced',
  advancedHint: 'Relay, store-and-forward, internet bridge and diagnostics. The defaults are recommended.',
  editProfile: 'Edit name, photo and status',
  myQr: 'My QR code',
  emergencyCard: 'Emergency / lost card',
  medicalCard: 'Medical card',
  backupKeys: 'Back up my identity keys',
  familyMode: 'Family & Kid mode',
  blockedAndFriends: 'Friends and blocked users',
  connectionStatus: 'Connection status',
  radioDiagnostics: 'Radio diagnostics',
  permissionsGuide: 'Permissions & battery guide',
  linkedNetworks: 'Linked networks',
  storageInfo: 'Messages are stored only on this phone. Back up your identity keys so you can restore your account on a new phone.',
  helpStart: 'Getting started and troubleshooting',
  rateApp: 'Rate the app',
  tabPeople: 'People',
  tabGuides: 'Guides',
  segNearby: 'Nearby',
  segFriends: 'Friends',
  segRequests: 'Requests',
  filterAll: 'All',
  filterUnread: 'Unread',
  filterFriends: 'Friends',
  filterGroups: 'Groups',
  scanQr: 'Scan QR code',
  myProfile: 'My profile',
  noMatches: 'No chats match this filter.',
  scanningNearby: 'Scanning for nearby phones...',
  qaMessage: 'Message',
  qaWalkie: 'Walkie-talkie',
  qaSearch: 'Search',
  qaAdd: 'Add',
  walkieOpen: 'Group walkie-talkie',
  radiosLabel: 'Radios detected',
  peersVisible: 'Visible people',
  noPendingRequests: 'No pending friend requests.',
};

const T: Partial<Record<SupportedLanguage, Partial<Tree140>>> = {
  ar: {
    settingsTab: 'الإعدادات', tabPeople: 'الأشخاص', tabGuides: 'الأدلة', segNearby: 'قريبون', segFriends: 'الأصدقاء', segRequests: 'الطلبات',
    filterAll: 'الكل', filterUnread: 'غير المقروءة', filterFriends: 'الأصدقاء', filterGroups: 'المجموعات', scanQr: 'مسح رمز QR', myProfile: 'ملفي الشخصي',
    advanced: 'متقدم', scanningNearby: 'جارٍ البحث عن هواتف قريبة...', qaMessage: 'رسالة', qaWalkie: 'اللاسلكي', qaSearch: 'بحث', qaAdd: 'إضافة', noMatches: 'لا توجد محادثات مطابقة.', walkieOpen: 'اللاسلكي الجماعي',
    secTitle: { profile: 'ملفي الشخصي', privacy: 'الخصوصية والأمان', connections: 'الاتصالات والشبكة', notifications: 'الإشعارات', walkie: 'اللاسلكي', appearance: 'المظهر', language: 'اللغة', battery: 'البطارية والبيانات', storage: 'التخزين', ads: 'إزالة الإعلانات', help: 'المساعدة والدعم', about: 'حول' },
    // QA 2026-12-01: section subtitles and row labels that still showed in English on the Arabic Settings screen.
    secSub: {
      profile: 'الاسم والصورة والحالة ورمز QR', privacy: 'الظهور وإيصالات القراءة والمحظورون', connections: 'البلوتوث وواي فاي والساعي الذكي',
      notifications: 'الرسائل والمجموعات وتنبيهات الطوارئ', walkie: 'السماعة وتفضيلات الصوت', appearance: 'المظهر وحجم الخط والوضع السهل',
      language: 'اختر لغتك', battery: 'الطاقة وحدود التشغيل في الخلفية', storage: 'النسخ الاحتياطي والبيانات المحلية',
      ads: 'وصول بمكافأة أو شراء', help: 'السلامة وحل المشكلات والسياسات', about: 'الإصدار والتراخيص',
    },
    advancedHint: 'الترحيل والتخزين وإعادة الإرسال وجسر الإنترنت والتشخيص. يوصى بالإعدادات الافتراضية.',
    editProfile: 'تعديل الاسم والصورة والحالة',
    myQr: 'رمز QR الخاص بي',
    emergencyCard: 'بطاقة الطوارئ / الضياع',
    medicalCard: 'البطاقة الطبية',
    backupKeys: 'نسخ مفاتيح هويتي احتياطيًا',
    familyMode: 'وضع العائلة والأطفال',
    blockedAndFriends: 'الأصدقاء والمستخدمون المحظورون',
    connectionStatus: 'حالة الاتصال',
    radioDiagnostics: 'تشخيص الراديو',
    permissionsGuide: 'دليل الأذونات والبطارية',
    linkedNetworks: 'الشبكات المرتبطة',
    storageInfo: 'تُخزَّن الرسائل على هذا الهاتف فقط. انسخ مفاتيح هويتك احتياطيًا لتستعيد حسابك على هاتف جديد.',
    helpStart: 'البدء وحل المشكلات',
    rateApp: 'قيّم التطبيق',
    radiosLabel: 'أجهزة الراديو المكتشفة',
    peersVisible: 'الأشخاص الظاهرون',
    noPendingRequests: 'لا توجد طلبات صداقة معلقة.',
  },
  ur: {
    settingsTab: 'ترتیبات', tabPeople: 'لوگ', tabGuides: 'رہنما', segNearby: 'قریب', segFriends: 'دوست', segRequests: 'درخواستیں',
    filterAll: 'سب', filterUnread: 'اَن پڑھے', filterFriends: 'دوست', filterGroups: 'گروپس', scanQr: 'QR کوڈ اسکین کریں', myProfile: 'میری پروفائل',
    advanced: 'ایڈوانسڈ', scanningNearby: 'قریبی فونز تلاش ہو رہے ہیں...', qaMessage: 'پیغام', qaWalkie: 'واکی ٹاکی', qaSearch: 'تلاش', qaAdd: 'شامل کریں', noMatches: 'اس فلٹر سے کوئی چیٹ نہیں ملی۔', walkieOpen: 'گروپ واکی ٹاکی',
    secTitle: { profile: 'میری پروفائل', privacy: 'پرائیویسی اور سکیورٹی', connections: 'کنکشنز اور میش', notifications: 'اطلاعات', walkie: 'واکی ٹاکی', appearance: 'ظاہری شکل', language: 'زبان', battery: 'بیٹری اور ڈیٹا', storage: 'اسٹوریج', ads: 'اشتہارات ہٹائیں', help: 'مدد اور سپورٹ', about: 'متعلق' },
    // QA 2026-12-01: section subtitles and row labels that still showed in English on the Urdu Settings screen.
    secSub: {
      profile: 'نام، تصویر، اسٹیٹس، QR', privacy: 'نظر آنا، پڑھنے کی رسیدیں، بلاک صارفین', connections: 'بلوٹوتھ، وائی فائی، اسمارٹ کورئیر',
      notifications: 'پیغامات، گروپس، SOS الرٹس', walkie: 'اسپیکر اور آڈیو ترجیحات', appearance: 'تھیم، متن کا سائز، آسان موڈ',
      language: 'اپنی زبان منتخب کریں', battery: 'پاور اور بیک گراؤنڈ حدود', storage: 'بیک اپ اور مقامی ڈیٹا',
      ads: 'انعامی رسائی اور خریداری', help: 'حفاظت، مسائل کا حل، پالیسیاں', about: 'ورژن اور لائسنس',
    },
    advancedHint: 'ریلے، محفوظ کر کے آگے بھیجنا، انٹرنیٹ برج اور تشخیص۔ ڈیفالٹ ترتیبات تجویز کی جاتی ہیں۔',
    editProfile: 'نام، تصویر اور اسٹیٹس میں ترمیم کریں',
    myQr: 'میرا QR کوڈ',
    emergencyCard: 'ایمرجنسی / گمشدگی کارڈ',
    medicalCard: 'میڈیکل کارڈ',
    backupKeys: 'اپنی شناختی کلیدوں کا بیک اپ لیں',
    familyMode: 'فیملی اور بچوں کا موڈ',
    blockedAndFriends: 'دوست اور بلاک صارفین',
    connectionStatus: 'کنکشن کی صورتحال',
    radioDiagnostics: 'ریڈیو تشخیص',
    permissionsGuide: 'اجازتوں اور بیٹری کی رہنمائی',
    linkedNetworks: 'منسلک نیٹ ورکس',
    storageInfo: 'پیغامات صرف اسی فون پر محفوظ ہوتے ہیں۔ اپنی شناختی کلیدوں کا بیک اپ لیں تاکہ نئے فون پر اکاؤنٹ بحال کر سکیں۔',
    helpStart: 'آغاز اور مسائل کا حل',
    rateApp: 'ایپ کی درجہ بندی کریں',
    radiosLabel: 'دریافت شدہ ریڈیو',
    peersVisible: 'نظر آنے والے لوگ',
    noPendingRequests: 'کوئی زیر التوا دوستی کی درخواست نہیں۔',
  },
};

export function tree140(lang: SupportedLanguage): Tree140 {
  const o = T[lang] ?? {};
  return { ...en, ...o, secTitle: { ...en.secTitle, ...(o.secTitle ?? {}) }, secSub: { ...en.secSub, ...(o.secSub ?? {}) } };
}
