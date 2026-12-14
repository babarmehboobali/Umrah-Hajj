export interface TransportOption {
  id: string;
  name: string;
  categoryKey: string;
  notesKey: string;
  needsInternet: boolean;
  icon: 'train-outline' | 'bus-outline' | 'car-outline';
}

export interface SafetyChecklistItem {
  id: string;
  titleKey: string;
  detailKey: string;
  icon: 'shield-checkmark-outline' | 'alert-circle-outline' | 'id-card-outline' | 'cash-outline' | 'phone-portrait-outline';
}

export const TRUSTED_TRANSPORT_OPTIONS: TransportOption[] = [
  {
    id: 'haramain_train',
    name: 'Haramain High-Speed Railway (HHR)',
    categoryKey: 'safetyCatIntercityTrain',
    notesKey: 'safetyNotesHaramain',
    needsInternet: true,
    icon: 'train-outline',
  },
  {
    id: 'saptco',
    name: 'SAPTCO Intercity & Express Buses',
    categoryKey: 'safetyCatOfficialBus',
    notesKey: 'safetyNotesSaptco',
    needsInternet: false,
    icon: 'bus-outline',
  },
  {
    id: 'makkah_haram_buses',
    name: 'Makkah Bus / Official Haram Shuttle Buses',
    categoryKey: 'safetyCatLocalShuttle',
    notesKey: 'safetyNotesHaramBus',
    needsInternet: false,
    icon: 'bus-outline',
  },
  {
    id: 'green_official_taxi',
    name: 'Licensed Public Taxis (Official Metered)',
    categoryKey: 'safetyCatOfficialTaxi',
    notesKey: 'safetyNotesOfficialTaxi',
    needsInternet: false,
    icon: 'car-outline',
  },
  {
    id: 'careem',
    name: 'Careem',
    categoryKey: 'safetyCatRideHailing',
    notesKey: 'safetyNotesRideApp',
    needsInternet: true,
    icon: 'car-outline',
  },
  {
    id: 'uber',
    name: 'Uber',
    categoryKey: 'safetyCatRideHailing',
    notesKey: 'safetyNotesRideApp',
    needsInternet: true,
    icon: 'car-outline',
  },
];

export const SAFETY_SCAM_CHECKLIST: SafetyChecklistItem[] = [
  {
    id: 'meter_or_agree',
    titleKey: 'safetyTip1Title',
    detailKey: 'safetyTip1Detail',
    icon: 'cash-outline',
  },
  {
    id: 'closed_hotel_scam',
    titleKey: 'safetyTip2Title',
    detailKey: 'safetyTip2Detail',
    icon: 'alert-circle-outline',
  },
  {
    id: 'airport_helpers',
    titleKey: 'safetyTip3Title',
    detailKey: 'safetyTip3Detail',
    icon: 'shield-checkmark-outline',
  },
  {
    id: 'keep_passport_safe',
    titleKey: 'safetyTip4Title',
    detailKey: 'safetyTip4Detail',
    icon: 'id-card-outline',
  },
  {
    id: 'nusuk_only_permits',
    titleKey: 'safetyTip5Title',
    detailKey: 'safetyTip5Detail',
    icon: 'phone-portrait-outline',
  },
];
