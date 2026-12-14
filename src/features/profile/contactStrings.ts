const en = {
  share:'Share group contact proof', confirm:'Confirm saved contact', code:'Paste group contact proof',
  invalid:'This proof does not match this group member and an existing saved contact.',
  confirmed:'Open the existing private conversation?', nickname:'Private nickname', save:'Save', error:'Could not save this contact.',
};
const ar: typeof en = {
  share:'مشاركة إثبات جهة الاتصال في المجموعة', confirm:'تأكيد جهة الاتصال المحفوظة', code:'الصق إثبات جهة الاتصال في المجموعة',
  invalid:'هذا الإثبات لا يطابق عضو المجموعة وجهة اتصال محفوظة.',
  confirmed:'فتح المحادثة الخاصة الحالية؟', nickname:'اسم مستعار خاص', save:'حفظ', error:'تعذر حفظ جهة الاتصال.',
};
const ur: typeof en = {
  share:'گروپ رابطے کا ثبوت شیئر کریں', confirm:'محفوظ رابطے کی تصدیق کریں', code:'گروپ رابطے کا ثبوت پیسٹ کریں',
  invalid:'یہ ثبوت گروپ رکن اور کسی موجودہ محفوظ رابطے سے مطابقت نہیں رکھتا۔',
  confirmed:'موجودہ نجی گفتگو کھولیں؟', nickname:'نجی عرفی نام', save:'محفوظ کریں', error:'رابطہ محفوظ نہیں ہو سکا۔',
};
export function contactStrings(language: string) {
  return language === 'ar' ? ar : language === 'ur' ? ur : en;
}
