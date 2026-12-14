import type { Ionicons } from '@expo/vector-icons';

export type IoniconName = keyof typeof Ionicons.glyphMap;

export const AppIcons = {
  radar: 'radio',
  radarOff: 'radio-outline',
  walkie: 'mic',
  chat: 'chatbubbles',
  sos: 'warning',
  qibla: 'compass',
  places: 'navigate',
  toolkit: 'shield-checkmark',
  grid: 'grid',
  back: 'chevron-back',
  forward: 'chevron-forward',
  group: 'people',
  qr: 'qr-code',
  profile: 'person-circle',
  safety: 'shield-checkmark',
  permissions: 'key',
  pilgrimage: 'moon',
  everyday: 'airplane',
  healthOk: 'shield-checkmark',
  healthWarn: 'warning',
  returnArrow: 'arrow-up-circle',
  emptyChat: 'chatbubbles-outline',
  emptyPlaces: 'navigate-outline',
  emptyVault: 'folder-open-outline',
} as const satisfies Record<string, IoniconName>;

export type AppIconKey = keyof typeof AppIcons;
