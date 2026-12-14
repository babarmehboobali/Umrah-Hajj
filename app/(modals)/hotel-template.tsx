import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardSafeView } from '@/components/ui';
import React, { useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { useSacredScreen } from '@/hooks/useSacredScreen';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { accessibleLineHeight, minTap } from '@/theme/scale';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { isRtlLanguage, t } from '@/i18n/translations';

import {
  formatHotelTemplateText,
  parseHotelTemplateText,
  type HotelTemplateFields,
} from '@/engines/HotelTemplate';
import { HOTEL_FIELD_MAX } from '@/engines/hotelFieldLimits';

export { formatHotelTemplateText, parseHotelTemplateText, type HotelTemplateFields };

export default function MutawwifHotelTemplateScreen(): React.JSX.Element {
  useSacredScreen();

  const language = useAppStore((s) => s.language);
  const profileName = useAppStore((s) => s.profile.displayName);
  const tr = t(language);
  const rtl = isRtlLanguage(language);

  const currentGroup = useMeshStore((s) => s.group);
  const currentHotel = useMeshStore((s) => s.group?.hotel);
  const updateHotel = useMeshStore((s) => s.updateHotel);

  const [name, setName] = useState(currentHotel?.name ?? '');
  const [arabicAddress, setArabicAddress] = useState(currentHotel?.addressArabic ?? '');
  const [meetingPoint, setMeetingPoint] = useState(currentHotel?.busMeetingPoint ?? '');
  const [busPoint, setBusPoint] = useState(currentHotel?.busMeetingPoint ?? '');
  const [pasteBuffer, setPasteBuffer] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [meshSyncedNotice, setMeshSyncedNotice] = useState(false);
  const [isSyncingMesh, setIsSyncingMesh] = useState(false);

  const handleParsePaste = () => {
    const parsed = parseHotelTemplateText(pasteBuffer);
    if (parsed.name) setName(parsed.name);
    if (parsed.arabicAddress) setArabicAddress(parsed.arabicAddress);
    if (parsed.meetingPoint) setMeetingPoint(parsed.meetingPoint);
    if (parsed.busPoint) setBusPoint(parsed.busPoint);
  };

  const handleApplyToGroup = () => {
    const trimmedName = name.trim();
    const trimmedArabic = arabicAddress.trim();
    const trimmedMeeting = meetingPoint.trim();
    const trimmedBus = busPoint.trim();
    const combinedPoint = trimmedMeeting || trimmedBus || undefined;

    updateHotel({
      name: trimmedName,
      addressArabic: trimmedArabic,
      busMeetingPoint: combinedPoint,
    });
    setSavedNotice(true);
    setMeshSyncedNotice(false);
  };

  const handleApplyAndBroadcastMesh = async () => {
    const trimmedName = name.trim();
    const trimmedArabic = arabicAddress.trim();
    const trimmedMeeting = meetingPoint.trim();
    const trimmedBus = busPoint.trim();
    const combinedPoint = trimmedMeeting || trimmedBus || undefined;

    // Only pin the hotel on the map when it already has real coordinates (never the leader's current spot).
    const hotelCoord = currentHotel?.coord;
    const hasHotelCoord = !!hotelCoord && Number.isFinite(hotelCoord.lat) && Number.isFinite(hotelCoord.lng) && !(hotelCoord.lat === 0 && hotelCoord.lng === 0);

    updateHotel({
      name: trimmedName,
      addressArabic: trimmedArabic,
      busMeetingPoint: combinedPoint,
    });
    setSavedNotice(true);

    if (!currentGroup) {
      Alert.alert(
        tr.hotelTemplateNoGroupTitle,
        tr.hotelTemplateNoGroupBody
      );
      return;
    }

    setIsSyncingMesh(true);
    try {
      const anchorLabel = trimmedName || combinedPoint || tr.hotelLabel;
      if (hasHotelCoord && hotelCoord) {
        await p2pMeshController.broadcastAnchor({
          id: `hotel-${Date.now()}`,
          kind: 'hotel',
          label: combinedPoint ? `${anchorLabel} • ${combinedPoint}` : anchorLabel,
          floor: 'G',
          coord: hotelCoord,
          pinnedBy: profileName || tr.meFallback,
          timestampMs: Date.now(),
        });
      }

      const structuredCard = formatHotelTemplateText({
        name: trimmedName,
        arabicAddress: trimmedArabic,
        meetingPoint: trimmedMeeting,
        busPoint: trimmedBus,
      });

      await p2pMeshController.sendTextMessage(structuredCard);
      setMeshSyncedNotice(true);
    } catch {
      Alert.alert(
        tr.hotelTemplateSyncErrorTitle,
        tr.hotelTemplateSyncErrorBody
      );
    } finally {
      setIsSyncingMesh(false);
    }
  };

  const handleShareTemplate = async () => {
    const payload = formatHotelTemplateText({
      name,
      arabicAddress,
      meetingPoint,
      busPoint,
    });
    try {
      await Share.share({ message: payload });
    } catch {
      // User dismissed share sheet
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <KeyboardSafeView bottomInsetApplied>
        <ScrollView keyboardShouldPersistTaps="handled" style={styles.container} contentContainerStyle={styles.content}>
      <View style={[styles.headerRow, rtl && styles.rtlRow]}>
        <Pressable
          onPress={() => router.back()}
          style={styles.closeBtn}
          accessibilityRole="button"
          accessibilityLabel={tr.closeLabel}
        >
          <Ionicons name="close" size={26} color={PlatinumTheme.colors.textPrimary} />
        </Pressable>
        <Text allowFontScaling style={[styles.title, rtl && styles.rtlText]}>
          {tr.hotelTemplateTitle}
        </Text>
      </View>

      <View style={styles.card}>
        <Text allowFontScaling style={[styles.sectionTitle, rtl && styles.rtlText]}>
          {tr.hotelTemplatePasteLabel}
        </Text>
        <TextInput
          value={pasteBuffer}
          onChangeText={setPasteBuffer}
          multiline
          numberOfLines={4}
          allowFontScaling
          placeholder={tr.hotelTemplatePastePlaceholder}
          placeholderTextColor={PlatinumTheme.colors.textMuted}
          style={[styles.input, styles.multilineInput, rtl && styles.rtlText]}
          accessibilityLabel={tr.hotelTemplatePasteLabel}
        />
        <Pressable
          onPress={handleParsePaste}
          style={[styles.secondaryBtn, rtl && styles.rtlRow]}
          accessibilityRole="button"
          accessibilityLabel={tr.hotelTemplateFillButton}
        >
          <Text allowFontScaling style={styles.btnText}>
            {tr.hotelTemplateFillButton}
          </Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text allowFontScaling style={[styles.label, rtl && styles.rtlText]}>
          {tr.hotelLabel}
        </Text>
        <TextInput
          value={name}
          onChangeText={(v) => {
            setName(v);
            setSavedNotice(false);
            setMeshSyncedNotice(false);
          }}
          allowFontScaling
          style={[styles.input, rtl && styles.rtlText]}
          placeholder={tr.hotelNamePlaceholder}
          maxLength={HOTEL_FIELD_MAX.name}
          placeholderTextColor={PlatinumTheme.colors.textMuted}
          accessibilityLabel={tr.hotelLabel}
        />

        <Text allowFontScaling style={[styles.label, rtl && styles.rtlText]}>
          {tr.hotelAddressLabel}
        </Text>
        <TextInput
          value={arabicAddress}
          onChangeText={(v) => {
            setArabicAddress(v);
            setSavedNotice(false);
            setMeshSyncedNotice(false);
          }}
          allowFontScaling
          style={[styles.input, rtl && styles.rtlText]}
          placeholder={tr.hotelArabicAddressPlaceholder}
          maxLength={HOTEL_FIELD_MAX.text}
          placeholderTextColor={PlatinumTheme.colors.textMuted}
          accessibilityLabel={tr.hotelAddressLabel}
        />

        <Text allowFontScaling style={[styles.label, rtl && styles.rtlText]}>
          {tr.meetingPointLabel}
        </Text>
        <TextInput
          value={meetingPoint}
          onChangeText={(v) => {
            setMeetingPoint(v);
            setSavedNotice(false);
            setMeshSyncedNotice(false);
          }}
          allowFontScaling
          style={[styles.input, rtl && styles.rtlText]}
          placeholder={tr.hotelMeetingPointPlaceholder}
          maxLength={HOTEL_FIELD_MAX.text}
          placeholderTextColor={PlatinumTheme.colors.textMuted}
          accessibilityLabel={tr.meetingPointLabel}
        />

        <Text allowFontScaling style={[styles.label, rtl && styles.rtlText]}>
          {tr.busPointLabel}
        </Text>
        <TextInput
          value={busPoint}
          onChangeText={(v) => {
            setBusPoint(v);
            setSavedNotice(false);
            setMeshSyncedNotice(false);
          }}
          allowFontScaling
          style={[styles.input, rtl && styles.rtlText]}
          placeholder={tr.hotelBusPointPlaceholder}
          maxLength={HOTEL_FIELD_MAX.text}
          placeholderTextColor={PlatinumTheme.colors.textMuted}
          accessibilityLabel={tr.busPointLabel}
        />

        <Pressable
          onPress={() => void handleApplyAndBroadcastMesh()}
          disabled={isSyncingMesh}
          style={[styles.primaryBtn, isSyncingMesh && styles.disabledBtn, rtl && styles.rtlRow]}
          accessibilityRole="button"
          accessibilityLabel={
            tr.hotelTemplateBroadcastButton
          }
        >
          <Ionicons name="radio-outline" size={22} color="#FFFFFF" />
          <Text allowFontScaling style={styles.btnText}>
            {isSyncingMesh
              ? tr.hotelTemplateBroadcastingLabel
              : tr.hotelTemplateBroadcastButton}
          </Text>
        </Pressable>

        <Pressable
          onPress={handleApplyToGroup}
          style={[styles.secondaryBtn, rtl && styles.rtlRow]}
          accessibilityRole="button"
          accessibilityLabel={tr.hotelTemplateApplyButton}
        >
          <Ionicons name="checkmark-circle-outline" size={22} color="#FFFFFF" />
          <Text allowFontScaling style={styles.btnText}>
            {tr.hotelTemplateApplyButton}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => void handleShareTemplate()}
          style={[styles.secondaryBtn, rtl && styles.rtlRow]}
          accessibilityRole="button"
          accessibilityLabel={tr.hotelTemplateShareButton}
        >
          <Ionicons name="share-outline" size={22} color="#FFFFFF" />
          <Text allowFontScaling style={styles.btnText}>
            {tr.hotelTemplateShareButton}
          </Text>
        </Pressable>

        {savedNotice && (
          <Text allowFontScaling style={[styles.savedNotice, rtl && styles.rtlText]}>
            {tr.hotelTemplateSavedNotice}
          </Text>
        )}

        {meshSyncedNotice && (
          <Text allowFontScaling style={[styles.meshNotice, rtl && styles.rtlText]}>
            {tr.hotelTemplateMeshSyncedNotice}
          </Text>
        )}
      </View>
        </ScrollView>
      </KeyboardSafeView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: PlatinumTheme.colors.background,
  },
  content: {
    padding: 16,
    paddingBottom: 40,
    gap: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rtlRow: {
    flexDirection: 'row-reverse',
  },
  rtlText: {
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  closeBtn: {
    minWidth: minTap(48),
    minHeight: minTap(48),
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surface,
  },
  title: {
    flex: 1,
    flexWrap: 'wrap',
    fontSize: 20,
    lineHeight: accessibleLineHeight(20),
    fontWeight: '700',
    color: PlatinumTheme.colors.textPrimary,
  },
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 16,
    gap: 12,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  sectionTitle: {
    fontSize: 17,
    lineHeight: accessibleLineHeight(17),
    fontWeight: '700',
    color: PlatinumTheme.colors.textPrimary,
  },
  label: {
    fontSize: 15,
    lineHeight: accessibleLineHeight(15),
    fontWeight: '600',
    color: PlatinumTheme.colors.textSecondary,
  },
  input: {
    minHeight: minTap(52),
    borderRadius: 12,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    backgroundColor: PlatinumTheme.colors.background,
    color: PlatinumTheme.colors.textPrimary,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 16,
  },
  multilineInput: {
    minHeight: 104,
    textAlignVertical: 'top',
  },
  primaryBtn: {
    minHeight: minTap(54, true),
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.accent,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
  },
  disabledBtn: {
    opacity: 0.65,
  },
  secondaryBtn: {
    minHeight: minTap(50),
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.border,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
  },
  btnText: {
    fontSize: 16,
    lineHeight: accessibleLineHeight(16),
    fontWeight: '700',
    color: '#FFFFFF',
    flexShrink: 1,
  },
  savedNotice: {
    fontSize: 15,
    lineHeight: accessibleLineHeight(15),
    color: PlatinumTheme.colors.accent,
    fontWeight: '600',
  },
  meshNotice: {
    fontSize: 15,
    lineHeight: accessibleLineHeight(15),
    color: PlatinumTheme.colors.emerald,
    fontWeight: '700',
  },
});
