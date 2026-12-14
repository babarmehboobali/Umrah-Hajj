import { ld } from '@/theme/lightAware';
import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardSafeView } from '@/components/ui';
import { Ionicons } from '@/components/ui/Icon';
import { router, useLocalSearchParams } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { reviewedFiqhViews } from '@/content/reviewedFiqh';
import { ReviewNotice } from '@/features/worship/ReviewNotice';
import { getCommonMistakes } from '@/data/commonMistakes';
import { ACCESSIBILITY_LANDMARKS } from '@/engines/HajjEngine';
import { useAppStore } from '@/store/useAppStore';
import { useSacredScreen } from '@/hooks/useSacredScreen';
import { t, isRtlLanguage } from '@/i18n/translations';
import type { Madhhab } from '@/types';
import { scholarFooter } from '@/features/guides/toolCardCopy';

type GuideTab = 'dam' | 'women' | 'wheelchair';

const MADHHABS: Array<{ id: Madhhab; label: string }> = [
  { id: 'hanafi', label: 'Hanafi' },
  { id: 'shafii', label: 'Shafi’i' },
  { id: 'maliki', label: 'Maliki' },
  { id: 'hanbali', label: 'Hanbali' },
];

export default function HajjGuidesModal() {
  useSacredScreen();
  const params = useLocalSearchParams<{ tab?: string }>();
  const initialTab: GuideTab =
    params.tab === 'women' || params.tab === 'wheelchair' ? params.tab : 'dam';

  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);

  const [activeTab, setActiveTab] = useState<GuideTab>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedMadhhab, setSelectedMadhhab] = useState<Madhhab | 'all'>('all');

  // ISL-OD-1: only rulings this build may show (none in public builds until a qualified reviewer approves them).
  // ISL fix r8 (R7-5): the per-language reviewed projection: the user's language when approved, else the approved
  // English marked "[English]", else nothing. Never the shared English ruling JSON.
  const fiqhViews = useMemo(() => reviewedFiqhViews(language), [language]);
  const damRulings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return fiqhViews.filter((r) => {
      const inDamScope = r.category === 'dam' || r.category === 'ihram' || r.category === 'tawaf' || r.category === 'wudu';
      if (!inDamScope) return false;
      if (!q) return true;
      return (
        r.question.toLowerCase().includes(q) ||
        (r.urgentPill ?? '').toLowerCase().includes(q) ||
        r.keywords.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [searchQuery, fiqhViews]);

  const womenRulings = useMemo(
    () => fiqhViews.filter((r) => r.category === 'women'),
    [fiqhViews]
  );

  const womenMistakes = useMemo(
    () => getCommonMistakes(language).filter((m) => m.ritual === 'women'),
    [language]
  );

  const elderlyRulings = useMemo(
    () => fiqhViews.filter((r) => r.category === 'elderly'),
    [fiqhViews]
  );

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardSafeView bottomInsetApplied>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {/* Top Bar */}
        <View style={[styles.row, rtl && styles.rowRtl]}>
          <Text style={[styles.title, rtl && styles.textRtl]}>{strings.hajjGuidesModalTitle}</Text>
          <TouchableOpacity
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel={strings.done}
            onPress={() => router.back()}
          >
            <Text style={styles.close}>{strings.done}</Text>
          </TouchableOpacity>
        </View>

        {/* Section Switcher */}
        <View style={[styles.tabRow, rtl && styles.rowRtl]}>
          {(
            [
              { id: 'dam', label: strings.hajjGuideTabDam },
              { id: 'women', label: strings.hajjGuideTabWomen },
              { id: 'wheelchair', label: strings.hajjGuideTabWheelchair },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <TouchableOpacity
                key={tab.id}
                style={[styles.tabBtn, active && styles.tabBtnActive]}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={tab.label}
                onPress={() => setActiveTab(tab.id)}
              >
                <Text style={[styles.tabTxt, active && styles.tabTxtActive]}>{tab.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <ReviewNotice kind={fiqhViews.length === 0 ? 'fiqh-hidden' : 'awaiting'} language={language} />

        {/* TAB 1: DAM / FIDYAH ("What if I made a mistake?") */}
        {activeTab === 'dam' && (
          <View style={{ gap: 12 }}>
            <View style={styles.searchWrap}>
              <Ionicons name="search" size={18} color={PlatinumTheme.colors.textSecondary} />
              <TextInput
                style={[styles.searchInput, rtl && styles.textRtl]}
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder={strings.hajjDamSearchPlaceholder}
                placeholderTextColor={PlatinumTheme.colors.textSecondary}
                accessibilityLabel={strings.hajjDamSearchPlaceholder}
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity
                  style={styles.clearBtn}
                  accessibilityRole="button"
                  accessibilityLabel={strings.cancel}
                  onPress={() => setSearchQuery('')}
                >
                  <Ionicons name="close-circle" size={20} color={PlatinumTheme.colors.textSecondary} />
                </TouchableOpacity>
              )}
            </View>

            {/* Madhhab Filter Pills */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[styles.madhhabStrip, rtl && styles.rowRtl]}
            >
              <TouchableOpacity
                style={[styles.madhhabPill, selectedMadhhab === 'all' && styles.madhhabPillOn]}
                accessibilityRole="button"
                accessibilityState={{ selected: selectedMadhhab === 'all' }}
                onPress={() => setSelectedMadhhab('all')}
              >
                <Text style={[styles.madhhabTxt, selectedMadhhab === 'all' && { color: PlatinumTheme.colors.inkOnGold }]}>
                  {strings.hajjAllMadhhabs}
                </Text>
              </TouchableOpacity>
              {MADHHABS.map((m) => {
                const on = selectedMadhhab === m.id;
                return (
                  <TouchableOpacity
                    key={m.id}
                    style={[styles.madhhabPill, on && styles.madhhabPillOn]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    onPress={() => setSelectedMadhhab(m.id)}
                  >
                    <Text style={[styles.madhhabTxt, on && { color: PlatinumTheme.colors.inkOnGold }]}>{m.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {damRulings.length === 0 ? (
              <View style={styles.card}>
                <Text style={[styles.bodyTxt, rtl && styles.textRtl]}>{strings.hajjNoSearchResults}</Text>
              </View>
            ) : (
              damRulings.map((item) => (
                <View key={item.id} style={styles.card}>
                  <View style={[styles.row, rtl && styles.rowRtl]}>
                    <Text style={styles.pillTag}>{item.urgentPill}</Text>
                    <Text style={styles.diffTag}>{strings.hajjMadhhabsDifferTag}</Text>
                  </View>
                  <Text style={[styles.cardTitle, rtl && styles.textRtl]}>{item.question}</Text>

                  {MADHHABS.filter((m) => selectedMadhhab === 'all' || selectedMadhhab === m.id).map((m) => (
                    <View key={m.id} style={styles.rulingBox}>
                      <Text style={[styles.madhhabHeading, rtl && styles.textRtl]}>{m.label}</Text>
                      <Text style={[styles.bodyTxt, rtl && styles.textRtl]}>{item.rulings[m.id]}</Text>
                    </View>
                  ))}

                  <Text style={[styles.refTxt, rtl && styles.textRtl]}>
                    {strings.hajjReferenceLabel}: {item.reference}
                  </Text>
                </View>
              ))
            )}

            <TouchableOpacity
              style={styles.nusukBtn}
              accessibilityRole="link"
              accessibilityLabel={strings.hajjOpenNusukBtn}
              onPress={() => void Linking.openURL('https://www.nusuk.sa/')}
            >
              <Ionicons name="open-outline" size={18} color={PlatinumTheme.colors.inkOnGold} />
              <Text style={styles.nusukTxt}>{strings.hajjOpenNusukBtn}</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* TAB 2: WOMEN'S & MAHRAM GUIDE */}
        {activeTab === 'women' && (
          <View style={{ gap: 12 }}>
            {/* Factual Mahram Notice */}
            <View style={styles.card}>
              <Text style={[styles.cardTitle, rtl && styles.textRtl]}>{strings.hajjMahramNoticeTitle}</Text>
              <Text style={[styles.bodyTxt, rtl && styles.textRtl]}>{strings.hajjMahramNoticeBody}</Text>
            </View>

            {/* Practical Women's Notes from COMMON_MISTAKES */}
            <View style={styles.card}>
              <Text style={[styles.cardTitle, rtl && styles.textRtl]}>{strings.hajjWomenPracticalTitle}</Text>
              {/* ISL fix r1 (D2): unreviewed notes are hidden in public builds until a qualified reviewer approves them. */}
              {womenMistakes.length === 0 ? <ReviewNotice kind="hidden-until-reviewed" language={language} /> : null}
              {womenMistakes.map((m) => (
                <View key={m.id} style={styles.rulingBox}>
                  <Text style={[styles.warnHeading, rtl && styles.textRtl]}>{m.mistake}</Text>
                  <Text style={[styles.bodyTxt, rtl && styles.textRtl]}>{m.correct}</Text>
                </View>
              ))}
            </View>

            {/* 4-Madhhab Women's Rulings */}
            {womenRulings.map((item) => (
              <View key={item.id} style={styles.card}>
                <Text style={styles.pillTag}>{item.urgentPill}</Text>
                <Text style={[styles.cardTitle, rtl && styles.textRtl]}>{item.question}</Text>
                {MADHHABS.map((m) => (
                  <View key={m.id} style={styles.rulingBox}>
                    <Text style={[styles.madhhabHeading, rtl && styles.textRtl]}>{m.label}</Text>
                    <Text style={[styles.bodyTxt, rtl && styles.textRtl]}>{item.rulings[m.id]}</Text>
                  </View>
                ))}
                <Text style={[styles.refTxt, rtl && styles.textRtl]}>
                  {strings.hajjReferenceLabel}: {item.reference}
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* TAB 3: WHEELCHAIR & ACCESSIBILITY GUIDE */}
        {activeTab === 'wheelchair' && (
          <View style={{ gap: 12 }}>
            <View style={styles.card}>
              <Text style={[styles.cardTitle, rtl && styles.textRtl]}>{strings.hajjAccessOrientationTitle}</Text>
              <Text style={[styles.bodyTxt, rtl && styles.textRtl]}>{strings.hajjAccessOrientationIntro}</Text>
            </View>

            {ACCESSIBILITY_LANDMARKS.map((lm) => (
              <View key={lm.id} style={styles.card}>
                <Text style={[styles.cardTitle, rtl && styles.textRtl]}>
                  {strings[lm.titleKey as keyof typeof strings]}
                </Text>
                <Text style={[styles.bodyTxt, rtl && styles.textRtl]}>
                  {strings[lm.noteKey as keyof typeof strings]}
                </Text>
                <TouchableOpacity
                  style={styles.navGateBtn}
                  accessibilityRole="button"
                  accessibilityLabel={strings.hajjNavigateGateBtn}
                  onPress={() => router.push('/(modals)/wayfinder')}
                >
                  <Ionicons name="navigate" size={18} color={PlatinumTheme.colors.inkOnGold} />
                  <Text style={styles.nusukTxt}>{strings.hajjNavigateGateBtn}</Text>
                </TouchableOpacity>
              </View>
            ))}

            {/* Practical Accessibility Tips */}
            <View style={styles.card}>
              <Text style={[styles.cardTitle, rtl && styles.textRtl]}>{strings.hajjAccessTipsTitle}</Text>
              <Text style={[styles.bodyTxt, rtl && styles.textRtl]}>• {strings.hajjAccessTip1}</Text>
              <Text style={[styles.bodyTxt, rtl && styles.textRtl]}>• {strings.hajjAccessTip2}</Text>
              <Text style={[styles.bodyTxt, rtl && styles.textRtl]}>• {strings.hajjAccessTip3}</Text>
            </View>

            {/* Wheelchair Fiqh Summary */}
            {elderlyRulings.map((item) => (
              <View key={item.id} style={styles.card}>
                <Text style={[styles.cardTitle, rtl && styles.textRtl]}>{item.question}</Text>
                {MADHHABS.map((m) => (
                  <View key={m.id} style={styles.rulingBox}>
                    <Text style={[styles.madhhabHeading, rtl && styles.textRtl]}>{m.label}</Text>
                    <Text style={[styles.bodyTxt, rtl && styles.textRtl]}>{item.rulings[m.id]}</Text>
                  </View>
                ))}
                <Text style={[styles.refTxt, rtl && styles.textRtl]}>
                  {strings.hajjReferenceLabel}: {item.reference}
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* Non-fatwa scholar footer. ISL fix r6: shown with the guidance it describes, never for hidden content. */}
        {scholarFooter(fiqhViews.length > 0 || womenMistakes.length > 0, language) ? (
          <View style={styles.footerBox}>
            <Text style={[styles.footerTxt, rtl && styles.textRtl]}>{scholarFooter(fiqhViews.length > 0 || womenMistakes.length > 0, language)}</Text>
          </View>
        ) : null}
      </ScrollView>
      </KeyboardSafeView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 16, gap: 14, paddingBottom: 36 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowRtl: { flexDirection: 'row-reverse' },
  textRtl: { textAlign: 'right' },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 19, fontWeight: '700', flex: 1 },
  closeBtn: { minWidth: 56, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  close: { color: PlatinumTheme.colors.gold, fontSize: 16, fontWeight: '700' },
  tabRow: { flexDirection: 'row', gap: 8 },
  tabBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 8,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  tabBtnActive: { backgroundColor: PlatinumTheme.colors.gold, borderColor: PlatinumTheme.colors.gold },
  tabTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  tabTxtActive: { color: PlatinumTheme.colors.inkOnGold },
  searchWrap: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  searchInput: { flex: 1, color: PlatinumTheme.colors.textStrong, fontSize: 14, paddingVertical: 10 },
  clearBtn: { minWidth: 48, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  madhhabStrip: { gap: 8 },
  madhhabPill: {
    minWidth: 68,
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 999,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  madhhabPillOn: { backgroundColor: PlatinumTheme.colors.cyan, borderColor: PlatinumTheme.colors.cyan },
  madhhabTxt: { color: PlatinumTheme.colors.textStrong, fontSize: 13, fontWeight: '700' },
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    gap: 8,
  },
  pillTag: {
    alignSelf: 'flex-start',
    color: PlatinumTheme.colors.gold,
    fontSize: 11,
    fontWeight: '700',
    backgroundColor: PlatinumTheme.colors.bg,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  diffTag: { color: PlatinumTheme.colors.cyan, fontSize: 11, fontWeight: '700' },
  cardTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 16, fontWeight: '700', lineHeight: 22 },
  rulingBox: {
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    gap: 4,
  },
  madhhabHeading: { color: PlatinumTheme.colors.gold, fontSize: 12, fontWeight: '700' },
  warnHeading: { color: ld('#FCA5A5', '#800404'), fontSize: 13, fontWeight: '700' },
  bodyTxt: { color: PlatinumTheme.colors.textPrimary, fontSize: 13, lineHeight: 19 },
  refTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 11, fontStyle: 'italic' },
  nusukBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: PlatinumTheme.colors.gold,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  navGateBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: PlatinumTheme.colors.emerald,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginTop: 4,
  },
  nusukTxt: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '700', fontSize: 13 },
  footerBox: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 12,
    padding: 12,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  footerTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 18, textAlign: 'center' },
});
