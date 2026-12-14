/**
 * Production builds (UMRAH_ADS=production) resolve react-native-google-mobile-ads' TestIds
 * module to this stub (see metro.config.js), so no Google sample ad-unit ID ships in the store
 * bundle. Same keys, empty values: any accidental use fails closed (no ad) instead of serving tests.
 */
export const TestIds = {
  APP_OPEN: '', ADAPTIVE_BANNER: '', BANNER: '', INTERSTITIAL: '', INTERSTITIAL_VIDEO: '',
  REWARDED: '', REWARDED_INTERSTITIAL: '', NATIVE: '', NATIVE_VIDEO: '',
  GAM_APP_OPEN: '', GAM_BANNER: '', GAM_INTERSTITIAL: '', GAM_REWARDED: '',
  GAM_REWARDED_INTERSTITIAL: '', GAM_NATIVE: '', GAM_NATIVE_VIDEO: '',
};
