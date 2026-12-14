import { ld } from '@/theme/lightAware';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Alert, AccessibilityInfo, PixelRatio } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@/components/ui/Icon';
import { useKeepAwake } from 'expo-keep-awake';
import { router } from 'expo-router';
import * as Haptics from '@/utils/haptics';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { usePlatinum } from '@/theme/usePlatinum';
import { hajjRedesignCopy } from '@/components/redesignHajj/strings';
import { tabBarScrollPadding } from '@/theme/tabBarLayout';
import { StatusBanner } from '@/components/StatusBanner';
import { PilgrimageKeepsakeCard } from '@/components/PilgrimageKeepsakeCard';
import { useRitualStore } from '@/store/useRitualStore';
import { useAppStore } from '@/store/useAppStore';
import { ritualSensorEngine } from '@/engines/RitualSensorEngine';
import { audioVoiceEngine } from '@/engines/AudioVoiceEngine';
import { buildReduceConfirmCopy } from '@/engines/ritualCounter';
import { gatedLabel, gatedRitualDuas, saiLegText, umrahStepTip } from '@/features/worship/gatedReligiousText';
import { getCommonMistakes } from '@/data/commonMistakes';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import type { RitualPhase } from '@/types';
import { useSacredScreen } from '@/hooks/useSacredScreen';
import { useStopDuaOnBlur } from '@/features/dua/DuaControls';
import { RecitationSlot } from '@/features/dua/RecitationSlot';
import { RECITATION_SLOT_DUA_IDS, recitationFooterKey } from '@/features/dua/recitationSlotState';
import { recitationClaim, recitationRecordingsBundled } from '@/features/dua/recitationClaims';
import { pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';
import { ritualPhaseNotes } from '@/features/worship/ritualNotes';
import { ReviewNotice } from '@/features/worship/ReviewNotice';
import {
  counterA11yLabel,
  counterLimitations,
  lastTapLabel,
  needsResumeConfirmation,
} from '@/features/worship/ritualCounterModel';
import { fill } from '@/i18n/pilgrimToolsStrings';

/** Asked once per app process: after a restart, confirm a saved in-progress count instead of resetting silently. */
let resumeAskedThisProcess = false;
import { UmrahTimerCard } from '@/features/umrahTimer/UmrahTimerCard';
import { t, isRtlLanguage } from '@/i18n/translations';
import { MoreSection } from '@/components/ui';
import { GuideToolsRow } from '@/features/guides/GuideToolsRow';
import { isolateLtrRuns, signedNumberLabel, stepTitle } from '@/features/status/ltrIsolate';

// ISL fix r2 (R2-1): the step tips are internal review fixtures, read through umrahStepTip (gated).
const UMRAH_STEP_DEFS: Array<{
  key: RitualPhase;
  num: number;
  titleKey:
    | 'umrahStep1Title'
    | 'umrahStep2Title'
    | 'umrahStep3Title'
    | 'umrahStep4Title'
    | 'umrahStep5Title'
    | 'umrahStep6Title'
    | 'umrahStep7Title';
}> = [
  { key: 'ihram_miqat', num: 1, titleKey: 'umrahStep1Title' },
  { key: 'enter_haram', num: 2, titleKey: 'umrahStep2Title' },
  { key: 'tawaf', num: 3, titleKey: 'umrahStep3Title' },
  { key: 'maqam_ibrahim', num: 4, titleKey: 'umrahStep4Title' },
  { key: 'zamzam', num: 5, titleKey: 'umrahStep5Title' },
  { key: 'sai', num: 6, titleKey: 'umrahStep6Title' },
  { key: 'halq_taqsir', num: 7, titleKey: 'umrahStep7Title' },
];

export default function TawafJourneyScreen() {
  usePlatinum();
  const styles = makeStyles();
  useSacredScreen();
  useStopDuaOnBlur();
  useKeepAwake();
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const copy = hajjRedesignCopy(language);
  const rtl = isRtlLanguage(language);
  const tabInsets = useSafeAreaInsets();
  const listBottomPad = tabBarScrollPadding(tabInsets.bottom, PixelRatio.getFontScale());

  const [undoNote, setUndoNote] = useState<string | null>(null);
  const [showMistakes, setShowMistakes] = useState(false);
  const [showKeepsake, setShowKeepsake] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);
  const chipScroll = useRef<React.ElementRef<typeof ScrollView>>(null);
  const chipX = useRef<Record<string, { x: number; w: number }>>({});
  const chipViewport = useRef(0);

  const {
    phase, tawafLap, saiLap, pocketMode, whisperAudio, sensorActive,
    lapProgressPct, stepCount, headingDeg, hydrationNudgeDue,
    setPhase, incrementTawafLap, decrementTawafLap, incrementSaiLap, decrementSaiLap, resetTawafCount, resetSaiCount,
    togglePocketMode, toggleWhisperAudio, setSensorActive, updateSensorTelemetry,
    dismissHydrationNudge, resetRitual,
    tawafLastTapAtMs, saiLastTapAtMs, sensorEstimateLaps, recordSensorLap, applySensorEstimate,
  } = useRitualStore();
  const pt = pilgrimToolsStrings(language);

  // Restart safety (HAJJ-UMRAH-GUIDE-SOURCES §5.6): once the saved counts are loaded, ask to confirm an in-progress one.
  useEffect(() => {
    const ask = () => {
      if (resumeAskedThisProcess) return;
      resumeAskedThisProcess = true;
      const st = useRitualStore.getState();
      const sai = st.phase === 'sai';
      const count = sai ? st.saiLap : st.tawafLap;
      if (!needsResumeConfirmation(count)) return;
      Alert.alert(
        pt.counterResumeTitle,
        fill(pt.counterResumeBody, { ritual: sai ? strings.saiRitualName : strings.tawafRitualName, count }),
        [
          { text: pt.counterResumeReset, style: 'destructive', onPress: () => (sai ? st.resetSaiCount() : st.resetTawafCount()) },
          { text: pt.counterResumeKeep, style: 'cancel' },
        ],
      );
    };
    if (useRitualStore.persist.hasHydrated()) ask();
    return useRitualStore.persist.onFinishHydration(ask);
  }, []);

  useEffect(() => {
    if (!sensorActive) { ritualSensorEngine.stop(); return; }
    const mode = phase === 'sai' ? 'sai' : 'tawaf';
    void ritualSensorEngine.start(mode, {
      onLapCompleted: () => recordSensorLap(), // advisory only; the user confirms each lap with Use estimate
      onTick: (tick) => updateSensorTelemetry({
        lapProgressPct: mode === 'sai' ? tick.saiLapProgressPct : tick.tawafLapProgressPct,
        stepCount: tick.stepCount, headingDeg: tick.headingDeg, hydrationNudgeDue: tick.hydrationNudgeDue,
      }),
    });
    return () => ritualSensorEngine.stop();
  }, [sensorActive, phase]);

  const umrahSteps = useMemo(
    () =>
      UMRAH_STEP_DEFS.map((def) => ({
        key: def.key,
        num: def.num,
        title: strings[def.titleKey],
      })),
    [strings],
  );

  const localizedMistakes = useMemo(() => getCommonMistakes(language), [language]);

  const currentStep = umrahSteps.find((s) => s.key === phase) ?? (phase === 'completed' ? umrahSteps[6]! : umrahSteps[2]!);
  const isSai = phase === 'sai';
  const activeLap = isSai ? saiLap : tawafLap;

  const scrollChipIntoView = (key: RitualPhase) => {
    const m = chipX.current[key];
    if (!m) return;
    const edge = 16;
    const view = chipViewport.current;
    const start = Math.max(0, m.x - edge);
    const end = m.x + m.w + edge;
    if (view > 0 && m.x >= edge && end <= view - 2) return;
    chipScroll.current?.scrollTo({ x: start, animated: true });
  };

  useEffect(() => {
    const id = setTimeout(() => scrollChipIntoView(phase), 80);
    return () => clearTimeout(id);
  }, [phase, language]);

  const lastTapAtMs = isSai ? saiLastTapAtMs : tawafLastTapAtMs;
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(counterA11yLabel(isSai ? 'sai' : 'tawaf', activeLap, language));
  }, [activeLap, isSai, language]);
  // Fix r1, owner policy (a): only du'as approved by a religious reviewer appear in a release build (none yet).
  const allLocalizedDuas = gatedRitualDuas(language);
  const legText = isSai ? saiLegText(activeLap, language) : null;
  // ISL fix r2 (R2-1): the step tip text is an internal review fixture; null in release until approved.
  const stepTip = umrahStepTip(currentStep.key, language);
  const relevantDuas = allLocalizedDuas.filter((d) => d.phase === (isSai ? 'sai' : phase === 'zamzam' ? 'zamzam' : phase === 'maqam_ibrahim' ? 'maqam_ibrahim' : 'tawaf'));

  const textAlignStyle = { textAlign: rtl ? ('right' as const) : ('left' as const) };
  const rowDirStyle = rtl ? styles.rowReverse : undefined;

  const formatTemplate = (template: string, vars: Record<string, string | number>): string =>
    Object.entries(vars).reduce(
      (acc, [k, v]) => acc.replace(new RegExp(`\\{\\{?${k}\\}?\\}`, 'g'), String(v)),
      template,
    );

  const handleReducePress = () => {
    const confirmCopy = buildReduceConfirmCopy(activeLap, strings);
    if (!confirmCopy) return;
    Alert.alert(confirmCopy.title, confirmCopy.body, [
      { text: confirmCopy.cancelLabel, style: 'cancel' },
      {
        text: confirmCopy.reduceLabel,
        style: 'destructive',
        onPress: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          if (isSai) decrementSaiLap();
          else decrementTawafLap();
          setUndoNote(formatTemplate(strings.undoneNowCount, { count: confirmCopy.nextCount }));
          setTimeout(() => setUndoNote(null), 2500);
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBanner />
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: listBottomPad }]}>
        <View style={[styles.topHeader, rowDirStyle]} testID="guides-appbar">
          <View style={styles.headerCopy}>
            <Text style={[styles.heading, textAlignStyle]} allowFontScaling accessibilityRole="header">{strings.tawafScreenTitle}</Text>
            <Text style={[styles.sub, textAlignStyle]} allowFontScaling>
              {copy.guideSubtitle}
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.hajjBtn, rowDirStyle]}
            onPress={() => router.push('/(modals)/hajj-companion')}
            accessibilityRole="button"
            accessibilityLabel={strings.tawafFiveDayHajjBtn}
          >
            <Ionicons name="calendar" size={14} color={PlatinumTheme.colors.inkOnGold} />
            <Text style={styles.hajjTxt} allowFontScaling>{strings.tawafFiveDayHajjBtn}</Text>
          </TouchableOpacity>
        </View>

        <GuideToolsRow rtl={rtl} />

        {/* v11.2.0 Start Umrah timer (auto splits from the lap counter below) */}
        <UmrahTimerCard />

        {/* Interactive 7-Step Guided Umrah Journey Stepper */}
        <ScrollView
          ref={chipScroll}
          horizontal
          accessibilityRole="tablist"
          showsHorizontalScrollIndicator={false}
          onLayout={(e) => { chipViewport.current = e.nativeEvent.layout.width; }}
          contentContainerStyle={[{ gap: 8 }, rowDirStyle]}
        >
          {umrahSteps.map((s) => (
            <TouchableOpacity
              key={s.key}
              style={[styles.stepChip, phase === s.key && styles.stepChipActive]}
              onPress={() => setPhase(s.key)}
              onLayout={(e) => {
                chipX.current[s.key] = { x: e.nativeEvent.layout.x, w: e.nativeEvent.layout.width };
                if (s.key === phase) scrollChipIntoView(s.key);
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: phase === s.key }}
            >
              <Text style={[styles.stepTxt, phase === s.key && styles.stepTxtActive]} allowFontScaling>
                {stepTitle(s.num, s.title, rtl)}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <TouchableOpacity
          style={[styles.disclosure, rowDirStyle]}
          onPress={() => setStepsOpen((v) => !v)}
          accessibilityRole="button"
          accessibilityState={{ expanded: stepsOpen }}
        >
          <Text style={[styles.disclosureTxt, textAlignStyle]} allowFontScaling>
            {isolateLtrRuns(
              strings.tawafStepDisclosure
                .replace('{step}', String(currentStep.num))
                .replace('{total}', '7')
                .replace('{name}', currentStep.title),
            )}
          </Text>
          <Ionicons name={stepsOpen ? 'chevron-up' : 'chevron-down'} size={18} color={PlatinumTheme.colors.textSecondary} />
        </TouchableOpacity>
        {stepsOpen
          ? umrahSteps.map((s) => (
              <TouchableOpacity
                key={`list-${s.key}`}
                style={[styles.stepListRow, rowDirStyle, phase === s.key && styles.stepListRowOn]}
                onPress={() => { setPhase(s.key); setStepsOpen(false); }}
                accessibilityRole="button"
              >
                <Text style={[styles.stepListTxt, textAlignStyle]} allowFontScaling>
                  {stepTitle(s.num, s.title, rtl)}
                </Text>
              </TouchableOpacity>
            ))
          : null}

        <View style={styles.tipBox}>
          <Text style={[styles.journeyCaption, textAlignStyle]}>{formatTemplate(recitationClaim('tawafStepSubtitle', language, recitationRecordingsBundled((id) => audioVoiceEngine.hasDuaAudio(id))), { step: currentStep.num, total: 7 })}</Text>
          <View style={[styles.journeyRail, rowDirStyle]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {umrahSteps.map((step) => <View key={step.key} style={[styles.journeySegment, step.key === currentStep.key && styles.journeySegmentActive]} />)}
          </View>
          <Text style={[styles.tipTitle, textAlignStyle]} allowFontScaling>{stepTitle(currentStep.num, currentStep.title, rtl)}</Text>
          {stepTip ? (
            <Text style={[styles.tipBody, textAlignStyle]} allowFontScaling>{stepTip}</Text>
          ) : (
            <ReviewNotice kind="hidden-until-reviewed" language={language} />
          )}
        </View>

        {/* ISL-OD-6: Raml only under Tawaf; the Sa'i green-light note no longer calls the brisk walk "Raml". */}
        {ritualPhaseNotes(phase, language).map((note) => (
          <View key={note.id} style={styles.noteWrap}>
            <View style={[styles.greenLightAlert, rowDirStyle]}>
              <Ionicons name={note.id === 'sai-green-lights' ? 'flash' : 'walk'} size={18} color={PlatinumTheme.colors.inkOnGold} />
              <Text style={[styles.greenTxt, textAlignStyle]} allowFontScaling>{note.text}</Text>
            </View>
            <ReviewNotice kind="awaiting" language={language} />
          </View>
        ))}

        {hydrationNudgeDue && (
          <TouchableOpacity
            style={[styles.hydrationBanner, rowDirStyle]}
            onPress={() => { ritualSensorEngine.acknowledgeHydration(); dismissHydrationNudge(); }}
            accessibilityRole="button"
          >
            <Ionicons name="water" size={20} color={PlatinumTheme.colors.inkOnGold} />
            <Text style={[styles.hydTxt, textAlignStyle]} allowFontScaling>{strings.tawafHydrationNudge}</Text>
          </TouchableOpacity>
        )}

        {/* Circuit Counter Card */}
        <View style={styles.counterCard} testID="ritual-counter-card">
          <View style={[styles.counterTop, rowDirStyle]}>
            <Text style={styles.modeTag} allowFontScaling>
              {isSai ? strings.tawafModeSai : gatedLabel('tawaf-mode-direction', 'tawafModeTawaf', language)}
            </Text>
            <TouchableOpacity
              style={styles.resetTouch}
              onPress={() =>
                Alert.alert(strings.resetUmrahAlertTitle, strings.resetUmrahAlertBody, [
                  { text: strings.cancel, style: 'cancel' },
                  { text: strings.reset, style: 'destructive', onPress: resetRitual },
                ])
              }
              accessibilityRole="button"
              accessibilityLabel={strings.reset}
            >
              <Ionicons name="ellipsis-vertical" size={18} color={PlatinumTheme.colors.textMuted} />
            </TouchableOpacity>
          </View>
          <Text
            style={styles.bigCount}
            allowFontScaling
            testID="ritual-round-count"
            accessibilityLiveRegion="polite"
            accessibilityLabel={counterA11yLabel(isSai ? 'sai' : 'tawaf', activeLap, language)}
          >
            {isolateLtrRuns(`${activeLap} / 7`)}
          </Text>
          <Text style={styles.telemetry} allowFontScaling>{fill(pt.counterRemaining, { left: 7 - activeLap })}</Text>
          {legText ? (
            <Text style={[styles.saiLeg, textAlignStyle]} allowFontScaling testID="sai-leg-label">
              {legText}
            </Text>
          ) : null}
          {lastTapLabel(lastTapAtMs, language) ? (
            <Text style={styles.telemetry} allowFontScaling>{lastTapLabel(lastTapAtMs, language)}</Text>
          ) : null}
          <Text style={styles.telemetry} allowFontScaling>
            {undoNote ?? formatTemplate(strings.roundTelemetry, { pct: lapProgressPct, steps: stepCount })}
          </Text>
          <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${lapProgressPct}%` }]} /></View>

          <View style={[styles.btnRow, rowDirStyle]}>
            <TouchableOpacity
              style={[styles.undoBtn, activeLap <= 0 && { opacity: 0.4 }]}
              disabled={activeLap <= 0}
              onPress={handleReducePress}
              onLongPress={() =>
                Alert.alert(
                  strings.resetCounterAlertTitle,
                  formatTemplate(strings.resetCounterAlertBody, {
                    ritual: isSai ? strings.saiRitualName : strings.tawafRitualName,
                  }),
                  [
                    { text: strings.cancel, style: 'cancel' },
                    {
                      text: strings.resetToZeroBtn,
                      style: 'destructive',
                      onPress: () => (isSai ? resetSaiCount() : resetTawafCount()),
                    },
                  ],
                )
              }
              delayLongPress={800}
              accessibilityRole="button"
              accessibilityLabel={strings.undoRoundA11yLabel}
              accessibilityState={{ disabled: activeLap <= 0 }}
            >
              <Text style={styles.undoTxt} allowFontScaling>{signedNumberLabel(strings.undoRound, rtl)}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.primaryLapBtn}
              testID="ritual-add-round"
              onPress={() => {
                // The store ignores a duplicate tap (ISL fix r1, D6) and says so.
                const counted = isSai ? incrementSaiLap(Date.now()) : incrementTawafLap(Date.now());
                if (!counted) {
                  setUndoNote(pt.counterDuplicateIgnored);
                  setTimeout(() => setUndoNote(null), 2000);
                  return;
                }
                void ritualSensorEngine.pulseLapComplete(activeLap === 6);
              }}
              accessibilityRole="button"
              accessibilityLabel={strings.tawafAddRoundBtn}
            >
              <Text style={styles.primaryLapTxt} allowFontScaling>{strings.tawafAddRoundBtn}</Text>
            </TouchableOpacity>
          </View>
          {/* Sensor estimate: shown separately, advisory only; each proposed lap needs a tap to confirm. */}
          {sensorActive && sensorEstimateLaps > 0 && activeLap < 7 ? (
            <View style={[styles.estimateRow, rowDirStyle]}>
              <Text style={[styles.estimateTxt, textAlignStyle]} allowFontScaling>
                {fill(pt.sensorEstimateLine, { laps: Math.min(7, activeLap + sensorEstimateLaps) })}
              </Text>
              <TouchableOpacity
                style={styles.estimateBtn}
                onPress={() => {
                  // ISL fix r2 (R2-6): a duplicate tap on "Use estimate" is ignored like a duplicate manual tap.
                  if (!applySensorEstimate(isSai ? 'sai' : 'tawaf', Date.now())) {
                    setUndoNote(pt.counterDuplicateIgnored);
                    setTimeout(() => setUndoNote(null), 2000);
                  }
                }}
                accessibilityRole="button"
                accessibilityLabel={pt.sensorEstimateUseA11y}
              >
                <Text style={styles.undoTxt} allowFontScaling>{pt.sensorEstimateUse}</Text>
              </TouchableOpacity>
            </View>
          ) : null}
          <View style={styles.limitsBox} accessible accessibilityRole="text">
            {counterLimitations(isSai ? 'sai' : 'tawaf', language).map((line) => (
              <Text key={line} style={[styles.limitTxt, textAlignStyle]} allowFontScaling>• {line}</Text>
            ))}
          </View>
          {/* v10.2 (original SPEC "group round sync"): one tap tells the family which round you are on. */}
          <TouchableOpacity
            style={[styles.shareRound, rowDirStyle]}
            onPress={async () => {
              const msg = formatTemplate(
                isSai ? strings.groupShareSaiMsg : strings.groupShareTawafMsg,
                { count: activeLap },
              );
              const ok = await p2pMeshController.sendTextMessage(msg);
              setUndoNote(ok ? strings.sharedWithGroupNote : strings.shareGroupNotSentNote);
              setTimeout(() => setUndoNote(null), 2500);
            }}
            accessibilityRole="button"
          >
            <Ionicons name="people" size={16} color={PlatinumTheme.colors.cyan} />
            <Text style={styles.shareRoundTxt} allowFontScaling>
              {isolateLtrRuns(
                strings.tawafShareProgress
                  .replace('{done}', String(activeLap))
                  .replace('{total}', '7'),
              )}
            </Text>
          </TouchableOpacity>
        </View>

        {/* v11.2.0 declutter: counting options under More (nothing removed) */}
        <MoreSection id="tawaf" moreLabel={strings.moreTools} lessLabel={strings.lessTools} rtl={rtl}>
        <View style={[styles.toggleRow, rowDirStyle]}>
            <TouchableOpacity
              style={[styles.toggleCard, sensorActive && styles.toggleOn]}
              onPress={() => setSensorActive(!sensorActive)}
              accessibilityRole="button"
              accessibilityState={{ selected: sensorActive }}
            >
              <Ionicons name="walk" size={18} color={sensorActive ? PlatinumTheme.colors.emerald : PlatinumTheme.colors.textSecondary} />
              <Text style={styles.toggleTitle} allowFontScaling>
                {sensorActive ? strings.tawafAutoCountOn : strings.tawafAutoCount}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.toggleCard, pocketMode && styles.toggleOn]}
              onPress={togglePocketMode}
              accessibilityRole="button"
              accessibilityState={{ selected: pocketMode }}
            >
              <Ionicons name="phone-portrait" size={18} color={PlatinumTheme.colors.gold} />
              <Text style={styles.toggleTitle} allowFontScaling>{strings.tawafHaptics}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.toggleCard, whisperAudio && styles.toggleOn]}
              onPress={toggleWhisperAudio}
              accessibilityRole="button"
              accessibilityState={{ selected: whisperAudio }}
            >
              <Ionicons name="headset" size={18} color={PlatinumTheme.colors.cyan} />
              <Text style={styles.toggleTitle} allowFontScaling>{strings.tawafWhisper}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.toggleCard, showKeepsake && styles.toggleOn]}
              onPress={() => setShowKeepsake((v) => !v)}
              accessibilityRole="button"
              accessibilityState={{ expanded: showKeepsake }}
            >
              <Ionicons name="ribbon" size={18} color={PlatinumTheme.colors.gold} />
              <Text style={styles.toggleTitle} allowFontScaling>{strings.tawafKeepsake}</Text>
            </TouchableOpacity>
          </View>
        </MoreSection>

        {(showKeepsake || phase === 'halq_taqsir' || phase === 'completed') && (
          <PilgrimageKeepsakeCard
            journeyType="Umrah"
            summaryLine={formatTemplate(strings.umrahKeepsakeSummary, { tawaf: tawafLap, sai: saiLap })}
          />
        )}

        <Text style={[styles.sectionTitle, textAlignStyle]} allowFontScaling>{strings.roundByRoundDuasTitle}</Text>
        {/* ISL fix r1 (D2): Common Mistakes are unreviewed rulings, hidden in public builds until approved. */}
        {localizedMistakes.length === 0 ? (
          <ReviewNotice kind="hidden-until-reviewed" language={language} />
        ) : (
          <>
          <TouchableOpacity
            style={[styles.mistakesHead, rowDirStyle]}
            onPress={() => setShowMistakes(!showMistakes)}
            accessibilityRole="button"
            accessibilityState={{ expanded: showMistakes }}
          >
            <Ionicons name="alert-circle" size={18} color={PlatinumTheme.colors.amber} />
            <Text style={[styles.mistakesTitle, textAlignStyle]} allowFontScaling>
              {formatTemplate(strings.tawafMistakesToggle, { count: localizedMistakes.length })}
            </Text>
            <Ionicons name={showMistakes ? 'chevron-up' : 'chevron-down'} size={18} color={PlatinumTheme.colors.textSecondary} />
          </TouchableOpacity>
          {showMistakes ? (
            <View style={styles.mistakesBox}>
              {localizedMistakes.map((m) => (
                <View key={m.id} style={{ gap: 2 }}>
                  <Text style={[styles.mistakeTxt, textAlignStyle]} allowFontScaling>✗ {m.mistake}</Text>
                  <Text style={[styles.correctTxt, textAlignStyle]} allowFontScaling>✓ {m.correct}</Text>
                </View>
              ))}
              <Text style={[styles.mistakeFoot, textAlignStyle]} allowFontScaling>{strings.tawafMistakesDisclaimer}</Text>
            </View>
          ) : null}
          </>
        )}
        <TouchableOpacity
          style={[styles.allDuas, rowDirStyle]}
          testID="guide-tool-duas-all"
          onPress={() =>
            router.push({
              pathname: '/(modals)/duas',
              params: { cat: isSai ? 'sai' : phase === 'zamzam' ? 'zamzam' : phase === 'maqam_ibrahim' ? 'maqam_ibrahim' : 'tawaf' },
            })
          }
          accessibilityRole="button"
        >
          <Ionicons name="book" size={18} color={PlatinumTheme.colors.inkOnGold} />
          <Text style={[styles.allDuasTxt, textAlignStyle]} allowFontScaling>
            {formatTemplate(strings.tawafAllDuasBtn, { count: allLocalizedDuas.length })}
          </Text>
          <Ionicons name={rtl ? 'chevron-back' : 'chevron-forward'} size={18} color={PlatinumTheme.colors.inkOnGold} />
        </TouchableOpacity>
        {allLocalizedDuas.length === 0 ? <ReviewNotice kind="hidden-until-reviewed" language={language} /> : null}
        {relevantDuas.map((dua) => (
          <View key={dua.id} style={styles.duaCard}>
            <View style={[styles.duaHeader, rowDirStyle]}>
              <Text style={[styles.duaTitle, textAlignStyle]} allowFontScaling>{dua.title}</Text>
            </View>
            <RecitationSlot id={dua.id} language={language} />
            <Text style={styles.duaArabic} allowFontScaling>{dua.arabic}</Text>
            <Text style={[styles.duaTranslit, textAlignStyle]} allowFontScaling>{dua.transliteration}</Text>
            {dua.translationEn ? <Text style={[styles.duaEn, textAlignStyle]} allowFontScaling>{dua.translationEn}</Text> : null}
          </View>
        ))}
        <Text style={[styles.sub, textAlignStyle]} allowFontScaling>
          {recitationFooterKey(RECITATION_SLOT_DUA_IDS, (id) => audioVoiceEngine.hasDuaAudio(id)) === 'bundled'
            ? strings.quranRecitationFooter
            : pilgrimToolsStrings(language).recitationFooterNone}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}


const makeStyles = () => StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 18, gap: 16, paddingBottom: 32 },
  rowReverse: { flexDirection: 'row-reverse' },
  topHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 14 },
  headerCopy: { flex: 1, minWidth: 180, gap: 4 },
  heading: { color: PlatinumTheme.colors.textPrimary, fontSize: 28, fontWeight: '700', lineHeight: 36 },
  sub: { color: PlatinumTheme.colors.textSecondary, fontSize: 14, lineHeight: 22 },
  hajjBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: PlatinumTheme.colors.gold, paddingHorizontal: 14, paddingVertical: 12, minHeight: 50, maxWidth: '100%', borderRadius: 16 },
  hajjTxt: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '600', fontSize: 14, lineHeight: 21, flexShrink: 1 },
  stepChip: { maxWidth: 280, paddingHorizontal: 16, paddingVertical: 12, minHeight: 52, justifyContent: 'center', borderRadius: 999, backgroundColor: PlatinumTheme.colors.surface, borderWidth: 1, borderColor: PlatinumTheme.colors.border },
  stepChipActive: { backgroundColor: PlatinumTheme.colors.gold, borderColor: PlatinumTheme.colors.gold },
  stepTxt: { color: PlatinumTheme.colors.textSecondary, fontWeight: '600', fontSize: 14, lineHeight: 21 },
  stepTxtActive: { color: PlatinumTheme.colors.inkOnGold },
  // QA 2026-12-01: palette slot instead of a fixed navy (it stayed navy on Platinum, Madinah and Kaaba).
  tipBox: { backgroundColor: PlatinumTheme.colors.surfaceElevated, borderRadius: 22, padding: 18, borderWidth: 1, borderColor: PlatinumTheme.colors.border, gap: 6 },
  journeyCaption: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, lineHeight: 20, fontWeight: '600' },
  journeyRail: { flexDirection: 'row', gap: 5, marginVertical: 7 },
  journeySegment: { flex: 1, height: 5, borderRadius: 3, backgroundColor: PlatinumTheme.colors.border },
  journeySegmentActive: { backgroundColor: PlatinumTheme.colors.gold },
  tipTitle: { color: PlatinumTheme.colors.gold, fontSize: 19, fontWeight: '700', lineHeight: 27 },
  tipBody: { color: PlatinumTheme.colors.textPrimary, fontSize: 15, lineHeight: 24 },
  noteWrap: { gap: 6 },
  saiLeg: { color: PlatinumTheme.colors.textStrong, fontSize: 15, fontWeight: '700', lineHeight: 22, alignSelf: 'stretch' },
  estimateRow: { flexDirection: 'row', alignItems: 'center', gap: 8, width: '100%', flexWrap: 'wrap' },
  estimateTxt: { flex: 1, minWidth: 140, color: PlatinumTheme.colors.textSecondary, fontSize: 13, lineHeight: 19 },
  estimateBtn: { minHeight: 48, minWidth: 48, borderRadius: 14, borderWidth: 1.5, borderColor: PlatinumTheme.colors.gold, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  limitsBox: { alignSelf: 'stretch', gap: 4, marginTop: 4 },
  limitTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 18 },
  greenLightAlert: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: PlatinumTheme.colors.emerald, borderRadius: 12, padding: 10 },
  greenTxt: { flex: 1, color: PlatinumTheme.colors.inkOnGold, fontSize: 11, fontWeight: '700', lineHeight: 16 },
  hydrationBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: PlatinumTheme.colors.cyan, borderRadius: 12, padding: 10, minHeight: 48 },
  hydTxt: { flex: 1, color: PlatinumTheme.colors.inkOnGold, fontSize: 12, fontWeight: '700', lineHeight: 17 },
  counterCard: { backgroundColor: PlatinumTheme.colors.surface, borderRadius: 26, borderWidth: 1, borderColor: PlatinumTheme.colors.border, padding: 20, alignItems: 'center', gap: 12 },
  counterTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: '100%' },
  modeTag: { color: PlatinumTheme.colors.gold, fontSize: 15, lineHeight: 23, fontWeight: '700', flexShrink: 1 },
  resetTouch: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  resetTxt: { color: PlatinumTheme.colors.textMuted, fontSize: 12, fontWeight: '700' },
  bigCount: { color: PlatinumTheme.colors.textPrimary, fontSize: 56, lineHeight: 72, fontWeight: '700', textAlign: 'center' },
  telemetry: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, textAlign: 'center', lineHeight: 21 },
  progressTrack: { width: '100%', height: 8, borderRadius: 4, backgroundColor: PlatinumTheme.colors.bg, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: PlatinumTheme.colors.emerald },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, width: '100%', marginTop: 6 },
  stepBtn: { width: 52, height: 48, borderRadius: 14, backgroundColor: PlatinumTheme.colors.surfaceElevated, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: PlatinumTheme.colors.border },
  // QA 2026-12-01: the palette accent with its own ink (was fixed green + near-black text: low contrast on Daylight,
  // and green on the gold-accent palettes Madinah and Kaaba).
  primaryLapBtn: { flex: 1, minWidth: 144, minHeight: 64, paddingVertical: 14, borderRadius: 18, backgroundColor: PlatinumTheme.colors.gold, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  primaryLapTxt: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '700', fontSize: 17, lineHeight: 25, textAlign: 'center' },
  toggleRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  toggleCard: { flex: 1, minWidth: 128, minHeight: 72, backgroundColor: PlatinumTheme.colors.surface, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 4, borderWidth: 1, borderColor: PlatinumTheme.colors.border, alignItems: 'center', justifyContent: 'center', gap: 4 },
  toggleOn: { borderColor: PlatinumTheme.colors.emerald },
  toggleTitle: { color: PlatinumTheme.colors.textPrimary, fontSize: 14, lineHeight: 21, fontWeight: '700', textAlign: 'center' },
  sectionTitle: { color: PlatinumTheme.colors.textPrimary, fontSize: 20, fontWeight: '700', lineHeight: 28, marginTop: 8 },
  undoBtn: { minWidth: 96, minHeight: 56, paddingVertical: 12, borderRadius: 18, backgroundColor: 'transparent', borderWidth: 1.5, borderColor: PlatinumTheme.colors.gold, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, opacity: 1 },
  undoTxt: { color: PlatinumTheme.colors.gold, fontWeight: '700', fontSize: 16 },
  shareRound: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 6, minHeight: 48, paddingVertical: 8, paddingHorizontal: 12 },
  shareRoundTxt: { color: PlatinumTheme.colors.cyan, fontWeight: '600', fontSize: 14, lineHeight: 22, flexShrink: 1, textAlign: 'center' },
  mistakesHead: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: PlatinumTheme.colors.border, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, minHeight: 48 },
  mistakesTitle: { flex: 1, color: PlatinumTheme.colors.textStrong, fontWeight: '700', fontSize: 14, lineHeight: 20 },
  mistakesBox: { backgroundColor: PlatinumTheme.colors.surface, borderRadius: 14, padding: 14, gap: 12 },
  mistakeTxt: { color: ld('#FCA5A5', '#800404'), fontSize: 13, lineHeight: 19 },
  correctTxt: { color: ld('#A7F3D0', '#0F6C41'), fontSize: 13, lineHeight: 19 },
  mistakeFoot: { color: PlatinumTheme.colors.textMuted, fontSize: 11, lineHeight: 16 },
  allDuas: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: PlatinumTheme.colors.gold, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, minHeight: 50 },
  allDuasTxt: { flex: 1, color: PlatinumTheme.colors.inkOnGold, fontWeight: '700', fontSize: 14, lineHeight: 20 },
  duaCard: { backgroundColor: PlatinumTheme.colors.surface, borderRadius: 22, padding: 18, borderWidth: 1, borderColor: PlatinumTheme.colors.border, gap: 12 },
  duaHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  duaTitle: { color: PlatinumTheme.colors.gold, fontSize: 16, fontWeight: '700', flex: 1, lineHeight: 24 },
  duaArabic: { color: PlatinumTheme.colors.textPrimary, fontSize: 26, fontWeight: '600', textAlign: 'right', writingDirection: 'rtl', lineHeight: 43 },
  duaTranslit: { color: PlatinumTheme.colors.textPrimary, fontSize: 15, fontStyle: 'italic', lineHeight: 25 },
  duaEn: { color: PlatinumTheme.colors.textSecondary, fontSize: 15, lineHeight: 25 },
  disclosure: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 4 },
  disclosureTxt: { flex: 1, color: PlatinumTheme.colors.textPrimary, fontSize: 16, fontWeight: '600', lineHeight: 22 },
  stepListRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, borderRadius: 12, backgroundColor: PlatinumTheme.colors.surface },
  stepListRowOn: { backgroundColor: PlatinumTheme.colors.surfaceElevated, borderWidth: 1, borderColor: PlatinumTheme.colors.gold },
  stepListTxt: { flex: 1, color: PlatinumTheme.colors.textStrong, fontSize: 16, fontWeight: '600' },
});
