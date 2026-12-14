/**
 * v11.3.0 "Share my internet": apps may not switch tethering on by themselves, so this opens the phone's own
 * hotspot / Bluetooth-tethering screen. Falls back to wider settings screens if a vendor hides it.
 */
import { Alert, Linking, Platform } from 'react-native';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';

const ANDROID_TARGETS = ['android.settings.TETHER_SETTINGS', 'android.settings.WIRELESS_SETTINGS', 'android.settings.SETTINGS'];

export async function openShareInternetSettings(): Promise<boolean> {
  const s = t(useAppStore.getState().language);
  if (Platform.OS === 'android') {
    for (const action of ANDROID_TARGETS) {
      try {
        await Linking.sendIntent(action);
        return true;
      } catch {
        /* try the next screen */
      }
    }
    Alert.alert(s.shareInternetTitle, s.shareInternetManual);
    return false;
  }
  // iOS has no public link to Personal Hotspot: explain, then open Settings.
  Alert.alert(s.shareInternetTitle, s.shareInternetIos, [
    { text: s.cancel, style: 'cancel' },
    { text: s.shareInternetOpenSettings, onPress: () => void Linking.openSettings().catch(() => undefined) },
  ]);
  return true;
}
