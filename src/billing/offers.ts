/** "Remove ads" offers (pure data, unit-tested). Prices shown in the app always come from Google Play. */
import type { TranslationStrings } from '@/i18n/translations';
import { SKU_REMOVE_ADS_LIFETIME, SKU_REMOVE_ADS_MONTHLY, SKU_REMOVE_ADS_YEARLY, type EntitlementTier } from './entitlements';

export interface ProductOffer {
  sku: string;
  tier: EntitlementTier;
  kind: 'one_time' | 'subscription';
  title: string;
  titleKey: keyof TranslationStrings;
  /** Suggested list price (DECISIONS.md) — NEVER shown in the app; the UI shows only Play's displayPrice. */
  plannedPrice: string;
  period?: 'month' | 'year';
  highlights: string[];
  highlightKeys: Array<keyof TranslationStrings>;
  bestValue?: boolean;
}

export const REMOVE_ADS_OFFERS: ProductOffer[] = [
  {
    sku: SKU_REMOVE_ADS_LIFETIME,
    tier: 'ad_free_lifetime',
    kind: 'one_time',
    title: 'Remove ads — lifetime',
    titleKey: 'offerLifetimeTitle',
    plannedPrice: 'US$6.99',
    bestValue: true,
    highlights: ['Pay once, no ads ever', 'Restores on a new phone with the same Google account'],
    highlightKeys: ['offerLifetimeHighlight1', 'offerLifetimeHighlight2'],
  },
  {
    sku: SKU_REMOVE_ADS_YEARLY,
    tier: 'ad_free_subscription',
    kind: 'subscription',
    period: 'year',
    title: 'Remove ads — yearly',
    titleKey: 'offerYearlyTitle',
    plannedPrice: 'US$3.99 / year',
    highlights: ['No ads while subscribed', 'Cancel any time in Google Play'],
    highlightKeys: ['offerYearlyHighlight1', 'offerYearlyHighlight2'],
  },
  {
    sku: SKU_REMOVE_ADS_MONTHLY,
    tier: 'ad_free_subscription',
    kind: 'subscription',
    period: 'month',
    title: 'Remove ads — monthly',
    titleKey: 'offerMonthlyTitle',
    plannedPrice: 'US$0.99 / month',
    highlights: ['Good for one trip', 'Cancel any time in Google Play'],
    highlightKeys: ['offerMonthlyHighlight1', 'offerMonthlyHighlight2'],
  },
];

export function getLocalizedOffer(
  offer: ProductOffer,
  strings: TranslationStrings
): { title: string; highlights: string[] } {
  return {
    title: strings[offer.titleKey] ?? offer.title,
    highlights: offer.highlightKeys.map((k, idx) => strings[k] ?? offer.highlights[idx] ?? ''),
  };
}
