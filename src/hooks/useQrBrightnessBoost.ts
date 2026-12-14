import { useEffect } from 'react';
import { Platform } from 'react-native';
import * as Brightness from 'expo-brightness';

/**
 * Raises THIS window's brightness to maximum while a share-QR is on screen (outdoor sunlight makes QR scanning fail),
 * and gives it back on unmount. Window-level only: needs no permission and never changes the system setting.
 */
export function useQrBrightnessBoost(active = true): void {
  useEffect(() => {
    if (!active) return;
    let previous: number | null = null;
    let cancelled = false;
    void (async () => {
      try {
        previous = await Brightness.getBrightnessAsync();
        if (!cancelled) await Brightness.setBrightnessAsync(1);
      } catch {
        /* brightness is a nicety; never block the QR */
      }
    })();
    return () => {
      cancelled = true;
      void (async () => {
        try {
          if (Platform.OS === 'android') await Brightness.restoreSystemBrightnessAsync();
          else if (previous !== null) await Brightness.setBrightnessAsync(previous);
        } catch {
          /* ignore */
        }
      })();
    };
  }, [active]);
}
