import React from 'react';
import { View, Text, TouchableOpacity, Share, StyleSheet, Alert } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useMeshStore } from '@/store/useMeshStore';
import { useAppStore } from '@/store/useAppStore';
import { zeroTrustSecurity } from '@/engines/ZeroTrustSecurity';
import { isRtlLanguage, t } from '@/i18n/translations';

export const ViralShareCard: React.FC = () => {
  const { group } = useMeshStore();
  const { language, appMode } = useAppStore();
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const storeUrl =
    (Constants.expoConfig?.extra?.storeShareUrl as string) ||
    'https://smartpathapps.com/umrah-radar';

  const shareDeepLinkInvite = async () => {
    if (!group) return;
    const link = zeroTrustSecurity.encodeDeepLinkInvite(group);
    const message = strings.viralDeepLinkInviteMessage
      .replace('{groupName}', group.groupName)
      .replace('{storeUrl}', storeUrl)
      .replace('{link}', link);
    try {
      await Share.share({ message });
    } catch {}
  };

  const shareRecommendation = async () => {
    const message = (
      appMode === 'pilgrimage'
        ? strings.viralRecommendPilgrimageMessage
        : strings.viralRecommendGeneralMessage
    ).replace('{storeUrl}', storeUrl);
    try {
      await Share.share({ message });
    } catch {}
  };

  const recommendLabel = strings.viralRecommendRelativesLabel.replace(
    '{action}',
    strings.recommendApp
  );

  return (
    <View style={styles.card}>
      <View style={[styles.topRow, rtl && styles.rowReverse]}>
        <Ionicons name="people-circle" size={22} color={PlatinumTheme.colors.gold} />
        <View style={styles.headerTextWrap}>
          <Text
            style={[styles.title, { textAlign: rtl ? 'right' : 'left' }]}
            allowFontScaling
          >
            {strings.pairFamilyTitle}
          </Text>
          <Text
            style={[styles.sub, { textAlign: rtl ? 'right' : 'left' }]}
            allowFontScaling
          >
            {strings.viralShareSubtitle}
          </Text>
        </View>
      </View>

      <View style={[styles.btnRow, rtl && styles.rowReverse]}>
        <TouchableOpacity
          style={[styles.btnPrimary, rtl && styles.rowReverse]}
          onPress={() => router.push('/(modals)/qr-pairing')}
          accessibilityRole="button"
          accessibilityLabel={strings.offlineShareApp}
        >
          <Ionicons name="qr-code" size={16} color={PlatinumTheme.colors.inkOnGold} />
          <Text style={styles.btnPrimaryTxt} allowFontScaling>
            {strings.offlineShareApp}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.btnSecondary, rtl && styles.rowReverse]}
          onPress={() => void shareDeepLinkInvite()}
          accessibilityRole="button"
          accessibilityLabel={strings.inviteDeepLink}
        >
          <Ionicons name="logo-whatsapp" size={16} color={PlatinumTheme.colors.emerald} />
          <Text style={styles.btnSecondaryTxt} allowFontScaling>
            {strings.inviteDeepLink}
          </Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={[styles.recommendBtn, rtl && styles.rowReverse]}
        onPress={() => void shareRecommendation()}
        onLongPress={() =>
          Alert.alert(strings.viralOfflineTipTitle, strings.viralOfflineTipBody)
        }
        accessibilityRole="button"
        accessibilityLabel={recommendLabel}
        accessibilityHint={strings.viralOfflineTipBody}
      >
        <Ionicons name="heart" size={14} color={PlatinumTheme.colors.gold} />
        <Text style={styles.recommendTxt} allowFontScaling>
          {recommendLabel}
        </Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 13,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.goldDim,
    gap: 10,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowReverse: { flexDirection: 'row-reverse' },
  headerTextWrap: { flex: 1 },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 14, lineHeight: 20, fontWeight: '700' },
  sub: { color: PlatinumTheme.colors.textSecondary, fontSize: 11, lineHeight: 16 },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  btnPrimary: {
    flex: 1,
    minWidth: 130,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: PlatinumTheme.colors.gold,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 10,
  },
  btnPrimaryTxt: {
    color: PlatinumTheme.colors.inkOnGold,
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '700',
    flexShrink: 1,
    textAlign: 'center',
  },
  btnSecondary: {
    flex: 1,
    minWidth: 130,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.emerald,
  },
  btnSecondaryTxt: {
    color: PlatinumTheme.colors.emerald,
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '700',
    flexShrink: 1,
    textAlign: 'center',
  },
  recommendBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  recommendTxt: {
    color: PlatinumTheme.colors.gold,
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '700',
    flexShrink: 1,
    textAlign: 'center',
  },
});
