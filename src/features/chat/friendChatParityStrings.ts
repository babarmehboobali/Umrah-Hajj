/** 1.3.0 / 11.8.0: strings for 1:1 friend chat extras (reply, react, edit, delete). English fallback. */
export interface ParityStrings {
  reply: string;
  edit: string;
  del: string;
  deleted: string;
  edited: string;
  replying: string;
  editing: string;
  cancel: string;
  needsUpdate: string;
  safety: string;
  safetyBody: string;
}
const en: ParityStrings = {
  reply: 'Reply',
  edit: 'Edit',
  del: 'Delete for everyone',
  deleted: 'This message was deleted',
  edited: 'edited',
  replying: 'Replying to',
  editing: 'Editing message',
  cancel: 'Cancel',
  needsUpdate: 'Reactions, edit and delete work when your friend has the latest version.',
  safety: 'Safety number',
  safetyBody: 'Compare these numbers with your friend in person. If they match, nobody is in the middle.',
};
const T: Record<string, Partial<ParityStrings>> = {
  ar: { reply: 'رد', edit: 'تعديل', del: 'حذف لدى الجميع', deleted: 'تم حذف هذه الرسالة', edited: 'معدّلة', replying: 'رد على', editing: 'تعديل الرسالة', cancel: 'إلغاء', needsUpdate: 'التفاعلات والتعديل والحذف تعمل عندما يستخدم صديقك أحدث إصدار.', safety: 'رقم الأمان', safetyBody: 'قارن هذه الأرقام مع صديقك وجهًا لوجه. إذا تطابقت فلا أحد في المنتصف.' },
  ur: { reply: 'جواب', edit: 'ترمیم', del: 'سب کے لیے حذف کریں', deleted: 'یہ پیغام حذف کر دیا گیا', edited: 'ترمیم شدہ', replying: 'جواب برائے', editing: 'پیغام میں ترمیم', cancel: 'منسوخ', needsUpdate: 'ری ایکشن، ترمیم اور حذف تب کام کریں گے جب آپ کے دوست کے پاس تازہ ترین ورژن ہو۔', safety: 'حفاظتی نمبر', safetyBody: 'یہ نمبر اپنے دوست سے آمنے سامنے ملائیں۔ اگر یکساں ہوں تو درمیان میں کوئی نہیں۔' },
  fa: { reply: 'پاسخ', edit: 'ویرایش', del: 'حذف برای همه', deleted: 'این پیام حذف شد', edited: 'ویرایش‌شده', replying: 'پاسخ به', editing: 'ویرایش پیام', cancel: 'لغو' },
  fr: { reply: 'Répondre', edit: 'Modifier', del: 'Supprimer pour tous', deleted: 'Ce message a été supprimé', edited: 'modifié', replying: 'Réponse à', editing: 'Modification du message', cancel: 'Annuler' },
  es: { reply: 'Responder', edit: 'Editar', del: 'Eliminar para todos', deleted: 'Este mensaje fue eliminado', edited: 'editado', replying: 'Respondiendo a', editing: 'Editando mensaje', cancel: 'Cancelar' },
  de: { reply: 'Antworten', edit: 'Bearbeiten', del: 'Für alle löschen', deleted: 'Diese Nachricht wurde gelöscht', edited: 'bearbeitet', replying: 'Antwort an', editing: 'Nachricht bearbeiten', cancel: 'Abbrechen' },
  id: { reply: 'Balas', edit: 'Edit', del: 'Hapus untuk semua', deleted: 'Pesan ini telah dihapus', edited: 'diedit', replying: 'Membalas', editing: 'Mengedit pesan', cancel: 'Batal' },
  ms: { reply: 'Balas', edit: 'Sunting', del: 'Padam untuk semua', deleted: 'Mesej ini telah dipadam', edited: 'disunting', replying: 'Membalas', editing: 'Menyunting mesej', cancel: 'Batal' },
  tr: { reply: 'Yanıtla', edit: 'Düzenle', del: 'Herkesten sil', deleted: 'Bu mesaj silindi', edited: 'düzenlendi', replying: 'Yanıtlanıyor', editing: 'Mesaj düzenleniyor', cancel: 'İptal' },
  ru: { reply: 'Ответить', edit: 'Изменить', del: 'Удалить у всех', deleted: 'Сообщение удалено', edited: 'изменено', replying: 'Ответ на', editing: 'Редактирование', cancel: 'Отмена' },
  hi: { reply: 'जवाब दें', edit: 'संपादित करें', del: 'सबके लिए हटाएँ', deleted: 'यह संदेश हटा दिया गया', edited: 'संपादित', replying: 'जवाब', editing: 'संदेश संपादन', cancel: 'रद्द करें' },
  bn: { reply: 'উত্তর', edit: 'সম্পাদনা', del: 'সবার জন্য মুছুন', deleted: 'এই বার্তাটি মুছে ফেলা হয়েছে', edited: 'সম্পাদিত', replying: 'উত্তর দিচ্ছেন', editing: 'বার্তা সম্পাদনা', cancel: 'বাতিল' },
  zh: { reply: '回复', edit: '编辑', del: '为所有人删除', deleted: '此消息已删除', edited: '已编辑', replying: '回复', editing: '编辑消息', cancel: '取消' },
};
export function parityT(lang: string | undefined): ParityStrings {
  return { ...en, ...(T[(lang ?? 'en').slice(0, 2)] ?? {}) };
}
export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '🤲', '🙏'];
