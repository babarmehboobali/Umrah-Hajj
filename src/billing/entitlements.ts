import { t } from '@/i18n/translations';
import { recitationClaim } from '@/features/dua/recitationClaims';
import type { SupportedLanguage as Language } from '@/types';

/**
 * v10.1 entitlement rules (pure, unit-tested; no store SDK imports).
 * EVERY feature is free for everyone. The only paid thing is removing ads:
 *   - Remove Ads lifetime (one-time, non-consumable)
 *   - Remove Ads monthly / yearly (auto-renewing subscriptions)
 * Products sold in v10.0 (Platinum, Pro, Family, Mutawwif) still remove ads for people who own them.
 */
export type EntitlementTier = 'free' | 'ad_free_subscription' | 'ad_free_lifetime';

/** v10.1 products (create these in Play Console). */
export const SKU_REMOVE_ADS_LIFETIME = 'com.smartpathapps.umrahoffline.remove_ads_lifetime';
export const SKU_REMOVE_ADS_MONTHLY = 'com.smartpathapps.umrahoffline.remove_ads_monthly';
export const SKU_REMOVE_ADS_YEARLY = 'com.smartpathapps.umrahoffline.remove_ads_yearly';

/** Legacy products (v9/v10.0). No longer sold, but restore keeps working: owners stay ad-free. */
export const SKU_LEGACY_FAMILY = 'com.smartpathapps.umrahoffline.family_trip_pass';
export const SKU_LEGACY_MUTAWWIF = 'com.smartpathapps.umrahoffline.mutawwif_agency_pass';
export const SKU_LEGACY_PLATINUM = 'com.smartpathapps.umrahoffline.platinum_lifetime';
export const SKU_LEGACY_PRO_MONTHLY = 'com.smartpathapps.umrahoffline.pro_monthly';
export const SKU_LEGACY_PRO_YEARLY = 'com.smartpathapps.umrahoffline.pro_yearly';

export const SELLABLE_INAPP_SKUS = [SKU_REMOVE_ADS_LIFETIME] as const;
export const SELLABLE_SUB_SKUS = [SKU_REMOVE_ADS_MONTHLY, SKU_REMOVE_ADS_YEARLY] as const;
export const LEGACY_SKUS = [SKU_LEGACY_FAMILY, SKU_LEGACY_MUTAWWIF, SKU_LEGACY_PLATINUM, SKU_LEGACY_PRO_MONTHLY, SKU_LEGACY_PRO_YEARLY] as const;

export const TIER_BY_SKU: Record<string, EntitlementTier> = {
  [SKU_REMOVE_ADS_LIFETIME]: 'ad_free_lifetime',
  [SKU_REMOVE_ADS_MONTHLY]: 'ad_free_subscription',
  [SKU_REMOVE_ADS_YEARLY]: 'ad_free_subscription',
  [SKU_LEGACY_FAMILY]: 'ad_free_lifetime',
  [SKU_LEGACY_MUTAWWIF]: 'ad_free_lifetime',
  [SKU_LEGACY_PLATINUM]: 'ad_free_lifetime',
  [SKU_LEGACY_PRO_MONTHLY]: 'ad_free_subscription',
  [SKU_LEGACY_PRO_YEARLY]: 'ad_free_subscription',
};

const RANK: Record<EntitlementTier, number> = { free: 0, ad_free_subscription: 1, ad_free_lifetime: 2 };

/** Same limit for everyone (v10.1: bigger groups are free). Counts this phone. */
export const GROUP_LIMIT = 50;
/** Saved places: free for everyone. */
export const MAX_SAVED_PLACES = 50;

/** Every feature, listed on the "Remove ads" screen as "free for everyone". */
export const FREE_FEATURES: string[] = [
  'SOS “I’m lost” alert to every member, with location and battery',
  'Group radar, walkie-talkie and messages with no SIM or internet',
  'Groups of up to 50 phones',
  'Automatic and manual Tawaf & Sa’i counter',
  'Up to 50 saved places, with photos',
  'Permit & ticket vault',
  'Leader tools: roll-call and elderly priority',
  'Hajj day sync and keepsake card',
  // ISL fix r5 (C-R5-H3): the full line claims du'a recitation; it is an internal review fixture
  // (recitationClaims.ts). This is the same line cut before its second comma (entitlementFreeFeatEssentialsNeutral).
  'Prayer times, Qibla',
];

/**
 * ISL fix r5 (C-R5-H3): the last line claims du'as with recitation; it is shown only when the recordings are bundled
 * (recitationRecordingsBundled), otherwise its neutral form.
 */
export function getLocalizedFreeFeatures(lang: Language, recordingsBundled = false): string[] {
  const strings = t(lang);
  return [
    strings.entitlementFreeFeatSos,
    strings.entitlementFreeFeatRadar,
    strings.entitlementFreeFeatGroupSize,
    strings.entitlementFreeFeatCounter,
    strings.entitlementFreeFeatSavedPlaces,
    strings.entitlementFreeFeatVault,
    strings.entitlementFreeFeatLeaderTools,
    strings.entitlementFreeFeatHajjSync,
    recitationClaim('entitlementFreeFeatEssentials', lang, recordingsBundled),
  ];
}

export interface OwnedPurchaseLike {
  productId: string;
  purchaseState: 'pending' | 'purchased' | 'unknown';
}

/** Highest ad-free tier among PURCHASED products. Play returns only ACTIVE subscriptions. */
export function resolveEntitlement(purchases: readonly OwnedPurchaseLike[]): EntitlementTier {
  let best: EntitlementTier = 'free';
  for (const p of purchases) {
    if (p.purchaseState !== 'purchased') continue;
    const tier = TIER_BY_SKU[p.productId];
    if (tier && RANK[tier] > RANK[best]) best = tier;
  }
  return best;
}

export function higherTier(a: EntitlementTier, b: EntitlementTier): EntitlementTier {
  return RANK[a] >= RANK[b] ? a : b;
}

/** Any owned ad-removal product (new or legacy) removes ads. */
export function tierRemovesAds(tier: EntitlementTier): boolean {
  return tier !== 'free';
}

/** Maps a tier saved by an older version (v9/v10.0 names) to a v10.1 tier. */
export function normalizeTier(raw: unknown): EntitlementTier {
  if (raw === 'free' || raw === 'ad_free_subscription' || raw === 'ad_free_lifetime') return raw;
  if (raw === 'pro_subscription') return 'ad_free_subscription';
  if (raw === 'family_trip_pass' || raw === 'platinum_lifetime' || raw === 'mutawwif_agency_pass') return 'ad_free_lifetime';
  return 'free';
}

/** Group cap: already-known members always stay; new ones up to GROUP_LIMIT (this phone included). */
export function shouldAcceptPeer(knownOtherPeers: number, alreadyKnown: boolean): boolean {
  if (alreadyKnown) return true;
  return knownOtherPeers + 1 < GROUP_LIMIT;
}

export const TIER_LABEL: Record<EntitlementTier, string> = {
  free: 'Free (with ads)',
  ad_free_subscription: 'No ads (subscription)',
  ad_free_lifetime: 'No ads (lifetime)',
};

export function getLocalizedTierLabel(tier: EntitlementTier, lang: Language): string {
  const strings = t(lang);
  switch (tier) {
    case 'free':
      return strings.entitlementTierFree;
    case 'ad_free_subscription':
      return strings.entitlementTierSubscription;
    case 'ad_free_lifetime':
      return strings.entitlementTierLifetime;
  }
}
