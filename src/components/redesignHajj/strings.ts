/** UI-only copy. Existing app translations remain authoritative for actions and settings.
 * These new section headings have English, Arabic and Urdu; other locales use English.
 */
const en = {
  connectionGroup: 'Privacy & connections',
  personalGroup: 'Make it yours',
  deviceGroup: 'Device & storage',
  supportGroup: 'Support & app',
  settingsSubtitle: 'Your profile, preferences and connections',
  guideSubtitle: 'Your journey, one step at a time',
  safetySubtitle: 'Help, your group and saved places',
};
export type HajjRedesignCopy = typeof en;
const ar: HajjRedesignCopy = {
  connectionGroup: 'الخصوصية والاتصالات',
  personalGroup: 'خصص تجربتك',
  deviceGroup: 'الجهاز والتخزين',
  supportGroup: 'الدعم والتطبيق',
  settingsSubtitle: 'ملفك الشخصي وتفضيلاتك واتصالاتك',
  guideSubtitle: 'رحلتك، خطوة بخطوة',
  safetySubtitle: 'المساعدة ومجموعتك والأماكن المحفوظة',
};
const ur: HajjRedesignCopy = {
  connectionGroup: 'رازداری اور رابطے',
  personalGroup: 'اپنی پسند کے مطابق',
  deviceGroup: 'فون اور اسٹوریج',
  supportGroup: 'مدد اور ایپ',
  settingsSubtitle: 'آپ کا پروفائل، ترجیحات اور رابطے',
  guideSubtitle: 'آپ کا سفر، قدم بہ قدم',
  safetySubtitle: 'مدد، آپ کا گروپ اور محفوظ مقامات',
};
export function hajjRedesignCopy(language: string): HajjRedesignCopy {
  const code = language.toLowerCase().split(/[-_]/)[0];
  return code === 'ar' ? ar : code === 'ur' ? ur : en;
}
