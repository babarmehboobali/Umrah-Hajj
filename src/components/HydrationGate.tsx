import { LaunchArtwork } from '../../branding/LaunchArtwork';
import { t } from '@/i18n/translations';
import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { useVaultStore } from '@/store/useVaultStore';
import { useRitualStore } from '@/store/useRitualStore';
import { IntroOverlay } from '@/features/intro/IntroOverlay';
import { loadPlatinumFonts, platinumFontsReady } from '@/theme/fontPatch';

const STORES = [useAppStore, useMeshStore, useVaultStore, useRitualStore];

/** Waits for AsyncStorage-backed stores to load so onboarding / entitlement never flash wrong values. */
export function HydrationGate({ children }: { children: ReactNode }) {
  const [storesReady, setStoresReady] = useState(() => STORES.every((st) => st.persist.hasHydrated()));
  const [fontsReady, setFontsReady] = useState(platinumFontsReady());
  // 1.1.3: bundled Platinum fonts load from the APK in a few ms; never blocks longer than 2.5 s (then the system font is used).
  useEffect(() => {
    if (fontsReady) return;
    let alive = true;
    void loadPlatinumFonts().then(() => alive && setFontsReady(true));
    const timer = setTimeout(() => alive && setFontsReady(true), 2500);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [fontsReady]);
  const ready = storesReady && fontsReady;
  const setReady = setStoresReady;
  useEffect(() => {
    if (storesReady) return;
    const check = () => {
      if (STORES.every((st) => st.persist.hasHydrated())) setReady(true);
    };
    const unsubs = STORES.map((st) => st.persist.onFinishHydration(check));
    check();
    // P0-A / A3: the timer re-checks; it no longer opens the app on stores that did not load (that let the app run on
    // locked storage after 4 s). SecureBootstrapGate keeps offline SOS available when storage is broken (D3).
    const timer = setTimeout(check, 4000);
    return () => {
      unsubs.forEach((u) => u());
      clearTimeout(timer);
    };
  }, [storesReady]);
  if (!ready) return <BrandedHandoff />;
  return (
    <>
      {children}
      <IntroOverlay />
    </>
  );
}

// Only visible while the existing local stores and bundled fonts are becoming ready.
function BrandedHandoff() {
  const language = useAppStore((state) => state.language);
  return (
    <View style={{ flex: 1 }} testID="brand-splash">
      <LaunchArtwork label={t(language).appName} busy showEnglishArtwork={language === 'en'} />
    </View>
  );
}
