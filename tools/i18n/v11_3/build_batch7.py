# v11.3.0 batch 7: short one-line Chats subtitles (the 11.2 ones were cut off on phones).
import json
K="chatsPhonesInRangeOne chatsPhonesInRangeMany chatsNoPhonesInRange chatsGroupsOfflineOne chatsGroupsOfflineMany chatsNoGroupsOffline".split()
T={
'en':"{count} phone nearby · no SIM needed|{count} phones nearby · no SIM needed|Messages send when a phone is nearby|{count} group · network off|{count} groups · network off|Works without internet",
'ar':"{count} هاتف قريب · دون شريحة|{count} هواتف قريبة · دون شريحة|تُرسل الرسائل عند اقتراب هاتف|{count} مجموعة · الشبكة متوقفة|{count} مجموعات · الشبكة متوقفة|يعمل دون إنترنت",
'az':"Yaxında {count} telefon · SIM lazım deyil|Yaxında {count} telefon · SIM lazım deyil|Mesajlar telefon yaxınlaşanda göndərilir|{count} qrup · şəbəkə sönülü|{count} qrup · şəbəkə sönülü|İnternetsiz işləyir",
'bn':"কাছে {count}টি ফোন · সিম লাগবে না|কাছে {count}টি ফোন · সিম লাগবে না|কাছে ফোন এলে মেসেজ যাবে|{count}টি গ্রুপ · নেটওয়ার্ক বন্ধ|{count}টি গ্রুপ · নেটওয়ার্ক বন্ধ|ইন্টারনেট ছাড়াই কাজ করে",
'bs':"{count} telefon u blizini · bez SIM-a|{count} telefona u blizini · bez SIM-a|Poruke idu kad je telefon u blizini|{count} grupa · mreža isključena|{count} grupa · mreža isključena|Radi bez interneta",
'de':"{count} Telefon in der Nähe · ohne SIM|{count} Telefone in der Nähe · ohne SIM|Nachrichten gehen raus, sobald ein Telefon nah ist|{count} Gruppe · Netzwerk aus|{count} Gruppen · Netzwerk aus|Funktioniert ohne Internet",
'es':"{count} teléfono cerca · sin SIM|{count} teléfonos cerca · sin SIM|Los mensajes salen cuando haya un teléfono cerca|{count} grupo · red apagada|{count} grupos · red apagada|Funciona sin internet",
'fa':"{count} گوشی نزدیک · بدون سیم‌کارت|{count} گوشی نزدیک · بدون سیم‌کارت|پیام‌ها وقتی گوشی‌ای نزدیک باشد ارسال می‌شوند|{count} گروه · شبکه خاموش|{count} گروه · شبکه خاموش|بدون اینترنت کار می‌کند",
'fr':"{count} téléphone à proximité · sans SIM|{count} téléphones à proximité · sans SIM|Les messages partent dès qu'un téléphone est proche|{count} groupe · réseau coupé|{count} groupes · réseau coupé|Fonctionne sans internet",
'ha':"Waya {count} kusa · ba sai SIM ba|Wayoyi {count} kusa · ba sai SIM ba|Saƙonni za su tafi idan waya ta zo kusa|Ƙungiya {count} · hanyar sadarwa a kashe|Ƙungiyoyi {count} · hanyar sadarwa a kashe|Yana aiki ba tare da intanet ba",
'hi':"पास में {count} फ़ोन · सिम नहीं चाहिए|पास में {count} फ़ोन · सिम नहीं चाहिए|फ़ोन पास आने पर मैसेज जाएँगे|{count} ग्रुप · नेटवर्क बंद|{count} ग्रुप · नेटवर्क बंद|इंटरनेट के बिना काम करता है",
'id':"{count} ponsel di dekat · tanpa SIM|{count} ponsel di dekat · tanpa SIM|Pesan terkirim saat ada ponsel di dekat|{count} grup · jaringan mati|{count} grup · jaringan mati|Berfungsi tanpa internet",
'kk':"Жақында {count} телефон · SIM керек емес|Жақында {count} телефон · SIM керек емес|Телефон жақындағанда хабарлар жіберіледі|{count} топ · желі өшірулі|{count} топ · желі өшірулі|Интернетсіз жұмыс істейді",
'ml':"സമീപം {count} ഫോൺ · സിം വേണ്ട|സമീപം {count} ഫോണുകൾ · സിം വേണ്ട|ഒരു ഫോൺ അടുത്തെത്തുമ്പോൾ സന്ദേശങ്ങൾ പോകും|{count} ഗ്രൂപ്പ് · നെറ്റ്‌വർക്ക് ഓഫ്|{count} ഗ്രൂപ്പുകൾ · നെറ്റ്‌വർക്ക് ഓഫ്|ഇന്റർനെറ്റ് ഇല്ലാതെ പ്രവർത്തിക്കും",
'ms':"{count} telefon berdekatan · tanpa SIM|{count} telefon berdekatan · tanpa SIM|Mesej dihantar apabila ada telefon berdekatan|{count} kumpulan · rangkaian dimatikan|{count} kumpulan · rangkaian dimatikan|Berfungsi tanpa internet",
'ps':"{count} تلیفون نږدې · سیم ته اړتیا نشته|{count} تلیفونونه نږدې · سیم ته اړتیا نشته|پیغامونه هغه وخت ځي چې تلیفون نږدې شي|{count} ډله · شبکه بنده|{count} ډلې · شبکه بنده|له انټرنیټ پرته کار کوي",
'ru':"{count} телефон рядом · без SIM|Телефонов рядом: {count} · без SIM|Сообщения уйдут, когда рядом будет телефон|Групп: {count} · сеть выключена|Групп: {count} · сеть выключена|Работает без интернета",
'sd':"{count} فون ويجهو · سم جي ضرورت ناهي|{count} فون ويجهو · سم جي ضرورت ناهي|فون ويجهو اچڻ تي پيغام موڪليا ويندا|{count} گروپ · نيٽ ورڪ بند|{count} گروپ · نيٽ ورڪ بند|انٽرنيٽ کان سواءِ ڪم ڪري ٿو",
'so':"{count} taleefan oo dhow · SIM looma baahna|{count} taleefan oo dhow · SIM looma baahna|Fariimuhu way baxayaan marka taleefan dhow yahay|{count} koox · shabakaddu way dansan tahay|{count} kooxood · shabakaddu way dansan tahay|Wuxuu shaqeeyaa internet la'aan",
'sq':"{count} telefon pranë · pa SIM|{count} telefona pranë · pa SIM|Mesazhet dërgohen kur një telefon është pranë|{count} grup · rrjeti i fikur|{count} grupe · rrjeti i fikur|Funksionon pa internet",
'sw':"Simu {count} karibu · hakuna SIM|Simu {count} karibu · hakuna SIM|Ujumbe utatumwa simu ikiwa karibu|Kikundi {count} · mtandao umezimwa|Vikundi {count} · mtandao umezimwa|Inafanya kazi bila intaneti",
'ta':"அருகில் {count} ஃபோன் · சிம் தேவையில்லை|அருகில் {count} ஃபோன்கள் · சிம் தேவையில்லை|ஃபோன் அருகில் வந்ததும் செய்திகள் செல்லும்|{count} குழு · நெட்வொர்க் அணைப்பு|{count} குழுக்கள் · நெட்வொர்க் அணைப்பு|இணையம் இல்லாமல் இயங்கும்",
'tr':"Yakında {count} telefon · SIM gerekmez|Yakında {count} telefon · SIM gerekmez|Mesajlar bir telefon yaklaşınca gider|{count} grup · ağ kapalı|{count} grup · ağ kapalı|İnternetsiz çalışır",
'ur':"{count} فون قریب · سم کی ضرورت نہیں|{count} فون قریب · سم کی ضرورت نہیں|فون قریب آنے پر پیغامات چلے جائیں گے|{count} گروپ · نیٹ ورک بند|{count} گروپ · نیٹ ورک بند|انٹرنیٹ کے بغیر کام کرتا ہے",
'uz':"Yaqinda {count} telefon · SIM shart emas|Yaqinda {count} telefon · SIM shart emas|Telefon yaqinlashganda xabarlar yuboriladi|{count} guruh · tarmoq o‘chiq|{count} guruh · tarmoq o‘chiq|Internetsiz ishlaydi",
'zh':"附近 {count} 部手机 · 无需 SIM 卡|附近 {count} 部手机 · 无需 SIM 卡|附近有手机时消息会自动发出|{count} 个群组 · 网络已关闭|{count} 个群组 · 网络已关闭|无需网络即可使用",
}
assert len(T)==26
out={}
for l,v in T.items():
    parts=v.split('|'); assert len(parts)==len(K),l
    for k,p in zip(K,parts): out.setdefault(k,{})[l]=p
json.dump(out,open('tools/i18n/v11_3/batch7.json','w'),ensure_ascii=False,indent=1)
