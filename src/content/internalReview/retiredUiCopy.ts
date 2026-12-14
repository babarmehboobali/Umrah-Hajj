/**
 * ISL fix r8 (review r7 C-R7-D3): RETIRED UI COPY, review-only material. The Toolkit journal subtitle `toolJournalSub`
 * promised saved du'as (and a completion certificate) that release builds do not ship. Its 26 locale values were moved
 * here unchanged from src/i18n/locales/<locale>.ts at c245f94 so the old wording stays auditable; release shows the
 * neutral subtitle from src/features/guides/toolCardCopy.ts (journalToolSubtitle). Nothing in the app imports this file,
 * and release builds never contain src/content/internalReview (metro.config.js, release-verifier).
 */
export const RETIRED_UI_COPY: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  ar: {
    toolJournalSub: "الصور، الملاحظات، شهادة إتمام النسك والأدعية المحفوظة",
  },
  az: {
    toolJournalSub: "Fotolar, qeydlər, tamamlama sertifikatı və yadda saxlanılan dualar",
  },
  bn: {
    toolJournalSub: "ছবি, নোট, সমাপনী সনদপত্র এবং সংরক্ষিত দোয়াসমূহ",
  },
  bs: {
    toolJournalSub: "Fotografije, bilješke, potvrda o završetku i sačuvane dove",
  },
  de: {
    toolJournalSub: "Fotos, Notizen, Abschlusszertifikat und gespeicherte Du’as",
  },
  en: {
    toolJournalSub: "Photos, notes, a completion certificate and saved du’as",
  },
  es: {
    toolJournalSub: "Fotos, notas, certificado de finalización y du'as guardadas",
  },
  fa: {
    toolJournalSub: "عکس‌ها، یادداشت‌ها، گواهی پایان مناسک و دعاهای ذخیره‌شده",
  },
  fr: {
    toolJournalSub: "Photos, notes, certificat d'accomplissement et du'as enregistrées",
  },
  ha: {
    toolJournalSub: "Hotuna, bayanai, takardar shaidar kammalawa da addu“o”in da aka adana",
  },
  hi: {
    toolJournalSub: "फ़ोटो, नोट्स, पूर्णता प्रमाणपत्र और सहेजी गई दुआएं",
  },
  id: {
    toolJournalSub: "Foto, catatan perjalanan, sertifikat selesai ibadah, dan doa tersimpan",
  },
  kk: {
    toolJournalSub: "Фотосуреттер, жазбалар, аяқтау сертификаты және сақталған дұғалар",
  },
  ml: {
    toolJournalSub: "ഫോട്ടോകൾ, കുറിപ്പുകൾ, പൂർത്തീകരണ സർട്ടിഫിക്കറ്റ്, സേവ് ചെയ്ത ദുആകൾ",
  },
  ms: {
    toolJournalSub: "Foto, nota perjalanan, sijil tamat ibadat dan doa tersimpan",
  },
  ps: {
    toolJournalSub: "انځورونه، یادښتونه، د بشپړېدو سند او خوندي شوې دعاګانې",
  },
  ru: {
    toolJournalSub: "Фотографии, заметки, сертификат о завершении и сохранённые дуа",
  },
  sd: {
    toolJournalSub: "تصويرون، نوٽس، مڪمل ٿيڻ جو سرٽيفڪيٽ ۽ محفوظ ڪيل دعائون",
  },
  so: {
    toolJournalSub: "Sawirro, qoraallo, shahaadada dhammaystirka iyo ducooyinka la keydiyay",
  },
  sq: {
    toolJournalSub: "Foto, shënime, certifikatë përfundimi dhe dua të ruajtura",
  },
  sw: {
    toolJournalSub: "Picha, maelezo, cheti cha kukamilisha na du’a zilizohifadhiwa",
  },
  ta: {
    toolJournalSub: "புகைப்படங்கள், குறிப்புகள், நிறைவுச் சான்றிதழ் மற்றும் சேமித்த துஆக்கள்",
  },
  tr: {
    toolJournalSub: "Fotoğraflar, notlar, ibadet tamamlama sertifikası ve kaydedilen dualar",
  },
  ur: {
    toolJournalSub: "تصاویر، نوٹس، تکمیلِ عمرہ/حج کا سرٹیفکیٹ اور محفوظ کردہ دعائیں",
  },
  uz: {
    toolJournalSub: "Fotosuratlar, qaydlar, ziyorat sertifikati va saqlangan duolar",
  },
  zh: {
    toolJournalSub: "照片、笔记、完成证书以及收藏的祈祷词",
  },
};
