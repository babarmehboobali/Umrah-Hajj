import json
K="guide_fiqh_heading guide_fiqh_subtitle oemBatteryDefenseTitle errorBoundaryTitle tawafScreenTitle".split()
T={
'en':"Fiqh questions|Answers by madhhab · works offline|Keep the app running (ColorOS / OneUI / HyperOS)|Something went wrong|Umrah step by step",
'ar':"أسئلة فقهية|إجابات حسب المذهب · تعمل دون إنترنت|أبقِ التطبيق يعمل (ColorOS / OneUI / HyperOS)|حدث خطأ ما|العمرة خطوة بخطوة",
'az':"Fiqh sualları|Məzhəbə görə cavablar · oflayn işləyir|Tətbiqi işlək saxlayın (ColorOS / OneUI / HyperOS)|Nəsə səhv getdi|Addım-addım ümrə",
'bn':"ফিকহ প্রশ্ন|মাযহাব অনুযায়ী উত্তর · অফলাইনে চলে|অ্যাপ চালু রাখুন (ColorOS / OneUI / HyperOS)|কিছু একটা ভুল হয়েছে|ধাপে ধাপে উমরাহ",
'bs':"Fikhska pitanja|Odgovori po mezhebu · radi bez interneta|Neka aplikacija radi (ColorOS / OneUI / HyperOS)|Nešto nije u redu|Umra korak po korak",
'de':"Fiqh-Fragen|Antworten nach Madhhab · funktioniert offline|App aktiv halten (ColorOS / OneUI / HyperOS)|Etwas ist schiefgelaufen|Umrah Schritt für Schritt",
'es':"Preguntas de fiqh|Respuestas según el madhhab · funciona sin conexión|Mantén la app activa (ColorOS / OneUI / HyperOS)|Algo salió mal|La Umrah paso a paso",
'fa':"پرسش‌های فقهی|پاسخ بر اساس مذهب · بدون اینترنت|برنامه را فعال نگه دارید (ColorOS / OneUI / HyperOS)|مشکلی پیش آمد|عمره گام به گام",
'fr':"Questions de fiqh|Réponses selon le madhhab · fonctionne hors ligne|Garder l’app active (ColorOS / OneUI / HyperOS)|Un problème est survenu|La Omra étape par étape",
'ha':"Tambayoyin fiqhu|Amsoshi bisa mazhaba · yana aiki ba tare da intanet ba|Ci gaba da gudanar da manhaja (ColorOS / OneUI / HyperOS)|Wani abu ya faru ba daidai ba|Umrah mataki-mataki",
'hi':"फ़िक़्ह के सवाल|मसलक के अनुसार जवाब · ऑफ़लाइन चलता है|ऐप चालू रखें (ColorOS / OneUI / HyperOS)|कुछ गड़बड़ हो गई|उमराह क़दम-ब-क़दम",
'id':"Pertanyaan fikih|Jawaban menurut mazhab · bisa offline|Biarkan aplikasi tetap berjalan (ColorOS / OneUI / HyperOS)|Terjadi kesalahan|Umrah langkah demi langkah",
'kk':"Фиқһ сұрақтары|Мазһаб бойынша жауаптар · офлайн жұмыс істейді|Қолданбаны қосулы ұстаңыз (ColorOS / OneUI / HyperOS)|Бірдеңе дұрыс болмады|Умра қадам-қадаммен",
'ml':"ഫിഖ്ഹ് ചോദ്യങ്ങൾ|മദ്ഹബ് അനുസരിച്ചുള്ള ഉത്തരങ്ങൾ · ഓഫ്‌ലൈനായി പ്രവർത്തിക്കും|ആപ്പ് പ്രവർത്തിപ്പിച്ച് നിർത്തുക (ColorOS / OneUI / HyperOS)|എന്തോ പിശക് സംഭവിച്ചു|ഘട്ടം ഘട്ടമായി ഉംറ",
'ms':"Soalan fiqh|Jawapan mengikut mazhab · berfungsi luar talian|Pastikan apl terus berjalan (ColorOS / OneUI / HyperOS)|Ada sesuatu yang tidak kena|Umrah langkah demi langkah",
'ps':"فقهي پوښتنې|د مذهب له مخې ځوابونه · بې انټرنېټه کار کوي|اپ چالان وساتئ (ColorOS / OneUI / HyperOS)|یوه ستونزه رامنځته شوه|عمره ګام په ګام",
'ru':"Вопросы фикха|Ответы по мазхабу · работает офлайн|Не давайте системе закрывать приложение (ColorOS / OneUI / HyperOS)|Что-то пошло не так|Умра шаг за шагом",
'sd':"فقهي سوال|مذهب مطابق جواب · آف لائن ڪم ڪري ٿو|ايپ هلندڙ رکو (ColorOS / OneUI / HyperOS)|ڪجهه غلط ٿي ويو|عمرو قدم به قدم",
'so':"Su'aalaha fiqhiga|Jawaabo madhhab ahaan · wuxuu shaqeeyaa internet la'aan|Ka dhig app-ka mid shaqeynaya (ColorOS / OneUI / HyperOS)|Wax baa khaldamay|Cumrada tallaabo tallaabo",
'sq':"Pyetje fikhu|Përgjigje sipas medhhebit · punon pa internet|Mbaje aplikacionin aktiv (ColorOS / OneUI / HyperOS)|Diçka shkoi keq|Umreja hap pas hapi",
'sw':"Maswali ya fiqhi|Majibu kwa madhhab · inafanya kazi bila intaneti|Weka programu iendelee kufanya kazi (ColorOS / OneUI / HyperOS)|Kuna hitilafu imetokea|Umrah hatua kwa hatua",
'ta':"ஃபிக்ஹ் கேள்விகள்|மத்ஹப் வாரியான பதில்கள் · ஆஃப்லைனில் இயங்கும்|ஆப்பை இயங்க வையுங்கள் (ColorOS / OneUI / HyperOS)|ஏதோ தவறு நடந்தது|படிப்படியாக உம்ரா",
'tr':"Fıkıh soruları|Mezhebe göre cevaplar · çevrimdışı çalışır|Uygulamayı açık tutun (ColorOS / OneUI / HyperOS)|Bir sorun oluştu|Adım adım umre",
'ur':"فقہی سوالات|مسلک کے مطابق جوابات · بغیر انٹرنیٹ کام کرتا ہے|ایپ کو چلتا رکھیں (ColorOS / OneUI / HyperOS)|کچھ غلط ہو گیا|عمرہ قدم بہ قدم",
'uz':"Fiqh savollari|Mazhab bo‘yicha javoblar · oflayn ishlaydi|Ilovani ishlab turishini ta’minlang (ColorOS / OneUI / HyperOS)|Nimadir xato ketdi|Umra bosqichma-bosqich",
'zh':"教法问题|按教法学派解答 · 离线可用|保持应用运行（ColorOS / OneUI / HyperOS）|出了点问题|副朝分步指南",
}
out={}
for l,v in T.items():
    parts=v.split('|'); assert len(parts)==len(K),(l,len(parts))
    for k,p in zip(K,parts): out.setdefault(k,{})[l]=p
json.dump(out,open('tools/i18n/v11_3/batch4.json','w'),ensure_ascii=False,indent=1)
