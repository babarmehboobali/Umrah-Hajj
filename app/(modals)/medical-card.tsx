import { ld } from '@/theme/lightAware';
import React, { useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Alert,
  Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import ViewShot from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import QRCode from 'react-native-qrcode-svg';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { accessibleLineHeight, minTap } from '@/theme/scale';
import { useSacredScreen } from '@/hooks/useSacredScreen';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { useHealthStore } from '@/store/useHealthStore';
import { useHeatSafety } from '@/hooks/useHeatSafety';
import { t, isRtlLanguage } from '@/i18n/translations';

export default function MedicalCardModal() {
  useSacredScreen(); // Emergency medical card: never show ads
  const language = useAppStore((s) => s.language);
  const profile = useAppStore((s) => s.profile);
  const group = useMeshStore((s) => s.group);
  const cardPrivacy = useHealthStore((s) => s.cardPrivacy);
  const setCardPrivacy = useHealthStore((s) => s.setCardPrivacy);
  const { userCoord, hasLiveFix } = useHeatSafety();

  const strings = t(language);
  const isRtl = isRtlLanguage(language);
  const cardRef = useRef<React.ComponentRef<typeof ViewShot>>(null);

  const icePhone = profile.emergencyPhone || group?.hotel.leaderPhone || '';
  const hotelLine = group?.hotel.name
    ? `${group.hotel.name}${
        group.hotel.roomNumber
          ? ` • ${strings.medCardRoomPrefix} ${group.hotel.roomNumber}`
          : ''
      }`
    : '';

  const qrPayload = [
    `MED-ICE:${profile.displayName || 'Pilgrim'}`,
    profile.bloodType ? `BLOOD:${profile.bloodType}` : '',
    icePhone ? `ICE:${icePhone}` : '',
    cardPrivacy.showMedicalNotes && profile.medicalNotes ? `NOTES:${profile.medicalNotes}` : '',
  ]
    .filter(Boolean)
    .join('|');

  const exportMedicalWallpaper = async () => {
    try {
      const uri = await cardRef.current?.capture?.();
      if (uri && (await Sharing.isAvailableAsync())) {
        await Sharing.shareAsync(uri, { dialogTitle: strings.medCardExportBtn });
      } else {
        Alert.alert(strings.medCardExportFallbackTitle, strings.medCardExportFallbackBody);
      }
    } catch {
      Alert.alert(strings.medCardExportFallbackTitle, strings.medCardExportFallbackBody);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={[styles.headerRow, isRtl && styles.rowRtl]}>
          <Text allowFontScaling style={[styles.header, isRtl && styles.textRtl]}>
            {strings.medCardScreenTitle}
          </Text>
          <TouchableOpacity
            style={styles.closeBtn}
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel={strings.closeLabel}
          >
            <Ionicons name="close" size={24} color={PlatinumTheme.colors.textStrong} />
          </TouchableOpacity>
        </View>

        <Text allowFontScaling style={[styles.helperBanner, isRtl && styles.textRtl]}>
          {strings.medCardLockscreenHint}
        </Text>

        {/* High-contrast Lock-Screen Card captured by ViewShot */}
        <ViewShot ref={cardRef} options={{ format: 'png', quality: 1 }}>
          <View style={styles.card}>
            <View style={styles.cardTopBand}>
              <Text allowFontScaling style={styles.arHeader}>
                معلومات طبية للطوارئ
              </Text>
              <Text allowFontScaling style={styles.enHeader}>
                {strings.medCardBannerSubheader}
              </Text>
            </View>

            <View style={styles.fieldRow}>
              <Text allowFontScaling style={[styles.fieldLabel, isRtl && styles.textRtl]}>
                {strings.medCardNameLabel}
              </Text>
              <Text allowFontScaling style={[styles.fieldValueLarge, isRtl && styles.textRtl]}>
                {profile.displayName || '—'}
              </Text>
            </View>

            <View style={[styles.splitRow, isRtl && styles.rowRtl]}>
              <View style={styles.splitBox}>
                <Text allowFontScaling style={[styles.fieldLabel, isRtl && styles.textRtl]}>
                  {strings.medCardAgeLabel}
                </Text>
                <Text allowFontScaling style={[styles.fieldValue, isRtl && styles.textRtl]}>
                  {typeof profile.age === 'number' && profile.age > 0 ? String(profile.age) : '—'}
                </Text>
              </View>
              <View style={[styles.splitBox, styles.bloodBox]}>
                <Text allowFontScaling style={[styles.fieldLabel, isRtl && styles.textRtl]}>
                  {strings.medCardBloodLabel}
                </Text>
                <Text allowFontScaling style={[styles.bloodValue, isRtl && styles.textRtl]}>
                  {profile.bloodType || '—'}
                </Text>
              </View>
            </View>

            {cardPrivacy.showMedicalNotes ? (
              <View style={styles.notesBox}>
                <Text allowFontScaling style={[styles.fieldLabel, isRtl && styles.textRtl]}>
                  {strings.medCardNotesLabel}
                </Text>
                <Text allowFontScaling style={[styles.notesValue, isRtl && styles.textRtl]}>
                  {profile.medicalNotes?.trim()
                    ? profile.medicalNotes.trim()
                    : strings.medCardNoneListed}
                </Text>
              </View>
            ) : null}

            <View style={styles.iceBox}>
              <Text allowFontScaling style={styles.iceLabel}>
                {strings.medCardIceLabel}
              </Text>
              <Text allowFontScaling style={styles.icePhone}>
                {icePhone || strings.medCardAddInProfile}
              </Text>
            </View>

            {cardPrivacy.showHotelRoom && hotelLine ? (
              <View style={styles.fieldRow}>
                <Text allowFontScaling style={[styles.fieldLabel, isRtl && styles.textRtl]}>
                  {strings.medCardHotelLabel}
                </Text>
                <Text allowFontScaling style={[styles.fieldValue, isRtl && styles.textRtl]}>
                  {hotelLine}
                </Text>
                {group?.hotel.addressArabic ? (
                  <Text allowFontScaling style={styles.arAddress}>
                    {group.hotel.addressArabic}
                  </Text>
                ) : null}
              </View>
            ) : null}

            {cardPrivacy.showGpsOnCard && hasLiveFix && userCoord ? (
              <View style={styles.fieldRow}>
                <Text allowFontScaling style={[styles.fieldLabel, isRtl && styles.textRtl]}>
                  {strings.medCardGpsLabel}
                </Text>
                <Text allowFontScaling style={[styles.gpsValue, isRtl && styles.textRtl]}>
                  {userCoord.latitude.toFixed(5)}, {userCoord.longitude.toFixed(5)}
                </Text>
              </View>
            ) : null}

            <View style={[styles.cardFooterRow, isRtl && styles.rowRtl]}>
              <View style={styles.saudi911}>
                <Text allowFontScaling style={[styles.saudi911Title, isRtl && styles.textRtl]}>
                  {strings.medCardSaudiEmergencyTitle}
                </Text>
                <Text allowFontScaling style={[styles.saudi911Num, isRtl && styles.textRtl]}>
                  911 • الإسعاف
                </Text>
              </View>
              <QRCode
                value={qrPayload || 'MED-ICE:PILGRIM'}
                size={84}
                backgroundColor="#FFFFFF"
                color="#000000"
              />
            </View>
          </View>
        </ViewShot>

        <TouchableOpacity
          style={[styles.exportBtn, isRtl && styles.rowRtl]}
          onPress={exportMedicalWallpaper}
          accessibilityRole="button"
          accessibilityLabel={strings.medCardExportBtn}
        >
          <Ionicons name="download-outline" size={22} color={PlatinumTheme.colors.inkOnGold} />
          <Text allowFontScaling style={styles.exportTxt}>
            {strings.medCardExportBtn}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.editProfileBtn, isRtl && styles.rowRtl]}
          onPress={() => router.push('/(modals)/profile-setup')}
          accessibilityRole="button"
          accessibilityLabel={strings.medCardEditProfileBtn}
        >
          <Ionicons name="person-circle-outline" size={20} color={ld('#E5E7EB', '#2B3A42')} />
          <Text allowFontScaling style={styles.editProfileTxt}>
            {strings.medCardEditProfileBtn}
          </Text>
        </TouchableOpacity>

        {/* Privacy Controls */}
        <View style={styles.privacyCard}>
          <Text allowFontScaling style={[styles.privacyTitle, isRtl && styles.textRtl]}>
            {strings.medCardPrivacyHeading}
          </Text>

          <View style={[styles.switchRow, isRtl && styles.rowRtl]}>
            <Text allowFontScaling style={[styles.switchLabel, isRtl && styles.textRtl]}>
              {strings.medCardToggleNotes}
            </Text>
            <Switch
              value={cardPrivacy.showMedicalNotes}
              onValueChange={(v) => setCardPrivacy({ showMedicalNotes: v })}
              accessibilityLabel={strings.medCardToggleNotes}
            />
          </View>

          <View style={[styles.switchRow, isRtl && styles.rowRtl]}>
            <Text allowFontScaling style={[styles.switchLabel, isRtl && styles.textRtl]}>
              {strings.medCardToggleHotel}
            </Text>
            <Switch
              value={cardPrivacy.showHotelRoom}
              onValueChange={(v) => setCardPrivacy({ showHotelRoom: v })}
              accessibilityLabel={strings.medCardToggleHotel}
            />
          </View>

          <View style={[styles.switchRow, isRtl && styles.rowRtl]}>
            <Text allowFontScaling style={[styles.switchLabel, isRtl && styles.textRtl]}>
              {strings.medCardToggleGps}
            </Text>
            <Switch
              value={cardPrivacy.showGpsOnCard}
              onValueChange={(v) => setCardPrivacy({ showGpsOnCard: v })}
              accessibilityLabel={strings.medCardToggleGps}
            />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: ld('#05080B', '#F4F7F8') },
  body: { padding: 16, gap: 14, paddingBottom: 32 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  rowRtl: { flexDirection: 'row-reverse' },
  header: {
    color: PlatinumTheme.colors.elderlyYellow,
    fontSize: 18,
    lineHeight: accessibleLineHeight(18),
    fontWeight: '700',
    flex: 1,
  },
  closeBtn: {
    minWidth: minTap(48),
    minHeight: minTap(48),
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  helperBanner: {
    color: ld('#D1D5DB', '#2B3A42'),
    fontSize: 14,
    lineHeight: accessibleLineHeight(14),
  },
  textRtl: { textAlign: 'right' },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    gap: 10,
    borderWidth: 3,
    borderColor: '#DC2626',
  },
  cardTopBand: {
    backgroundColor: '#B91C1C',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  arHeader: {
    color: '#FFFFFF',
    fontSize: 23,
    lineHeight: accessibleLineHeight(23),
    fontWeight: '700',
    textAlign: 'center',
  },
  enHeader: {
    color: '#FEE2E2',
    fontSize: 12,
    lineHeight: accessibleLineHeight(12),
    fontWeight: '700',
    textAlign: 'center',
  },
  fieldRow: { gap: 2, borderBottomWidth: 1, borderBottomColor: '#E5E7EB', paddingBottom: 6 },
  fieldLabel: {
    color: '#4B5563',
    fontSize: 11,
    lineHeight: accessibleLineHeight(11),
    fontWeight: '700',
  },
  fieldValueLarge: {
    color: ld(PlatinumTheme.colors.surface, '#0B1920'),
    fontSize: 22,
    lineHeight: accessibleLineHeight(22),
    fontWeight: '700',
  },
  fieldValue: {
    color: ld(PlatinumTheme.colors.surface, '#0B1920'),
    fontSize: 16,
    lineHeight: accessibleLineHeight(16),
    fontWeight: '700',
  },
  arAddress: {
    color: ld(PlatinumTheme.colors.surfaceElevated, '#1F2933'),
    fontSize: 15,
    lineHeight: accessibleLineHeight(15),
    fontWeight: '700',
    textAlign: 'right',
  },
  splitRow: { flexDirection: 'row', gap: 10 },
  splitBox: {
    flex: 1,
    backgroundColor: ld(PlatinumTheme.colors.textPrimary, '#F3F6F8'),
    borderRadius: 10,
    padding: 10,
  },
  bloodBox: { backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FECACA' },
  bloodValue: {
    color: '#B91C1C',
    fontSize: 22,
    lineHeight: accessibleLineHeight(22),
    fontWeight: '700',
  },
  notesBox: {
    backgroundColor: '#FFFBEB',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#FDE68A',
    gap: 2,
  },
  notesValue: {
    color: ld(PlatinumTheme.colors.surface, '#0B1920'),
    fontSize: 15,
    lineHeight: accessibleLineHeight(15),
    fontWeight: '700',
  },
  iceBox: {
    backgroundColor: '#ECFDF5',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    alignItems: 'center',
  },
  iceLabel: {
    color: '#065F46',
    fontSize: 11,
    lineHeight: accessibleLineHeight(11),
    fontWeight: '700',
    textAlign: 'center',
  },
  icePhone: {
    color: '#047857',
    fontSize: 22,
    lineHeight: accessibleLineHeight(22),
    fontWeight: '700',
    marginTop: 2,
    textAlign: 'center',
  },
  gpsValue: {
    color: ld(PlatinumTheme.colors.border, '#4B5563'),
    fontSize: 13,
    lineHeight: accessibleLineHeight(13),
    fontWeight: '700',
  },
  cardFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 4,
    gap: 12,
  },
  saudi911: { flex: 1, gap: 2 },
  saudi911Title: {
    color: '#991B1B',
    fontSize: 12,
    lineHeight: accessibleLineHeight(12),
    fontWeight: '700',
  },
  saudi911Num: {
    color: ld(PlatinumTheme.colors.surface, '#0B1920'),
    fontSize: 20,
    lineHeight: accessibleLineHeight(20),
    fontWeight: '700',
  },
  exportBtn: {
    minHeight: minTap(54, true),
    backgroundColor: PlatinumTheme.colors.gold,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 10,
  },
  exportTxt: {
    color: PlatinumTheme.colors.inkOnGold,
    fontWeight: '700',
    fontSize: 15,
    lineHeight: accessibleLineHeight(15),
    flexShrink: 1,
  },
  editProfileBtn: {
    minHeight: minTap(48),
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  editProfileTxt: {
    color: PlatinumTheme.colors.textPrimary,
    fontWeight: '700',
    fontSize: 14,
    lineHeight: accessibleLineHeight(14),
    flexShrink: 1,
  },
  privacyCard: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 16,
    gap: 12,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  privacyTitle: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 15,
    lineHeight: accessibleLineHeight(15),
    fontWeight: '700',
  },
  switchRow: {
    minHeight: minTap(48),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  switchLabel: {
    color: ld('#E5E7EB', '#2B3A42'),
    fontSize: 14,
    lineHeight: accessibleLineHeight(14),
    fontWeight: '700',
    flex: 1,
  },
});
