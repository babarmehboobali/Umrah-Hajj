import React, { useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert, TextInput } from 'react-native';
import ViewShot from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { isRtlLanguage, t } from '@/i18n/translations';
import { hijriFromGregorian, hijriLabel } from '@/engines/hijriCalendar';
import { useWorshipToolsStore } from '@/store/useWorshipToolsStore';
import { gatedDuaArabic } from '@/features/worship/gatedReligiousText';

interface Props {
  journeyType?: 'Umrah' | 'Hajj';
  summaryLine?: string;
}

/**
 * ISL-OD-6 (2026-12-08): Umm al-Qura calendar (was the generic `islamic` calendar). Returns the fallback when the
 * runtime has no Umm al-Qura calendar, rather than a date from another calendar.
 */
export function getApproxHijriDateLabel(date = new Date(), fallbackYear = '1448 AH', adjustDays = 0, language = 'en'): string {
  const h = hijriFromGregorian(date, adjustDays);
  return h ? hijriLabel(h, language) : fallbackYear;
}

export const PilgrimageKeepsakeCard: React.FC<Props> = ({
  journeyType: initialJourneyType = 'Umrah',
  summaryLine: initialSummary,
}) => {
  const { profile, language } = useAppStore();
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const shotRef = useRef<React.ComponentRef<typeof ViewShot>>(null);

  const [journeyType, setJourneyType] = useState<'Umrah' | 'Hajj'>(initialJourneyType);
  const [editing, setEditing] = useState(false);
  const [pilgrimName, setPilgrimName] = useState(
    profile.displayName || strings.keepsakeDefaultPilgrimName
  );
  const hijriAdjustDays = useWorshipToolsStore((st) => st.hijriAdjustDays);
  const [dateLabel, setDateLabel] = useState(() =>
    getApproxHijriDateLabel(new Date(), strings.keepsakeHijriFallback, hijriAdjustDays, language)
  );
  const [summaryLine, setSummaryLine] = useState(
    initialSummary ?? strings.keepsakeDefaultSummary
  );

  const journeyLabel =
    journeyType === 'Hajj' ? strings.keepsakeJourneyHajj : strings.keepsakeJourneyUmrah;

  const duaLine = gatedDuaArabic('keepsake-taqabbal');
  const shareDialogTitle = strings.keepsakeShareDialogTitle.replace('{journey}', journeyLabel);

  const shareKeepsake = async () => {
    try {
      const uri = await shotRef.current?.capture?.();
      if (uri && (await Sharing.isAvailableAsync())) {
        await Sharing.shareAsync(uri, { dialogTitle: shareDialogTitle });
      } else {
        Alert.alert(strings.keepsakeReadyTitle, strings.keepsakeReadyFallback);
      }
    } catch {
      Alert.alert(strings.keepsakeReadyTitle, strings.keepsakeReadyFallback);
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={[styles.controlsRow, rtl && styles.rowReverse]}>
        <View style={[styles.typeSwitch, rtl && styles.rowReverse]}>
          {(['Umrah', 'Hajj'] as const).map((jt) => {
            const chipLabel =
              jt === 'Hajj' ? strings.keepsakeJourneyHajj : strings.keepsakeJourneyUmrah;
            return (
              <TouchableOpacity
                key={jt}
                style={[styles.typeChip, journeyType === jt && styles.typeChipActive]}
                onPress={() => setJourneyType(jt)}
                accessibilityRole="button"
                accessibilityLabel={chipLabel}
                accessibilityState={{ selected: journeyType === jt }}
              >
                <Text
                  style={[styles.typeChipTxt, journeyType === jt && styles.typeChipTxtActive]}
                  allowFontScaling
                >
                  {chipLabel}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <TouchableOpacity
          style={[styles.editBtn, rtl && styles.rowReverse]}
          onPress={() => setEditing((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={editing ? strings.commonDone : strings.keepsakeCustomizeBtn}
        >
          <Ionicons name={editing ? 'checkmark' : 'create-outline'} size={18} color="#FFF" />
          <Text style={styles.editBtnTxt} allowFontScaling>
            {editing ? strings.commonDone : strings.keepsakeCustomizeBtn}
          </Text>
        </TouchableOpacity>
      </View>

      {editing ? (
        <View style={styles.editBox}>
          <TextInput
            style={[styles.input, { textAlign: rtl ? 'right' : 'left' }]}
            value={pilgrimName}
            onChangeText={setPilgrimName}
            placeholder={strings.keepsakeNamePlaceholder}
            placeholderTextColor={PlatinumTheme.colors.textMuted}
            accessibilityLabel={strings.keepsakeNamePlaceholder}
            allowFontScaling
          />
          <TextInput
            style={[styles.input, { textAlign: rtl ? 'right' : 'left' }]}
            value={dateLabel}
            onChangeText={setDateLabel}
            placeholder={strings.keepsakeDatePlaceholder}
            placeholderTextColor={PlatinumTheme.colors.textMuted}
            accessibilityLabel={strings.keepsakeDatePlaceholder}
            allowFontScaling
          />
          <TextInput
            style={[styles.input, { textAlign: rtl ? 'right' : 'left' }]}
            value={summaryLine}
            onChangeText={setSummaryLine}
            placeholder={strings.keepsakeSummaryPlaceholder}
            placeholderTextColor={PlatinumTheme.colors.textMuted}
            accessibilityLabel={strings.keepsakeSummaryPlaceholder}
            allowFontScaling
          />
        </View>
      ) : null}

      <ViewShot ref={shotRef} options={{ format: 'png', quality: 1 }}>
        <View style={styles.card}>
          {/* ISL fix r2 (R2-3): the du'a line is gated (dua-arabic:keepsake-taqabbal); none on the card or in the
              shared image until a reviewer approves it. */}
          {duaLine ? (
            <Text style={styles.arTop} allowFontScaling>
              {duaLine}
            </Text>
          ) : null}
          <Text style={styles.title} allowFontScaling>
            {strings.keepsakeMubarakTitle
              .replace('{journey}', journeyLabel)
              .replace('{heading}', strings.keepsakePersonalHeading)}
          </Text>
          <Text style={styles.pilgrim} allowFontScaling>
            {pilgrimName}
          </Text>
          <Text style={styles.date} allowFontScaling>
            {dateLabel}
          </Text>
          <Text style={styles.summary} allowFontScaling>
            {summaryLine}
          </Text>
          <Text style={styles.unofficialDisclaimer} allowFontScaling>
            {strings.keepsakeDisclaimer}
          </Text>
          <View style={[styles.badge, rtl && styles.rowReverse]}>
            <Ionicons name="radio" size={12} color={PlatinumTheme.colors.gold} />
            <Text style={styles.badgeTxt} allowFontScaling>
              {strings.appTitle}
            </Text>
          </View>
        </View>
      </ViewShot>

      <TouchableOpacity
        style={[styles.shareBtn, rtl && styles.rowReverse]}
        onPress={() => void shareKeepsake()}
        accessibilityRole="button"
        accessibilityLabel={strings.keepsakeShareBtn}
      >
        <Ionicons name="share-social-outline" size={18} color="#052E16" />
        <Text style={styles.shareTxt} allowFontScaling>
          {strings.keepsakeShareBtn}
        </Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  controlsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  rowReverse: { flexDirection: 'row-reverse' },
  typeSwitch: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  typeChip: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    justifyContent: 'center',
    alignItems: 'center',
  },
  typeChipActive: { backgroundColor: PlatinumTheme.colors.gold },
  typeChipTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, lineHeight: 18, fontWeight: '700' },
  typeChipTxtActive: { color: PlatinumTheme.colors.bg },
  editBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
  },
  editBtnTxt: { color: '#FFF', fontSize: 13, lineHeight: 18, fontWeight: '700' },
  editBox: { gap: 8 },
  input: {
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#FFF',
    fontSize: 14,
    lineHeight: 20,
  },
  card: {
    backgroundColor: '#0A1F26',
    borderRadius: 20,
    padding: 20,
    borderWidth: 2,
    borderColor: PlatinumTheme.colors.gold,
    alignItems: 'center',
    gap: 6,
  },
  arTop: {
    color: PlatinumTheme.colors.gold,
    fontSize: 22,
    lineHeight: 32,
    fontWeight: '700',
    textAlign: 'center',
  },
  title: {
    color: '#FFF',
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
    textAlign: 'center',
  },
  pilgrim: {
    color: PlatinumTheme.colors.emerald,
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
    marginTop: 2,
    textAlign: 'center',
  },
  date: {
    color: PlatinumTheme.colors.cyan,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '700',
    textAlign: 'center',
  },
  summary: {
    color: PlatinumTheme.colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    marginTop: 4,
  },
  unofficialDisclaimer: {
    color: PlatinumTheme.colors.textMuted,
    fontSize: 11,
    lineHeight: 15,
    textAlign: 'center',
    marginTop: 6,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(217,195,160,0.14)',
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.goldDim,
  },
  badgeTxt: { color: PlatinumTheme.colors.gold, fontSize: 11, lineHeight: 14, fontWeight: '700' },
  shareBtn: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: PlatinumTheme.colors.emerald,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  shareTxt: {
    color: '#052E16',
    fontWeight: '700',
    fontSize: 14,
    lineHeight: 20,
    flexShrink: 1,
    textAlign: 'center',
  },
});
