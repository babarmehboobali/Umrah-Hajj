/**
 * t615u: the Settings tree (ChatGPT UX spec §4, exact order). Pure module: tests assert the order and that
 * no connection/relay toggle exists outside Settings. Each section id maps to a block of controls in
 * app/(modals)/settings.tsx (opened with ?section=<id>); the Settings tab shows these 12 rows.
 */
export const SETTINGS_SECTION_IDS = [
  'profile',
  'privacy',
  'connections',
  'notifications',
  'walkie',
  'appearance',
  'language',
  'battery',
  'storage',
  'ads',
  'help',
  'about',
] as const;

export type SettingsSectionId = (typeof SETTINGS_SECTION_IDS)[number];

export const SETTINGS_SECTION_ICONS: Record<SettingsSectionId, string> = {
  profile: 'person-circle-outline',
  privacy: 'lock-closed-outline',
  connections: 'git-network-outline',
  notifications: 'notifications-outline',
  walkie: 'mic-outline',
  appearance: 'color-palette-outline',
  language: 'language-outline',
  battery: 'battery-charging-outline',
  storage: 'folder-open-outline',
  ads: 'sparkles-outline',
  help: 'help-circle-outline',
  about: 'information-circle-outline',
};

export function parseSettingsSection(raw: unknown): SettingsSectionId | null {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return typeof v === 'string' && (SETTINGS_SECTION_IDS as readonly string[]).includes(v) ? (v as SettingsSectionId) : null;
}
