/**
 * 11.6.0: "Invite nearby friends" card for the empty chats screen. Opens the system share sheet, which on Android lists
 * Nearby Share / Quick Share, Bluetooth, messengers. No ads, no network call from the app itself.
 */
import React, { useState } from 'react';
import { Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { PlatinumExtras } from '@/theme/platinumTokens';
import { useAppStore } from '@/store/useAppStore';
import { v116T } from '@/i18n/v116';
import { isRtlLanguage } from '@/i18n/translations';
import { PLAY_WEB_URL } from '@/features/review/reviewGate';
import { ShareQrPanel } from '@/components/ShareQrPanel';
import { step3Strings } from '@/i18n/step3Strings';

export function inviteMessage(template: string, storeUrl: string = PLAY_WEB_URL): string {
  return template.replace('{storeUrl}', storeUrl);
}

export function InviteNearbyCard() {
  const language = useAppStore((s) => s.language);
  const r = v116T(language);
  const rtl = isRtlLanguage(language);
  const s3 = step3Strings(language);
  // §99 step 3, A24 (U069): the Play link as an on-screen QR, for a friend next to you without internet or the app.
  const [showQr, setShowQr] = useState(false);
  const onShare = async () => {
    try {
      await Share.share({ message: inviteMessage(r.inviteOfflineMsg) });
    } catch {
      // user dismissed or no share target: nothing to do
    }
  };
  return (
    <View style={styles.card}>
      <View style={[styles.head, rtl && styles.rtl]}>
        <Ionicons name="bluetooth" size={22} color={PlatinumTheme.colors.gold} />
        <Text style={[styles.title, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling maxFontSizeMultiplier={1.7}>
          {r.inviteOfflineTitle}
        </Text>
      </View>
      <Text style={[styles.body, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling maxFontSizeMultiplier={1.7}>
        {r.inviteOfflineBody}
      </Text>
      <TouchableOpacity
        style={[styles.btn, rtl && styles.rtl]}
        onPress={onShare}
        accessibilityRole="button"
        accessibilityLabel={r.inviteOfflineBtn}
        testID="invite-nearby-btn"
      >
        <Ionicons name="share-social" size={20} color={PlatinumTheme.colors.inkOnGold} />
        <Text style={styles.btnTxt} allowFontScaling maxFontSizeMultiplier={1.5}>{r.inviteOfflineBtn}</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.btnOutline, rtl && styles.rtl]}
        onPress={() => setShowQr((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: showQr }}
        accessibilityLabel={showQr ? s3.qrHideBtn : s3.qrShowBtn}
        testID="invite-qr-btn"
      >
        <Ionicons name="qr-code-outline" size={20} color={PlatinumTheme.colors.textPrimary} />
        <Text style={styles.btnOutlineTxt} allowFontScaling maxFontSizeMultiplier={1.5}>{showQr ? s3.qrHideBtn : s3.qrShowBtn}</Text>
      </TouchableOpacity>
      {showQr ? <ShareQrPanel /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignSelf: 'stretch',
    gap: 8,
    padding: 14,
    marginTop: 8,
    borderRadius: 22,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rtl: { flexDirection: 'row-reverse' },
  title: { flex: 1, color: PlatinumTheme.colors.textPrimary, fontSize: 16, fontWeight: '700' },
  body: { color: PlatinumTheme.colors.textSecondary, fontSize: 14, lineHeight: 20 },
  btn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 52, borderRadius: 16,
    backgroundColor: PlatinumTheme.colors.gold, paddingHorizontal: 16,
  },
  btnTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 15, fontWeight: '700' },
  btnOutline: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 52, borderRadius: 16,
    borderWidth: 1, borderColor: PlatinumExtras.borderStrong, paddingHorizontal: 16,
  },
  btnOutlineTxt: { color: PlatinumTheme.colors.textPrimary, fontSize: 15, fontWeight: '700' },
});
