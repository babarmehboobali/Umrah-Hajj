/**
 * ISL fix r4 (CR-1): INTERNAL REVIEW FIXTURE. The strings that say Quran recitation / du'a audio is included, or credit
 * everyayah.com for it, moved unchanged from the 26 locales. Only the internal review build bundles the recordings
 * (owner decision 2026-12-08, item 1), so only it may say so; a release build gets the empty stub and shows the
 * `<key>Neutral` locale value (the same text without the recitation claim). Screens choose with recitationClaim().
 */
export const REVIEW_RECITATION_CLAIM_STRINGS: Record<string, Record<string, string>> = {
  ar: {
    toolOfflineContentSub: "خرائط مكة المكرمة والمدينة المنورة وتلاوة القرآن الكريم مدمجة في التطبيق",
    tawafStepSubtitle: "الخطوة {{step}} من 7 • عدّاد أشواط تلقائي + أدعية صوتية",
    packAttribution: "بيانات الخرائط © مساهمو OpenStreetMap (ODbL)، والمربعات من Protomaps. تلاوات الصوت من everyayah.com.",
    settingsLegalAttributionFooter: "SmartPath Apps. يعمل بدون شريحة أو إنترنت؛ ولا يتم رفع أي بيانات تدخلها. الإعلانات (عند ظهورها) مقدّمة من Google AdMob بعد موافقتك.\nبيانات الخرائط © مساهمو OpenStreetMap (ODbL) عبر Protomaps. تلاوة القرآن: الشيخ محمود خليل الحصري (everyayah.com).\nالبرمجيات مفتوحة المصدر: React Native وExpo وMapLibre وSkia وغيرها بموجب تراخيصها الخاصة.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/ar.ts.
    entitlementFreeFeatEssentials: "مواقيت الصلاة، القبلة، الأدعية بالتلاوة، الخرائط وبوابات الحرم بدون إنترنت",
  },
  az: {
    toolOfflineContentSub: "Məkkə və Mədinə xəritələri və Quran tilavəti tətbiqə daxildir",
    tawafStepSubtitle: "Addım {{step}} / 7 • Avtomatik dövrə sayğacı + dua səsi",
    packAttribution: "Xəritə məlumatları © OpenStreetMap töhfəçiləri (ODbL), plitələr Protomaps tərəfindən. Tilavət audiosu everyayah.com saytından.",
    settingsLegalAttributionFooter: "SmartPath Apps. SİM-kart və ya internet olmadan işləyir; daxil etdiyiniz heç bir məlumat yüklənmir. Reklamlar (göstərildikdə) razılıq seçiminizdən sonra Google AdMob vasitəsilə təqdim olunur.\nXəritə məlumatları © OpenStreetMap töhfəçiləri (ODbL), Protomaps vasitəsilə. Quran tilavəti: Şeyx Mahmud Xəlil Əl-Hüsəri (everyayah.com).\nAçıq mənbəli proqram təminatı: React Native, Expo, MapLibre, Skia və digərləri öz lisenziyaları altında.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/az.ts.
    entitlementFreeFeatEssentials: "Namaz vaxtları, Qiblə, tilavətli dualar, oflayn xəritələr və qapılar",
  },
  bn: {
    toolOfflineContentSub: "মক্কা ও মদিনার মানচিত্র এবং কুরআন তিলাওয়াত অ্যাপেই অন্তর্ভুক্ত রয়েছে",
    tawafStepSubtitle: "ধাপ {{step}} / ৭ • স্বয়ংক্রিয় চক্কর গণনা + দোয়ার অডিও",
    packAttribution: "মানচিত্রের তথ্য © OpenStreetMap অবদানকারী (ODbL), টাইলস Protomaps। তিলাওয়াতের অডিও everyayah.com থেকে।",
    settingsLegalAttributionFooter: "SmartPath Apps। সিম বা ইন্টারনেট ছাড়াই কাজ করে; আপনার দেওয়া কোনো তথ্য আপলোড করা হয় না। আপনার সম্মতির পর বিজ্ঞাপন (যদি দেখানো হয়) Google AdMob থেকে আসে।\nমানচিত্রের তথ্য © OpenStreetMap অবদানকারী (ODbL), Protomaps-এর মাধ্যমে। কুরআন তিলাওয়াত: শায়খ মাহমুদ খলিল আল-হুসারি (everyayah.com)।\nওপেন-সোর্স সফটওয়্যার: React Native, Expo, MapLibre, Skia এবং অন্যান্য নিজ নিজ লাইসেন্সের অধীনে।",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/bn.ts.
    entitlementFreeFeatEssentials: "নামাজের সময়, কিবলা, তিলাওয়াতসহ দুআ, অফলাইন মানচিত্র ও গেটসমূহ",
  },
  bs: {
    toolOfflineContentSub: "Mape Meke i Medine i učenje Kur'ana su uključeni u aplikaciju",
    tawafStepSubtitle: "Korak {{step}} od 7 • Automatski brojač krugova + audio dova",
    packAttribution: "Podaci mape © saradnici OpenStreetMap (ODbL), pločice Protomaps. Audio učenja s everyayah.com.",
    settingsLegalAttributionFooter: "SmartPath Apps. Radi bez SIM kartice i interneta; ništa što unesete ne šalje se na mrežu. Oglasi (kada se prikazuju) dolaze od Google AdMob nakon vašeg pristanka.\nPodaci mape © saradnici OpenStreetMap (ODbL) putem Protomaps. Učenje Kur'ana: šejh Mahmud Halil el-Husari (everyayah.com).\nSoftver otvorenog koda: React Native, Expo, MapLibre, Skia i drugi pod vlastitim licencama.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/bs.ts.
    entitlementFreeFeatEssentials: "Vaktija, Kibla, dove s učenjem, offline mape i kapije",
  },
  de: {
    toolOfflineContentSub: "Karten von Mekka & Medina sowie Koran-Rezitation sind in der App enthalten",
    tawafStepSubtitle: "Schritt {{step}} von 7 • Automatischer Rundenzähler + Du’a-Audio",
    packAttribution: "Kartendaten © OpenStreetMap-Mitwirkende (ODbL), Kacheln von Protomaps. Rezitations-Audio von everyayah.com.",
    settingsLegalAttributionFooter: "SmartPath Apps. Funktioniert ohne SIM oder Internet; nichts, was Sie eingeben, wird hochgeladen. Werbung (falls angezeigt) stammt nach Ihrer Einwilligung von Google AdMob.\nKartendaten © OpenStreetMap-Mitwirkende (ODbL) über Protomaps. Koran-Rezitation: Scheich Mahmoud Khalil Al-Husary (everyayah.com).\nOpen-Source-Software: React Native, Expo, MapLibre, Skia und weitere unter ihren jeweiligen Lizenzen.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/de.ts.
    entitlementFreeFeatEssentials: "Gebetszeiten, Qibla, Du’as mit Rezitation, Offline-Karten und Tore",
  },
  en: {
    toolOfflineContentSub: "Makkah & Madinah maps and Quran recitation are included in the app",
    tawafStepSubtitle: "Step {{step}} of 7 • Automatic round counter + du’a audio",
    packAttribution: "Map data © OpenStreetMap contributors (ODbL), tiles by Protomaps. Recitation audio from everyayah.com.",
    settingsLegalAttributionFooter: "SmartPath Apps. Works without SIM or internet; nothing you enter is uploaded. Ads (when shown) come from Google AdMob after your consent choice.\nMap data © OpenStreetMap contributors (ODbL) via Protomaps. Quran recitation: Sheikh Mahmoud Khalil Al-Husary (everyayah.com).\nOpen-source software: React Native, Expo, MapLibre, Skia and others under their own licences.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/en.ts.
    entitlementFreeFeatEssentials: "Prayer times, Qibla, du’as with recitation, offline maps and gates",
    // ISL fix r5 (CR-R5-1): the included-pack card for the recordings, moved unchanged from
    // src/engines/OfflinePackManager.ts (DEFAULT_PLATINUM_PACKS, id bundled-quran-recitation). English only, as before.
    bundledRecitationPackTitle: "Quran recitation (3 ayat)",
    bundledRecitationPackSubtitle: "Al-Baqarah 2:125, 2:158 and 2:201 recited by Sheikh Mahmoud Khalil Al-Husary, used in the Tawaf & Sa’i guide.",
  },
  es: {
    toolOfflineContentSub: "Los mapas de La Meca y Medina y la recitación del Corán están incluidos en la aplicación",
    tawafStepSubtitle: "Paso {{step}} de 7 • Contador automático de vueltas + audio de du'as",
    packAttribution: "Datos del mapa © colaboradores de OpenStreetMap (ODbL), teselas de Protomaps. Audio de recitación de everyayah.com.",
    settingsLegalAttributionFooter: "SmartPath Apps. Funciona sin SIM ni Internet; nada de lo que ingresas se sube a la nube. Los anuncios (cuando se muestran) provienen de Google AdMob tras tu elección de consentimiento.\nDatos del mapa © colaboradores de OpenStreetMap (ODbL) mediante Protomaps. Recitación del Corán: Sheij Mahmoud Khalil Al-Husary (everyayah.com).\nSoftware de código abierto: React Native, Expo, MapLibre, Skia y otros bajo sus propias licencias.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/es.ts.
    entitlementFreeFeatEssentials: "Horarios de oración, Qibla, du’as con recitación, mapas sin conexión y puertas",
  },
  fa: {
    toolOfflineContentSub: "نقشه‌های مکه مکرمه و مدینه منوره و تلاوت قرآن در برنامه گنجانده شده است",
    tawafStepSubtitle: "مرحله {{step}} از ۷ • شمارنده خودکار دور + صوت دعا",
    packAttribution: "داده‌های نقشه © مشارکت‌کنندگان OpenStreetMap ‏(ODbL)، کاشی‌ها از Protomaps. صدای تلاوت از everyayah.com.",
    settingsLegalAttributionFooter: "SmartPath Apps. بدون سیم‌کارت یا اینترنت کار می‌کند؛ هیچ‌یک از اطلاعات واردشده شما بارگذاری نمی‌شود. تبلیغات (در صورت نمایش) پس از انتخاب رضایت شما از Google AdMob نمایش داده می‌شوند.\nداده‌های نقشه © مشارکت‌کنندگان OpenStreetMap ‏(ODbL) از طریق Protomaps. تلاوت قرآن: شیخ محمود خلیل الحصری (everyayah.com).\nنرم‌افزارهای متن‌باز: React Native، Expo، MapLibre، Skia و موارد دیگر تحت مجوزهای خودشان.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/fa.ts.
    entitlementFreeFeatEssentials: "اوقات شرعی، قبله، دعاها با تلاوت، نقشه‌های آفلاین و باب‌های حرم",
  },
  fr: {
    toolOfflineContentSub: "Les cartes de La Mecque et Médine ainsi que la récitation du Coran sont incluses dans l'application",
    tawafStepSubtitle: "étape {{step}} sur 7 • Compteur automatique de tours + audio des du'as",
    packAttribution: "Données cartographiques © contributeurs OpenStreetMap (ODbL), tuiles par Protomaps. Audio des récitations par everyayah.com.",
    settingsLegalAttributionFooter: "SmartPath Apps. Fonctionne sans carte SIM ni Internet ; rien de ce que vous saisissez n’est envoyé en ligne. Les publicités (lorsqu’elles s’affichent) proviennent de Google AdMob selon votre choix de consentement.\nDonnées cartographiques © contributeurs OpenStreetMap (ODbL) via Protomaps. Récitation du Coran : Cheikh Mahmoud Khalil Al-Husary (everyayah.com).\nLogiciels open source : React Native, Expo, MapLibre, Skia et autres sous leurs licences respectives.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/fr.ts.
    entitlementFreeFeatEssentials: "Horaires de prière, Qibla, du’as avec récitation, cartes hors ligne et portes",
  },
  ha: {
    toolOfflineContentSub: "Taswirorin Makka da Madina da karatun Alƙur’ani suna cikin manhajar",
    tawafStepSubtitle: "Mataki na {{step}} cikin 7 • Mai ƙirga zagaye na atomatik + sautin addu’a",
    packAttribution: "Bayanan taswira © OpenStreetMap contributors (ODbL), tiles daga Protomaps. Sautin karatu daga everyayah.com.",
    settingsLegalAttributionFooter: "SmartPath Apps. Yana aiki ba tare da SIM ko intanet ba; babu abin da ka shigar da ake ɗorawa. Tallace-tallace (idan an nuna) suna fitowa daga Google AdMob bayan zaɓin amincewarka.\nBayanan taswira © OpenStreetMap contributors (ODbL) ta Protomaps. Karatun Alƙur’ani: Sheikh Mahmoud Khalil Al-Husary (everyayah.com).\nManhaja ta buɗaɗɗen lamba: React Native, Expo, MapLibre, Skia da sauransu a ƙarƙashin lasisinsu.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/ha.ts.
    entitlementFreeFeatEssentials: "Lokutan sallah, Alƙibla, addu'o'i da karatu, taswirori ba intanet da ƙofofi",
  },
  hi: {
    toolOfflineContentSub: "मक्का और मदीना के मानचित्र और क़ुरआन तिलावत ऐप में शामिल हैं",
    tawafStepSubtitle: "चरण {{step}} / 7 • स्वचालित चक्कर गणक + दुआ ऑडियो",
    packAttribution: "मानचित्र डेटा © OpenStreetMap योगदानकर्ता (ODbL), टाइल्स Protomaps द्वारा। तिलावत ऑडियो everyayah.com से।",
    settingsLegalAttributionFooter: "SmartPath Apps। सिम या इंटरनेट के बिना काम करता है; आपके द्वारा दर्ज कोई भी जानकारी अपलोड नहीं की जाती। आपकी सहमति के बाद विज्ञापन (जब दिखाए जाएं) Google AdMob से आते हैं।\nमानचित्र डेटा © OpenStreetMap योगदानकर्ता (ODbL), Protomaps के माध्यम से। क़ुरआन तिलावत: शेख महमूद ख़लील अल-हुसरी (everyayah.com)।\nओपन-सोर्स सॉफ़्टवेयर: React Native, Expo, MapLibre, Skia और अन्य अपने-अपने लाइसेंस के अधीन।",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/hi.ts.
    entitlementFreeFeatEssentials: "नमाज़ का समय, क़िबला, तिलावत सहित दुआएं, ऑफ़लाइन मानचित्र और गेट",
  },
  id: {
    toolOfflineContentSub: "Peta Mekah & Madinah serta murottal Al-Qur'an sudah tersedia di dalam aplikasi",
    tawafStepSubtitle: "Langkah {{step}} dari 7 • Penghitung putaran otomatis + audio doa",
    packAttribution: "Data peta © kontributor OpenStreetMap (ODbL), ubin oleh Protomaps. Audio bacaan dari everyayah.com.",
    settingsLegalAttributionFooter: "SmartPath Apps. Berfungsi tanpa SIM atau internet; apa pun yang Anda masukkan tidak diunggah. Iklan (jika ditampilkan) berasal dari Google AdMob sesuai pilihan persetujuan Anda.\nData peta © kontributor OpenStreetMap (ODbL) melalui Protomaps. Bacaan Al-Qur’an: Syekh Mahmoud Khalil Al-Husary (everyayah.com).\nPerangkat lunak sumber terbuka: React Native, Expo, MapLibre, Skia, dan lainnya di bawah lisensinya masing-masing.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/id.ts.
    entitlementFreeFeatEssentials: "Waktu shalat, Kiblat, doa beserta bacaan, peta luring, dan pintu masuk",
  },
  kk: {
    toolOfflineContentSub: "Мекке мен Мәдина карталары және Құран тиләуаты қолданбаға енгізілген",
    tawafStepSubtitle: "{{step}} / 7-қадам • Автоматты айналым есептегіші + дұға аудиосы",
    packAttribution: "Карта деректері © OpenStreetMap үлес қосушылары (ODbL), тайлдар Protomaps ұсынған. Тиләуат аудиосы everyayah.com сайтынан.",
    settingsLegalAttributionFooter: "SmartPath Apps. SIM-картасыз және интернетсіз жұмыс істейді; енгізген ешбір дерегіңіз ешқайда жүктелмейді. Жарнамалар (көрсетілген кезде) келісім таңдауыңыздан кейін Google AdMob арқылы беріледі.\nКарта деректері © OpenStreetMap үлес қосушылары (ODbL), Protomaps арқылы. Құран тиләуаты: Шейх Махмұд Халил Әл-Хусари (everyayah.com).\nАшық бастапқы кодты бағдарламалар: React Native, Expo, MapLibre, Skia және т.б. өз лицензиялары бойынша.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/kk.ts.
    entitlementFreeFeatEssentials: "Намаз уақыттары, Құбыла, тиләуаты бар дұғалар, офлайн карталар және қақпалар",
  },
  ml: {
    toolOfflineContentSub: "മക്ക, മദീന മാപ്പുകളും ഖുർആൻ പാരായണവും ആപ്പിൽ ഉൾപ്പെടുത്തിയിട്ടുണ്ട്",
    tawafStepSubtitle: "ഘട്ടം {{step}} / 7 • ഓട്ടോമാറ്റിക് റൗണ്ട് കൗണ്ടർ + ദുആ ഓഡിയോ",
    packAttribution: "മാപ്പ് ഡാറ്റ © OpenStreetMap സംഭാവകർ (ODbL), Protomaps ടൈലുകൾ. പാരായണ ഓഡിയോ everyayah.com-ൽ നിന്ന്.",
    settingsLegalAttributionFooter: "SmartPath Apps. സിം അല്ലെങ്കിൽ ഇന്റർനെറ്റ് ഇല്ലാതെ പ്രവർത്തിക്കുന്നു; നിങ്ങൾ നൽകുന്ന ഒന്നും അപ്‌ലോഡ് ചെയ്യില്ല. പരസ്യങ്ങൾ (കാണിക്കുമ്പോൾ) നിങ്ങളുടെ സമ്മതത്തിന് ശേഷം Google AdMob-ൽ നിന്ന് വരുന്നു.\nമാപ്പ് ഡാറ്റ © OpenStreetMap സംഭാവകർ (ODbL), Protomaps വഴി. ഖുർആൻ പാരായണം: ശൈഖ് മഹ്മൂദ് ഖലീൽ അൽ-ഹുസരി (everyayah.com).\nഓപ്പൺ സോഴ്‌സ് സോഫ്റ്റ്‌വെയർ: React Native, Expo, MapLibre, Skia എന്നിവയും മറ്റുള്ളവയും അതത് ലൈസൻസുകൾക്ക് കീഴിൽ.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/ml.ts.
    entitlementFreeFeatEssentials: "നമസ്കാര സമയങ്ങൾ, ഖിബ്‌ല, പാരായണത്തോടുകൂടിയ ദുആകൾ, ഓഫ്‌ലൈൻ മാപ്പുകൾ, ഗേറ്റുകൾ",
  },
  ms: {
    toolOfflineContentSub: "Peta Makkah & Madinah serta bacaan al-Quran tersedia dalam aplikasi",
    tawafStepSubtitle: "Langkah {{step}} daripada 7 • Pembilang pusingan automatik + audio doa",
    packAttribution: "Data peta © penyumbang OpenStreetMap (ODbL), jubin oleh Protomaps. Audio bacaan daripada everyayah.com.",
    settingsLegalAttributionFooter: "SmartPath Apps. Berfungsi tanpa SIM atau internet; apa-apa yang anda masukkan tidak dimuat naik. Iklan (apabila dipaparkan) datang daripada Google AdMob selepas pilihan persetujuan anda.\nData peta © penyumbang OpenStreetMap (ODbL) melalui Protomaps. Bacaan Al-Quran: Syeikh Mahmoud Khalil Al-Husary (everyayah.com).\nPerisian sumber terbuka: React Native, Expo, MapLibre, Skia dan lain-lain di bawah lesen masing-masing.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/ms.ts.
    entitlementFreeFeatEssentials: "Waktu solat, Kiblat, doa dengan bacaan, peta luar talian dan pintu masuk",
  },
  ps: {
    toolOfflineContentSub: "د مکې مکرمې او مدینې منورې نقشې او د قرآن کریم تلاوت په اپلیکیشن کې شامل دي",
    tawafStepSubtitle: "د ۷ څخه {{step}} پړاو • د شوطونو اتومات شمېرونکی + د دعا غږ",
    packAttribution: "د نقشې معلومات © د OpenStreetMap ونډه‌وال (ODbL)، ټایلونه د Protomaps له خوا. د تلاوت غږ له everyayah.com څخه.",
    settingsLegalAttributionFooter: "SmartPath Apps. پرته له سیم‌کارت یا انټرنیټ کار کوي؛ ستاسو هېڅ داخل شوي معلومات نه پورته کېږي. اعلانونه (کله چې ښودل کېږي) ستاسو د رضایت تر انتخاب وروسته د Google AdMob له خوا راځي.\nد نقشې معلومات © د OpenStreetMap ونډه‌وال (ODbL) د Protomaps له لارې. د قرآن تلاوت: شیخ محمود خلیل الحصري (everyayah.com).\nخلاصې سرچینې سافټویرونه: React Native، Expo، MapLibre، Skia او نور د خپلو جوازونو لاندې.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/ps.ts.
    entitlementFreeFeatEssentials: "د لمانځه وختونه، قبله، دعاګانې له تلاوت سره، آفلاین نقشې او دروازې",
  },
  ru: {
    toolOfflineContentSub: "Карты Мекки и Медины, а также чтение Корана уже встроены в приложение",
    tawafStepSubtitle: "Шаг {{step}} из 7 • Автосчётчик кругов + аудио дуа",
    packAttribution: "Данные карт © участники OpenStreetMap (ODbL), тайлы Protomaps. Аудио чтения Корана — everyayah.com.",
    settingsLegalAttributionFooter: "SmartPath Apps. Работает без SIM-карты и интернета; ничего из введённого не загружается в сеть. Реклама (если показывается) предоставляется Google AdMob после вашего согласия.\nДанные карт © участники OpenStreetMap (ODbL) через Protomaps. Чтение Корана: шейх Махмуд Халиль аль-Хусари (everyayah.com).\nПО с открытым исходным кодом: React Native, Expo, MapLibre, Skia и другие под их собственными лицензиями.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/ru.ts.
    entitlementFreeFeatEssentials: "Время намаза, Кибла, дуа с чтением, офлайн-карты и ворота",
  },
  sd: {
    toolOfflineContentSub: "مڪي شريف ۽ مديني شريف جا نقشا ۽ قرآن پاڪ جي تلاوت ايپ ۾ شامل آهي",
    tawafStepSubtitle: "مرحلو {{step}} / 7 • خودڪار چڪر ڳڻيندڙ + دعا آڊيو",
    packAttribution: "نقشي جي ڄاڻ © OpenStreetMap حصيدار (ODbL)، ٽائلس Protomaps پاران. تلاوت جو آواز everyayah.com تان.",
    settingsLegalAttributionFooter: "SmartPath Apps. بنا سم يا انٽرنيٽ جي ڪم ڪري ٿو؛ توهان جي داخل ڪيل ڪا به شيءِ اپلوڊ نٿي ٿئي. اشتهار (جڏهن ڏيکاريا وڃن) توهان جي رضامندي جي چونڊ کان پوءِ Google AdMob کان اچن ٿا.\nنقشي جي ڄاڻ © OpenStreetMap حصيدار (ODbL) Protomaps ذريعي. قرآن جي تلاوت: شيخ محمود خليل الحصري (everyayah.com).\nاوپن سورس سافٽ ويئر: React Native، Expo، MapLibre، Skia ۽ ٻيا پنهنجن لائسنسن تحت.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/sd.ts.
    entitlementFreeFeatEssentials: "نماز جا وقت، قبله، تلاوت سان گڏ دعائون، آف لائن نقشا ۽ دروازا",
  },
  so: {
    toolOfflineContentSub: "Khariidadaha Maka iyo Madiina iyo akhriska Qur'aanka ayaa ku jira barnaamijka",
    tawafStepSubtitle: "Tallaabada {{step}} ee 7 • Tiriye wareeg oo toos ah + codka ducada",
    packAttribution: "Xogta khariidadda © OpenStreetMap contributors (ODbL), tiles by Protomaps. Codka akhrinta waxaa laga helay everyayah.com.",
    settingsLegalAttributionFooter: "SmartPath Apps. Wuxuu u shaqeeyaa SIM iyo internet la'aan; waxba lama soo geliyo. Xayeysiisyada (marka la soo bandhigo) waxaa bixiya Google AdMob ka dib markaad doorato ogolaanshahaaga.\nXogta khariidadda © OpenStreetMap contributors (ODbL) iyada oo loo marayo Protomaps. Akhrinta Quraanka: Sheikh Mahmoud Khalil Al-Husary (everyayah.com).\nSoftware-ka furan: React Native, Expo, MapLibre, Skia iyo kuwa kale oo hoos yimaada shatiyadooda.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/so.ts.
    entitlementFreeFeatEssentials: "Waqtiyada salaadda, Qiblada, du’as leh akhris, khariidooyin offline ah iyo albaabada",
  },
  sq: {
    toolOfflineContentSub: "Hartat e Mekës dhe Medinës dhe këndimi i Kuranit janë të përfshira në aplikacion",
    tawafStepSubtitle: "Hapi {{step}} nga 7 • Numërues automatik i rrotullimeve + audio e duave",
    packAttribution: "Të dhënat e hartës © kontribuuesit e OpenStreetMap (ODbL), pllakat nga Protomaps. Audio e recitimit nga everyayah.com.",
    settingsLegalAttributionFooter: "SmartPath Apps. Punon pa SIM dhe pa internet; asgjë që shkruan nuk ngarkohet. Reklamat (kur shfaqen) vijnë nga Google AdMob pas pëlqimit tënd.\nTë dhënat e hartës © kontribuuesit e OpenStreetMap (ODbL) përmes Protomaps. Recitimi i Kuranit: Shejh Mahmud Khalil Al-Husary (everyayah.com).\nSoftuer me burim të hapur: React Native, Expo, MapLibre, Skia dhe të tjerë nën licencat e tyre.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/sq.ts.
    entitlementFreeFeatEssentials: "Kohët e namazit, Kibla, duatë me recitim, hartat offline dhe portat",
  },
  sw: {
    toolOfflineContentSub: "Ramani za Makka na Madina na kisomo cha Qur'ani vimejumuishwa kwenye programu",
    tawafStepSubtitle: "Hatua ya {{step}} kati ya 7 • Kihesabu mizunguko otomatiki + sauti ya du’a",
    packAttribution: "Data ya ramani © OpenStreetMap contributors (ODbL), tiles kutoka Protomaps. Sauti ya kisomo kutoka everyayah.com.",
    settingsLegalAttributionFooter: "SmartPath Apps. Hufanya kazi bila SIM wala intaneti; chochote unachoweka hakipakiwi. Matangazo (yakionyeshwa) hutoka kwa Google AdMob baada ya chaguo lako la idhini.\nData ya ramani © OpenStreetMap contributors (ODbL) kupitia Protomaps. Kisomo cha Qur’ani: Sheikh Mahmoud Khalil Al-Husary (everyayah.com).\nProgramu huria: React Native, Expo, MapLibre, Skia na nyinginezo chini ya leseni zao.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/sw.ts.
    entitlementFreeFeatEssentials: "Nyakati za swala, Qibla, du’a zenye kisomo, ramani za nje ya mtandao na malango",
  },
  ta: {
    toolOfflineContentSub: "மக்கா & மதீனா வரைபடங்கள் மற்றும் குர்ஆன் ஓதுதல் செயலியில் இணைக்கப்பட்டுள்ளன",
    tawafStepSubtitle: "படி {{step}} / 7 • தானியங்கி சுற்று எண்ணி + துஆ ஒலி",
    packAttribution: "வரைபடத் தரவு © OpenStreetMap பங்களிப்பாளர்கள் (ODbL), Protomaps டைல்ஸ். ஓதுதல் ஆடியோ everyayah.com இலிருந்து.",
    settingsLegalAttributionFooter: "SmartPath Apps. சிம் அல்லது இணையம் இல்லாமல் செயல்படும்; நீங்கள் உள்ளிடும் எதுவும் பதிவேற்றப்படாது. விளம்பரங்கள் (காட்டப்படும்போது) உங்கள் சம்மதத் தேர்வுக்குப் பிறகு Google AdMob இலிருந்து வரும்.\nவரைபடத் தரவு © OpenStreetMap பங்களிப்பாளர்கள் (ODbL), Protomaps வழியாக. குர்ஆன் ஓதுதல்: ஷேக் மஹ்மூத் கலீல் அல்-ஹுசாரி (everyayah.com).\nதிறந்த மூல மென்பொருள்: React Native, Expo, MapLibre, Skia மற்றும் பிற அவற்றின் சொந்த உரிமங்களின் கீழ்.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/ta.ts.
    entitlementFreeFeatEssentials: "தொழுகை நேரங்கள், கிப்லா, ஓதுதலுடன் துஆக்கள், ஆஃப்லைன் வரைபடங்கள் மற்றும் வாசல்கள்",
  },
  tr: {
    toolOfflineContentSub: "Mekke ve Medine haritaları ile Kur'an tilaveti uygulamaya dahildir",
    tawafStepSubtitle: "Adım {{step}} / 7 • Otomatik şavt sayacı + sesli dualar",
    packAttribution: "Harita verileri © OpenStreetMap katkıda bulunanları (ODbL), döşemeler Protomaps tarafından sağlanmıştır. Tilavet sesleri everyayah.com kaynaklıdır.",
    settingsLegalAttributionFooter: "SmartPath Apps. SIM kart veya internet olmadan çalışır; girdiğiniz hiçbir veri yüklenmez. Reklamlar (gösterildiğinde) onay tercihinizin ardından Google AdMob tarafından sunulur.\nHarita verileri © OpenStreetMap katkıda bulunanları (ODbL), Protomaps aracılığıyla. Kur’an tilaveti: Şeyh Mahmud Halil el-Husari (everyayah.com).\nAçık kaynaklı yazılımlar: kendi lisansları kapsamında React Native, Expo, MapLibre, Skia ve diğerleri.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/tr.ts.
    entitlementFreeFeatEssentials: "Namaz vakitleri, Kıble, tilavetli dualar, çevrimdışı haritalar ve kapılar",
  },
  ur: {
    toolOfflineContentSub: "مکہ مکرمہ اور مدینہ منورہ کے نقشے اور تلاوتِ قرآن ایپ میں شامل ہیں",
    tawafStepSubtitle: "مرحلہ {{step}} از 7 • خودکار چکر کاؤنٹر + آڈیو دعائیں",
    packAttribution: "نقشے کا ڈیٹا © OpenStreetMap شراکت دار (ODbL)، ٹائلز از Protomaps۔ تلاوت آڈیو از everyayah.com۔",
    settingsLegalAttributionFooter: "SmartPath Apps۔ سم یا انٹرنیٹ کے بغیر کام کرتا ہے؛ آپ کا درج کردہ کوئی بھی ڈیٹا اپ لوڈ نہیں ہوتا۔ اشتہارات (جب دکھائے جائیں) آپ کی رضامندی کے بعد Google AdMob سے آتے ہیں۔\nنقشے کا ڈیٹا © OpenStreetMap شراکت دار (ODbL) بذریعہ Protomaps۔ تلاوتِ قرآن: شیخ محمود خلیل الحصری (everyayah.com)۔\nاوپن سورس سافٹ ویئر: React Native، Expo، MapLibre، Skia اور دیگر اپنے اپنے لائسنس کے تحت۔",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/ur.ts.
    entitlementFreeFeatEssentials: "اوقاتِ نماز، قبلہ، تلاوت کے ساتھ دعائیں، آف لائن نقشے اور حرم کے دروازے",
  },
  uz: {
    toolOfflineContentSub: "Makka va Madina xaritalari hamda Qur’on tilovati ilovaga kiritilgan",
    tawafStepSubtitle: "{{step}} / 7-bosqich • Avtomatik aylanish hisoblagichi + duo audiosi",
    packAttribution: "Xarita ma’lumotlari © OpenStreetMap hissa qo‘shuvchilari (ODbL), tayllar Protomaps tomonidan. Tilovat audiosi everyayah.com saytidan.",
    settingsLegalAttributionFooter: "SmartPath Apps. SIM-karta yoki internetsiz ishlaydi; kiritgan ma’lumotlaringiz hech qayerga yuklanmaydi. Reklamalar (ko‘rsatilganda) roziligingizdan so‘ng Google AdMob orqali beriladi.\nXarita ma’lumotlari © OpenStreetMap hissa qo‘shuvchilari (ODbL), Protomaps orqali. Qur’on tilovati: Shayx Mahmud Xalil Al-Xusariy (everyayah.com).\nOchiq kodli dasturiy ta’minot: React Native, Expo, MapLibre, Skia va boshqalar o‘z litsenziyalari ostida.",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/uz.ts.
    entitlementFreeFeatEssentials: "Namoz vaqtlari, Qibla, tilovatli duolar, oflayn xaritalar va darvozalar",
  },
  zh: {
    toolOfflineContentSub: "应用内已包含麦加与麦地那地图及古兰经诵读",
    tawafStepSubtitle: "第 {{step}} 步（共 7 步）• 自动计圈 + 祈祷词音频",
    packAttribution: "地图数据 © OpenStreetMap contributors (ODbL)，瓦片由 Protomaps 提供。诵读音频来自 everyayah.com。",
    settingsLegalAttributionFooter: "SmartPath Apps。无需 SIM 卡或网络即可使用；您输入的内容不会被上传。广告（如显示）在您做出同意选择后由 Google AdMob 提供。\n地图数据 © OpenStreetMap contributors (ODbL)，由 Protomaps 提供。古兰经诵读：Sheikh Mahmoud Khalil Al-Husary (everyayah.com)。\n开源软件：React Native、Expo、MapLibre、Skia 等遵循各自许可证。",
    // ISL fix r5 (C-R5-H3): moved unchanged from src/i18n/locales/zh.ts.
    entitlementFreeFeatEssentials: "礼拜时间、朝向（Qibla）、带诵读的 Du'as、离线地图与闸门",
  },
};
