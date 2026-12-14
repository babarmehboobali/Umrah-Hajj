/**
 * QA18: chat photo viewer action bar. Short labels for every shipped language; any key a table leaves out falls back to
 * English (same convention as qaPolish1201). Forward / Delete for me / Delete for everyone reuse the existing
 * translation keys (chatForwardAction, threadActionDeleteForMe, chatDeleteForEveryone) so they match the long-press menu.
 */
import type { SupportedLanguage } from '@/types';

export interface PhotoViewerStrings {
  close: string;
  zoomIn: string;
  zoomOut: string;
  fit: string;
  saveGallery: string;
  saveDownloads: string;
  share: string;
  info: string;
  infoTitle: string;
  sender: string;
  time: string;
  size: string;
  dimensions: string;
  unknown: string;
  actions: string;
  unavailableTitle: string;
  unavailableBody: string;
  deleteConfirm: string;
  /** QA18: shown in the private composer from the moment the picker returns. */
  preparing: string;
}

const en: PhotoViewerStrings = {
  close: 'Close photo',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  fit: 'Fit',
  saveGallery: 'Save to gallery',
  saveDownloads: 'Save to Downloads',
  share: 'Share',
  info: 'Info',
  infoTitle: 'Photo info',
  sender: 'From',
  time: 'Time',
  size: 'Size',
  dimensions: 'Dimensions',
  unknown: 'Unknown',
  actions: 'Photo actions',
  unavailableTitle: 'Not available',
  unavailableBody: 'This photo can no longer be used for this action.',
  deleteConfirm: 'Delete this photo from this phone?',
  preparing: 'Preparing photo…',
};

type Partial_ = Partial<PhotoViewerStrings>;
const TABLE: Partial<Record<SupportedLanguage, Partial_>> = {
  ar: { preparing: 'جارٍ تجهيز الصورة…', close: 'إغلاق الصورة', zoomIn: 'تكبير', zoomOut: 'تصغير', fit: 'ملاءمة', saveGallery: 'حفظ في المعرض', saveDownloads: 'حفظ في التنزيلات',
    share: 'مشاركة', info: 'معلومات', infoTitle: 'معلومات الصورة', sender: 'من', time: 'الوقت', size: 'الحجم', dimensions: 'الأبعاد',
    unknown: 'غير معروف', actions: 'إجراءات الصورة', unavailableTitle: 'غير متاح', unavailableBody: 'لم يعد بالإمكان استخدام هذه الصورة لهذا الإجراء.',
    deleteConfirm: 'حذف هذه الصورة من هذا الهاتف؟' },
  ur: { preparing: 'تصویر تیار ہو رہی ہے…', close: 'تصویر بند کریں', zoomIn: 'بڑا کریں', zoomOut: 'چھوٹا کریں', fit: 'پوری تصویر', saveGallery: 'گیلری میں محفوظ کریں', saveDownloads: 'ڈاؤن لوڈز میں محفوظ کریں',
    share: 'شیئر کریں', info: 'معلومات', infoTitle: 'تصویر کی معلومات', sender: 'بھیجنے والا', time: 'وقت', size: 'سائز', dimensions: 'پیمائش',
    unknown: 'نامعلوم', actions: 'تصویر کے اختیارات', unavailableTitle: 'دستیاب نہیں', unavailableBody: 'یہ تصویر اب اس کام کے لیے استعمال نہیں ہو سکتی۔',
    deleteConfirm: 'یہ تصویر اس فون سے حذف کریں؟' },
  fa: { preparing: 'در حال آماده‌سازی عکس…', close: 'بستن عکس', zoomIn: 'بزرگ‌نمایی', zoomOut: 'کوچک‌نمایی', fit: 'اندازه کامل', saveGallery: 'ذخیره در گالری', saveDownloads: 'ذخیره در دانلودها',
    share: 'اشتراک‌گذاری', info: 'اطلاعات', infoTitle: 'اطلاعات عکس', sender: 'از', time: 'زمان', size: 'حجم', dimensions: 'ابعاد', unknown: 'نامشخص',
    unavailableTitle: 'در دسترس نیست', deleteConfirm: 'این عکس از این گوشی حذف شود؟' },
  ps: { close: 'انځور بند کړئ', share: 'شریکول', info: 'معلومات', saveGallery: 'ګالري کې خوندي کړئ', saveDownloads: 'ډاونلوډونو کې خوندي کړئ' },
  sd: { close: 'تصوير بند ڪريو', share: 'شيئر ڪريو', info: 'معلومات', saveGallery: 'گيلري ۾ محفوظ ڪريو', saveDownloads: 'ڊائونلوڊز ۾ محفوظ ڪريو' },
  id: { preparing: 'Menyiapkan foto…', close: 'Tutup foto', zoomIn: 'Perbesar', zoomOut: 'Perkecil', fit: 'Pas', saveGallery: 'Simpan ke galeri', saveDownloads: 'Simpan ke Unduhan',
    share: 'Bagikan', info: 'Info', infoTitle: 'Info foto', sender: 'Dari', time: 'Waktu', size: 'Ukuran', dimensions: 'Dimensi', unknown: 'Tidak diketahui',
    unavailableTitle: 'Tidak tersedia', deleteConfirm: 'Hapus foto ini dari ponsel ini?' },
  ms: { preparing: 'Menyediakan foto…', close: 'Tutup foto', zoomIn: 'Zum masuk', zoomOut: 'Zum keluar', fit: 'Muat', saveGallery: 'Simpan ke galeri', saveDownloads: 'Simpan ke Muat Turun',
    share: 'Kongsi', info: 'Maklumat', infoTitle: 'Maklumat foto', sender: 'Daripada', time: 'Masa', size: 'Saiz', dimensions: 'Dimensi',
    unavailableTitle: 'Tidak tersedia', deleteConfirm: 'Padam foto ini daripada telefon ini?' },
  bn: { preparing: 'ছবি প্রস্তুত হচ্ছে…', close: 'ছবি বন্ধ করুন', zoomIn: 'বড় করুন', zoomOut: 'ছোট করুন', saveGallery: 'গ্যালারিতে সংরক্ষণ', saveDownloads: 'ডাউনলোডে সংরক্ষণ',
    share: 'শেয়ার', info: 'তথ্য', infoTitle: 'ছবির তথ্য', sender: 'প্রেরক', time: 'সময়', size: 'আকার', unavailableTitle: 'উপলব্ধ নয়' },
  tr: { preparing: 'Fotoğraf hazırlanıyor…', close: 'Fotoğrafı kapat', zoomIn: 'Yakınlaştır', zoomOut: 'Uzaklaştır', fit: 'Sığdır', saveGallery: 'Galeriye kaydet', saveDownloads: 'İndirilenlere kaydet',
    share: 'Paylaş', info: 'Bilgi', infoTitle: 'Fotoğraf bilgisi', sender: 'Gönderen', time: 'Zaman', size: 'Boyut', dimensions: 'Ölçüler', unknown: 'Bilinmiyor',
    unavailableTitle: 'Kullanılamıyor', deleteConfirm: 'Bu fotoğraf bu telefondan silinsin mi?' },
  fr: { preparing: 'Préparation de la photo…', close: 'Fermer la photo', zoomIn: 'Agrandir', zoomOut: 'Réduire', fit: 'Ajuster', saveGallery: 'Enregistrer dans la galerie', saveDownloads: 'Enregistrer dans Téléchargements',
    share: 'Partager', info: 'Infos', infoTitle: 'Infos sur la photo', sender: 'De', time: 'Heure', size: 'Taille', dimensions: 'Dimensions', unknown: 'Inconnu',
    unavailableTitle: 'Indisponible', deleteConfirm: 'Supprimer cette photo de ce téléphone ?' },
  de: { preparing: 'Foto wird vorbereitet…', close: 'Foto schließen', zoomIn: 'Vergrößern', zoomOut: 'Verkleinern', fit: 'Einpassen', saveGallery: 'In Galerie speichern', saveDownloads: 'In Downloads speichern',
    share: 'Teilen', info: 'Info', infoTitle: 'Fotoinfo', sender: 'Von', time: 'Zeit', size: 'Größe', dimensions: 'Abmessungen', unknown: 'Unbekannt',
    unavailableTitle: 'Nicht verfügbar', deleteConfirm: 'Dieses Foto von diesem Telefon löschen?' },
  es: { preparing: 'Preparando la foto…', close: 'Cerrar foto', zoomIn: 'Acercar', zoomOut: 'Alejar', fit: 'Ajustar', saveGallery: 'Guardar en galería', saveDownloads: 'Guardar en Descargas',
    share: 'Compartir', info: 'Info', infoTitle: 'Info de la foto', sender: 'De', time: 'Hora', size: 'Tamaño', dimensions: 'Dimensiones', unknown: 'Desconocido',
    unavailableTitle: 'No disponible', deleteConfirm: '¿Eliminar esta foto de este teléfono?' },
  ru: { preparing: 'Подготовка фото…', close: 'Закрыть фото', zoomIn: 'Увеличить', zoomOut: 'Уменьшить', fit: 'По размеру', saveGallery: 'Сохранить в галерею', saveDownloads: 'Сохранить в Загрузки',
    share: 'Поделиться', info: 'Сведения', infoTitle: 'Сведения о фото', sender: 'От', time: 'Время', size: 'Размер', dimensions: 'Разрешение', unknown: 'Неизвестно',
    unavailableTitle: 'Недоступно', deleteConfirm: 'Удалить это фото с этого телефона?' },
  uz: { close: 'Rasmni yopish', saveGallery: 'Galereyaga saqlash', saveDownloads: 'Yuklanmalarga saqlash', share: 'Ulashish', info: 'Maʼlumot', sender: 'Kimdan', time: 'Vaqt', size: 'Hajmi' },
  ha: { close: 'Rufe hoto', share: 'Raba', info: 'Bayani', saveGallery: 'Ajiye a gallery', saveDownloads: 'Ajiye a Downloads' },
  sw: { close: 'Funga picha', zoomIn: 'Kuza', zoomOut: 'Punguza', saveGallery: 'Hifadhi kwenye matunzio', saveDownloads: 'Hifadhi kwenye Vipakuliwa',
    share: 'Shiriki', info: 'Maelezo', infoTitle: 'Maelezo ya picha', sender: 'Kutoka', time: 'Muda', size: 'Ukubwa' },
  zh: { preparing: '正在准备照片…', close: '关闭照片', zoomIn: '放大', zoomOut: '缩小', fit: '适应', saveGallery: '保存到相册', saveDownloads: '保存到下载', share: '分享', info: '信息',
    infoTitle: '照片信息', sender: '发送者', time: '时间', size: '大小', dimensions: '尺寸', unknown: '未知', actions: '照片操作', unavailableTitle: '不可用',
    deleteConfirm: '从此手机删除这张照片？' },
  hi: { preparing: 'फ़ोटो तैयार हो रही है…', close: 'फ़ोटो बंद करें', zoomIn: 'बड़ा करें', zoomOut: 'छोटा करें', saveGallery: 'गैलरी में सहेजें', saveDownloads: 'डाउनलोड में सहेजें',
    share: 'शेयर करें', info: 'जानकारी', infoTitle: 'फ़ोटो की जानकारी', sender: 'भेजने वाला', time: 'समय', size: 'आकार', unavailableTitle: 'उपलब्ध नहीं' },
  ta: { close: 'படத்தை மூடு', share: 'பகிர்', info: 'தகவல்', saveGallery: 'கேலரியில் சேமி', saveDownloads: 'பதிவிறக்கங்களில் சேமி' },
  ml: { close: 'ഫോട്ടോ അടയ്ക്കുക', share: 'പങ്കിടുക', info: 'വിവരം', saveGallery: 'ഗാലറിയിൽ സേവ് ചെയ്യുക', saveDownloads: 'ഡൗൺലോഡുകളിൽ സേവ് ചെയ്യുക' },
  az: { close: 'Şəkli bağla', zoomIn: 'Böyüt', zoomOut: 'Kiçilt', saveGallery: 'Qalereyaya saxla', saveDownloads: 'Endirmələrə saxla', share: 'Paylaş', info: 'Məlumat',
    sender: 'Kimdən', time: 'Vaxt', size: 'Ölçü' },
  kk: { close: 'Фотоны жабу', saveGallery: 'Галереяға сақтау', saveDownloads: 'Жүктеулерге сақтау', share: 'Бөлісу', info: 'Ақпарат', sender: 'Кімнен', time: 'Уақыт', size: 'Өлшемі' },
  sq: { close: 'Mbyll foton', zoomIn: 'Zmadho', zoomOut: 'Zvogëlo', saveGallery: 'Ruaj në galeri', saveDownloads: 'Ruaj te Shkarkimet', share: 'Ndaj', info: 'Info',
    sender: 'Nga', time: 'Koha', size: 'Madhësia' },
  bs: { close: 'Zatvori fotografiju', zoomIn: 'Uvećaj', zoomOut: 'Umanji', saveGallery: 'Sačuvaj u galeriju', saveDownloads: 'Sačuvaj u Preuzimanja', share: 'Podijeli',
    info: 'Info', sender: 'Od', time: 'Vrijeme', size: 'Veličina' },
  so: { close: 'Xir sawirka', share: 'La wadaag', info: 'Macluumaad', saveGallery: 'Ku kaydi gallery', saveDownloads: 'Ku kaydi Downloads' },
};

export function photoViewerStrings(language: SupportedLanguage | string | null | undefined): PhotoViewerStrings {
  const table = language ? TABLE[language as SupportedLanguage] : undefined;
  return table ? { ...en, ...table } : en;
}
