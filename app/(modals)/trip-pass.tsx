import { ld } from '@/theme/lightAware';
import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Alert, ActivityIndicator, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { REMOVE_ADS_OFFERS, billing } from '@/engines/BillingEngine';
import { useVaultStore } from '@/store/useVaultStore';
import { useAppStore } from '@/store/useAppStore';
import { t, isRtlLanguage } from '@/i18n/translations';
import { getLocalizedFreeFeatures, getLocalizedTierLabel, higherTier, type EntitlementTier } from '@/billing/entitlements';
import { closeUtilityFlow } from '@/ads';
import { BannerAdSlot } from '@/components/ads/BannerAdSlot';
import { RemoveAdsCard } from '@/components/ads/RemoveAdsCard';
import { LEGAL_LINKS } from '@/config/legal';
import { audioVoiceEngine } from '@/engines/AudioVoiceEngine';
import { recitationRecordingsBundled } from '@/features/dua/recitationClaims';

/** Lifetime covers everything; a subscription covers the other subscription too. */
function ownsOffer(entitlement: EntitlementTier, offerTier: EntitlementTier): boolean {
  if (entitlement === 'ad_free_lifetime') return true;
  return entitlement === offerTier;
}

/**
 * v10.1 "Remove ads" screen. Every feature is free; this screen only sells ad removal
 * (lifetime / yearly / monthly) next to the free rewarded "+6h" option.
 */
export default function RemoveAdsModal() {
  const entitlement = useVaultStore((s) => s.entitlement);
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const textAlign = rtl ? 'right' : 'left';
  const rowDirection = rtl ? 'row-reverse' : 'row';

  const [prices, setPrices] = useState<Record<string, string>>({});
  const [busySku, setBusySku] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [storeReachable, setStoreReachable] = useState<boolean | null>(null);

  useEffect(() => {
    void billing.loadPrices().then((p) => {
      setPrices(p);
      setStoreReachable(Object.keys(p).length > 0);
    });
    return billing.subscribe((e) => {
      const currentStrings = t(useAppStore.getState().language);
      setBusySku(null);
      if (e.tier) {
        useVaultStore.getState().setEntitlement(higherTier(useVaultStore.getState().entitlement, e.tier));
        Alert.alert(currentStrings.tripPassThankYouTitle, currentStrings.tripPassThankYouBody);
      } else if (e.pending) {
        Alert.alert(currentStrings.tripPassPendingTitle, currentStrings.tripPassPendingBody);
      } else if (e.error && e.error !== 'cancelled') {
        Alert.alert(currentStrings.tripPassPurchaseFailedTitle, e.error);
      }
    });
  }, []);

  const close = () => {
    router.back();
    closeUtilityFlow();
  };

  const handleBuy = async (sku: string) => {
    setBusySku(sku);
    const started = await billing.buy(sku);
    if (!started) {
      setBusySku(null);
      Alert.alert(strings.tripPassStoreUnavailableTitle, strings.tripPassStoreUnavailableBuyBody);
    }
  };

  const handleRestore = async () => {
    setRestoring(true);
    const tier = await billing.restore();
    setRestoring(false);
    if (tier === null) {
      Alert.alert(strings.tripPassStoreUnavailableTitle, strings.tripPassStoreUnavailableRestoreBody);
      return;
    }
    useVaultStore.getState().setEntitlement(tier);
    const restoredMsg = strings.tripPassRestoreSuccessBody.replace('{tier}', getLocalizedTierLabel(tier, language));
    Alert.alert(
      strings.tripPassRestoreTitle,
      tier === 'free' ? strings.tripPassRestoreNoneBody : restoredMsg
    );
  };

  const getLocalizedOfferTitle = (sku: string, fallback: string): string => {
    if (sku.endsWith('remove_ads_lifetime')) return strings.tripPassOfferLifetimeTitle;
    if (sku.endsWith('remove_ads_yearly')) return strings.tripPassOfferYearlyTitle;
    if (sku.endsWith('remove_ads_monthly')) return strings.tripPassOfferMonthlyTitle;
    return fallback;
  };

  const getLocalizedOfferPeriod = (period?: string): string => {
    if (!period) return '';
    if (period === 'year') return strings.tripPassPeriodYear;
    if (period === 'month') return strings.tripPassPeriodMonth;
    return period;
  };

  const getLocalizedOfferHighlights = (sku: string, fallback: string[]): string[] => {
    if (sku.endsWith('remove_ads_lifetime')) {
      return [strings.tripPassHighlightLifetime1, strings.tripPassHighlightLifetime2];
    }
    if (sku.endsWith('remove_ads_yearly')) {
      return [strings.tripPassHighlightYearly1, strings.tripPassHighlightYearly2];
    }
    if (sku.endsWith('remove_ads_monthly')) {
      return [strings.tripPassHighlightMonthly1, strings.tripPassHighlightMonthly2];
    }
    return fallback;
  };

  // ISL fix r5 (C-R5-H3): the recitation line only when the recordings are bundled.
  const freeFeatures = getLocalizedFreeFeatures(language, recitationRecordingsBundled((id) => audioVoiceEngine.hasDuaAudio(id)));

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={[styles.row, { flexDirection: rowDirection }]}>
          <Text allowFontScaling style={[styles.title, { textAlign }]}>
            {strings.tripPassTitle}
          </Text>
          <TouchableOpacity
            onPress={close}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel={strings.tripPassCloseA11y}
            hitSlop={10}
          >
            <Text allowFontScaling style={styles.close}>{strings.tripPassClose}</Text>
          </TouchableOpacity>
        </View>
        <Text allowFontScaling style={[styles.sub, { textAlign }]}>
          {strings.tripPassYourPlan.replace('{plan}', getLocalizedTierLabel(entitlement, language))}
        </Text>
        <View style={[styles.freeBox, { flexDirection: rowDirection }]}>
          <Ionicons name="gift" size={16} color={PlatinumTheme.colors.emerald} />
          <View style={styles.freeContent}>
            <Text allowFontScaling style={[styles.freeTitle, { textAlign }]}>
              {strings.tripPassFreeForEveryoneTitle}
            </Text>
            {freeFeatures.map((f) => (
              <Text key={f} allowFontScaling style={[styles.freeTxt, { textAlign }]}>
                • {f}
              </Text>
            ))}
            <Text allowFontScaling style={[styles.freeTxt, { textAlign }]}>
              {strings.tripPassSacredAdFreeNote}
            </Text>
          </View>
        </View>

        <RemoveAdsCard />

        <Text allowFontScaling style={[styles.section, { textAlign }]}>
          {strings.tripPassSectionRemoveForever}
        </Text>
        {REMOVE_ADS_OFFERS.map((o) => {
          const owned = ownsOffer(entitlement, o.tier);
          // Only a price Google Play returned is shown; no hardcoded price that looks live.
          const price = prices[o.sku];
          const purchasable = Boolean(price) && !owned;
          const verb = o.kind === 'subscription' ? strings.tripPassVerbSubscribe : strings.tripPassVerbBuyOnce;
          const localizedPeriod = getLocalizedOfferPeriod(o.period);
          const localizedTitle = getLocalizedOfferTitle(o.sku, o.title);
          const localizedHighlights = getLocalizedOfferHighlights(o.sku, o.highlights);

          const buyLabel = owned
            ? strings.tripPassStatusOwned
            : price
              ? strings.tripPassBuyWithPrice.replace('{verb}', verb).replace('{price}', price)
              : storeReachable === null
                ? strings.tripPassLoadingPrice
                : strings.tripPassPriceUnavailable;

          return (
            <View key={o.sku} style={[styles.card, o.bestValue && styles.cardBest]}>
              {o.bestValue ? (
                <Text allowFontScaling style={[styles.bestTag, rtl && styles.bestTagRtl]}>
                  {strings.tripPassBestValue}
                </Text>
              ) : null}
              <View style={[styles.row, { flexDirection: rowDirection }]}>
                <Text allowFontScaling style={[styles.offerTitle, { textAlign }]}>
                  {localizedTitle}
                </Text>
                <Text allowFontScaling style={styles.price}>
                  {price
                    ? `${price}${localizedPeriod ? ` / ${localizedPeriod}` : ''}`
                    : storeReachable === null
                      ? '—'
                      : '—'}
                </Text>
              </View>
              {localizedHighlights.map((h) => (
                <Text key={h} allowFontScaling style={[styles.item, { textAlign }]}>
                  • {h}
                </Text>
              ))}
              <TouchableOpacity
                style={[styles.buyBtn, !purchasable && styles.buyOff]}
                disabled={!purchasable || busySku !== null}
                onPress={() => void handleBuy(o.sku)}
                accessibilityRole="button"
                accessibilityLabel={buyLabel}
              >
                {busySku === o.sku ? (
                  <ActivityIndicator color={PlatinumTheme.colors.inkOnGold} />
                ) : (
                  <Text allowFontScaling style={styles.buyTxt}>{buyLabel}</Text>
                )}
              </TouchableOpacity>
            </View>
          );
        })}
        {storeReachable === false ? (
          <Text allowFontScaling style={[styles.warn, { textAlign }]}>
            {strings.tripPassPricesLoadFailed}
          </Text>
        ) : null}
        <TouchableOpacity
          style={styles.restore}
          onPress={() => void handleRestore()}
          disabled={restoring}
          accessibilityRole="button"
          accessibilityLabel={strings.tripPassRestorePurchases}
        >
          {restoring ? (
            <ActivityIndicator color={PlatinumTheme.colors.gold} />
          ) : (
            <Text allowFontScaling style={styles.restoreTxt}>{strings.tripPassRestorePurchases}</Text>
          )}
        </TouchableOpacity>
        <Text allowFontScaling style={styles.legal}>
          {strings.tripPassLegalDisclaimer}
        </Text>
        <View style={[styles.links, { flexDirection: rowDirection }]}>
          <TouchableOpacity
            style={styles.linkBtn}
            onPress={() => void Linking.openURL(LEGAL_LINKS.terms)}
            accessibilityRole="link"
          >
            <Text allowFontScaling style={styles.link}>{strings.tripPassLinkTerms}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.linkBtn}
            onPress={() => void Linking.openURL(LEGAL_LINKS.privacy)}
            accessibilityRole="link"
          >
            <Text allowFontScaling style={styles.link}>{strings.tripPassLinkPrivacy}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.linkBtn}
            onPress={() => void Linking.openURL('https://play.google.com/store/account/subscriptions')}
            accessibilityRole="link"
          >
            <Text allowFontScaling style={styles.link}>{strings.tripPassLinkManageSub}</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
      <BannerAdSlot />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 18, gap: 16, paddingBottom: 32 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 20, fontWeight: '700', flex: 1, lineHeight: 28 },
  closeBtn: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 8 },
  close: { color: PlatinumTheme.colors.gold, fontSize: 15, fontWeight: '700', lineHeight: 22 },
  sub: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 18 },
  section: { color: PlatinumTheme.colors.gold, fontSize: 13, fontWeight: '700', marginTop: 6, lineHeight: 20 },
  freeBox: { flexDirection: 'row', gap: 8, backgroundColor: PlatinumTheme.colors.emeraldSoft, borderRadius: 14, padding: 10 },
  freeContent: { flex: 1, gap: 4 },
  freeTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 13, fontWeight: '700', lineHeight: 19 },
  freeTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 18 },
  featRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: PlatinumTheme.colors.surface, borderRadius: 20, padding: 10, borderWidth: PlatinumTheme.shape.cardBorder, borderColor: PlatinumTheme.colors.border },
  featHighlight: { borderColor: PlatinumTheme.colors.gold, borderWidth: 2 },
  featTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 13, fontWeight: '700', lineHeight: 19 },
  featDetail: { color: PlatinumTheme.colors.textSecondary, fontSize: 11, lineHeight: 16 },
  featFree: { color: PlatinumTheme.colors.textMuted, fontSize: 11, marginTop: 2, lineHeight: 15 },
  featOn: { color: PlatinumTheme.colors.emerald, fontSize: 11, fontWeight: '700', marginTop: 2, lineHeight: 16 },
  featBtn: { backgroundColor: PlatinumTheme.colors.gold, borderRadius: 14, minHeight: 48, minWidth: 92, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  featBtnTxt: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '700', fontSize: 12, lineHeight: 18 },
  card: { backgroundColor: PlatinumTheme.colors.surface, borderRadius: 20, padding: 16, borderWidth: 1, borderColor: PlatinumTheme.colors.goldDim, gap: 6 },
  cardBest: { borderColor: PlatinumTheme.colors.gold, borderWidth: 2 },
  bestTag: { alignSelf: 'flex-start', color: PlatinumTheme.colors.inkOnGold, backgroundColor: PlatinumTheme.colors.gold, fontSize: 11, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, overflow: 'hidden', lineHeight: 15 },
  bestTagRtl: { alignSelf: 'flex-end' },
  offerTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 15, fontWeight: '700', flex: 1, lineHeight: 22 },
  price: { color: PlatinumTheme.colors.gold, fontSize: 17, fontWeight: '700', lineHeight: 24 },
  item: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 18 },
  includes: { color: PlatinumTheme.colors.textMuted, fontSize: 11, lineHeight: 15 },
  buyBtn: { backgroundColor: PlatinumTheme.colors.gold, borderRadius: 14, minHeight: 48, justifyContent: 'center', alignItems: 'center', marginTop: 6, paddingHorizontal: 12, paddingVertical: 8 },
  buyOff: { opacity: 0.55 },
  buyTxt: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '700', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  warn: { color: PlatinumTheme.colors.amber, fontSize: 11, lineHeight: 17 },
  restore: { alignItems: 'center', minHeight: 48, justifyContent: 'center', paddingHorizontal: 12 },
  restoreTxt: { color: PlatinumTheme.colors.gold, fontWeight: '700', fontSize: 14, lineHeight: 20 },
  legal: { color: PlatinumTheme.colors.textSecondary, fontSize: 11, textAlign: 'center', lineHeight: 17 },
  links: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 12 },
  linkBtn: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 8 },
  link: { color: PlatinumTheme.colors.cyan, fontSize: 12, fontWeight: '700', textDecorationLine: 'underline', lineHeight: 18 },
});
