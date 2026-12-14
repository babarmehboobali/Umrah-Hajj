/** Evidence-neutral communication labels. New translations require human language QA. */
export interface CommunicationCopy { pending: string; notSent: string; waiting: string; confirmed: string; expired: string; speed: string; recording: string; }
const COPY = {
  "en": {
    "pending": "Waiting to send",
    "notSent": "Not sent",
    "waiting": "Waiting for confirmation",
    "confirmed": "Confirmed {count}/{total}",
    "expired": "Delivery not confirmed",
    "speed": "Playback speed",
    "recording": "Recording · release to send"
  },
  "ar": {
    "pending": "في انتظار الإرسال",
    "notSent": "لم تُرسل",
    "waiting": "في انتظار التأكيد",
    "confirmed": "تم التأكيد {count}/{total}",
    "expired": "لم يتم تأكيد التسليم",
    "speed": "سرعة التشغيل",
    "recording": "جارٍ التسجيل · ارفع إصبعك للإرسال"
  },
  "ur": {
    "pending": "بھیجنے کا انتظار",
    "notSent": "نہیں بھیجا گیا",
    "waiting": "تصدیق کا انتظار",
    "confirmed": "تصدیق شدہ {count}/{total}",
    "expired": "ترسیل کی تصدیق نہیں ہوئی",
    "speed": "چلانے کی رفتار",
    "recording": "ریکارڈنگ · بھیجنے کے لیے انگلی اٹھائیں"
  },
  "sd": {
    "pending": "موڪلڻ جو انتظار",
    "notSent": "نه موڪليو ويو",
    "waiting": "تصديق جو انتظار",
    "confirmed": "تصديق ٿيل {count}/{total}",
    "expired": "پهچڻ جي تصديق نه ٿي",
    "speed": "هلائڻ جي رفتار",
    "recording": "رڪارڊنگ · موڪلڻ لاءِ آڱر کڻو"
  },
  "hi": {
    "pending": "भेजने की प्रतीक्षा",
    "notSent": "नहीं भेजा गया",
    "waiting": "पुष्टि की प्रतीक्षा",
    "confirmed": "पुष्टि हुई {count}/{total}",
    "expired": "डिलीवरी की पुष्टि नहीं हुई",
    "speed": "प्लेबैक गति",
    "recording": "रिकॉर्डिंग · भेजने के लिए छोड़ें"
  },
  "bn": {
    "pending": "পাঠানোর অপেক্ষায়",
    "notSent": "পাঠানো হয়নি",
    "waiting": "নিশ্চিতকরণের অপেক্ষায়",
    "confirmed": "নিশ্চিত {count}/{total}",
    "expired": "ডেলিভারি নিশ্চিত হয়নি",
    "speed": "প্লেব্যাকের গতি",
    "recording": "রেকর্ডিং · পাঠাতে ছেড়ে দিন"
  },
  "id": {
    "pending": "Menunggu untuk dikirim",
    "notSent": "Belum terkirim",
    "waiting": "Menunggu konfirmasi",
    "confirmed": "Dikonfirmasi {count}/{total}",
    "expired": "Pengiriman belum dikonfirmasi",
    "speed": "Kecepatan pemutaran",
    "recording": "Merekam · lepaskan untuk mengirim"
  },
  "ms": {
    "pending": "Menunggu untuk dihantar",
    "notSent": "Belum dihantar",
    "waiting": "Menunggu pengesahan",
    "confirmed": "Disahkan {count}/{total}",
    "expired": "Penghantaran belum disahkan",
    "speed": "Kelajuan main balik",
    "recording": "Merakam · lepaskan untuk menghantar"
  },
  "fr": {
    "pending": "En attente d’envoi",
    "notSent": "Non envoyé",
    "waiting": "En attente de confirmation",
    "confirmed": "Confirmé {count}/{total}",
    "expired": "Livraison non confirmée",
    "speed": "Vitesse de lecture",
    "recording": "Enregistrement · relâchez pour envoyer"
  },
  "de": {
    "pending": "Warten auf Versand",
    "notSent": "Nicht gesendet",
    "waiting": "Warten auf Bestätigung",
    "confirmed": "Bestätigt {count}/{total}",
    "expired": "Zustellung nicht bestätigt",
    "speed": "Wiedergabegeschwindigkeit",
    "recording": "Aufnahme · zum Senden loslassen"
  },
  "es": {
    "pending": "Esperando para enviar",
    "notSent": "No enviado",
    "waiting": "Esperando confirmación",
    "confirmed": "Confirmado {count}/{total}",
    "expired": "Entrega no confirmada",
    "speed": "Velocidad de reproducción",
    "recording": "Grabando · suelta para enviar"
  },
  "tr": {
    "pending": "Gönderilmeyi bekliyor",
    "notSent": "Gönderilmedi",
    "waiting": "Onay bekleniyor",
    "confirmed": "Onaylandı {count}/{total}",
    "expired": "Teslimat onaylanmadı",
    "speed": "Oynatma hızı",
    "recording": "Kaydediliyor · göndermek için bırakın"
  },
  "fa": {
    "pending": "در انتظار ارسال",
    "notSent": "ارسال نشد",
    "waiting": "در انتظار تأیید",
    "confirmed": "تأیید شد {count}/{total}",
    "expired": "تحویل تأیید نشده",
    "speed": "سرعت پخش",
    "recording": "در حال ضبط · برای ارسال رها کنید"
  },
  "ps": {
    "pending": "لېږلو ته په تمه",
    "notSent": "نه دی لېږل شوی",
    "waiting": "تایید ته په تمه",
    "confirmed": "تایید شوی {count}/{total}",
    "expired": "رسېدل نه دي تایید شوي",
    "speed": "د غږولو چټکتیا",
    "recording": "ثبتېږي · د لېږلو لپاره ګوته پورته کړئ"
  },
  "ru": {
    "pending": "Ожидание отправки",
    "notSent": "Не отправлено",
    "waiting": "Ожидание подтверждения",
    "confirmed": "Подтверждено {count}/{total}",
    "expired": "Доставка не подтверждена",
    "speed": "Скорость воспроизведения",
    "recording": "Запись · отпустите для отправки"
  },
  "zh": {
    "pending": "等待发送",
    "notSent": "未发送",
    "waiting": "等待确认",
    "confirmed": "已确认 {count}/{total}",
    "expired": "尚未确认送达",
    "speed": "播放速度",
    "recording": "正在录音 · 松开发送"
  },
  "sw": {
    "pending": "Inasubiri kutumwa",
    "notSent": "Haijatumwa",
    "waiting": "Inasubiri uthibitisho",
    "confirmed": "Imethibitishwa {count}/{total}",
    "expired": "Uwasilishaji haujathibitishwa",
    "speed": "Kasi ya kucheza",
    "recording": "Inarekodi · achia ili kutuma"
  },
  "ha": {
    "pending": "Ana jiran aikawa",
    "notSent": "Ba a aika ba",
    "waiting": "Ana jiran tabbatarwa",
    "confirmed": "An tabbatar {count}/{total}",
    "expired": "Ba a tabbatar da isarwa ba",
    "speed": "Saurin kunnawa",
    "recording": "Ana rikodi · saki don aikawa"
  },
  "so": {
    "pending": "Sugaya dirista",
    "notSent": "Lama dirin",
    "waiting": "Sugaya xaqiijin",
    "confirmed": "La xaqiijiyey {count}/{total}",
    "expired": "Gaarsiinta lama xaqiijin",
    "speed": "Xawaaraha ciyaarista",
    "recording": "Duubaya · sii daa si aad u dirto"
  },
  "bs": {
    "pending": "Čeka slanje",
    "notSent": "Nije poslano",
    "waiting": "Čeka potvrdu",
    "confirmed": "Potvrđeno {count}/{total}",
    "expired": "Isporuka nije potvrđena",
    "speed": "Brzina reprodukcije",
    "recording": "Snimanje · pustite za slanje"
  },
  "sq": {
    "pending": "Në pritje për t’u dërguar",
    "notSent": "Nuk u dërgua",
    "waiting": "Në pritje të konfirmimit",
    "confirmed": "Konfirmuar {count}/{total}",
    "expired": "Dorëzimi nuk u konfirmua",
    "speed": "Shpejtësia e luajtjes",
    "recording": "Duke regjistruar · lëshoni për të dërguar"
  },
  "az": {
    "pending": "Göndərilmə gözlənilir",
    "notSent": "Göndərilmədi",
    "waiting": "Təsdiq gözlənilir",
    "confirmed": "Təsdiqləndi {count}/{total}",
    "expired": "Çatdırılma təsdiqlənməyib",
    "speed": "Oxutma sürəti",
    "recording": "Yazılır · göndərmək üçün buraxın"
  },
  "uz": {
    "pending": "Yuborish kutilmoqda",
    "notSent": "Yuborilmadi",
    "waiting": "Tasdiq kutilmoqda",
    "confirmed": "Tasdiqlandi {count}/{total}",
    "expired": "Yetkazish tasdiqlanmadi",
    "speed": "Ijro tezligi",
    "recording": "Yozilmoqda · yuborish uchun qo‘yib yuboring"
  },
  "kk": {
    "pending": "Жіберуді күтуде",
    "notSent": "Жіберілмеді",
    "waiting": "Растауды күтуде",
    "confirmed": "Расталды {count}/{total}",
    "expired": "Жеткізу расталмады",
    "speed": "Ойнату жылдамдығы",
    "recording": "Жазылуда · жіберу үшін жіберіңіз"
  },
  "ml": {
    "pending": "അയയ്ക്കാൻ കാത്തിരിക്കുന്നു",
    "notSent": "അയച്ചിട്ടില്ല",
    "waiting": "സ്ഥിരീകരണത്തിനായി കാത്തിരിക്കുന്നു",
    "confirmed": "സ്ഥിരീകരിച്ചു {count}/{total}",
    "expired": "ഡെലിവറി സ്ഥിരീകരിച്ചിട്ടില്ല",
    "speed": "പ്ലേബാക്ക് വേഗത",
    "recording": "റെക്കോർഡ് ചെയ്യുന്നു · അയയ്ക്കാൻ വിടുക"
  },
  "ta": {
    "pending": "அனுப்பக் காத்திருக்கிறது",
    "notSent": "அனுப்பப்படவில்லை",
    "waiting": "உறுதிப்படுத்தலுக்குக் காத்திருக்கிறது",
    "confirmed": "உறுதிப்படுத்தப்பட்டது {count}/{total}",
    "expired": "விநியோகம் உறுதிப்படுத்தப்படவில்லை",
    "speed": "இயக்க வேகம்",
    "recording": "பதிவு செய்கிறது · அனுப்ப விடுவிக்கவும்"
  }
} satisfies Record<string, CommunicationCopy>;
export function communicationUi(language: string | null | undefined): CommunicationCopy {
  const key = (language ?? 'en').toLowerCase().split(/[-_]/)[0] ?? 'en';
  return Object.prototype.hasOwnProperty.call(COPY, key) ? (COPY as Record<string, CommunicationCopy>)[key]! : COPY.en;
}
export const COMMUNICATION_UI_LANGUAGES = Object.keys(COPY);
