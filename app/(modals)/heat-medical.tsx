import { ld } from '@/theme/lightAware';
import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  TextInput,
  Switch,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardSafeView } from '@/components/ui';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { useHealthStore } from '@/store/useHealthStore';
import { useHeatSafety } from '@/hooks/useHeatSafety';
import { formatDistanceMeters } from '@/engines/HeatSafetyEngine';
import {
  expandNextMedicineFires,
  healthRemindersEngine,
} from '@/engines/HealthReminders';
import { notificationEngine } from '@/engines/NotificationEngine';
import { t, isRtlLanguage } from '@/i18n/translations';

const INTERVAL_OPTIONS = [20, 30, 45, 60];

export default function HeatMedicalModal() {
  const language = useAppStore((s) => s.language);
  const quietMode = useAppStore((s) => s.quietMode);
  const strings = t(language);
  const isRtl = isRtlLanguage(language);

  const {
    assessment,
    hasLiveFix,
    sortedClinics,
    sortedShadeZamzam,
    hydrationNudgeDue,
    acknowledgeHydration,
  } = useHeatSafety();

  const waterReminderEnabled = useHealthStore((s) => s.waterReminderEnabled);
  const waterIntervalMin = useHealthStore((s) => s.waterIntervalMin);
  const medicines = useHealthStore((s) => s.medicines);
  const setWaterReminderEnabled = useHealthStore((s) => s.setWaterReminderEnabled);
  const setWaterIntervalMin = useHealthStore((s) => s.setWaterIntervalMin);
  const recordWaterDrink = useHealthStore((s) => s.recordWaterDrink);
  const addMedicine = useHealthStore((s) => s.addMedicine);
  const toggleMedicineEnabled = useHealthStore((s) => s.toggleMedicineEnabled);
  const removeMedicine = useHealthStore((s) => s.removeMedicine);
  const logMedicineAction = useHealthStore((s) => s.logMedicineAction);

  const [medName, setMedName] = useState('');
  const [medDose, setMedDose] = useState('');
  const [medTimesInput, setMedTimesInput] = useState('08:00, 20:00');
  const [showAddForm, setShowAddForm] = useState(false);

  const upcomingFires = useMemo(
    () => expandNextMedicineFires(medicines, new Date(), 4),
    [medicines]
  );

  useEffect(() => {
    healthRemindersEngine.syncWaterReminder({
      enabled: waterReminderEnabled,
      intervalMin: waterIntervalMin,
      quietMode,
      title: strings.waterNotifTitle,
      body: strings.waterNotifBody,
    });
  }, [waterReminderEnabled, waterIntervalMin, quietMode, strings.waterNotifTitle, strings.waterNotifBody]);

  useEffect(() => {
    healthRemindersEngine.syncMedicineReminders({
      medicines,
      quietMode,
      titlePrefix: strings.medNotifTitle,
    });
  }, [medicines, quietMode, strings.medNotifTitle]);

  const handleToggleWater = async (next: boolean) => {
    if (next) {
      await notificationEngine.requestPermission();
    }
    setWaterReminderEnabled(next);
  };

  const handleAddMedicine = async () => {
    const times = medTimesInput
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const res = addMedicine({
      name: medName,
      dose: medDose,
      times,
      enabled: true,
    });

    if (!res.ok) {
      Alert.alert(
        strings.medInvalidTitle,
        res.reason === 'limit_reached' ? strings.medLimitReachedBody : strings.medInvalidBody
      );
      return;
    }

    await notificationEngine.requestPermission();
    setMedName('');
    setMedDose('');
    setMedTimesInput('08:00, 20:00');
    setShowAddForm(false);
  };

  const riskStyle =
    assessment.level === 'extreme'
      ? styles.riskExtreme
      : assessment.level === 'caution'
        ? styles.riskCaution
        : styles.riskOk;

  const riskTitle =
    assessment.level === 'extreme'
      ? strings.heatLevelExtreme
      : assessment.level === 'caution'
        ? strings.heatLevelCaution
        : strings.heatLevelOk;

  const riskGuidance =
    assessment.level === 'extreme'
      ? strings.heatGuidanceExtreme
      : assessment.level === 'caution'
        ? strings.heatGuidanceCaution
        : strings.heatGuidanceOk;

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardSafeView bottomInsetApplied>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={[styles.headerRow, isRtl && styles.rowRtl]}>
          <Text style={styles.header}>{strings.heatMedScreenTitle}</Text>
          <TouchableOpacity
            style={styles.closeBtn}
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel={strings.closeLabel}
          >
            <Ionicons name="close" size={24} color={PlatinumTheme.colors.textStrong} />
          </TouchableOpacity>
        </View>

        {/* Hydration Nudge Banner from active Tawaf/Sa'i sensor */}
        {hydrationNudgeDue ? (
          <View style={styles.nudgeBanner}>
            <Text style={styles.nudgeText}>{strings.hydrationNudgePrompt}</Text>
            <TouchableOpacity
              style={styles.nudgeBtn}
              onPress={acknowledgeHydration}
              accessibilityRole="button"
              accessibilityLabel={strings.hydrationDrinkNowBtn}
            >
              <Text style={styles.nudgeBtnText}>{strings.hydrationDrinkNowBtn}</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* 1. Heat Risk Advisory Card */}
        <View style={[styles.card, riskStyle]}>
          <View style={[styles.cardHeaderRow, isRtl && styles.rowRtl]}>
            <Ionicons
              name={assessment.level === 'ok' ? 'sunny-outline' : 'flame'}
              size={24}
              color={assessment.level === 'extreme' ? '#FCA5A5' : '#FDE68A'}
            />
            <Text style={styles.riskTitle}>{riskTitle}</Text>
          </View>
          <Text style={[styles.cardBodyText, isRtl && styles.textRtl]}>{riskGuidance}</Text>
          <Text style={[styles.metaHint, isRtl && styles.textRtl]}>
            {typeof assessment.ambientCelsius === 'number'
              ? `${strings.heatSensorTempLabel}: ${assessment.ambientCelsius.toFixed(1)}°C`
              : strings.heatOfflineClockHint}
          </Text>
        </View>

        {/* Quick Emergency Action Buttons (First Aid & Lock-Screen Medical Card) */}
        <View style={styles.quickActionsGrid}>
          <TouchableOpacity
            style={[styles.quickBtn, styles.firstAidBtn]}
            onPress={() => router.push('/(modals)/heat-first-aid')}
            accessibilityRole="button"
            accessibilityLabel={strings.heatFirstAidBtn}
          >
            <Ionicons name="medkit" size={22} color="#FFF" />
            <Text style={styles.quickBtnText}>{strings.heatFirstAidBtn}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.quickBtn, styles.medCardBtn]}
            onPress={() => router.push('/(modals)/medical-card')}
            accessibilityRole="button"
            accessibilityLabel={strings.medCardOpenBtn}
          >
            <Ionicons name="card" size={22} color={PlatinumTheme.colors.inkOnGold} />
            <Text style={[styles.quickBtnText, { color: PlatinumTheme.colors.inkOnGold }]}>
              {strings.medCardOpenBtn}
            </Text>
          </TouchableOpacity>
        </View>

        {/* 2. Water Reminders */}
        <View style={styles.card}>
          <View style={[styles.switchHeaderRow, isRtl && styles.rowRtl]}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.sectionTitle, isRtl && styles.textRtl]}>
                {strings.waterReminderHeading}
              </Text>
              <Text style={[styles.metaHint, isRtl && styles.textRtl]}>
                {quietMode ? strings.healthQuietActiveHint : strings.waterReminderSub}
              </Text>
            </View>
            <Switch
              value={waterReminderEnabled}
              onValueChange={handleToggleWater}
              accessibilityLabel={strings.waterReminderHeading}
            />
          </View>

          <View style={styles.chipRow}>
            {INTERVAL_OPTIONS.map((mins) => {
              const active = waterIntervalMin === mins;
              return (
                <TouchableOpacity
                  key={mins}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => setWaterIntervalMin(mins)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${mins} min`}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {mins}m
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={() => recordWaterDrink(Date.now())}
            accessibilityRole="button"
            accessibilityLabel={strings.waterLogDrinkBtn}
          >
            <Ionicons name="water" size={20} color={PlatinumTheme.colors.cyan} />
            <Text style={styles.secondaryBtnText}>{strings.waterLogDrinkBtn}</Text>
          </TouchableOpacity>
        </View>

        {/* 3. Medicine Reminders */}
        <View style={styles.card}>
          <View style={[styles.switchHeaderRow, isRtl && styles.rowRtl]}>
            <Text style={[styles.sectionTitle, isRtl && styles.textRtl]}>
              {strings.medRemindersHeading}
            </Text>
            <TouchableOpacity
              style={styles.addSmallBtn}
              onPress={() => setShowAddForm((v) => !v)}
              accessibilityRole="button"
              accessibilityLabel={strings.medAddBtn}
            >
              <Ionicons name={showAddForm ? 'remove' : 'add'} size={20} color={PlatinumTheme.colors.inkOnGold} />
              <Text style={styles.addSmallBtnText}>{strings.medAddBtn}</Text>
            </TouchableOpacity>
          </View>

          {showAddForm ? (
            <View style={styles.formBox}>
              <TextInput
                style={[styles.input, isRtl && styles.textRtl]}
                placeholder={strings.medNamePlaceholder}
                placeholderTextColor={PlatinumTheme.colors.textMuted}
                value={medName}
                onChangeText={setMedName}
              />
              <TextInput
                style={[styles.input, isRtl && styles.textRtl]}
                placeholder={strings.medDosePlaceholder}
                placeholderTextColor={PlatinumTheme.colors.textMuted}
                value={medDose}
                onChangeText={setMedDose}
              />
              <TextInput
                style={[styles.input, isRtl && styles.textRtl]}
                placeholder="08:00, 20:00"
                placeholderTextColor={PlatinumTheme.colors.textMuted}
                value={medTimesInput}
                onChangeText={setMedTimesInput}
              />
              <TouchableOpacity
                style={styles.saveMedBtn}
                onPress={handleAddMedicine}
                accessibilityRole="button"
                accessibilityLabel={strings.medSaveBtn}
              >
                <Text style={styles.saveMedBtnText}>{strings.medSaveBtn}</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {medicines.length === 0 ? (
            <Text style={[styles.metaHint, isRtl && styles.textRtl]}>
              {strings.medEmptyHint}
            </Text>
          ) : (
            <View style={styles.listGap}>
              {medicines.map((med) => (
                <View key={med.id} style={styles.medRow}>
                  <View style={[styles.medTopRow, isRtl && styles.rowRtl]}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.medName}>{med.name}</Text>
                      <Text style={styles.medMeta}>
                        {med.dose ? `${med.dose} • ` : ''}
                        {med.times.join(', ')}
                      </Text>
                    </View>
                    <Switch
                      value={med.enabled}
                      onValueChange={() => toggleMedicineEnabled(med.id)}
                      accessibilityLabel={med.name}
                    />
                  </View>

                  <View style={styles.medActionsRow}>
                    <TouchableOpacity
                      style={styles.medActionChip}
                      onPress={() => logMedicineAction(med.id, 'taken')}
                      accessibilityRole="button"
                      accessibilityLabel={strings.medTakenBtn}
                    >
                      <Text style={styles.medActionText}>{strings.medTakenBtn}</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.medActionChip}
                      onPress={() => {
                        logMedicineAction(med.id, 'snoozed');
                        healthRemindersEngine.snoozeMedicine({
                          medicine: med,
                          snoozeMinutes: 10,
                          quietMode,
                          titlePrefix: strings.medNotifTitle,
                        });
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={strings.medSnoozeBtn}
                    >
                      <Text style={styles.medActionText}>{strings.medSnoozeBtn}</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.medActionChip, styles.deleteChip]}
                      onPress={() => removeMedicine(med.id)}
                      accessibilityRole="button"
                      accessibilityLabel={strings.medDeleteBtn}
                    >
                      <Ionicons name="trash-outline" size={16} color={ld('#FCA5A5', '#800404')} />
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </View>
          )}

          {upcomingFires.length > 0 ? (
            <Text style={[styles.metaHint, isRtl && styles.textRtl]}>
              {strings.medNextDoseLabel}: {upcomingFires[0]?.medicineName} ({upcomingFires[0]?.timeStr})
            </Text>
          ) : null}
          <Text style={styles.disclaimerSmall}>{strings.medDisclaimer}</Text>
        </View>

        {/* 4. Shade & Zamzam Points */}
        <View style={styles.card}>
          <Text style={[styles.sectionTitle, isRtl && styles.textRtl]}>
            {strings.shadeZamzamHeading}
          </Text>
          <View style={styles.listGap}>
            {sortedShadeZamzam.map(({ item, distanceMeters, bearingDeg }) => (
              <View key={item.id} style={styles.placeRow}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.placeTitle}>{item.name}</Text>
                  <Text style={styles.placeAr}>{item.nameAr}</Text>
                  <Text style={styles.placeNote}>{item.note}</Text>
                </View>
                <View style={styles.distBadge}>
                  <Text style={styles.distText}>
                    {hasLiveFix ? formatDistanceMeters(distanceMeters) : `${bearingDeg}°`}
                  </Text>
                  {hasLiveFix ? <Text style={styles.bearingSub}>{bearingDeg}°</Text> : null}
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* 5. Nearest Clinics & Hospitals (Offline) */}
        <View style={styles.card}>
          <Text style={[styles.sectionTitle, isRtl && styles.textRtl]}>
            {strings.clinicsHeading}
          </Text>
          <Text style={[styles.metaHint, isRtl && styles.textRtl]}>
            {strings.clinicsHonestNote}
          </Text>
          <View style={styles.listGap}>
            {sortedClinics.map(({ item, distanceMeters, bearingDeg }) => (
              <View key={item.id} style={styles.placeRow}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.placeTitle}>{item.name}</Text>
                  <Text style={styles.placeAr}>{item.nameAr}</Text>
                  <Text style={styles.placeNote}>{item.areaNote}</Text>
                </View>
                <View style={styles.distBadge}>
                  <Text style={styles.distText}>
                    {hasLiveFix ? formatDistanceMeters(distanceMeters) : `${bearingDeg}°`}
                  </Text>
                  {item.approx ? <Text style={styles.bearingSub}>~approx</Text> : null}
                </View>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
      </KeyboardSafeView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: ld('#05080B', '#E6EDF4') },
  body: { padding: 16, gap: 14, paddingBottom: 36 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  rowRtl: { flexDirection: 'row-reverse' },
  header: { color: PlatinumTheme.colors.elderlyYellow, fontSize: 19, fontWeight: '700', flex: 1 },
  closeBtn: {
    minWidth: 48,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nudgeBanner: {
    backgroundColor: '#0E7490',
    borderRadius: 14,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.cyan,
  },
  nudgeText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  nudgeBtn: {
    minHeight: 48,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  nudgeBtnText: { color: '#083344', fontSize: 15, fontWeight: '700' },
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 16,
    gap: 12,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  riskExtreme: { backgroundColor: ld('#2A0B0B', '#F6E4E4'), borderColor: PlatinumTheme.colors.danger },
  riskCaution: { backgroundColor: ld('#271A06', '#F6EFE4'), borderColor: PlatinumTheme.colors.amber },
  riskOk: { backgroundColor: ld('#071E17', '#E4F6F1'), borderColor: PlatinumTheme.colors.emerald },
  cardHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  riskTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 18, fontWeight: '700', flex: 1 },
  cardBodyText: { color: PlatinumTheme.colors.textPrimary, fontSize: 15, lineHeight: 22, fontWeight: '600' },
  metaHint: { color: PlatinumTheme.colors.textMuted, fontSize: 13, lineHeight: 18 },
  textRtl: { textAlign: 'right' },
  quickActionsGrid: { flexDirection: 'row', gap: 10 },
  quickBtn: {
    flex: 1,
    minHeight: 56,
    borderRadius: 14,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  firstAidBtn: { backgroundColor: '#B91C1C', borderWidth: 1, borderColor: '#F87171' },
  medCardBtn: { backgroundColor: PlatinumTheme.colors.gold },
  quickBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700', flexShrink: 1 },
  switchHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  sectionTitle: { color: PlatinumTheme.colors.textPrimary, fontSize: 17, fontWeight: '700' },
  chipRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  chip: {
    minWidth: 56,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  chipActive: { backgroundColor: '#164E63', borderColor: PlatinumTheme.colors.cyan },
  chipText: { color: ld('#D1D5DB', '#2B3A42'), fontSize: 15, fontWeight: '700' },
  chipTextActive: { color: '#FFFFFF' },
  secondaryBtn: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.cyan,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secondaryBtnText: { color: ld('#67E8F9', '#056976'), fontSize: 15, fontWeight: '700' },
  addSmallBtn: {
    minHeight: 48,
    minWidth: 92,
    backgroundColor: PlatinumTheme.colors.gold,
    borderRadius: 12,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  addSmallBtnText: { color: PlatinumTheme.colors.inkOnGold, fontSize: 14, fontWeight: '700' },
  formBox: { gap: 10, backgroundColor: ld('#0B0F19', '#E6EAF4'), padding: 12, borderRadius: 12 },
  input: {
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    color: PlatinumTheme.colors.textStrong,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 15,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  saveMedBtn: {
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.emerald,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveMedBtnText: { color: '#052E16', fontSize: 15, fontWeight: '700' },
  listGap: { gap: 10 },
  medRow: {
    backgroundColor: ld('#0B0F19', '#E6EAF4'),
    borderRadius: 12,
    padding: 12,
    gap: 10,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.surfaceElevated,
  },
  medTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  medName: { color: PlatinumTheme.colors.textStrong, fontSize: 16, fontWeight: '700' },
  medMeta: { color: PlatinumTheme.colors.textMuted, fontSize: 13, marginTop: 2 },
  medActionsRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  medActionChip: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteChip: { backgroundColor: ld('#2A0B0B', '#F6E4E4') },
  medActionText: { color: PlatinumTheme.colors.textPrimary, fontSize: 13, fontWeight: '700' },
  disclaimerSmall: { color: '#6B7280', fontSize: 12, lineHeight: 17 },
  placeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: ld('#0B0F19', '#E6EAF4'),
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.surfaceElevated,
  },
  placeTitle: { color: PlatinumTheme.colors.textPrimary, fontSize: 15, fontWeight: '700' },
  placeAr: { color: ld('#FDE68A', '#6E5902'), fontSize: 14, fontWeight: '700', textAlign: 'right' },
  placeNote: { color: PlatinumTheme.colors.textMuted, fontSize: 13, lineHeight: 18 },
  distBadge: {
    minWidth: 68,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  distText: { color: ld('#38BDF8', '#055A80'), fontSize: 14, fontWeight: '700' },
  bearingSub: { color: PlatinumTheme.colors.textMuted, fontSize: 11, fontWeight: '700', marginTop: 2 },
});
