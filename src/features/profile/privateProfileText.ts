const en = {
  details:'Optional profile details', edit:'Edit profile details', hide:'Hide', share:'Share', save:'Save details',
  email:'Email', mobile:'Mobile with country code', city:'City', country:'Country',
  help:'Only selected saved contacts can receive a shared detail. Sharing and verified discovery are separate.',
  waiting:'Saved on this phone. Waiting for recipient confirmation.',
  failure:'Could not save details. Check the email or international mobile format and try again.',
  audience:'Choose saved contacts', nobody:'Select at least one contact to share.',
  create:'Create profile',
};
const ar: typeof en = {
  details:'تفاصيل الملف الاختيارية', edit:'تعديل تفاصيل الملف', hide:'إخفاء', share:'مشاركة', save:'حفظ التفاصيل',
  email:'البريد الإلكتروني', mobile:'الهاتف المحمول مع رمز البلد', city:'المدينة', country:'البلد',
  help:'تصل التفاصيل المشتركة فقط إلى جهات الاتصال المحفوظة التي تختارها. المشاركة منفصلة عن البحث الموثَّق.',
  waiting:'حُفظت على هذا الهاتف. بانتظار تأكيد الاستلام.',
  failure:'تعذر حفظ التفاصيل. تحقق من صيغة البريد أو رقم الهاتف الدولي وحاول مرة أخرى.',
  audience:'اختر جهات اتصال محفوظة', nobody:'اختر جهة اتصال واحدة على الأقل للمشاركة.',create:'إنشاء ملف',
};
const ur: typeof en = {
  details:'اختیاری پروفائل تفصیلات', edit:'پروفائل کی تفصیلات بدلیں', hide:'چھپائیں', share:'شیئر کریں', save:'تفصیلات محفوظ کریں',
  email:'ای میل', mobile:'ملکی کوڈ کے ساتھ موبائل', city:'شہر', country:'ملک',
  help:'شیئر کی گئی تفصیل صرف منتخب محفوظ رابطوں کو ملے گی۔ شیئرنگ اور تصدیق شدہ تلاش الگ ہیں۔',
  waiting:'اس فون پر محفوظ ہے۔ وصول کنندہ کی تصدیق کا انتظار ہے۔',
  failure:'تفصیلات محفوظ نہیں ہو سکیں۔ ای میل یا بین الاقوامی موبائل نمبر کی شکل چیک کریں۔',
  audience:'محفوظ رابطے منتخب کریں', nobody:'شیئر کرنے کے لیے کم از کم ایک رابطہ منتخب کریں۔',create:'پروفائل بنائیں',
};
export function privateProfileText(language:string) { return language==='ar' ? ar : language==='ur' ? ur : en; }
