import { ld } from '@/theme/lightAware';
import React, { useRef, useState } from 'react';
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
import { useSacredScreen } from '@/hooks/useSacredScreen';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { t, isRtlLanguage } from '@/i18n/translations';
import { PlatinumTheme } from '@/theme/platinumTheme';

export default function ShowToPoliceModal() {
  useSacredScreen(); // Sacred / emergency screen: never show ads here.

  const language = useAppStore((s) => s.language);
  const profile = useAppStore((s) => s.profile);
  const group = useMeshStore((s) => s.group);
  const strings = t(language);
  const rtl = isRtlLanguage(language);

  const cardRef = useRef<React.ComponentRef<typeof ViewShot>>(null);
  const [showUrdu, setShowUrdu] = useState(true);
  const [shareQrInfo, setShareQrInfo] = useState(true);

  const pilgrimName = profile.displayName?.trim() || '';
  const hotelName = group?.hotel.name?.trim() || '';
  const hotelAddressAr = group?.hotel.addressArabic?.trim() || '';
  const roomNumber = group?.hotel.roomNumber?.trim() || '';
  const leaderPhone = group?.hotel.leaderPhone?.trim() || profile.emergencyPhone?.trim() || '';
  const bloodType = profile.bloodType?.trim() || '';
  const medicalNotes = profile.medicalNotes?.trim() || '';
  const hasMedical = Boolean(bloodType || medicalNotes);

  const qrPayload = [
    pilgrimName ? `NAME:${pilgrimName}` : '',
    hotelName ? `HOTEL:${hotelName}` : '',
    roomNumber ? `ROOM:${roomNumber}` : '',
    leaderPhone ? `PHONE:${leaderPhone}` : '',
    bloodType ? `BLOOD:${bloodType}` : '',
    'SAUDI_EMERGENCY:911',
  ]
    .filter(Boolean)
    .join('|');

  const exportWallpaper = async () => {
    try {
      const uri = await cardRef.current?.capture?.();
      if (uri && (await Sharing.isAvailableAsync())) {
        await Sharing.shareAsync(uri, { dialogTitle: strings.policeExportPng });
      } else {
        Alert.alert(strings.policeCardReadyTitle, strings.policeCardReadyBody);
      }
    } catch {
      Alert.alert(strings.policeCardReadyTitle, strings.policeCardReadyBody);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={[styles.discreetBar, rtl && styles.discreetBarRtl]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={[styles.closeBtn, rtl && styles.rowReverse]}
          accessibilityRole="button"
          accessibilityLabel={strings.close}
        >
          <Ionicons name="close" size={26} color={PlatinumTheme.colors.surface} />
          <Text style={styles.closeTxt} allowFontScaling>
            {strings.close}
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        <ViewShot ref={cardRef} options={{ format: 'png', quality: 1 }}>
          <View style={styles.sunlightCard}>
            <View style={styles.emergencyBanner}>
              <Text style={styles.arHeadline} selectable allowFontScaling>
                أنا حاج / معتمر وتائه. أرجو مساعدتي في التواصل مع مجموعتي.
              </Text>
              <Text style={styles.enHeadline} selectable allowFontScaling>
                I am a pilgrim and I am lost. Please help me contact my group.
              </Text>
              {showUrdu ? (
                <Text style={styles.urHeadline} selectable allowFontScaling>
                  میں حاجی / معتمر ہوں اور راستہ بھول گیا ہوں۔ براہِ کرم میرے گروپ سے رابطہ کرانے میں مدد کریں۔
                </Text>
              ) : null}
            </View>

            {pilgrimName ? (
              <View style={styles.infoBlock}>
                <Text style={styles.fieldTag} allowFontScaling>
                  الاسم • NAME
                </Text>
                <Text style={styles.primaryValue} selectable allowFontScaling>
                  {pilgrimName}
                </Text>
              </View>
            ) : null}

            {hotelName || hotelAddressAr || roomNumber ? (
              <View style={styles.infoBlock}>
                <Text style={styles.fieldTag} allowFontScaling>
                  الفندق • HOTEL
                </Text>
                {hotelAddressAr ? (
                  <Text style={styles.arValue} selectable allowFontScaling>
                    {hotelAddressAr}
                  </Text>
                ) : null}
                {hotelName ? (
                  <Text style={styles.primaryValue} selectable allowFontScaling>
                    {hotelName}
                    {roomNumber ? `  •  Room ${roomNumber}` : ''}
                  </Text>
                ) : roomNumber ? (
                  <Text style={styles.primaryValue} selectable allowFontScaling>
                    Room {roomNumber}
                  </Text>
                ) : null}
              </View>
            ) : null}

            {leaderPhone ? (
              <View style={styles.phoneBlock}>
                <Text style={styles.fieldTag} allowFontScaling>
                  رقم المشرف / الطوارئ • LEADER / EMERGENCY PHONE
                </Text>
                <Text style={styles.phoneValue} selectable allowFontScaling>
                  {leaderPhone}
                </Text>
              </View>
            ) : (
              <TouchableOpacity
                style={styles.missingProfileBox}
                onPress={() => router.push('/(modals)/profile-setup')}
                accessibilityRole="button"
                accessibilityLabel={strings.phraseAddPhonePrompt}
              >
                <Text style={styles.missingProfileTxt} allowFontScaling>
                  {strings.phraseAddPhonePrompt}
                </Text>
              </TouchableOpacity>
            )}

            {hasMedical ? (
              <View style={styles.medicalBlock}>
                <Text style={styles.fieldTag} allowFontScaling>
                  معلومات طبية • MEDICAL
                </Text>
                <Text style={styles.medicalValue} selectable allowFontScaling>
                  {bloodType ? `Blood: ${bloodType}` : ''}
                  {bloodType && medicalNotes ? ' • ' : ''}
                  {medicalNotes}
                </Text>
              </View>
            ) : null}

            <View style={styles.saudi911Box}>
              <Text style={styles.saudi911Ar} allowFontScaling>
                رقم الطوارئ الموحد في السعودية: 911
              </Text>
              <Text style={styles.saudi911En} allowFontScaling>
                Saudi Emergency Number: 911
              </Text>
            </View>

            {shareQrInfo && qrPayload.length > 0 ? (
              <View style={styles.qrWrap}>
                <QRCode value={qrPayload} size={112} backgroundColor="#FFFFFF" color="#000000" />
              </View>
            ) : null}
          </View>
        </ViewShot>
        {!hotelAddressAr ? (
          <TouchableOpacity
            style={styles.editPrompt}
            onPress={() => router.push('/(modals)/profile-setup')}
            accessibilityRole="button"
            accessibilityLabel={strings.sosEditAddressPrompt}
          >
            <Text style={styles.editPromptTxt} allowFontScaling>
              {strings.sosEditAddressPrompt}
            </Text>
          </TouchableOpacity>
        ) : null}


        <View style={styles.controlsCard}>
          <View style={[styles.toggleRow, rtl && styles.rowReverse]}>
            <Text
              style={[styles.toggleLabel, { textAlign: rtl ? 'right' : 'left' }]}
              allowFontScaling
            >
              {strings.policeShowUrduToggle}
            </Text>
            <Switch
              value={showUrdu}
              onValueChange={setShowUrdu}
              accessibilityLabel={strings.policeShowUrduToggle}
            />
          </View>

          <View style={[styles.toggleRow, rtl && styles.rowReverse]}>
            <Text
              style={[styles.toggleLabel, { textAlign: rtl ? 'right' : 'left' }]}
              allowFontScaling
            >
              {strings.policeShareQrToggle}
            </Text>
            <Switch
              value={shareQrInfo}
              onValueChange={setShareQrInfo}
              accessibilityLabel={strings.policeShareQrToggle}
            />
          </View>

          <TouchableOpacity
            style={[styles.exportBtn, rtl && styles.rowReverse]}
            onPress={() => void exportWallpaper()}
            accessibilityRole="button"
            accessibilityLabel={strings.policeExportPng}
          >
            <Ionicons name="download-outline" size={22} color="#FFFFFF" />
            <Text style={styles.exportTxt} allowFontScaling>
              {strings.policeExportPng}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#FFFFFF' },
  discreetBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 4,
  },
  discreetBarRtl: {
    justifyContent: 'flex-start',
  },
  rowReverse: {
    flexDirection: 'row-reverse',
  },
  closeBtn: {
    minWidth: 88,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: ld(PlatinumTheme.colors.textPrimary, '#F3F6F8'),
    borderWidth: 1.5,
    borderColor: PlatinumTheme.colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    gap: 4,
  },
  closeTxt: { color: ld(PlatinumTheme.colors.surface, '#0B1920'), fontSize: 15, lineHeight: 20, fontWeight: '700' },
  body: { padding: 16, gap: 14, paddingBottom: 32 },
  sunlightCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 3,
    borderColor: PlatinumTheme.colors.surface,
    padding: 16,
    gap: 12,
  },
  emergencyBanner: {
    backgroundColor: '#B91C1C',
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  arHeadline: {
    color: '#FFFFFF',
    fontSize: 28,
    lineHeight: 42,
    fontWeight: '700',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  enHeadline: {
    color: '#FFFFFF',
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '700',
  },
  urHeadline: {
    color: '#FEF08A',
    fontSize: 18,
    lineHeight: 28,
    fontWeight: '700',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  infoBlock: {
    borderBottomWidth: 1.5,
    borderBottomColor: '#D1D5DB',
    paddingBottom: 10,
    gap: 4,
  },
  fieldTag: {
    color: ld(PlatinumTheme.colors.border, '#4B5563'),
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
  },
  arValue: {
    color: '#000000',
    fontSize: 22,
    lineHeight: 32,
    fontWeight: '700',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  primaryValue: {
    color: '#000000',
    fontSize: 20,
    lineHeight: 28,
    fontWeight: '700',
  },
  phoneBlock: {
    backgroundColor: '#ECFDF5',
    borderWidth: 2,
    borderColor: '#047857',
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  phoneValue: {
    color: '#065F46',
    fontSize: 28,
    lineHeight: 36,
    fontWeight: '700',
    textAlign: 'center',
  },
  medicalBlock: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1.5,
    borderColor: '#DC2626',
    borderRadius: 12,
    padding: 10,
    gap: 4,
  },
  medicalValue: {
    color: '#7F1D1D',
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
  },
  missingProfileBox: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: '#B45309',
    backgroundColor: '#FFFBEB',
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  missingProfileTxt: {
    color: '#92400E',
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
  saudi911Box: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    alignItems: 'center',
    gap: 2,
  },
  saudi911Ar: {
    color: '#FFFFFF',
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '700',
    textAlign: 'center',
  },
  saudi911En: {
    color: '#FDE047',
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
    textAlign: 'center',
  },
  qrWrap: {
    alignItems: 'center',
    paddingTop: 4,
  },
  controlsCard: {
    backgroundColor: ld(PlatinumTheme.colors.textPrimary, '#F3F6F8'),
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#D1D5DB',
    padding: 14,
    gap: 12,
  },
  toggleRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  toggleLabel: {
    color: ld(PlatinumTheme.colors.surface, '#0B1920'),
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    flex: 1,
    flexWrap: 'wrap',
  },
  exportBtn: {
    minHeight: 54,
    borderRadius: 14,
    backgroundColor: PlatinumTheme.colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  exportTxt: {
    color: '#FFFFFF',
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
    flexShrink: 1,
    textAlign: 'center',
  },
  editPrompt: {
    minHeight: 56,
    marginTop: 12,
    marginHorizontal: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#8FB8B0',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    backgroundColor: PlatinumTheme.colors.surface,
  },
  editPromptTxt: {
    color: PlatinumTheme.colors.gold,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
});
