import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { getTrackingPermissionsAsync, requestTrackingPermissionsAsync } from 'expo-tracking-transparency';
import mobileAds, {
  AdsConsent,
  AdsConsentDebugGeography,
  AdsConsentPrivacyOptionsRequirementStatus,
  MaxAdContentRating,
} from 'react-native-google-mobile-ads';

let initialized = false;
const extra = Constants.expoConfig?.extra as { adsMode?: string; umpDebugEea?: boolean } | undefined;
const UMP_DEBUG_EEA = extra?.adsMode !== 'production' && extra?.umpDebugEea === true;

/**
 * 1. Google UMP consent (form only where required, e.g. EEA/UK, US states).
 * 2. iOS only, AFTER UMP: ATT prompt while undetermined.
 * 3. Mobile Ads SDK init once. No ad is requested before this resolves with canRequestAds.
 */
export async function ensureAdsConsentAndInit(): Promise<{ canRequestAds: boolean }> {
  let canRequestAds = false;
  try {
    const info = await AdsConsent.gatherConsent(
      UMP_DEBUG_EEA ? { debugGeography: AdsConsentDebugGeography.EEA, testDeviceIdentifiers: ['EMULATOR'] } : {},
    );
    canRequestAds = info.canRequestAds;
  } catch (err) {
    console.warn('[ads] UMP gatherConsent failed', err);
    try {
      canRequestAds = (await AdsConsent.getConsentInfo()).canRequestAds;
    } catch {
      canRequestAds = false;
    }
  }

  if (Platform.OS === 'ios') {
    try {
      const current = await getTrackingPermissionsAsync();
      if (current.status === 'undetermined' && current.canAskAgain) await requestTrackingPermissionsAsync();
    } catch (err) {
      console.warn('[ads] ATT request failed', err);
    }
  }

  if (canRequestAds && !initialized) {
    try {
      // Audience 13+, family-friendly religious app: ads capped at G rating.
      await mobileAds().setRequestConfiguration({
        maxAdContentRating: MaxAdContentRating.G,
        tagForChildDirectedTreatment: false,
        tagForUnderAgeOfConsent: false,
      });
      await mobileAds().initialize();
      initialized = true;
    } catch (err) {
      console.warn('[ads] mobileAds.initialize failed', err);
      return { canRequestAds: false };
    }
  }
  return { canRequestAds };
}

export async function showPrivacyOptions(): Promise<void> {
  try {
    await AdsConsent.showPrivacyOptionsForm();
  } catch (err) {
    console.warn('[ads] privacy options form failed', err);
  }
}

export async function isPrivacyOptionsRequired(): Promise<boolean> {
  try {
    const info = await AdsConsent.getConsentInfo();
    return info.privacyOptionsRequirementStatus === AdsConsentPrivacyOptionsRequirementStatus.REQUIRED;
  } catch {
    return false;
  }
}
