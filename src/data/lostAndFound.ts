export interface LostAndFoundOffice {
  id: string;
  city: 'makkah' | 'madinah';
  titleKey: string;
  areaKey: string;
  detailsKey: string;
  arabicPhrase: string;
  latitude: number;
  longitude: number;
  approx: boolean;
}

export interface LostItemProtocol {
  id: 'passport' | 'phone' | 'bag';
  titleKey: string;
  stepsKey: string;
  icon: 'document-text-outline' | 'phone-portrait-outline' | 'bag-handle-outline';
}

export const LOST_AND_FOUND_OFFICES: LostAndFoundOffice[] = [
  {
    id: 'makkah_haram_lost_found',
    city: 'makkah',
    titleKey: 'lfOfficeHaramTitle',
    areaKey: 'lfOfficeHaramArea',
    detailsKey: 'lfOfficeHaramDetails',
    arabicPhrase: 'مكتب المفقودات — المسجد الحرام',
    latitude: 21.4225,
    longitude: 39.8262,
    approx: true,
  },
  {
    id: 'makkah_haram_security_gates',
    city: 'makkah',
    titleKey: 'lfOfficeHaramGatesTitle',
    areaKey: 'lfOfficeHaramGatesArea',
    detailsKey: 'lfOfficeHaramGatesDetails',
    arabicPhrase: 'أمن المسجد الحرام — مفقودات',
    latitude: 21.4216,
    longitude: 39.8256,
    approx: true,
  },
  {
    id: 'madinah_nabawi_lost_found',
    city: 'madinah',
    titleKey: 'lfOfficeNabawiTitle',
    areaKey: 'lfOfficeNabawiArea',
    detailsKey: 'lfOfficeNabawiDetails',
    arabicPhrase: 'مكتب المفقودات — المسجد النبوي',
    latitude: 24.4672,
    longitude: 39.6111,
    approx: true,
  },
  {
    id: 'madinah_nabawi_courtyard_security',
    city: 'madinah',
    titleKey: 'lfOfficeNabawiSecurityTitle',
    areaKey: 'lfOfficeNabawiSecurityArea',
    detailsKey: 'lfOfficeNabawiSecurityDetails',
    arabicPhrase: 'مركز خدمة الزوار والمفقودات',
    latitude: 24.4683,
    longitude: 39.6104,
    approx: true,
  },
];

export const LOST_ITEM_PROTOCOLS: LostItemProtocol[] = [
  {
    id: 'passport',
    titleKey: 'lfProtoPassportTitle',
    stepsKey: 'lfProtoPassportSteps',
    icon: 'document-text-outline',
  },
  {
    id: 'phone',
    titleKey: 'lfProtoPhoneTitle',
    stepsKey: 'lfProtoPhoneSteps',
    icon: 'phone-portrait-outline',
  },
  {
    id: 'bag',
    titleKey: 'lfProtoBagTitle',
    stepsKey: 'lfProtoBagSteps',
    icon: 'bag-handle-outline',
  },
];
