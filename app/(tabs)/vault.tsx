import { ld } from '@/theme/lightAware';
import React, { useState } from 'react';
import { TIER_LABEL } from '@/billing/entitlements';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, PixelRatio, Platform } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { PlatinumExtras } from '@/theme/platinumTokens';
import { tabBarScrollPadding } from '@/theme/tabBarLayout';
import { StatusBanner } from '@/components/StatusBanner';
import { useVaultStore } from '@/store/useVaultStore';
import { useAppStore } from '@/store/useAppStore';
import { recitationClaim, recitationRecordingsBundled } from '@/features/dua/recitationClaims';
import { audioVoiceEngine } from '@/engines/AudioVoiceEngine';
import { t, isRtlLanguage } from '@/i18n/translations';
import { pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';
import { batteryGuideCopy } from '@/features/settings/batteryGuideCopy';
import { BannerAdSlot } from '@/components/ads/BannerAdSlot';
import { fiqhToolSubtitle, fiqhToolTitle, hajjGuidesToolSubtitle, hajjToolSubtitle, journalToolSubtitle } from '@/features/guides/toolCardCopy';

function formatToken(template: string, key: string, val: string | number): string {
  return template.replace(new RegExp(`\\{\\{?${key}\\}?\\}`, 'g'), String(val));
}

export default function ToolkitVaultScreen() {
  const { permits, entitlement } = useVaultStore();
  const { toggleElderlyMode, language, appMode } = useAppStore();
  const s = t(language);
  const rtl = isRtlLanguage(language);
  const tabInsets = useSafeAreaInsets();
  const listBottomPad = tabBarScrollPadding(tabInsets.bottom, PixelRatio.getFontScale());

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const tools = [
    {
      id: 'tawaf',
      title: s.tabTawaf,
      sub: '',
      icon: 'book-outline' as const,
      color: PlatinumTheme.colors.gold,
      onPress: () => router.navigate('/(tabs)/tawaf'),
    },
    {
      id: 'places',
      title: s.tabWayfinder,
      sub: appMode === 'pilgrimage' ? s.ziyarahSubPilgrimage : s.ziyarahSubTravel,
      icon: 'map-outline' as const,
      color: PlatinumTheme.colors.gold,
      onPress: () => router.push('/(modals)/wayfinder'),
    },
    {
      id: 'settings',
      title: s.settingsTitle,
      sub: `${s.settingsLanguage}: ${language.toUpperCase()} • ${s.settingsRestore} • ${s.settingsPrivacy}`,
      icon: 'settings' as const,
      color: PlatinumTheme.colors.textMuted,
      onPress: () => router.push('/(modals)/settings'),
    },
    {
      id: 'linked_networks',
      title: s.linkedNetTitle,
      sub: s.linkedNetMasterSub,
      icon: 'git-network' as const,
      color: PlatinumTheme.colors.emerald,
      onPress: () => router.push('/(modals)/linked-networks'),
    },
    {
      id: 'radio',
      title: s.toolRadioDiagTitle,
      sub: s.toolRadioDiagSub,
      icon: 'pulse' as const,
      color: PlatinumTheme.colors.emerald,
      onPress: () => router.push('/(modals)/radio-diagnostics'),
    },
    {
      id: 'hajj_companion',
      title: s.toolHajjTitle,
      // ISL fix r6: no promise of content a release build hides (toolCardCopy.ts).
      sub: hajjToolSubtitle(language),
      icon: 'calendar' as const,
      color: PlatinumTheme.colors.gold,
      onPress: () => router.push('/(modals)/hajj-companion'),
    },
    {
      id: 'fiqh_notes',
      title: fiqhToolTitle(language),
      sub: fiqhToolSubtitle(language),
      icon: 'book' as const,
      color: ld('#38BDF8', '#055A80'),
      onPress: () => router.push('/(modals)/fiqh-guide'),
    },
    {
      id: 'profile',
      title: s.toolProfileTitle,
      sub: `${language.toUpperCase()} • ${s.toolProfileSub}`,
      icon: 'person-circle' as const,
      color: PlatinumTheme.colors.emerald,
      onPress: () => router.push('/(modals)/profile-setup'),
    },
    {
      id: 'group_roster',
      title: s.toolRosterTitle,
      sub: s.toolRosterSub,
      icon: 'people-circle' as const,
      color: ld('#38BDF8', '#055A80'),
      onPress: () => router.push('/(modals)/group-roster'),
    },
    {
      id: 'permit_notes',
      title: s.toolPermitsTitle,
      sub: formatToken(s.toolPermitsSub, 'count', permits.length),
      icon: 'lock-closed' as const,
      color: PlatinumTheme.colors.gold,
      onPress: () => router.push('/(modals)/permit-vault'),
    },
    {
      id: 'lost_card',
      title: s.toolSosCardTitle,
      sub: s.toolSosCardSub,
      icon: 'alert-circle' as const,
      color: PlatinumTheme.colors.danger,
      onPress: () => router.push('/(modals)/sos-lost-card'),
    },
    {
      id: 'sign_ocr',
      title: s.toolSignPhrasebookTitle,
      sub: s.toolSignPhrasebookSub,
      icon: 'language' as const,
      color: PlatinumTheme.colors.cyan,
      onPress: () => router.push('/(modals)/sign-ocr'),
    },
    {
      id: 'qr_pairing',
      title: s.toolInviteQrTitle,
      sub: s.toolInviteQrSub,
      icon: 'qr-code' as const,
      color: PlatinumTheme.colors.emerald,
      onPress: () => router.push('/(modals)/qr-pairing'),
    },
    {
      id: 'friends',
      title: s.toolFriendsTitle,
      sub: s.toolFriendsSub,
      icon: 'people' as const,
      color: PlatinumTheme.colors.cyan,
      onPress: () => router.push('/(modals)/friends'),
    },
    {
      id: 'take_me_back',
      title: s.toolTakeMeBackTitle,
      sub: s.toolTakeMeBackSub,
      icon: 'navigate' as const,
      color: PlatinumTheme.colors.gold,
      onPress: () => router.push('/(modals)/take-me-back'),
    },
    {
      id: 'heat_medical',
      title: s.toolHeatMedicalTitle,
      sub: s.toolHeatMedicalSub,
      icon: 'medkit' as const,
      color: PlatinumTheme.colors.danger,
      onPress: () => router.push('/(modals)/heat-medical'),
    },
    {
      id: 'phrase_cards',
      title: s.toolPhraseCardsTitle,
      sub: s.toolPhraseCardsSub,
      icon: 'chatbubble-ellipses' as const,
      color: PlatinumTheme.colors.emerald,
      onPress: () => router.push('/(modals)/phrase-cards'),
    },
    {
      id: 'hajj_guides',
      title: s.toolHajjGuidesTitle,
      sub: hajjGuidesToolSubtitle(language),
      icon: 'map' as const,
      color: PlatinumTheme.colors.gold,
      onPress: () => router.push('/(modals)/hajj-guides'),
    },
    {
      id: 'lost_and_found',
      title: s.toolLostFoundTitle,
      sub: s.toolLostFoundSub,
      icon: 'search' as const,
      color: ld('#38BDF8', '#055A80'),
      onPress: () => router.push('/(modals)/lost-and-found'),
    },
    {
      id: 'safety_taxis',
      title: s.toolTaxisSafetyTitle,
      sub: s.toolTaxisSafetySub,
      icon: 'car' as const,
      color: PlatinumTheme.colors.amber,
      onPress: () => router.push('/(modals)/safety-taxis'),
    },
    {
      // ISL isolated stage: personal worship checklist (user's own items, stored on this phone).
      id: 'checklist',
      title: pilgrimToolsStrings(language).checklistTitle,
      sub: pilgrimToolsStrings(language).checklistSubtitle,
      icon: 'checkbox' as const,
      color: PlatinumTheme.colors.emerald,
      onPress: () => router.push('/(modals)/checklist'),
    },
    {
      id: 'money_tools',
      title: s.toolMoneyToolsTitle,
      sub: s.toolMoneyToolsSub,
      icon: 'cash' as const,
      color: PlatinumTheme.colors.emerald,
      onPress: () => router.push('/(modals)/money-tools'),
    },
    {
      id: 'crowd_timings',
      title: s.toolTimingsTitle,
      sub: s.toolTimingsSub,
      icon: 'time' as const,
      color: '#A78BFA',
      onPress: () => router.push('/(modals)/timings'),
    },
    {
      id: 'journal',
      title: s.toolJournalTitle,
      // ISL fix r8 (R7-7): neutral subtitle, no promise of du'as or a certificate (English only; hidden elsewhere).
      sub: journalToolSubtitle(language),
      icon: 'journal' as const,
      color: PlatinumTheme.colors.gold,
      onPress: () => router.push('/(modals)/journal'),
    },
    {
      id: 'hotel_template',
      title: s.toolHotelTemplateTitle,
      sub: s.toolHotelTemplateSub,
      icon: 'business' as const,
      color: PlatinumTheme.colors.textMuted,
      onPress: () => router.push('/(modals)/hotel-template'),
    },
    {
      id: 'offline_content',
      title: s.toolOfflineContentTitle,
      // ISL fix r4 (CR-1): says recitation is included only when the recordings are bundled.
      sub: recitationClaim('toolOfflineContentSub', language, recitationRecordingsBundled((id) => audioVoiceEngine.hasDuaAudio(id))),
      icon: 'map' as const,
      color: '#A78BFA',
      onPress: () => router.push('/(modals)/pack-manager'),
    },
    {
      id: 'trip_pass',
      title: s.settingsTripPass,
      sub: entitlement === 'free' ? s.vaultTripPassFreeSub : `${TIER_LABEL[entitlement]} ✓`,
      icon: 'star' as const,
      color: PlatinumTheme.colors.gold,
      onPress: () => router.push('/(modals)/trip-pass'),
    },
    {
      id: 'permissions_guide',
      title: s.toolBatteryGuideTitle,
      sub: batteryGuideCopy(Platform.OS, s).toolSub,
      icon: 'shield-checkmark' as const,
      color: PlatinumTheme.colors.textMuted,
      onPress: () => router.push('/(modals)/permissions-guide'),
    },
    {
      id: 'elderly_mode',
      title: s.toolElderlyEasyTitle,
      sub: s.toolElderlyEasySub,
      icon: 'accessibility' as const,
      color: PlatinumTheme.colors.elderlyYellow,
      onPress: toggleElderlyMode,
    },
  ];

  const textAlignStyle = { textAlign: rtl ? ('right' as const) : ('left' as const) };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBanner />
      <View style={styles.bar} testID="toolkit-appbar">
        <Text style={[styles.heading, textAlignStyle]} accessibilityRole="header" allowFontScaling>
          {s.tabToolkit}
        </Text>
        <Text style={[styles.sub, textAlignStyle]} allowFontScaling>
          {appMode === 'pilgrimage' ? s.pilgrimageMode : s.everydayMode}
        </Text>
      </View>
      <ScrollView style={styles.scrollBody} contentContainerStyle={[styles.body, { paddingBottom: listBottomPad }]}>
        {(() => {
          const byId = Object.fromEntries(tools.map((tool) => [tool.id, tool]));
          const emergency = byId.lost_card;
          const sections: Array<{ title: string; ids: string[]; collapsible?: boolean }> = [
            { title: s.moreSectionPilgrimage, ids: ['tawaf', 'places', 'hajj_companion', 'fiqh_notes', 'hajj_guides', 'take_me_back', 'sign_ocr', 'phrase_cards', 'permit_notes', 'hotel_template', 'journal', 'money_tools', 'crowd_timings', 'offline_content'] },
            { title: s.moreSectionSafety, ids: ['heat_medical', 'lost_and_found', 'safety_taxis'] },
          ];
          const renderCard = (tool: (typeof tools)[number], emergencyRow = false) => (
            <TouchableOpacity
              key={tool.id}
              style={[styles.card, rtl && styles.cardRtl, emergencyRow && styles.emergencyCard]}
              onPress={tool.onPress}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={tool.sub ? `${tool.title}. ${tool.sub}` : tool.title}
            >
              <View style={[styles.iconBox, { borderColor: emergencyRow ? '#F87171' : tool.color }]}>
                <Ionicons name={tool.icon} size={22} color={emergencyRow ? '#F87171' : tool.color} />
              </View>
              <View style={styles.cardTextCol}>
                <Text style={[styles.cardTitle, textAlignStyle]} allowFontScaling>
                  {emergencyRow ? s.emergencyHelpRow : tool.title}
                </Text>
                {tool.sub ? (
                  <Text style={[styles.cardSub, textAlignStyle]} allowFontScaling>
                    {tool.sub}
                  </Text>
                ) : null}
              </View>
              <Ionicons
                name={rtl ? 'chevron-back' : 'chevron-forward'}
                size={18}
                color={PlatinumTheme.colors.textMuted}
              />
            </TouchableOpacity>
          );
          return (
            <>
              {emergency ? renderCard(emergency, true) : null}
              {sections.map((sec) => (
                <View key={sec.title} style={styles.sectionBlock}>
                  {sec.collapsible ? (
                    <TouchableOpacity
                      onPress={() => setAdvancedOpen((v) => !v)}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: advancedOpen }}
                      accessibilityLabel={sec.title}
                      style={[styles.advHeader, rtl && styles.cardRtl]}
                    >
                      <Text style={[styles.sectionTitle, { flex: 1 }, textAlignStyle]} allowFontScaling>{sec.title}</Text>
                      <Ionicons name={advancedOpen ? 'chevron-up' : 'chevron-down'} size={18} color={PlatinumTheme.colors.textMuted} />
                    </TouchableOpacity>
                  ) : (
                    <Text style={[styles.sectionTitle, textAlignStyle]} allowFontScaling>
                      {sec.title}
                    </Text>
                  )}
                  {(!sec.collapsible || advancedOpen) ? sec.ids.map((id) => (byId[id] ? renderCard(byId[id]!) : null)) : null}
                </View>
              ))}
            </>
          );
        })()}
      </ScrollView>
      <BannerAdSlot />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumExtras.appBar },
  scrollBody: { backgroundColor: PlatinumTheme.colors.bg },
  bar: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, backgroundColor: PlatinumExtras.appBar },
  body: { padding: 16, gap: 16, paddingBottom: 32 },
  heading: { color: PlatinumExtras.appBarText, fontSize: 22, lineHeight: 28, fontWeight: '700' },
  sub: { color: 'rgba(255,255,255,0.82)', fontSize: 12, marginTop: 2 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 13,
    minHeight: 56,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  cardRtl: {
    flexDirection: 'row-reverse',
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 13,
    backgroundColor: PlatinumTheme.colors.bg,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTextCol: {
    flex: 1,
    flexShrink: 1,
  },
  cardTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 13, fontWeight: '700', lineHeight: 18 },
  cardSub: { color: PlatinumTheme.colors.textSecondary, fontSize: 11, marginTop: 2, lineHeight: 16 },
  emergencyCard: { minHeight: 56, backgroundColor: ld('#1A2A24', '#E9F1EE') },
  advHeader: { flexDirection: 'row', alignItems: 'center', minHeight: 48 },
  sectionBlock: { gap: 12 },
  sectionTitle: { color: PlatinumTheme.colors.gold, fontSize: 13, fontWeight: '700', marginTop: 4 },
});
