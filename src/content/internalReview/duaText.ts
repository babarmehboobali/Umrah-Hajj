/**
 * ISL fix r2 (R2-1): INTERNAL REVIEW FIXTURE. The du'a Arabic, transliteration and the hand-entered English and Urdu
 * meanings (drafts), moved unchanged from src/data/ritualDuas.ts (RITUAL_DUAS). AWAITING RELIGIOUS REVIEW; not approved
 * user guidance. Release builds never contain this file: metro.config.js resolves src/content/internalReview to an
 * empty stub, and an approved item reaches a release build only through src/content/approvedContent.ts.
 */
export interface ReviewDuaText {
  arabic: string;
  transliteration: string;
  translationEn: string;
  translationUr: string;
}

export const REVIEW_DUA_TEXT: Record<string, ReviewDuaText> = {
  'tawaf-istilam': {
    arabic: 'بِسْمِ اللَّهِ، وَاللَّهُ أَكْبَرُ',
    transliteration: 'Bismillahi, wallahu Akbar',
    translationEn: 'In the name of Allah, and Allah is the Greatest.',
    translationUr: 'اللہ کے نام سے، اور اللہ سب سے بڑا ہے۔',
  },
  'tawaf-yemeni': {
    arabic: 'رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ',
    transliteration: 'Rabbana atina fid-dunya hasanatan wa fil-akhirati hasanatan wa qina ‘adhaban-nar',
    translationEn: 'Our Lord, grant us good in this world and good in the Hereafter, and protect us from the punishment of the Fire.',
    translationUr: 'اے ہمارے رب! ہمیں دنیا میں بھلائی دے اور آخرت میں بھی بھلائی دے، اور ہمیں آگ کے عذاب سے بچا۔',
  },
  'maqam-ibrahim-ayah': {
    arabic: 'وَاتَّخِذُوا مِن مَّقَامِ إِبْرَاهِيمَ مُصَلًّى',
    transliteration: 'Wattakhidhu min maqami Ibrahima musalla',
    translationEn: 'And take the Station of Ibrahim as a place of prayer.',
    translationUr: 'اور مقامِ ابراہیم کو نماز کی جگہ بناؤ۔',
  },
  'zamzam-dua': {
    arabic: 'اللَّهُمَّ إِنِّي أَسْأَلُكَ عِلْمًا نَافِعًا، وَرِزْقًا وَاسِعًا، وَشِفَاءً مِنْ كُلِّ دَاءٍ',
    transliteration: 'Allahumma inni as’aluka ‘ilman nafi’an, wa rizqan wasi’an, wa shifa’an min kulli da’',
    translationEn: 'O Allah, I ask You for beneficial knowledge, abundant provision, and healing from every illness.',
    translationUr: 'اے اللہ! میں تجھ سے نفع بخش علم، کشادہ رزق اور ہر بیماری سے شفا مانگتا ہوں۔',
  },
  'sai-safa': {
    arabic: 'إِنَّ الصَّفَا وَالْمَرْوَةَ مِنْ شَعَائِرِ اللَّهِ',
    transliteration: 'Innas-Safa wal-Marwata min sha’a’irillah',
    translationEn: 'Indeed, Safa and Marwa are among the symbols of Allah.',
    translationUr: 'بے شک صفا اور مروہ اللہ کی نشانیوں میں سے ہیں۔',
  },
  'sai-green-lights': {
    arabic: 'رَبِّ اغْفِرْ وَارْحَمْ، وَأَنْتَ الأَعَزُّ الأَكْرَمُ',
    transliteration: 'Rabbighfir warham, wa antal-A’azzul-Akram',
    translationEn: 'My Lord, forgive and have mercy, for You are the Most Mighty, the Most Generous.',
    translationUr: 'اے میرے رب! معاف فرما اور رحم فرما، بے شک تو سب سے زیادہ عزت والا اور کرم والا ہے۔',
  },
  'talbiyah': {
    arabic: 'لَبَّيْكَ اللَّهُمَّ لَبَّيْكَ، لَبَّيْكَ لَا شَرِيكَ لَكَ لَبَّيْكَ، إِنَّ الْحَمْدَ وَالنِّعْمَةَ لَكَ وَالْمُلْكَ، لَا شَرِيكَ لَكَ',
    transliteration: "Labbaik Allahumma labbaik, labbaika la sharika laka labbaik, innal-hamda wan-ni'mata laka wal-mulk, la sharika lak",
    translationEn: 'Here I am, O Allah, here I am. Here I am, You have no partner, here I am. All praise, blessings and dominion are Yours. You have no partner.',
    translationUr: 'حاضر ہوں اے اللہ، میں حاضر ہوں۔ حاضر ہوں، تیرا کوئی شریک نہیں، میں حاضر ہوں۔ بے شک ساری تعریف، نعمت اور بادشاہی تیری ہے، تیرا کوئی شریک نہیں۔',
  },
  'niyyah-umrah': {
    arabic: 'لَبَّيْكَ اللَّهُمَّ عُمْرَةً',
    transliteration: "Labbaik Allahumma 'umrah",
    translationEn: 'Here I am, O Allah, for Umrah.',
    translationUr: 'حاضر ہوں اے اللہ، عمرہ کے لیے۔',
  },
  'niyyah-hajj': {
    arabic: 'لَبَّيْكَ اللَّهُمَّ حَجًّا',
    transliteration: 'Labbaik Allahumma hajjan',
    translationEn: 'Here I am, O Allah, for Hajj.',
    translationUr: 'حاضر ہوں اے اللہ، حج کے لیے۔',
  },
  'enter-masjid': {
    arabic: 'بِسْمِ اللَّهِ، وَالصَّلَاةُ وَالسَّلَامُ عَلَى رَسُولِ اللَّهِ، اللَّهُمَّ افْتَحْ لِي أَبْوَابَ رَحْمَتِكَ',
    transliteration: "Bismillah, was-salatu was-salamu 'ala Rasulillah. Allahummaftah li abwaba rahmatik",
    translationEn: 'In the name of Allah, and peace and blessings be upon the Messenger of Allah. O Allah, open for me the doors of Your mercy.',
    translationUr: 'اللہ کے نام سے، اور درود و سلام ہو اللہ کے رسول پر۔ اے اللہ! میرے لیے اپنی رحمت کے دروازے کھول دے۔',
  },
  'leave-masjid': {
    arabic: 'بِسْمِ اللَّهِ، وَالصَّلَاةُ وَالسَّلَامُ عَلَى رَسُولِ اللَّهِ، اللَّهُمَّ إِنِّي أَسْأَلُكَ مِنْ فَضْلِكَ',
    transliteration: "Bismillah, was-salatu was-salamu 'ala Rasulillah. Allahumma inni as'aluka min fadlik",
    translationEn: 'In the name of Allah, and peace and blessings be upon the Messenger of Allah. O Allah, I ask You of Your bounty.',
    translationUr: 'اللہ کے نام سے، اور درود و سلام ہو اللہ کے رسول پر۔ اے اللہ! میں تجھ سے تیرا فضل مانگتا ہوں۔',
  },
  'kaaba-accept': {
    arabic: 'رَبَّنَا تَقَبَّلْ مِنَّا إِنَّكَ أَنْتَ السَّمِيعُ الْعَلِيمُ',
    transliteration: "Rabbana taqabbal minna innaka antas-Sami'ul-'Alim",
    translationEn: 'Our Lord, accept this from us. You are the All-Hearing, the All-Knowing.',
    translationUr: 'اے ہمارے رب! ہم سے قبول فرما، بے شک تو سننے والا، جاننے والا ہے۔',
  },
  'safa-dhikr': {
    arabic: 'اللَّهُ أَكْبَرُ، اللَّهُ أَكْبَرُ، اللَّهُ أَكْبَرُ، لَا إِلَهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ، لَا إِلَهَ إِلَّا اللَّهُ وَحْدَهُ، أَنْجَزَ وَعْدَهُ، وَنَصَرَ عَبْدَهُ، وَهَزَمَ الْأَحْزَابَ وَحْدَهُ',
    transliteration: "Allahu Akbar (x3). La ilaha illallahu wahdahu la sharika lah, lahul-mulku wa lahul-hamd, wa huwa 'ala kulli shay'in qadir. La ilaha illallahu wahdah, anjaza wa'dah, wa nasara 'abdah, wa hazamal-ahzaba wahdah",
    translationEn: 'Allah is the Greatest (3 times). None has the right to be worshipped but Allah alone, without partner; His is the dominion and His is the praise, and He is able to do all things. None has the right to be worshipped but Allah alone; He fulfilled His promise, aided His servant and alone defeated the confederates.',
    translationUr: 'اللہ سب سے بڑا ہے (تین بار)۔ اللہ کے سوا کوئی معبود نہیں، وہ اکیلا ہے، اس کا کوئی شریک نہیں، اسی کی بادشاہی ہے اور اسی کی تعریف، اور وہ ہر چیز پر قادر ہے۔ اللہ کے سوا کوئی معبود نہیں، وہ اکیلا ہے، اس نے اپنا وعدہ پورا کیا، اپنے بندے کی مدد کی اور اکیلے ہی لشکروں کو شکست دی۔',
  },
  'arafah-best': {
    arabic: 'لَا إِلَهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ، وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ',
    transliteration: "La ilaha illallahu wahdahu la sharika lah, lahul-mulku wa lahul-hamd, wa huwa 'ala kulli shay'in qadir",
    translationEn: 'None has the right to be worshipped but Allah alone, without partner. His is the dominion and His is the praise, and He is able to do all things.',
    translationUr: 'اللہ کے سوا کوئی معبود نہیں، وہ اکیلا ہے، اس کا کوئی شریک نہیں، اسی کی بادشاہی ہے اور اسی کی تعریف ہے، اور وہ ہر چیز پر قادر ہے۔',
  },
  'arafah-afw': {
    arabic: 'اللَّهُمَّ إِنَّكَ عَفُوٌّ تُحِبُّ الْعَفْوَ فَاعْفُ عَنِّي',
    transliteration: "Allahumma innaka 'afuwwun tuhibbul-'afwa fa'fu 'anni",
    translationEn: 'O Allah, You are Pardoning and love to pardon, so pardon me.',
    translationUr: 'اے اللہ! تو معاف کرنے والا ہے، معافی کو پسند کرتا ہے، پس مجھے معاف فرما دے۔',
  },
  'istighfar-sayyid': {
    arabic: 'اللَّهُمَّ أَنْتَ رَبِّي لَا إِلَهَ إِلَّا أَنْتَ، خَلَقْتَنِي وَأَنَا عَبْدُكَ، وَأَنَا عَلَى عَهْدِكَ وَوَعْدِكَ مَا اسْتَطَعْتُ، أَعُوذُ بِكَ مِنْ شَرِّ مَا صَنَعْتُ، أَبُوءُ لَكَ بِنِعْمَتِكَ عَلَيَّ، وَأَبُوءُ بِذَنْبِي فَاغْفِرْ لِي، فَإِنَّهُ لَا يَغْفِرُ الذُّنُوبَ إِلَّا أَنْتَ',
    transliteration: "Allahumma anta Rabbi la ilaha illa ant, khalaqtani wa ana 'abduk, wa ana 'ala 'ahdika wa wa'dika mastata't, a'udhu bika min sharri ma sana't, abu'u laka bini'matika 'alayya, wa abu'u bidhanbi faghfir li, fa innahu la yaghfirudh-dhunuba illa ant",
    translationEn: 'O Allah, You are my Lord; none has the right to be worshipped but You. You created me and I am Your servant, and I keep Your covenant and promise as best I can. I seek refuge in You from the evil I have done. I acknowledge Your favour upon me and I acknowledge my sin, so forgive me, for none forgives sins but You.',
    translationUr: 'اے اللہ! تو میرا رب ہے، تیرے سوا کوئی معبود نہیں۔ تو نے مجھے پیدا کیا اور میں تیرا بندہ ہوں، اور میں اپنی طاقت کے مطابق تیرے عہد اور وعدے پر قائم ہوں۔ میں اپنے کیے کے شر سے تیری پناہ مانگتا ہوں۔ میں تیری نعمتوں کا اقرار کرتا ہوں اور اپنے گناہ کا اعتراف کرتا ہوں، پس مجھے بخش دے، کیونکہ تیرے سوا کوئی گناہوں کو نہیں بخشتا۔',
  },
  'muzdalifah-dhikr': {
    arabic: 'فَإِذَا أَفَضْتُم مِّنْ عَرَفَاتٍ فَاذْكُرُوا اللَّهَ عِندَ الْمَشْعَرِ الْحَرَامِ',
    transliteration: "Fa idha afadtum min 'Arafatin fadhkurullaha 'indal-Mash'aril-Haram",
    translationEn: "When you depart from Arafat, remember Allah at al-Mash'ar al-Haram.",
    translationUr: "جب تم عرفات سے لوٹو تو مشعرِ حرام کے پاس اللہ کو یاد کرو۔",
  },
  'jamarat-takbir': {
    arabic: 'اللَّهُ أَكْبَرُ',
    transliteration: 'Allahu Akbar',
    translationEn: "Allah is the Greatest.",
    translationUr: "اللہ سب سے بڑا ہے۔",
  },
  'sacrifice': {
    arabic: 'بِسْمِ اللَّهِ وَاللَّهُ أَكْبَرُ',
    transliteration: 'Bismillahi wallahu Akbar',
    translationEn: 'In the name of Allah, and Allah is the Greatest.',
    translationUr: 'اللہ کے نام سے، اور اللہ سب سے بڑا ہے۔',
  },
  'takbir-tashreeq': {
    arabic: 'اللَّهُ أَكْبَرُ، اللَّهُ أَكْبَرُ، لَا إِلَهَ إِلَّا اللَّهُ، وَاللَّهُ أَكْبَرُ، اللَّهُ أَكْبَرُ، وَلِلَّهِ الْحَمْدُ',
    transliteration: 'Allahu Akbar, Allahu Akbar, la ilaha illallah, wallahu Akbar, Allahu Akbar, wa lillahil-hamd',
    translationEn: 'Allah is the Greatest, Allah is the Greatest, none has the right to be worshipped but Allah. Allah is the Greatest, Allah is the Greatest, and to Allah belongs all praise.',
    translationUr: 'اللہ سب سے بڑا ہے، اللہ سب سے بڑا ہے، اللہ کے سوا کوئی معبود نہیں، اللہ سب سے بڑا ہے، اللہ سب سے بڑا ہے، اور ساری تعریف اللہ کے لیے ہے۔',
  },
  'salam-prophet': {
    arabic: 'السَّلَامُ عَلَيْكَ يَا رَسُولَ اللَّهِ، السَّلَامُ عَلَيْكَ يَا أَبَا بَكْرٍ، السَّلَامُ عَلَيْكَ يَا عُمَرُ',
    transliteration: "As-salamu 'alaika ya Rasulallah, as-salamu 'alaika ya Aba Bakr, as-salamu 'alaika ya 'Umar",
    translationEn: 'Peace be upon you, O Messenger of Allah. Peace be upon you, O Abu Bakr. Peace be upon you, O Umar.',
    translationUr: 'آپ پر سلام ہو اے اللہ کے رسول۔ آپ پر سلام ہو اے ابو بکر۔ آپ پر سلام ہو اے عمر۔',
  },
  'visit-graves': {
    arabic: 'السَّلَامُ عَلَيْكُمْ أَهْلَ الدِّيَارِ مِنَ الْمُؤْمِنِينَ وَالْمُسْلِمِينَ، وَإِنَّا إِنْ شَاءَ اللَّهُ بِكُمْ لَلَاحِقُونَ، أَسْأَلُ اللَّهَ لَنَا وَلَكُمُ الْعَافِيَةَ',
    transliteration: "As-salamu 'alaikum ahlad-diyari minal-mu'minina wal-muslimin, wa inna in sha' Allahu bikum lalahiqun, as'alullaha lana wa lakumul-'afiyah",
    translationEn: 'Peace be upon you, O dwellers of these abodes, believers and Muslims. We will, if Allah wills, join you. I ask Allah for well-being for us and for you.',
    translationUr: 'تم پر سلام ہو اے ان گھروں کے رہنے والو، مومنو اور مسلمانو! ہم بھی ان شاء اللہ تم سے ملنے والے ہیں۔ میں اللہ سے اپنے اور تمہارے لیے عافیت مانگتا ہوں۔',
  },
  'travel': {
    arabic: 'سُبْحَانَ الَّذِي سَخَّرَ لَنَا هَذَا وَمَا كُنَّا لَهُ مُقْرِنِينَ، وَإِنَّا إِلَى رَبِّنَا لَمُنْقَلِبُونَ',
    transliteration: "Subhanalladhi sakhkhara lana hadha wa ma kunna lahu muqrinin, wa inna ila Rabbina lamunqalibun",
    translationEn: "Glory be to the One who has subjected this to us, and we could not have brought it under our control. And to our Lord we will surely return.",
    translationUr: 'پاک ہے وہ ذات جس نے اسے ہمارے لیے مسخر کر دیا، ورنہ ہم اسے قابو میں لانے والے نہ تھے، اور بے شک ہم اپنے رب کی طرف لوٹنے والے ہیں۔',
  },
  'hasbunallah': {
    arabic: 'حَسْبُنَا اللَّهُ وَنِعْمَ الْوَكِيلُ',
    transliteration: "Hasbunallahu wa ni'mal-wakil",
    translationEn: 'Allah is sufficient for us, and He is the best disposer of affairs.',
    translationUr: 'ہمیں اللہ کافی ہے اور وہ بہترین کارساز ہے۔',
  },
  'yunus': {
    arabic: 'لَا إِلَهَ إِلَّا أَنْتَ سُبْحَانَكَ إِنِّي كُنْتُ مِنَ الظَّالِمِينَ',
    transliteration: 'La ilaha illa anta subhanaka inni kuntu minaz-zalimin',
    translationEn: 'There is no god but You, glory be to You; I have indeed been of the wrongdoers.',
    translationUr: 'تیرے سوا کوئی معبود نہیں، تو پاک ہے، بے شک میں ہی ظالموں میں سے تھا۔',
  },
  'steadfast-heart': {
    arabic: 'رَبَّنَا لَا تُزِغْ قُلُوبَنَا بَعْدَ إِذْ هَدَيْتَنَا وَهَبْ لَنَا مِن لَّدُنكَ رَحْمَةً إِنَّكَ أَنتَ الْوَهَّابُ',
    transliteration: "Rabbana la tuzigh qulubana ba'da idh hadaitana wa hab lana min ladunka rahmah, innaka antal-Wahhab",
    translationEn: 'Our Lord, do not let our hearts deviate after You have guided us, and grant us mercy from Yourself. You are the Bestower.',
    translationUr: 'اے ہمارے رب! ہدایت دینے کے بعد ہمارے دلوں کو ٹیڑھا نہ کر اور ہمیں اپنے پاس سے رحمت عطا فرما، بے شک تو بہت عطا کرنے والا ہے۔',
  },
  'parents': {
    arabic: 'رَّبِّ ارْحَمْهُمَا كَمَا رَبَّيَانِي صَغِيرًا',
    transliteration: 'Rabbirhamhuma kama rabbayani saghira',
    translationEn: 'My Lord, have mercy on them as they raised me when I was small.',
    translationUr: 'اے میرے رب! ان دونوں پر رحم فرما جیسے انہوں نے بچپن میں میری پرورش کی۔',
  },
};
