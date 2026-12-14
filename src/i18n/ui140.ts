/**
 * 1.4.0 / 11.9.0 UI copy for the WhatsApp-style flows (New chat, People nearby, Add friend, Group info).
 * One small table instead of 26 big locale files: unknown languages fall back to English. Machine translations —
 * to be reviewed by native speakers.
 */
import type { SupportedLanguage } from '@/types';

export interface Ui140 {
  newChat: string;
  nearbyPeople: string;
  friends: string;
  newGroup: string;
  scanQr: string;
  addFriend: string;
  requestSent: string;
  message: string;
  nearbyPeopleHelp: string;
  nearbyPeopleEmpty: string;
  morePhones: string;
  addMembers: string;
  groupInfo: string;
  chatsEmptyTitle: string;
  chatsEmptyBody: string;
  noFriendsYet: string;
  startRadio: string;
  profile: string;
  profileAbout: string;
  profileDefaultAbout: string;
  presenceNearby: string;
  presenceMin: string;
  presenceHours: string;
  presenceUnknown: string;
  safetyNumber: string;
  safetyHelp: string;
  safetyNeedFriend: string;
  friendsTick: string;
  mute: string;
  unmute: string;
  makeAdmin: string;
  removeAdmin: string;
  removeFromGroup: string;
  removeConfirm: string;
  groupsInCommon: string;
  noGroupsInCommon: string;
  adminBadge: string;
  youTag: string;
  personGone: string;
  addFriendHelp: string;
  requestSentHelp: string;
  deletedByAdmin: string;
  youDeleted: string;
  adminDeleteConfirm: string;
}

const en: Ui140 = {
  newChat: 'New chat',
  nearbyPeople: 'People nearby',
  friends: 'Friends',
  newGroup: 'New group',
  scanQr: 'Scan QR code',
  addFriend: 'Add friend',
  requestSent: 'Request sent',
  message: 'Message',
  nearbyPeopleHelp: 'Find people using RoamMesh or Hajj Offline Chat. Tap Add friend to send a request. You can chat after they accept.',
  nearbyPeopleEmpty: 'Keep both apps open with Bluetooth and Wi-Fi on. To appear here, each person must set their nearby visibility to Everyone.',
  morePhones: '{n} other phones detected. Their profiles are hidden or have not been received yet.',
  addMembers: 'Add members',
  groupInfo: 'Group info',
  chatsEmptyTitle: 'No chats yet',
  chatsEmptyBody: 'Tap New chat to message someone near you, or a friend.',
  noFriendsYet: 'No friends yet. Add people from People nearby.',
  startRadio: 'Start finding people',
  profile: 'Profile',
  profileAbout: 'About',
  profileDefaultAbout: 'Hey there! I am using offline chat.',
  presenceNearby: 'Nearby now',
  presenceMin: 'Last seen nearby {n} min ago',
  presenceHours: 'Last seen nearby {n} h ago',
  presenceUnknown: 'Not seen nearby yet',
  safetyNumber: 'Safety number',
  safetyHelp: 'Compare these numbers with {name}, in person or on a call. If they match, your chat is private between the two of you.',
  safetyNeedFriend: 'Add {name} as a friend to get a safety number.',
  friendsTick: 'Friends',
  mute: 'Mute notifications',
  unmute: 'Unmute notifications',
  makeAdmin: 'Make group admin',
  removeAdmin: 'Remove as admin',
  removeFromGroup: 'Remove from group',
  removeConfirm: 'Remove {name} from this group on this phone?',
  groupsInCommon: 'Groups in common',
  noGroupsInCommon: 'No groups in common',
  adminBadge: 'Group admin',
  youTag: 'You',
  personGone: 'This person is not available any more.',
  addFriendHelp: 'Open People nearby to add {name} as a friend, or scan their QR code.',
  requestSentHelp: 'Waiting for {name} to accept.',
  deletedByAdmin: 'This message was deleted by admin',
  youDeleted: 'You deleted this message',
  adminDeleteConfirm: 'Delete this message for everyone in the group? Members who are offline will see it removed when they reconnect.',
};

const T: Partial<Record<SupportedLanguage, Partial<Ui140>>> = {
  ar: { profile: 'الملف الشخصي', profileAbout: 'نبذة', profileDefaultAbout: 'مرحباً! أنا أستخدم الدردشة دون إنترنت.', presenceNearby: 'قريب الآن', presenceMin: 'شوهد قريباً منذ {n} د', presenceHours: 'شوهد قريباً منذ {n} س', presenceUnknown: 'لم يُشاهد قريباً بعد', safetyNumber: 'رقم الأمان', safetyHelp: 'قارن هذه الأرقام مع {name} شخصياً أو عبر مكالمة. إذا تطابقت فمحادثتكما خاصة.', safetyNeedFriend: 'أضف {name} كصديق للحصول على رقم الأمان.', friendsTick: 'أصدقاء', mute: 'كتم الإشعارات', unmute: 'إلغاء كتم الإشعارات', makeAdmin: 'تعيين كمشرف', removeAdmin: 'إزالة من الإشراف', removeFromGroup: 'إزالة من المجموعة', removeConfirm: 'إزالة {name} من هذه المجموعة على هذا الهاتف؟', groupsInCommon: 'المجموعات المشتركة', noGroupsInCommon: 'لا مجموعات مشتركة', adminBadge: 'مشرف المجموعة', youTag: 'أنت', personGone: 'هذا الشخص غير متاح حالياً.', addFriendHelp: 'افتح «أشخاص قريبون» لإضافة {name} كصديق، أو امسح رمز QR الخاص به.', requestSentHelp: 'بانتظار قبول {name}.', deletedByAdmin: 'تم حذف هذه الرسالة بواسطة المشرف', youDeleted: 'لقد حذفت هذه الرسالة', adminDeleteConfirm: 'حذف هذه الرسالة للجميع في المجموعة؟ سيظهر الحذف للأعضاء غير المتصلين عند عودتهم.', newChat: 'محادثة جديدة', nearbyPeople: 'أشخاص قريبون', friends: 'الأصدقاء', newGroup: 'مجموعة جديدة', scanQr: 'مسح رمز QR', addFriend: 'إضافة صديق', requestSent: 'تم إرسال الطلب', message: 'مراسلة', nearbyPeopleHelp: 'هواتف حولك تستخدم هذا التطبيق. اضغط إضافة صديق، وبعد قبوله يمكنكما الدردشة. لا حاجة لمجموعة أو رمز QR.', nearbyPeopleEmpty: 'لم يُعثر على أحد بعد. أبقِ التطبيق مفتوحًا وفعّل البلوتوث والموقع واطلب من صديقك فتح التطبيق.', morePhones: '{n} هواتف أخرى قريبة لا تُظهر اسمًا', addMembers: 'إضافة أعضاء', groupInfo: 'معلومات المجموعة', chatsEmptyTitle: 'لا توجد محادثات بعد', chatsEmptyBody: 'اضغط محادثة جديدة لمراسلة شخص قريب أو صديق.', noFriendsYet: 'لا أصدقاء بعد. أضف أشخاصًا من القريبين.', startRadio: 'ابدأ البحث عن الأشخاص' },
  ur: { profile: 'پروفائل', profileAbout: 'تعارف', profileDefaultAbout: 'ہیلو! میں آف لائن چیٹ استعمال کر رہا ہوں۔', presenceNearby: 'ابھی قریب', presenceMin: '{n} منٹ پہلے قریب دیکھا گیا', presenceHours: '{n} گھنٹے پہلے قریب دیکھا گیا', presenceUnknown: 'ابھی تک قریب نہیں دیکھا گیا', safetyNumber: 'حفاظتی نمبر', safetyHelp: 'یہ نمبر {name} کے ساتھ آمنے سامنے یا کال پر ملائیں۔ اگر ملتے ہیں تو آپ کی چیٹ آپ دونوں کے درمیان نجی ہے۔', safetyNeedFriend: 'حفاظتی نمبر کے لیے {name} کو دوست بنائیں۔', friendsTick: 'دوست', mute: 'اطلاعات خاموش کریں', unmute: 'اطلاعات بحال کریں', makeAdmin: 'گروپ ایڈمن بنائیں', removeAdmin: 'ایڈمن سے ہٹائیں', removeFromGroup: 'گروپ سے ہٹائیں', removeConfirm: '{name} کو اس فون پر اس گروپ سے ہٹائیں؟', groupsInCommon: 'مشترکہ گروپ', noGroupsInCommon: 'کوئی مشترکہ گروپ نہیں', adminBadge: 'گروپ ایڈمن', youTag: 'آپ', personGone: 'یہ شخص اب دستیاب نہیں۔', addFriendHelp: '{name} کو دوست بنانے کے لیے «قریبی لوگ» کھولیں یا ان کا QR کوڈ اسکین کریں۔', requestSentHelp: '{name} کے قبول کرنے کا انتظار ہے۔', deletedByAdmin: 'یہ پیغام ایڈمن نے حذف کر دیا', youDeleted: 'آپ نے یہ پیغام حذف کر دیا', adminDeleteConfirm: 'یہ پیغام گروپ میں سب کے لیے حذف کریں؟ آف لائن ارکان کو واپس آنے پر حذف نظر آئے گا۔', newChat: 'نئی چیٹ', nearbyPeople: 'قریبی لوگ', friends: 'دوست', newGroup: 'نیا گروپ', scanQr: 'QR کوڈ اسکین کریں', addFriend: 'دوست شامل کریں', requestSent: 'درخواست بھیج دی گئی', message: 'پیغام', nearbyPeopleHelp: 'آپ کے آس پاس اس ایپ والے فون۔ دوست شامل کریں دبائیں، وہ قبول کریں تو چیٹ کر سکتے ہیں۔ گروپ یا QR کی ضرورت نہیں۔', nearbyPeopleEmpty: 'ابھی کوئی نہیں ملا۔ ایپ کھلی رکھیں، بلوٹوتھ اور لوکیشن آن کریں اور دوست سے ایپ کھولنے کو کہیں۔', morePhones: '{n} مزید قریبی فون نام ظاہر نہیں کر رہے', addMembers: 'ارکان شامل کریں', groupInfo: 'گروپ کی معلومات', chatsEmptyTitle: 'ابھی کوئی چیٹ نہیں', chatsEmptyBody: 'قریبی شخص یا دوست کو پیغام بھیجنے کے لیے نئی چیٹ دبائیں۔', noFriendsYet: 'ابھی کوئی دوست نہیں۔ قریبی لوگوں سے شامل کریں۔', startRadio: 'لوگوں کی تلاش شروع کریں' },
  fa: { newChat: 'گفتگوی جدید', nearbyPeople: 'افراد نزدیک', friends: 'دوستان', newGroup: 'گروه جدید', scanQr: 'اسکن کد QR', addFriend: 'افزودن دوست', requestSent: 'درخواست ارسال شد', message: 'پیام', nearbyPeopleHelp: 'گوشی‌های اطراف شما با این برنامه. افزودن دوست را بزنید؛ پس از پذیرش می‌توانید گفتگو کنید. گروه یا QR لازم نیست.', nearbyPeopleEmpty: 'هنوز کسی پیدا نشد. برنامه را باز نگه دارید، بلوتوث و موقعیت را روشن کنید.', morePhones: '{n} گوشی دیگر نزدیک نامی نشان نمی‌دهند', addMembers: 'افزودن اعضا', groupInfo: 'اطلاعات گروه', chatsEmptyTitle: 'هنوز گفتگویی نیست', chatsEmptyBody: 'گفتگوی جدید را بزنید.', noFriendsYet: 'هنوز دوستی نیست.', startRadio: 'شروع یافتن افراد' },
  hi: { profile: 'प्रोफ़ाइल', profileAbout: 'परिचय', profileDefaultAbout: 'नमस्ते! मैं ऑफ़लाइन चैट इस्तेमाल कर रहा हूँ।', presenceNearby: 'अभी पास में', presenceMin: '{n} मिनट पहले पास में देखा गया', presenceHours: '{n} घंटे पहले पास में देखा गया', presenceUnknown: 'अभी तक पास में नहीं दिखा', safetyNumber: 'सुरक्षा नंबर', safetyHelp: 'ये नंबर {name} के साथ मिलकर या कॉल पर मिलाएँ। मिल जाएँ तो आपकी चैट सिर्फ़ आप दोनों के बीच निजी है।', safetyNeedFriend: 'सुरक्षा नंबर के लिए {name} को दोस्त बनाएँ।', friendsTick: 'दोस्त', mute: 'सूचनाएँ म्यूट करें', unmute: 'सूचनाएँ चालू करें', makeAdmin: 'ग्रुप एडमिन बनाएँ', removeAdmin: 'एडमिन से हटाएँ', removeFromGroup: 'ग्रुप से हटाएँ', removeConfirm: 'इस फ़ोन पर {name} को इस ग्रुप से हटाएँ?', groupsInCommon: 'साझा ग्रुप', noGroupsInCommon: 'कोई साझा ग्रुप नहीं', adminBadge: 'ग्रुप एडमिन', youTag: 'आप', personGone: 'यह व्यक्ति अब उपलब्ध नहीं है।', addFriendHelp: '{name} को दोस्त बनाने के लिए आस-पास के लोग खोलें या उनका QR कोड स्कैन करें।', requestSentHelp: '{name} के स्वीकार करने का इंतज़ार।', deletedByAdmin: 'यह संदेश एडमिन ने हटा दिया', youDeleted: 'आपने यह संदेश हटा दिया', adminDeleteConfirm: 'यह संदेश ग्रुप में सभी के लिए हटाएँ? ऑफ़लाइन सदस्यों को लौटने पर यह हटा दिखेगा।', newChat: 'नई चैट', nearbyPeople: 'आस-पास के लोग', friends: 'दोस्त', newGroup: 'नया ग्रुप', scanQr: 'QR कोड स्कैन करें', addFriend: 'दोस्त जोड़ें', requestSent: 'अनुरोध भेजा गया', message: 'संदेश', nearbyPeopleHelp: 'आपके आस-पास इस ऐप वाले फ़ोन। दोस्त जोड़ें दबाएँ; स्वीकार होने पर चैट करें। ग्रुप या QR की ज़रूरत नहीं।', nearbyPeopleEmpty: 'अभी कोई नहीं मिला। ऐप खुला रखें, ब्लूटूथ और लोकेशन चालू करें।', morePhones: '{n} और फ़ोन पास में हैं जो नाम नहीं दिखा रहे', addMembers: 'सदस्य जोड़ें', groupInfo: 'ग्रुप जानकारी', chatsEmptyTitle: 'अभी कोई चैट नहीं', chatsEmptyBody: 'नई चैट दबाएँ।', noFriendsYet: 'अभी कोई दोस्त नहीं।', startRadio: 'लोगों को खोजना शुरू करें' },
  bn: { newChat: 'নতুন চ্যাট', nearbyPeople: 'কাছের মানুষ', friends: 'বন্ধু', newGroup: 'নতুন গ্রুপ', scanQr: 'QR কোড স্ক্যান করুন', addFriend: 'বন্ধু যোগ করুন', requestSent: 'অনুরোধ পাঠানো হয়েছে', message: 'বার্তা', nearbyPeopleHelp: 'আপনার আশেপাশে এই অ্যাপের ফোন। বন্ধু যোগ করুন চাপুন; গ্রহণ করলে চ্যাট করুন। গ্রুপ বা QR লাগবে না।', nearbyPeopleEmpty: 'এখনও কেউ পাওয়া যায়নি। অ্যাপ খোলা রাখুন, ব্লুটুথ ও লোকেশন চালু করুন।', morePhones: '{n}টি আরও ফোন নাম দেখাচ্ছে না', addMembers: 'সদস্য যোগ করুন', groupInfo: 'গ্রুপের তথ্য', chatsEmptyTitle: 'এখনও কোনো চ্যাট নেই', chatsEmptyBody: 'নতুন চ্যাট চাপুন।', noFriendsYet: 'এখনও কোনো বন্ধু নেই।', startRadio: 'মানুষ খোঁজা শুরু করুন' },
  id: { deletedByAdmin: 'Pesan ini dihapus oleh admin', youDeleted: 'Anda menghapus pesan ini', adminDeleteConfirm: 'Hapus pesan ini untuk semua anggota grup? Anggota yang offline akan melihatnya terhapus saat kembali.', newChat: 'Obrolan baru', nearbyPeople: 'Orang di sekitar', friends: 'Teman', newGroup: 'Grup baru', scanQr: 'Pindai kode QR', addFriend: 'Tambah teman', requestSent: 'Permintaan terkirim', message: 'Pesan', nearbyPeopleHelp: 'Ponsel di sekitar Anda dengan aplikasi ini. Ketuk Tambah teman; setelah diterima Anda bisa mengobrol. Tanpa grup atau QR.', nearbyPeopleEmpty: 'Belum ada yang ditemukan. Biarkan aplikasi terbuka, aktifkan Bluetooth dan Lokasi.', morePhones: '{n} ponsel lain di dekat Anda tidak menampilkan nama', addMembers: 'Tambah anggota', groupInfo: 'Info grup', chatsEmptyTitle: 'Belum ada obrolan', chatsEmptyBody: 'Ketuk Obrolan baru.', noFriendsYet: 'Belum ada teman.', startRadio: 'Mulai mencari orang' },
  ms: { newChat: 'Sembang baharu', nearbyPeople: 'Orang berdekatan', friends: 'Rakan', newGroup: 'Kumpulan baharu', scanQr: 'Imbas kod QR', addFriend: 'Tambah rakan', requestSent: 'Permintaan dihantar', message: 'Mesej', nearbyPeopleHelp: 'Telefon di sekeliling anda dengan aplikasi ini. Ketik Tambah rakan; selepas diterima anda boleh bersembang. Tanpa kumpulan atau QR.', nearbyPeopleEmpty: 'Belum ada yang ditemui. Biarkan aplikasi terbuka, hidupkan Bluetooth dan Lokasi.', morePhones: '{n} telefon lain berdekatan tidak menunjukkan nama', addMembers: 'Tambah ahli', groupInfo: 'Maklumat kumpulan', chatsEmptyTitle: 'Belum ada sembang', chatsEmptyBody: 'Ketik Sembang baharu.', noFriendsYet: 'Belum ada rakan.', startRadio: 'Mula cari orang' },
  tr: { deletedByAdmin: 'Bu mesaj yönetici tarafından silindi', youDeleted: 'Bu mesajı sildiniz', adminDeleteConfirm: 'Bu mesaj gruptaki herkes için silinsin mi? Çevrimdışı üyeler geri döndüğünde silinmiş görecek.', newChat: 'Yeni sohbet', nearbyPeople: 'Yakındaki kişiler', friends: 'Arkadaşlar', newGroup: 'Yeni grup', scanQr: 'QR kodu tara', addFriend: 'Arkadaş ekle', requestSent: 'İstek gönderildi', message: 'Mesaj', nearbyPeopleHelp: 'Etrafınızdaki bu uygulamalı telefonlar. Arkadaş ekle’ye dokunun; kabul edince sohbet edin. Grup veya QR gerekmez.', nearbyPeopleEmpty: 'Henüz kimse bulunamadı. Uygulamayı açık tutun, Bluetooth ve Konum’u açın.', morePhones: 'Yakındaki {n} telefon daha ad göstermiyor', addMembers: 'Üye ekle', groupInfo: 'Grup bilgisi', chatsEmptyTitle: 'Henüz sohbet yok', chatsEmptyBody: 'Yeni sohbet’e dokunun.', noFriendsYet: 'Henüz arkadaş yok.', startRadio: 'Kişileri aramayı başlat' },
  fr: { profile: 'Profil', profileAbout: 'Infos', profileDefaultAbout: "Salut ! J'utilise le chat hors ligne.", presenceNearby: 'À proximité', presenceMin: 'Vu à proximité il y a {n} min', presenceHours: 'Vu à proximité il y a {n} h', presenceUnknown: 'Pas encore vu à proximité', safetyNumber: 'Numéro de sécurité', safetyHelp: "Comparez ces numéros avec {name}, en personne ou par appel. S'ils correspondent, votre discussion reste privée.", safetyNeedFriend: 'Ajoutez {name} en ami pour obtenir un numéro de sécurité.', friendsTick: 'Amis', mute: 'Couper les notifications', unmute: 'Réactiver les notifications', makeAdmin: 'Nommer admin du groupe', removeAdmin: 'Retirer des admins', removeFromGroup: 'Retirer du groupe', removeConfirm: 'Retirer {name} de ce groupe sur ce téléphone ?', groupsInCommon: 'Groupes en commun', noGroupsInCommon: 'Aucun groupe en commun', adminBadge: 'Admin du groupe', youTag: 'Vous', personGone: "Cette personne n'est plus disponible.", addFriendHelp: 'Ouvrez Personnes à proximité pour ajouter {name} en ami, ou scannez son QR code.', requestSentHelp: 'En attente de {name}.', deletedByAdmin: 'Ce message a été supprimé par un administrateur', youDeleted: 'Vous avez supprimé ce message', adminDeleteConfirm: 'Supprimer ce message pour tout le groupe ? Les membres hors ligne le verront supprimé à leur retour.', newChat: 'Nouvelle discussion', nearbyPeople: 'Personnes à proximité', friends: 'Amis', newGroup: 'Nouveau groupe', scanQr: 'Scanner un code QR', addFriend: 'Ajouter un ami', requestSent: 'Demande envoyée', message: 'Message', nearbyPeopleHelp: 'Téléphones autour de vous avec cette appli. Touchez Ajouter un ami ; une fois accepté, vous pouvez discuter. Ni groupe ni QR.', nearbyPeopleEmpty: 'Personne pour l’instant. Gardez l’appli ouverte, activez Bluetooth et Localisation.', morePhones: '{n} autres téléphones proches n’affichent pas de nom', addMembers: 'Ajouter des membres', groupInfo: 'Infos du groupe', chatsEmptyTitle: 'Aucune discussion', chatsEmptyBody: 'Touchez Nouvelle discussion.', noFriendsYet: 'Pas encore d’amis.', startRadio: 'Commencer la recherche' },
  es: { profile: 'Perfil', profileAbout: 'Info.', profileDefaultAbout: '¡Hola! Uso el chat sin conexión.', presenceNearby: 'Cerca ahora', presenceMin: 'Visto cerca hace {n} min', presenceHours: 'Visto cerca hace {n} h', presenceUnknown: 'Aún no visto cerca', safetyNumber: 'Número de seguridad', safetyHelp: 'Compara estos números con {name}, en persona o por llamada. Si coinciden, vuestro chat es privado.', safetyNeedFriend: 'Añade a {name} como amigo para obtener un número de seguridad.', friendsTick: 'Amigos', mute: 'Silenciar notificaciones', unmute: 'Activar notificaciones', makeAdmin: 'Hacer admin del grupo', removeAdmin: 'Quitar como admin', removeFromGroup: 'Quitar del grupo', removeConfirm: '¿Quitar a {name} de este grupo en este teléfono?', groupsInCommon: 'Grupos en común', noGroupsInCommon: 'Sin grupos en común', adminBadge: 'Admin del grupo', youTag: 'Tú', personGone: 'Esta persona ya no está disponible.', addFriendHelp: 'Abre Personas cerca para añadir a {name} como amigo, o escanea su código QR.', requestSentHelp: 'Esperando que {name} acepte.', deletedByAdmin: 'Un administrador eliminó este mensaje', youDeleted: 'Eliminaste este mensaje', adminDeleteConfirm: '¿Eliminar este mensaje para todos en el grupo? Los miembros sin conexión lo verán eliminado al volver.', newChat: 'Nuevo chat', nearbyPeople: 'Personas cerca', friends: 'Amigos', newGroup: 'Nuevo grupo', scanQr: 'Escanear código QR', addFriend: 'Añadir amigo', requestSent: 'Solicitud enviada', message: 'Mensaje', nearbyPeopleHelp: 'Teléfonos cerca con esta app. Toca Añadir amigo; al aceptar podéis chatear. Sin grupo ni QR.', nearbyPeopleEmpty: 'Nadie por ahora. Mantén la app abierta, activa Bluetooth y Ubicación.', morePhones: '{n} teléfonos más cerca no muestran nombre', addMembers: 'Añadir miembros', groupInfo: 'Info del grupo', chatsEmptyTitle: 'Aún no hay chats', chatsEmptyBody: 'Toca Nuevo chat.', noFriendsYet: 'Aún no hay amigos.', startRadio: 'Empezar a buscar' },
  de: { deletedByAdmin: 'Diese Nachricht wurde vom Admin gelöscht', youDeleted: 'Du hast diese Nachricht gelöscht', adminDeleteConfirm: 'Diese Nachricht für alle in der Gruppe löschen? Offline-Mitglieder sehen sie nach der Rückkehr gelöscht.', newChat: 'Neuer Chat', nearbyPeople: 'Personen in der Nähe', friends: 'Freunde', newGroup: 'Neue Gruppe', scanQr: 'QR-Code scannen', addFriend: 'Freund hinzufügen', requestSent: 'Anfrage gesendet', message: 'Nachricht', nearbyPeopleHelp: 'Telefone mit dieser App in Ihrer Nähe. Tippen Sie auf Freund hinzufügen; nach der Annahme können Sie chatten. Keine Gruppe oder QR nötig.', nearbyPeopleEmpty: 'Noch niemand gefunden. App geöffnet lassen, Bluetooth und Standort einschalten.', morePhones: '{n} weitere Telefone in der Nähe zeigen keinen Namen', addMembers: 'Mitglieder hinzufügen', groupInfo: 'Gruppeninfo', chatsEmptyTitle: 'Noch keine Chats', chatsEmptyBody: 'Tippen Sie auf Neuer Chat.', noFriendsYet: 'Noch keine Freunde.', startRadio: 'Suche starten' },
  ru: { deletedByAdmin: 'Это сообщение удалил администратор', youDeleted: 'Вы удалили это сообщение', adminDeleteConfirm: 'Удалить это сообщение для всех в группе? Участники офлайн увидят удаление, когда вернутся.', newChat: 'Новый чат', nearbyPeople: 'Люди рядом', friends: 'Друзья', newGroup: 'Новая группа', scanQr: 'Сканировать QR-код', addFriend: 'Добавить в друзья', requestSent: 'Запрос отправлен', message: 'Написать', nearbyPeopleHelp: 'Телефоны рядом с этим приложением. Нажмите «Добавить в друзья»; после принятия можно общаться. Группа и QR не нужны.', nearbyPeopleEmpty: 'Пока никого. Держите приложение открытым, включите Bluetooth и геолокацию.', morePhones: 'Ещё {n} телефонов рядом не показывают имя', addMembers: 'Добавить участников', groupInfo: 'О группе', chatsEmptyTitle: 'Чатов пока нет', chatsEmptyBody: 'Нажмите «Новый чат».', noFriendsYet: 'Друзей пока нет.', startRadio: 'Начать поиск' },
  zh: { deletedByAdmin: '此消息已被管理员删除', youDeleted: '你删除了此消息', adminDeleteConfirm: '为群内所有人删除此消息？离线成员重新连接后会看到已删除。', newChat: '新聊天', nearbyPeople: '附近的人', friends: '好友', newGroup: '新群组', scanQr: '扫描二维码', addFriend: '添加好友', requestSent: '请求已发送', message: '发消息', nearbyPeopleHelp: '附近使用此应用的手机。点按“添加好友”，对方接受后即可聊天，无需群组或二维码。', nearbyPeopleEmpty: '暂时没有发现。请保持应用打开，并开启蓝牙和位置。', morePhones: '附近另有 {n} 部手机未显示名称', addMembers: '添加成员', groupInfo: '群组信息', chatsEmptyTitle: '还没有聊天', chatsEmptyBody: '点按“新聊天”。', noFriendsYet: '还没有好友。', startRadio: '开始查找' },
  sw: { newChat: 'Gumzo jipya', nearbyPeople: 'Watu walio karibu', friends: 'Marafiki', newGroup: 'Kikundi kipya', scanQr: 'Changanua msimbo wa QR', addFriend: 'Ongeza rafiki', requestSent: 'Ombi limetumwa', message: 'Ujumbe', nearbyPeopleHelp: 'Simu karibu nawe zenye programu hii. Gusa Ongeza rafiki; akikubali mnaweza kuzungumza. Hakuna kikundi wala QR.', nearbyPeopleEmpty: 'Hakuna aliyepatikana bado. Weka programu wazi, washa Bluetooth na Mahali.', morePhones: 'Simu {n} zaidi karibu hazionyeshi jina', addMembers: 'Ongeza wanachama', groupInfo: 'Taarifa za kikundi', chatsEmptyTitle: 'Bado hakuna gumzo', chatsEmptyBody: 'Gusa Gumzo jipya.', noFriendsYet: 'Bado hakuna marafiki.', startRadio: 'Anza kutafuta watu' },
};

export function ui140(lang: SupportedLanguage): Ui140 {
  return { ...en, ...(T[lang] ?? {}) };
}
