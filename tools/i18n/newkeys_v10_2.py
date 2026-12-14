# v10.2 new keys (elderly listening, chats, counter undo, du'as). Machine-translated except en; see DECISIONS.
K = ['chatsTitle','groupChat','listen','playAgain','nextMessage','slowPlayback','phoneToEar','loudspeaker','replyByVoice','undoRound','allDuas','voiceWaiting']
T = {
'en': ['Chats','Group chat','Listen','Play again','Next message','Slow 0.75×','Phone to ear','Loudspeaker','Hold to reply by voice','−1 Undo',"All du'as",'voice messages waiting'],
'ar': ['المحادثات','محادثة المجموعة','استمع','أعد التشغيل','الرسالة التالية','ببطء ‎0.75×','الهاتف على الأذن','مكبر الصوت','اضغط مطولاً للرد بالصوت','‎−1 تراجع','كل الأدعية','رسائل صوتية تنتظر'],
'ur': ['چیٹس','گروپ چیٹ','سنیں','دوبارہ چلائیں','اگلا پیغام','آہستہ ‎0.75×','فون کان سے لگائیں','لاؤڈ اسپیکر','آواز سے جواب کے لیے دبائے رکھیں','‎−1 واپس','تمام دعائیں','صوتی پیغامات منتظر'],
'fa': ['گفتگوها','گفتگوی گروه','گوش کن','پخش دوباره','پیام بعدی','آهسته ‎0.75×','گوشی کنار گوش','بلندگو','برای پاسخ صوتی نگه دارید','‎−1 برگرداندن','همه دعاها','پیام صوتی در انتظار'],
'ps': ['چیټونه','ګروپي چیټ','واورئ','بیا غږول','بل پیغام','ورو ‎0.75×','تلیفون غوږ ته','لوډسپیکر','د غږیز ځواب لپاره ونیسئ','‎−1 بېرته','ټولې دعاګانې','غږیز پیغامونه په تمه'],
'sd': ['چيٽون','گروپ چيٽ','ٻڌو','ٻيهر هلايو','ايندڙ پيغام','آهستي ‎0.75×','فون ڪن سان','لائوڊ اسپيڪر','آواز سان جواب لاءِ دٻائي رکو','‎−1 واپس','سڀ دعائون','آوازي پيغام انتظار ۾'],
'id': ['Obrolan','Obrolan grup','Dengarkan','Putar lagi','Pesan berikutnya','Pelan 0,75×','Telepon ke telinga','Pengeras suara','Tahan untuk balas suara','−1 Batal',"Semua doa",'pesan suara menunggu'],
'ms': ['Sembang','Sembang kumpulan','Dengar','Main semula','Mesej seterusnya','Perlahan 0.75×','Telefon ke telinga','Pembesar suara','Tahan untuk balas suara','−1 Batal','Semua doa','mesej suara menunggu'],
'bn': ['চ্যাট','গ্রুপ চ্যাট','শুনুন','আবার চালান','পরের বার্তা','ধীরে 0.75×','ফোন কানে','লাউডস্পিকার','ভয়েসে উত্তর দিতে চেপে ধরুন','−1 বাতিল','সব দোয়া','ভয়েস বার্তা অপেক্ষায়'],
'tr': ['Sohbetler','Grup sohbeti','Dinle','Tekrar oynat','Sonraki mesaj','Yavaş 0,75×','Telefonu kulağa','Hoparlör','Sesle yanıt için basılı tut','−1 Geri al','Tüm dualar','sesli mesaj bekliyor'],
'fr': ['Discussions','Discussion de groupe','Écouter','Rejouer','Message suivant','Lent 0,75×',"Téléphone à l'oreille",'Haut-parleur','Maintenir pour répondre à la voix','−1 Annuler','Toutes les invocations','messages vocaux en attente'],
'de': ['Chats','Gruppenchat','Anhören','Nochmal abspielen','Nächste Nachricht','Langsam 0,75×','Telefon ans Ohr','Lautsprecher','Halten für Sprachantwort','−1 Rückgängig',"Alle Du'as",'Sprachnachrichten warten'],
'es': ['Chats','Chat de grupo','Escuchar','Reproducir otra vez','Siguiente mensaje','Lento 0,75×','Teléfono al oído','Altavoz','Mantén para responder con voz','−1 Deshacer','Todas las súplicas','mensajes de voz en espera'],
'ru': ['Чаты','Групповой чат','Слушать','Ещё раз','Следующее сообщение','Медленно 0,75×','Телефон к уху','Громкая связь','Удерживайте для голосового ответа','−1 Отменить','Все дуа','голосовых ждут'],
'uz': ['Chatlar','Guruh chati','Tinglash','Qayta ijro','Keyingi xabar','Sekin 0,75×','Telefonni quloqqa','Karnay','Ovozli javob uchun bosib turing','−1 Bekor qilish','Barcha duolar','ovozli xabar kutmoqda'],
'ha': ['Hirarraki','Hirar ƙungiya','Saurara','Sake kunnawa','Saƙo na gaba','A hankali 0.75×','Waya a kunne','Lasifika','Riƙe don amsa da murya','−1 Soke','Duk addu’o’i','saƙonnin murya suna jira'],
'sw': ['Mazungumzo','Mazungumzo ya kikundi','Sikiliza','Cheza tena','Ujumbe unaofuata','Polepole 0.75×','Simu sikioni','Spika','Shikilia kujibu kwa sauti','−1 Tendua','Dua zote','jumbe za sauti zinasubiri'],
'zh': ['聊天','群聊','收听','重播','下一条','慢速 0.75×','贴耳听筒','扬声器','按住语音回复','−1 撤销','全部祈祷词','条语音待听'],
}
if __name__ == '__main__':
    import os
    here = os.path.dirname(os.path.abspath(__file__))
    for lang, vals in T.items():
        p = os.path.join(here, f'{lang}.txt')
        lines = open(p, encoding='utf-8').read().rstrip('\n').split('\n')
        have = {l.split('=',1)[0] for l in lines if '=' in l}
        for k, v in zip(K, vals):
            if k not in have: lines.append(f'{k}={v}')
        open(p, 'w', encoding='utf-8').write('\n'.join(lines) + '\n')
    print('ok')
