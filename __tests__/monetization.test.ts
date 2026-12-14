import {
  FREE_FEATURES,
  GROUP_LIMIT,
  LEGACY_SKUS,
  MAX_SAVED_PLACES,
  SELLABLE_INAPP_SKUS,
  SELLABLE_SUB_SKUS,
  SKU_LEGACY_FAMILY,
  SKU_LEGACY_MUTAWWIF,
  SKU_LEGACY_PLATINUM,
  SKU_LEGACY_PRO_MONTHLY,
  SKU_LEGACY_PRO_YEARLY,
  SKU_REMOVE_ADS_LIFETIME,
  SKU_REMOVE_ADS_MONTHLY,
  SKU_REMOVE_ADS_YEARLY,
  TIER_BY_SKU,
  higherTier,
  normalizeTier,
  resolveEntitlement,
  shouldAcceptPeer,
  tierRemovesAds,
} from '@/billing/entitlements';
import { REMOVE_ADS_OFFERS } from '@/billing/offers';
import { AD_RULES, isSuppressed, stackAdFreeUntil } from '@/ads/adPolicy';

const bought = (productId: string) => ({ productId, purchaseState: 'purchased' as const });

describe('v10.1 monetization: every feature free, pay only to remove ads', () => {
  test('only the three ad-removal products are sold', () => {
    expect([...SELLABLE_INAPP_SKUS]).toEqual([SKU_REMOVE_ADS_LIFETIME]);
    expect([...SELLABLE_SUB_SKUS].sort()).toEqual([SKU_REMOVE_ADS_MONTHLY, SKU_REMOVE_ADS_YEARLY].sort());
    expect(REMOVE_ADS_OFFERS.map((o) => o.sku).sort()).toEqual([SKU_REMOVE_ADS_LIFETIME, SKU_REMOVE_ADS_MONTHLY, SKU_REMOVE_ADS_YEARLY].sort());
    for (const o of REMOVE_ADS_OFFERS) expect(o.sku.startsWith('com.smartpathapps.umrahoffline.')).toBe(true);
    expect(REMOVE_ADS_OFFERS.find((o) => o.sku === SKU_REMOVE_ADS_LIFETIME)?.kind).toBe('one_time');
  });

  test('all features unlocked for free users: one group limit and place limit for everyone', () => {
    expect(GROUP_LIMIT).toBe(50);
    expect(MAX_SAVED_PLACES).toBe(50);
    expect(shouldAcceptPeer(10, false)).toBe(true);
    expect(shouldAcceptPeer(48, false)).toBe(true);
    expect(shouldAcceptPeer(49, false)).toBe(false);
    expect(shouldAcceptPeer(60, true)).toBe(true);
    expect(FREE_FEATURES.length).toBeGreaterThanOrEqual(8);
  });

  test('ads off when ANY ad-removal entitlement is owned (new or legacy)', () => {
    expect(tierRemovesAds('free')).toBe(false);
    for (const sku of [SKU_REMOVE_ADS_LIFETIME, SKU_REMOVE_ADS_MONTHLY, SKU_REMOVE_ADS_YEARLY, ...LEGACY_SKUS]) {
      expect(tierRemovesAds(resolveEntitlement([bought(sku)]))).toBe(true);
    }
    expect(resolveEntitlement([bought(SKU_LEGACY_PLATINUM)])).toBe('ad_free_lifetime');
    expect(resolveEntitlement([bought(SKU_LEGACY_FAMILY)])).toBe('ad_free_lifetime');
    expect(resolveEntitlement([bought(SKU_LEGACY_MUTAWWIF)])).toBe('ad_free_lifetime');
    expect(resolveEntitlement([bought(SKU_LEGACY_PRO_MONTHLY)])).toBe('ad_free_subscription');
    expect(resolveEntitlement([bought(SKU_LEGACY_PRO_YEARLY)])).toBe('ad_free_subscription');
    expect(Object.keys(TIER_BY_SKU)).toHaveLength(8);
  });

  test('pending / unknown / foreign purchases never remove ads; lifetime beats subscription', () => {
    expect(resolveEntitlement([{ productId: SKU_REMOVE_ADS_LIFETIME, purchaseState: 'pending' }])).toBe('free');
    expect(resolveEntitlement([{ productId: SKU_REMOVE_ADS_YEARLY, purchaseState: 'unknown' }])).toBe('free');
    expect(resolveEntitlement([bought('com.other.app.thing')])).toBe('free');
    expect(resolveEntitlement([bought(SKU_REMOVE_ADS_MONTHLY), bought(SKU_REMOVE_ADS_LIFETIME)])).toBe('ad_free_lifetime');
    expect(higherTier('ad_free_subscription', 'ad_free_lifetime')).toBe('ad_free_lifetime');
    expect(higherTier('free', 'ad_free_subscription')).toBe('ad_free_subscription');
  });

  test('tiers saved by v9/v10.0 migrate to ad-free tiers', () => {
    expect(normalizeTier('platinum_lifetime')).toBe('ad_free_lifetime');
    expect(normalizeTier('family_trip_pass')).toBe('ad_free_lifetime');
    expect(normalizeTier('mutawwif_agency_pass')).toBe('ad_free_lifetime');
    expect(normalizeTier('pro_subscription')).toBe('ad_free_subscription');
    expect(normalizeTier(undefined)).toBe('free');
    expect(normalizeTier('garbage')).toBe('free');
    expect(normalizeTier('ad_free_lifetime')).toBe('ad_free_lifetime');
  });

  test('paid ad-free suppresses ads; free rewarded +6h stacks to 24h', () => {
    expect(isSuppressed({ sacredScreen: false, emergency: false, paidAdFree: true })).toBe(true);
    expect(isSuppressed({ sacredScreen: true, emergency: false, paidAdFree: false })).toBe(true);
    expect(isSuppressed({ sacredScreen: false, emergency: false, paidAdFree: false })).toBe(false);
    expect(AD_RULES.adFreeHoursPerReward).toBe(6);
    const now = 1_000_000;
    let until = 0;
    for (let i = 0; i < 6; i++) until = stackAdFreeUntil(until, now);
    expect(until - now).toBe(24 * 60 * 60 * 1000);
  });
});
