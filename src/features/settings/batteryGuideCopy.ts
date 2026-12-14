/**
 * B3.4 part 2, UI2 (owner phone finding U6): platform-specific battery guidance shows only on its platform. Android
 * vendor steps (battery optimisation, OEM AutoStart; ColorOS / OxygenOS / One UI / HyperOS) are Android-only; iOS has no
 * such settings, so it sees neither the OEM box nor the vendor names.
 */
import type { TranslationStrings } from '@/i18n/translations';

export interface BatteryGuideCopy {
  /** The OEM box with 'Disable battery limit' and 'OEM AutoStart' (Android settings screens). */
  showOemBox: boolean;
  /** The subtitle of the guide's entry in Tools. */
  toolSub: string;
}

export function batteryGuideCopy(platform: string, tr: Pick<TranslationStrings, 'toolBatteryGuideSub' | 'permissionsGuideTitle'>): BatteryGuideCopy {
  if (platform === 'android') return { showOemBox: true, toolSub: tr.toolBatteryGuideSub };
  return { showOemBox: false, toolSub: tr.permissionsGuideTitle };
}
