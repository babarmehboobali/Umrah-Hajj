# Adds the v11.3.1-interop BitChat test-panel strings to TranslationStrings and all 26 locales (idempotent).
import json, pathlib
ROOT = pathlib.Path(__file__).resolve().parents[2] / 'src/i18n'
KEYS = ['linkedNetBitchatTitle','linkedNetBitchatStatus','linkedNetBitchatEmpty','linkedNetBitchatPlaceholder','linkedNetBitchatPost','linkedNetBitchatNote']
T = {
'en': ["Nearby BitChat public chat","Connected phones: {n} · received {rx} · sent {tx}","No public BitChat messages yet.","Public message (anyone nearby can read it)","Post publicly","Experimental. Only public messages are shared; your group chat is never sent."],
'ar': ["دردشة BitChat العامة القريبة","الهواتف المتصلة: {n} · المستلمة {rx} · المرسلة {tx}","لا توجد رسائل BitChat عامة بعد.","رسالة عامة (يمكن لأي شخص قريب قراءتها)","انشر للعامة","تجريبي. تتم مشاركة الرسائل العامة فقط؛ لا تُرسل دردشة مجموعتك أبدًا."],
'ur': ["قریبی BitChat عوامی چیٹ","منسلک فونز: {n} · موصول {rx} · بھیجے {tx}","ابھی تک کوئی عوامی BitChat پیغام نہیں۔","عوامی پیغام (قریب کوئی بھی پڑھ سکتا ہے)","عوامی طور پر بھیجیں","تجرباتی۔ صرف عوامی پیغامات شیئر ہوتے ہیں؛ آپ کی گروپ چیٹ کبھی نہیں بھیجی جاتی۔"],
'fa': ["گفتگوی عمومی BitChat نزدیک","تلفن‌های متصل: {n} · دریافتی {rx} · ارسالی {tx}","هنوز پیام عمومی BitChat وجود ندارد.","پیام عمومی (هر کسی در نزدیکی می‌تواند بخواند)","ارسال عمومی","آزمایشی. فقط پیام‌های عمومی به اشتراک گذاشته می‌شوند؛ گفتگوی گروه شما هرگز ارسال نمی‌شود."],
'ps': ["نږدې BitChat عامه چټ","وصل شوي تلیفونونه: {n} · ترلاسه {rx} · لیږل شوي {tx}","تر اوسه د BitChat عامه پیغام نشته.","عامه پیغام (نږدې هر څوک یې لوستلی شي)","په عامه توګه ولېږئ","ازمایښتي. یوازې عامه پیغامونه شریکېږي؛ ستاسو د ډلې چټ هېڅکله نه لېږل کېږي."],
'sd': ["ويجهي BitChat عوامي چيٽ","ڳنڍيل فون: {n} · مليا {rx} · موڪليا {tx}","اڃا تائين ڪو عوامي BitChat پيغام ناهي.","عوامي پيغام (ويجهو ڪو به پڙهي سگهي ٿو)","عوامي طور موڪليو","تجرباتي. صرف عوامي پيغام شيئر ٿين ٿا؛ توهان جي گروپ چيٽ ڪڏهن به نه موڪلي ويندي."],
'id': ["Obrolan publik BitChat terdekat","Ponsel terhubung: {n} · diterima {rx} · dikirim {tx}","Belum ada pesan publik BitChat.","Pesan publik (siapa pun di dekat Anda dapat membacanya)","Kirim publik","Eksperimental. Hanya pesan publik yang dibagikan; obrolan grup Anda tidak pernah dikirim."],
'ms': ["Sembang awam BitChat berhampiran","Telefon bersambung: {n} · diterima {rx} · dihantar {tx}","Belum ada mesej awam BitChat.","Mesej awam (sesiapa berhampiran boleh membacanya)","Hantar secara awam","Eksperimen. Hanya mesej awam dikongsi; sembang kumpulan anda tidak pernah dihantar."],
'bn': ["কাছাকাছি BitChat পাবলিক চ্যাট","সংযুক্ত ফোন: {n} · প্রাপ্ত {rx} · পাঠানো {tx}","এখনও কোনো পাবলিক BitChat বার্তা নেই।","পাবলিক বার্তা (কাছের যে কেউ পড়তে পারে)","পাবলিকলি পোস্ট করুন","পরীক্ষামূলক। শুধু পাবলিক বার্তা শেয়ার হয়; আপনার গ্রুপ চ্যাট কখনও পাঠানো হয় না।"],
'tr': ["Yakındaki BitChat genel sohbeti","Bağlı telefonlar: {n} · alınan {rx} · gönderilen {tx}","Henüz genel BitChat mesajı yok.","Genel mesaj (yakındaki herkes okuyabilir)","Herkese açık gönder","Deneysel. Yalnızca genel mesajlar paylaşılır; grup sohbetiniz asla gönderilmez."],
'fr': ["Chat public BitChat à proximité","Téléphones connectés : {n} · reçus {rx} · envoyés {tx}","Aucun message public BitChat pour l'instant.","Message public (toute personne proche peut le lire)","Publier","Expérimental. Seuls les messages publics sont partagés ; votre discussion de groupe n'est jamais envoyée."],
'de': ["Öffentlicher BitChat-Chat in der Nähe","Verbundene Telefone: {n} · empfangen {rx} · gesendet {tx}","Noch keine öffentlichen BitChat-Nachrichten.","Öffentliche Nachricht (jeder in der Nähe kann sie lesen)","Öffentlich senden","Experimentell. Nur öffentliche Nachrichten werden geteilt; dein Gruppenchat wird nie gesendet."],
'es': ["Chat público de BitChat cercano","Teléfonos conectados: {n} · recibidos {rx} · enviados {tx}","Aún no hay mensajes públicos de BitChat.","Mensaje público (cualquiera cerca puede leerlo)","Publicar","Experimental. Solo se comparten mensajes públicos; tu chat de grupo nunca se envía."],
'ru': ["Публичный чат BitChat рядом","Подключено телефонов: {n} · получено {rx} · отправлено {tx}","Публичных сообщений BitChat пока нет.","Публичное сообщение (его может прочитать любой рядом)","Отправить публично","Экспериментально. Передаются только публичные сообщения; чат вашей группы никогда не отправляется."],
'uz': ["Yaqin atrofdagi BitChat ommaviy chati","Ulangan telefonlar: {n} · qabul {rx} · yuborilgan {tx}","Hozircha ommaviy BitChat xabarlari yo'q.","Ommaviy xabar (yaqindagi har kim o'qiy oladi)","Ommaviy yuborish","Tajribaviy. Faqat ommaviy xabarlar ulashiladi; guruh chatingiz hech qachon yuborilmaydi."],
'ha': ["Hirar BitChat ta jama'a na kusa","Wayoyin da aka haɗa: {n} · an karɓa {rx} · an aika {tx}","Babu saƙon BitChat na jama'a tukuna.","Saƙon jama'a (kowa na kusa zai iya karanta shi)","Aika ga jama'a","Na gwaji. Saƙonnin jama'a kawai ake rabawa; ba a taɓa aika hirar ƙungiyarku ba."],
'sw': ["Gumzo la umma la BitChat lililo karibu","Simu zilizounganishwa: {n} · zilizopokelewa {rx} · zilizotumwa {tx}","Bado hakuna ujumbe wa umma wa BitChat.","Ujumbe wa umma (yeyote aliye karibu anaweza kuusoma)","Tuma hadharani","Majaribio. Ujumbe wa umma pekee hushirikiwa; gumzo la kikundi chako halitumwi kamwe."],
'zh': ["附近的 BitChat 公共聊天","已连接手机：{n} · 收到 {rx} · 发送 {tx}","暂无 BitChat 公共消息。","公共消息（附近任何人都能看到）","公开发送","实验功能。只共享公共消息；您的群聊绝不会被发送。"],
'hi': ["आस-पास की BitChat सार्वजनिक चैट","जुड़े फ़ोन: {n} · प्राप्त {rx} · भेजे {tx}","अभी तक कोई सार्वजनिक BitChat संदेश नहीं।","सार्वजनिक संदेश (आस-पास कोई भी पढ़ सकता है)","सार्वजनिक रूप से भेजें","प्रायोगिक। केवल सार्वजनिक संदेश साझा होते हैं; आपकी ग्रुप चैट कभी नहीं भेजी जाती।"],
'ta': ["அருகிலுள்ள BitChat பொது அரட்டை","இணைந்த தொலைபேசிகள்: {n} · பெற்றவை {rx} · அனுப்பியவை {tx}","இதுவரை BitChat பொதுச் செய்திகள் இல்லை.","பொதுச் செய்தி (அருகில் உள்ள யாரும் படிக்கலாம்)","பொதுவாக அனுப்பு","சோதனை நிலை. பொதுச் செய்திகள் மட்டுமே பகிரப்படும்; உங்கள் குழு அரட்டை ஒருபோதும் அனுப்பப்படாது."],
'ml': ["സമീപത്തെ BitChat പൊതു ചാറ്റ്","ബന്ധിപ്പിച്ച ഫോണുകൾ: {n} · ലഭിച്ചത് {rx} · അയച്ചത് {tx}","ഇതുവരെ BitChat പൊതു സന്ദേശങ്ങളില്ല.","പൊതു സന്ദേശം (സമീപത്തുള്ള ആർക്കും വായിക്കാം)","പൊതുവായി അയയ്ക്കുക","പരീക്ഷണാത്മകം. പൊതു സന്ദേശങ്ങൾ മാത്രം പങ്കിടുന്നു; നിങ്ങളുടെ ഗ്രൂപ്പ് ചാറ്റ് ഒരിക്കലും അയയ്ക്കില്ല."],
'az': ["Yaxınlıqdakı BitChat ümumi söhbəti","Qoşulmuş telefonlar: {n} · alınan {rx} · göndərilən {tx}","Hələ ümumi BitChat mesajı yoxdur.","Ümumi mesaj (yaxındakı hər kəs oxuya bilər)","Ümumi göndər","Eksperimental. Yalnız ümumi mesajlar paylaşılır; qrup söhbətiniz heç vaxt göndərilmir."],
'kk': ["Жақын маңдағы BitChat жалпы чаты","Қосылған телефондар: {n} · алынды {rx} · жіберілді {tx}","Әзірге жалпы BitChat хабарламалары жоқ.","Жалпы хабарлама (жақындағы кез келген адам оқи алады)","Жалпыға жіберу","Тәжірибелік. Тек жалпы хабарламалар бөлісіледі; топ чатыңыз ешқашан жіберілмейді."],
'sq': ["Biseda publike BitChat afër","Telefona të lidhur: {n} · marrë {rx} · dërguar {tx}","Ende asnjë mesazh publik BitChat.","Mesazh publik (çdokush afër mund ta lexojë)","Posto publikisht","Eksperimentale. Ndahen vetëm mesazhet publike; biseda e grupit tuaj nuk dërgohet kurrë."],
'bs': ["Javni BitChat chat u blizini","Povezani telefoni: {n} · primljeno {rx} · poslano {tx}","Još nema javnih BitChat poruka.","Javna poruka (svako u blizini je može pročitati)","Objavi javno","Eksperimentalno. Dijele se samo javne poruke; vaš grupni chat se nikada ne šalje."],
'so': ["Sheekaysiga guud ee BitChat ee u dhow","Taleefannada ku xiran: {n} · la helay {rx} · la diray {tx}","Weli ma jiraan fariimo guud oo BitChat ah.","Fariin guud (qof kasta oo u dhow wuu akhrin karaa)","Si guud u dir","Tijaabo. Kaliya fariimaha guud ayaa la wadaagaa; sheekaysiga kooxdaada weligiis lama diro."],
}
assert len(T) == 26 and all(len(v) == len(KEYS) for v in T.values()), {k: len(v) for k, v in T.items()}
assert all('{n}' in v[1] and '{rx}' in v[1] and '{tx}' in v[1] for v in T.values())
tr = ROOT / 'translations.ts'
s = tr.read_text()
if 'linkedNetBitchatTitle: string;' not in s:
    anchor = '  linkedNetTrademarkNote: string;\n'
    assert anchor in s
    s = s.replace(anchor, anchor + ''.join(f'  {k}: string;\n' for k in KEYS), 1)
    tr.write_text(s)
for lang, vals in T.items():
    p = ROOT / 'locales' / f'{lang}.ts'
    s = p.read_text()
    if '"linkedNetBitchatTitle"' in s:
        continue
    idx = s.rstrip().rfind('}')
    body = s[:idx].rstrip()
    add = ''.join(f',\n  {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}' for k, v in zip(KEYS, vals))
    p.write_text(body + add + '\n};\n')
print('ok')
