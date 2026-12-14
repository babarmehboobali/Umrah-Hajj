import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { TestIds } from 'react-native-google-mobile-ads';
import production from '../../admob.production.json';

export type AdFormat = 'banner' | 'interstitial' | 'appOpen' | 'rewarded';

const TEST_MAP: Record<AdFormat, string> = {
  banner: TestIds.ADAPTIVE_BANNER ?? TestIds.BANNER,
  interstitial: TestIds.INTERSTITIAL,
  appOpen: TestIds.APP_OPEN,
  rewarded: TestIds.REWARDED,
};

/** 'production' only for store builds made with UMRAH_ADS=production; every other build uses Google TEST ads. */
export const ADS_MODE: 'production' | 'test' = Constants.expoConfig?.extra?.adsMode === 'production' ? 'production' : 'test';

export function getAdUnitId(format: AdFormat): string {
  if (ADS_MODE !== 'production') return TEST_MAP[format];
  const os = Platform.OS === 'ios' ? 'ios' : 'android';
  return (production[os] as Record<AdFormat, string>)[format];
}
