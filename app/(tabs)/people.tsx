import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { usePlatinum } from '@/theme/usePlatinum';
import { PlatinumExtras as X } from '@/theme/platinumTokens';
import { StatusBanner } from '@/components/StatusBanner';
import { useAppStore } from '@/store/useAppStore';
import { useFriendsStore } from '@/store/useFriendsStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { noPhonesNearbyLine } from '@/features/status/bridgeChipStatus';
import { isRtlLanguage, t } from '@/i18n/translations';
import { useHasRadioLink, useLivePhoneCount } from '@/hooks/useLivePhones';
import { tree140 } from '@/i18n/settingsTree140';
import { FriendsModalInner, type PeopleSection } from '../(modals)/friends';

/** t615u: People tab = Nearby | Friends | Requests (friendship is independent of groups). */
export default function PeopleTab() {
  const { c: C, minTap } = usePlatinum();
  const styles = makeStyles();
  const language = useAppStore((s) => s.language);
  const tr = tree140(language);
  const strings = t(language);
  const inRange = useLivePhoneCount();
  const hasRadioLink = useHasRadioLink();
  // A detected radio link is NOT an authenticated person, and an idle radio
  // must never display a misleading perpetual "Scanning..." label.
  const bridgeStatus = useMeshLinkStore((s) => s.bridgeStats?.status ?? null);
  // Stage 1 round 2: honest while the internet bridge delivers with no phone in range.
  const live = inRange > 0 ? (inRange === 1 ? strings.chatsPhonesInRangeOne : strings.chatsPhonesInRangeMany).replace('{count}', String(inRange)) : hasRadioLink ? strings.connBadgeConnected : noPhonesNearbyLine(strings.chatsNoPhonesInRange, bridgeStatus, language);
  const rtl = isRtlLanguage(language);
  const [section, setSection] = useState<PeopleSection>('nearby');
  const incoming = useFriendsStore((s) => s.requests.filter((r) => r.direction === 'incoming').length);
  const segs: { id: PeopleSection; label: string; badge?: number }[] = [
    { id: 'nearby', label: tr.segNearby },
    { id: 'friends', label: tr.segFriends },
    { id: 'requests', label: tr.segRequests, badge: incoming },
  ];
  const topBar = (
    <View style={[styles.bar, rtl && styles.rev]} testID="people-appbar">
      <Text style={[styles.title, { textAlign: rtl ? 'right' : 'left' }]} accessibilityRole="header" allowFontScaling>{tr.tabPeople}</Text>
      <Pressable testID="people-scan-qr" style={styles.iconBtn} onPress={() => router.push('/(modals)/profile-qr-scan')} accessibilityRole="button" accessibilityLabel={tr.scanQr}>
        <Ionicons name="scan-outline" size={24} color={C.textPrimary} />
      </Pressable>
    </View>
  );
  const header = (
    <View>
      {/* Actual nearby count plus a neutral route to connection details; no inferred scanning claim. */}
      <Pressable testID="people-nearby-card" style={[styles.card, rtl && styles.rev]} accessibilityRole="button" accessibilityLabel={`${live}. ${tr.connectionStatus}`} onPress={() => router.push('/(modals)/connection-status' as never)}>
        <View style={styles.cardIcon}>
          <Ionicons name="radio-outline" size={22} color={C.emerald} />
        </View>
        <View style={styles.cardText}>
          <Text testID="people-live" style={[styles.cardTitle, { textAlign: rtl ? 'right' : 'left' }]} accessibilityLiveRegion="polite" allowFontScaling>{live}</Text>
          <Text testID="people-connection-diagnostics" style={[styles.cardSub, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>{tr.connectionStatus}</Text>
        </View>
        <Ionicons name={rtl ? 'chevron-back' : 'chevron-forward'} size={18} color={C.textMuted} />
      </Pressable>
      <View style={[styles.segRow, rtl && styles.rev]} accessibilityRole="tablist">
        {segs.map((sg) => {
          const on = sg.id === section;
          return (
            <Pressable key={sg.id} testID={`people-seg-${sg.id}`} onPress={() => setSection(sg.id)} style={[styles.seg, { minHeight: minTap }, on && styles.segOn]} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={sg.badge ? `${sg.label} (${sg.badge})` : sg.label}>
              <Text style={[styles.segTxt, on && styles.segTxtOn]} allowFontScaling>
                {sg.label}{sg.badge ? ` (${sg.badge})` : ''}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
  return (
    // QA 2026-12-01: the top safe-area inset is applied here (as on Chats) so the connection pill sits below the
    // status bar instead of over the clock; the embedded list then skips its own top inset.
    <SafeAreaView style={styles.safe} edges={['top']} testID="people-safe">
      <StatusBanner />
      <FriendsModalInner section={section} embedded topInsetApplied topBar={topBar} header={header} />
    </SafeAreaView>
  );
}

const makeStyles = () => {
  const C = PlatinumTheme.colors;
  return StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  rev: { flexDirection: 'row-reverse' },
    title: { flex: 1, color: C.textPrimary, fontSize: 28, lineHeight: 36, fontWeight: '700' },
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: 76, paddingStart: 20, paddingEnd: 8, paddingVertical: 10, backgroundColor: C.bg },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, marginBottom: 16, borderRadius: 20, minHeight: 76, borderWidth: 1, borderColor: C.border, backgroundColor: C.surface },
  cardIcon: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: X.primarySoft },
  cardText: { flex: 1, minWidth: 0, gap: 3 },
  cardTitle: { color: C.textPrimary, fontSize: 16, lineHeight: 23, fontWeight: '700' },
  cardSub: { color: C.textSecondary, fontSize: 13, lineHeight: 18 },
  iconBtn: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  live: { color: C.textSecondary, fontSize: 13, lineHeight: 18, paddingTop: 8 },
  segRow: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 18, backgroundColor: C.surfaceElevated },
  seg: { flex: 1, minWidth: 0, minHeight: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, paddingVertical: 10 },
  segOn: { backgroundColor: C.gold },
  segTxt: { color: C.textPrimary, fontSize: 14, lineHeight: 21, fontWeight: '600', textAlign: 'center' },
  segTxtOn: { color: C.inkOnGold },
});
};
