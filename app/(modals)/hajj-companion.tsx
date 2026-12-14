import { ld } from '@/theme/lightAware';
import React, { useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Alert,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import * as Haptics from '@/utils/haptics';
import { PlatinumTheme } from '@/theme/platinumTheme';
import {
  HAJJ_FIVE_DAY_ROADMAP,
  HAJJ_DAY_GUIDANCE,
  DAY_TEN_ORDER_OF_RITES,
  dayTenStepTitle,
  day10OrderTitle,
  gatedHajjDayWhere,
  checkMashairBoundary,
  countCompletedTasksForDay,
  makeHajjTaskKey,
  type HajjDayNumber,
} from '@/engines/HajjEngine';
import {
  PEBBLES_PER_PILLAR,
  getActivePillarsForDay,
  resolveJamaratDay,
  getSaiDirectionHint,
  type JamaratPillar,
} from '@/engines/ritualCounter';
import { PilgrimageKeepsakeCard } from '@/components/PilgrimageKeepsakeCard';
import { gatedHajjRoadmapTasks, gatedNoteText } from '@/features/worship/gatedReligiousText';
import { ReviewNotice } from '@/features/worship/ReviewNotice';
import { useRitualStore } from '@/store/useRitualStore';
import { useAppStore } from '@/store/useAppStore';
import { useLiveLocation } from '@/hooks/useLiveLocation';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { useSacredScreen } from '@/hooks/useSacredScreen';
import { t, isRtlLanguage } from '@/i18n/translations';
import { scholarFooter } from '@/features/guides/toolCardCopy';

export default function HajjCompanionModal() {
  useSacredScreen();
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const scrollRef = useRef<any>(null);
  const jamaratYRef = useRef<number>(0);

  const {
    hajjDay,
    setHajjDay,
    completedHajjTasks,
    toggleHajjTask,
    jamaratLedger,
    jamaratPebblesThrown,
    jamaratTarget,
    throwJamaratPebble,
    undoJamaratPebbleAction,
    setJamaratTarget,
    resetJamarat,
    saiLap,
  } = useRitualStore();

  const liveLoc = useLiveLocation();
  const mashair = checkMashairBoundary(liveLoc.coord);
  const activeStage = HAJJ_FIVE_DAY_ROADMAP.find((d) => d.day === hajjDay) ?? HAJJ_FIVE_DAY_ROADMAP[0]!;
  const dayGuidance = HAJJ_DAY_GUIDANCE[hajjDay];
  const progress = countCompletedTasksForDay(hajjDay, completedHajjTasks);
  // ISL fix r2 (R2-2): the day's task sentences and the day-10 madhhab note are gated ritual notes. A release build
  // shows only the neutral day title and place, with the awaiting-review notice, until a reviewer approves them.
  const dayTasks = gatedHajjRoadmapTasks(hajjDay, language);
  const day10OrderNote = gatedNoteText('hajj-day10-order', 'hajjDay10OrderMadhhabNote', language);
  // ISL fix r8 (C-R7-D2): the Day 10 order of rites (heading and step 1-3 titles) is a gated ritual note; release has
  // no Day 10 order card until a reviewer approves it.
  const day10OrderHeading = day10OrderTitle(language);
  // ISL fix r3 (C1-C5): the day's "where you should be" timing, the day-10 step details, the Jamarat / Nafr notes, the
  // Sa'i reminder and the Hajj al-Badal points are gated ritual notes too. A release build shows only the titles, the
  // place, the counters (numbers only) and the awaiting-review notice until a reviewer approves each item.
  const dayWhere = gatedHajjDayWhere(hajjDay, language);
  const day10StepDetails = DAY_TEN_ORDER_OF_RITES.map((item) => gatedNoteText('hajj-day10-steps', item.detailKey, language));
  const badalPoints = ['hajjBadalPoint1', 'hajjBadalPoint2', 'hajjBadalPoint3', 'hajjBadalPoint4']
    .map((key) => gatedNoteText('hajj-badal', key, language))
    .filter((x): x is string => Boolean(x));
  const saiReminder = gatedNoteText('hajj-sai-reminder', 'hajjSaiReminderBody', language);
  const takbirHint = gatedNoteText('jamarat-takbir-hint', 'hajjAllahuAkbarHint', language);
  const nafr49Notice = gatedNoteText('jamarat-nafr-49-notice', 'hajjDay13Target49Notice', language);

  const stoningDay = resolveJamaratDay(hajjDay);
  const jamaratRule =
    stoningDay === 10
      ? gatedNoteText('jamarat-rule-day10', 'hajjJamaratDay10Rule', language)
      : gatedNoteText('jamarat-rule-days11to13', 'hajjJamaratDays11to13Rule', language);
  const activePillars = getActivePillarsForDay(stoningDay);
  const dayCounts = jamaratLedger[stoningDay] ?? { sughra: 0, wusta: 0, aqabah: 0 };
  const saiHint = getSaiDirectionHint(saiLap);
  const saiDirection = gatedNoteText('sai-direction', saiHint.directionKey, language);
  // ISL fix r6: true when any gated guidance of this screen is shown (the non-fatwa footer describes it).
  const guidanceShown =
    dayTasks.length > 0 ||
    Boolean(dayWhere || day10OrderNote || day10OrderHeading || saiReminder || takbirHint || nafr49Notice || jamaratRule || saiDirection) ||
    day10StepDetails.some(Boolean) ||
    badalPoints.length > 0;

  const handleSelectDay = async (day: HajjDayNumber) => {
    setHajjDay(day);
    await Haptics.selectionAsync();
    await p2pMeshController.broadcastHajjStage(day);
  };

  const handleConfirmResetJamarat = () => {
    Alert.alert(
      strings.hajjResetConfirmTitle,
      strings.hajjResetConfirmBody,
      [
        { text: strings.cancel, style: 'cancel' },
        {
          text: strings.hajjResetBtn,
          style: 'destructive',
          onPress: () => {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            resetJamarat();
          },
        },
      ]
    );
  };

  const pillarLabel = (pillar: JamaratPillar): string => {
    if (pillar === 'sughra') return strings.hajjPillarSughra;
    if (pillar === 'wusta') return strings.hajjPillarWusta;
    return strings.hajjPillarAqabah;
  };

  const linkLabel = (id: 'jamarat' | 'tawaf_sai' | 'wayfinder' | 'dam_guide' | 'accessibility_guide'): string => {
    switch (id) {
      case 'jamarat':
        return strings.hajjLinkJamarat;
      case 'tawaf_sai':
        return strings.hajjLinkTawafSai;
      case 'wayfinder':
        return strings.hajjLinkWayfinder;
      case 'dam_guide':
        return strings.hajjLinkDamGuide;
      case 'accessibility_guide':
        return strings.hajjLinkWheelchairGuide;
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView ref={scrollRef} contentContainerStyle={styles.body}>
        {/* Header */}
        <View style={[styles.row, rtl && styles.rowRtl]}>
          <Text style={[styles.title, rtl && styles.textRtl]}>{strings.hajjPlannerTitle}</Text>
          <TouchableOpacity
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel={strings.done}
            onPress={() => router.back()}
          >
            <Text style={styles.close}>{strings.done}</Text>
          </TouchableOpacity>
        </View>

        {/* Quick Guides Hub (Dam/Fidyah, Women/Mahram, Wheelchair/Accessibility) */}
        <View style={[styles.hubRow, rtl && styles.rowRtl]}>
          <TouchableOpacity
            style={styles.hubChip}
            accessibilityRole="button"
            accessibilityLabel={strings.hajjGuideTabDam}
            onPress={() => router.push('/(modals)/hajj-guides?tab=dam')}
          >
            <Ionicons name="help-buoy" size={18} color={PlatinumTheme.colors.gold} />
            <Text style={styles.hubChipTxt}>{strings.hajjGuideTabDam}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.hubChip}
            accessibilityRole="button"
            accessibilityLabel={strings.hajjGuideTabWomen}
            onPress={() => router.push('/(modals)/hajj-guides?tab=women')}
          >
            <Ionicons name="shield-checkmark" size={18} color={PlatinumTheme.colors.cyan} />
            <Text style={styles.hubChipTxt}>{strings.hajjGuideTabWomen}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.hubChip}
            accessibilityRole="button"
            accessibilityLabel={strings.hajjGuideTabWheelchair}
            onPress={() => router.push('/(modals)/hajj-guides?tab=wheelchair')}
          >
            <Ionicons name="accessibility" size={18} color={PlatinumTheme.colors.emerald} />
            <Text style={styles.hubChipTxt}>{strings.hajjGuideTabWheelchair}</Text>
          </TouchableOpacity>
        </View>

        {/* Live Offline Mashair GPS Boundary Check (Honest Approximate Radius) */}
        <View style={[styles.boundaryBox, rtl && styles.rowRtl]}>
          <Ionicons name="locate" size={20} color={PlatinumTheme.colors.emerald} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.bTitle, rtl && styles.textRtl]}>{mashair.label}</Text>
            <Text style={[styles.bSub, rtl && styles.textRtl]}>{strings.hajjApproxBoundaryNote}</Text>
          </View>
        </View>

        {/* Day 8..13 Roadmap Selector (Auto-syncs active day with paired group over mesh) */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.chipStrip, rtl && styles.rowRtl]}
        >
          {HAJJ_FIVE_DAY_ROADMAP.map((d) => {
            const selected = hajjDay === d.day;
            return (
              <TouchableOpacity
                key={d.day}
                style={[styles.dayChip, selected && styles.dayActive]}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`${strings.hajjDayPrefix} ${d.day}`}
                onPress={() => void handleSelectDay(d.day)}
              >
                <Text style={[styles.dayTxt, selected && styles.dayTxtActive]}>
                  {strings.hajjDayPrefix} {d.day}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Personal Day-by-Day Checklist Card */}
        <View style={styles.stageCard}>
          <View style={[styles.row, rtl && styles.rowRtl]}>
            <Text style={[styles.hijri, rtl && styles.textRtl]}>{activeStage.hijriLabel}</Text>
            {dayTasks.length ? (
              <Text style={styles.progressBadge}>
                {progress.completed}/{progress.total}
              </Text>
            ) : null}
          </View>
          {/* ISL fix r6: days 8 and 13 have no release title (gated ritual notes); the date and place stay. */}
          {activeStage.title ? <Text style={[styles.stageTitle, rtl && styles.textRtl]}>{activeStage.title}</Text> : null}
          <Text style={[styles.loc, rtl && styles.textRtl]}>{activeStage.location}</Text>

          {dayWhere ? (
            <View style={styles.whereBox}>
              <Text style={[styles.whereLabel, rtl && styles.textRtl]}>{strings.hajjWhereYouShouldBeLabel}</Text>
              <Text style={[styles.whereBody, rtl && styles.textRtl]}>{dayWhere}</Text>
            </View>
          ) : null}

          {dayTasks.length ? <Text style={[styles.personalHint, rtl && styles.textRtl]}>{strings.hajjPersonalTicksNote}</Text> : null}

          {dayTasks.length === 0 || !dayWhere ? <ReviewNotice kind="hidden-until-reviewed" language={language} /> : null}
          {dayTasks.map((task, idx) => {
            const key = makeHajjTaskKey(hajjDay, idx);
            const checked = Boolean(completedHajjTasks[key]);
            return (
              <TouchableOpacity
                key={key}
                style={[styles.taskRow, checked && styles.taskRowDone, rtl && styles.rowRtl]}
                accessibilityRole="checkbox"
                accessibilityState={{ checked }}
                accessibilityLabel={task}
                onPress={() => {
                  void Haptics.selectionAsync();
                  toggleHajjTask(hajjDay, idx);
                }}
              >
                <Ionicons
                  name={checked ? 'checkbox' : 'square-outline'}
                  size={24}
                  color={checked ? PlatinumTheme.colors.emerald : PlatinumTheme.colors.gold}
                />
                <Text style={[styles.taskTxt, checked && styles.taskTxtDone, rtl && styles.textRtl]}>
                  {task}
                </Text>
              </TouchableOpacity>
            );
          })}

          {/* Contextual Quick Links for this Day */}
          <View style={[styles.linksWrap, rtl && styles.rowRtl]}>
            {dayGuidance.quickLinks.map((lnk) => (
              <TouchableOpacity
                key={lnk.id}
                style={styles.quickLinkBtn}
                accessibilityRole="button"
                accessibilityLabel={linkLabel(lnk.id)}
                onPress={() => {
                  if (lnk.scrollToJamarat) {
                    scrollRef.current?.scrollTo({ y: jamaratYRef.current, animated: true });
                  } else if (lnk.route) {
                    router.push(lnk.route as never);
                  }
                }}
              >
                <Ionicons name={rtl ? 'arrow-back-circle' : 'arrow-forward-circle'} size={16} color={PlatinumTheme.colors.cyan} />
                <Text style={styles.quickLinkTxt}>{linkLabel(lnk.id)}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Group Sync of Active Day */}
          <TouchableOpacity
            style={styles.syncBtn}
            accessibilityRole="button"
            accessibilityLabel={`${strings.hajjShareDayBtn} ${hajjDay}`}
            onPress={() => {
              void p2pMeshController.broadcastHajjStage(hajjDay);
              Alert.alert(
                strings.hajjSharedAlertTitle,
                `${strings.hajjDayPrefix} ${hajjDay}: ${strings.hajjSharedAlertBody}`
              );
            }}
          >
            <Ionicons name="radio" size={18} color={PlatinumTheme.colors.inkOnGold} />
            <Text style={styles.syncTxt}>
              {strings.hajjShareDayBtn} ({strings.hajjDayPrefix} {hajjDay})
            </Text>
          </TouchableOpacity>
        </View>

        {/* Day 10 Sequence of Rites */}
        {hajjDay === 10 && day10OrderHeading ? (
          <View style={styles.stageCard}>
            <Text style={[styles.stageTitle, rtl && styles.textRtl]}>{day10OrderHeading}</Text>
            {DAY_TEN_ORDER_OF_RITES.map((item, i) => (
              <View key={item.id} style={[styles.orderRow, rtl && styles.rowRtl]}>
                <View style={styles.orderNum}>
                  <Text style={styles.orderNumTxt}>{item.step}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.orderStepTitle, rtl && styles.textRtl]}>
                    {dayTenStepTitle(item.titleKey, language)}
                  </Text>
                  {day10StepDetails[i] ? <Text style={[styles.taskTxt, rtl && styles.textRtl]}>{day10StepDetails[i]}</Text> : null}
                </View>
              </View>
            ))}
            {day10StepDetails.some((d) => !d) ? <ReviewNotice kind="hidden-until-reviewed" language={language} /> : null}
            {day10OrderNote ? <Text style={[styles.madhhabNote, rtl && styles.textRtl]}>{day10OrderNote}</Text> : null}
          </View>
        ) : null}

        {/* Per-Pillar Jamarat Pebble Counter with Undo */}
        <View
          style={styles.pebbleCard}
          onLayout={(e) => {
            jamaratYRef.current = e.nativeEvent.layout.y;
          }}
        >
          <View style={[styles.row, rtl && styles.rowRtl]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.stageTitle, rtl && styles.textRtl]}>{strings.hajjJamaratTitle}</Text>
              {jamaratRule ? <Text style={[styles.bSub, rtl && styles.textRtl]}>{jamaratRule}</Text> : null}
            </View>
            <View style={[styles.targetSwitch, rtl && styles.rowRtl]}>
              {([49, 70] as const).map((targetOpt) => (
                <TouchableOpacity
                  key={targetOpt}
                  style={[styles.targetBtn, jamaratTarget === targetOpt && styles.targetOn]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: jamaratTarget === targetOpt }}
                  accessibilityLabel={`${strings.hajjTargetLabel} ${targetOpt}`}
                  onPress={() => setJamaratTarget(targetOpt)}
                >
                  <Text style={[styles.targetTxt, jamaratTarget === targetOpt && { color: PlatinumTheme.colors.inkOnGold }]}>
                    {targetOpt}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <Text style={styles.pebbleCount}>
            {jamaratPebblesThrown} / {jamaratTarget}
          </Text>
          <Text style={styles.pebbleDaySub}>
            {strings.hajjDayPrefix} {stoningDay}
            {takbirHint ? ` • ${takbirHint}` : ''}
          </Text>
          {!jamaratRule || !takbirHint ? <ReviewNotice kind="hidden-until-reviewed" language={language} /> : null}

          {stoningDay === 13 && jamaratTarget === 49 ? (
            <View style={styles.nafrBox}>
              {nafr49Notice ? (
                <Text style={[styles.taskTxt, rtl && styles.textRtl]}>{nafr49Notice}</Text>
              ) : (
                <ReviewNotice kind="hidden-until-reviewed" language={language} />
              )}
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {activePillars.map((pillar) => {
                const count = dayCounts[pillar] ?? 0;
                const done = count >= PEBBLES_PER_PILLAR;
                return (
                  <View key={pillar} style={styles.pillarBox}>
                    <View style={[styles.row, rtl && styles.rowRtl]}>
                      <Text style={[styles.pillarTitle, rtl && styles.textRtl]}>{pillarLabel(pillar)}</Text>
                      <Text style={[styles.pillarCount, done && { color: PlatinumTheme.colors.emerald }]}>
                        {count} / {PEBBLES_PER_PILLAR}
                      </Text>
                    </View>
                    <View style={[styles.pillarActions, rtl && styles.rowRtl]}>
                      <TouchableOpacity
                        style={[styles.undoBtn, count === 0 && styles.btnDisabled]}
                        disabled={count === 0}
                        accessibilityRole="button"
                        accessibilityLabel={`${strings.hajjUndoPebble} ${pillarLabel(pillar)}`}
                        onPress={() => {
                          void Haptics.selectionAsync();
                          undoJamaratPebbleAction(stoningDay, pillar);
                        }}
                      >
                        <Ionicons name="arrow-undo" size={18} color={PlatinumTheme.colors.textStrong} />
                        <Text style={styles.undoTxt}>{strings.hajjUndoPebble}</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[styles.throwBtn, done && styles.throwBtnDone]}
                        disabled={done || jamaratPebblesThrown >= jamaratTarget}
                        accessibilityRole="button"
                        accessibilityLabel={`${strings.hajjThrowPebble} ${pillarLabel(pillar)}`}
                        onPress={() => {
                          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
                          throwJamaratPebble(stoningDay, pillar);
                        }}
                      >
                        <Text style={styles.throwTxt}>
                          {done ? strings.hajjPillarDone : strings.hajjThrowPebble}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}
            </View>
          )}

          <TouchableOpacity
            style={styles.resetBtnFull}
            accessibilityRole="button"
            accessibilityLabel={strings.hajjResetBtn}
            onPress={handleConfirmResetJamarat}
          >
            <Ionicons name="refresh" size={16} color={ld('#FCA5A5', '#800404')} />
            <Text style={styles.resetTxt}>{strings.hajjResetBtn}</Text>
          </TouchableOpacity>
        </View>

        {/* Sa'i Status & Essential Reminder Card */}
        <View style={styles.stageCard}>
          <View style={[styles.row, rtl && styles.rowRtl]}>
            <Text style={[styles.stageTitle, rtl && styles.textRtl]}>{strings.hajjSaiCardTitle}</Text>
            <Text style={styles.saiBadge}>{saiLap} / 7</Text>
          </View>
          {/* ISL fix r4 (D1): the leg direction is the gated note ritual-note:sai-direction; release shows the counter only. */}
          {saiDirection ? <Text style={[styles.loc, rtl && styles.textRtl]}>{saiDirection}</Text> : null}
          {saiReminder ? (
            <Text style={[styles.taskTxt, rtl && styles.textRtl]}>{saiReminder}</Text>
          ) : (
            <ReviewNotice kind="hidden-until-reviewed" language={language} />
          )}
          <TouchableOpacity
            style={styles.quickLinkBtn}
            accessibilityRole="button"
            accessibilityLabel={strings.hajjLinkTawafSai}
            onPress={() => router.push('/(tabs)/tawaf')}
          >
            <Ionicons name="compass" size={18} color={PlatinumTheme.colors.cyan} />
            <Text style={styles.quickLinkTxt}>{strings.hajjLinkTawafSai}</Text>
          </TouchableOpacity>
        </View>

        {/* Hajj al-Badal Info Card */}
        <View style={styles.stageCard}>
          <Text style={[styles.stageTitle, rtl && styles.textRtl]}>{strings.hajjBadalTitle}</Text>
          {badalPoints.length === 4 ? (
            badalPoints.map((point, i) => (
              <Text key={i} style={[styles.taskTxt, rtl && styles.textRtl]}>
                • {point}
              </Text>
            ))
          ) : (
            <ReviewNotice kind="hidden-until-reviewed" language={language} />
          )}
        </View>

        {/* Optional External Nusuk Link */}
        <TouchableOpacity
          style={styles.nusukBtn}
          accessibilityRole="link"
          accessibilityLabel={strings.hajjOpenNusukBtn}
          onPress={() => void Linking.openURL('https://www.nusuk.sa/')}
        >
          <Ionicons name="open-outline" size={18} color={PlatinumTheme.colors.inkOnGold} />
          <Text style={styles.syncTxt}>{strings.hajjOpenNusukBtn}</Text>
        </TouchableOpacity>

        {hajjDay >= 12 && (
          <PilgrimageKeepsakeCard
            journeyType="Hajj"
            summaryLine={`Completed 5-Day Hajj Mashair & ${jamaratPebblesThrown} Jamarat pebbles.`}
          />
        )}

        {/* Non-fatwa scholar footer. ISL fix r6: shown with the guidance it describes, never for hidden content. */}
        {scholarFooter(guidanceShown, language) ? (
          <View style={styles.footerBox}>
            <Text style={[styles.footerTxt, rtl && styles.textRtl]}>{scholarFooter(guidanceShown, language)}</Text>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 16, gap: 14, paddingBottom: 36 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowRtl: { flexDirection: 'row-reverse' },
  textRtl: { textAlign: 'right' },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 19, fontWeight: '700', flex: 1 },
  closeBtn: { minWidth: 56, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  close: { color: PlatinumTheme.colors.gold, fontSize: 16, fontWeight: '700' },
  hubRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  hubChip: {
    flexGrow: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  hubChipTxt: { color: PlatinumTheme.colors.textStrong, fontSize: 12, fontWeight: '700' },
  boundaryBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: ld('#0A2422', '#E4F6F5'),
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.emerald,
  },
  bTitle: { color: PlatinumTheme.colors.emerald, fontSize: 13, fontWeight: '700' },
  bSub: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, marginTop: 2 },
  chipStrip: { gap: 8, paddingVertical: 2 },
  dayChip: {
    minWidth: 74,
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 999,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  dayActive: { backgroundColor: PlatinumTheme.colors.gold, borderColor: PlatinumTheme.colors.gold },
  dayTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, fontWeight: '700' },
  dayTxtActive: { color: PlatinumTheme.colors.inkOnGold },
  stageCard: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.goldDim,
    gap: 8,
  },
  hijri: { color: PlatinumTheme.colors.gold, fontSize: 12, fontWeight: '700', flex: 1 },
  progressBadge: {
    color: PlatinumTheme.colors.emerald,
    fontSize: 12,
    fontWeight: '700',
    backgroundColor: ld('#0A2422', '#E4F6F5'),
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  stageTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 17, fontWeight: '700' },
  loc: { color: PlatinumTheme.colors.cyan, fontSize: 13, fontWeight: '700' },
  whereBox: {
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    gap: 2,
  },
  whereLabel: { color: PlatinumTheme.colors.gold, fontSize: 11, fontWeight: '700' },
  whereBody: { color: PlatinumTheme.colors.textPrimary, fontSize: 13, lineHeight: 19 },
  personalHint: { color: PlatinumTheme.colors.textSecondary, fontSize: 11 },
  taskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: PlatinumTheme.colors.bg,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  taskRowDone: { borderColor: PlatinumTheme.colors.emerald, opacity: 0.85 },
  taskTxt: { color: PlatinumTheme.colors.textPrimary, fontSize: 13, lineHeight: 19, flex: 1 },
  taskTxtDone: { textDecorationLine: 'line-through', color: PlatinumTheme.colors.textSecondary },
  linksWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  quickLinkBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  quickLinkTxt: { color: PlatinumTheme.colors.cyan, fontSize: 13, fontWeight: '700' },
  syncBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: PlatinumTheme.colors.gold,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginTop: 4,
  },
  nusukBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: PlatinumTheme.colors.gold,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  syncTxt: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '700', fontSize: 13 },
  orderRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 4 },
  orderNum: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: PlatinumTheme.colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orderNumTxt: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '700', fontSize: 13 },
  orderStepTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700' },
  madhhabNote: { color: PlatinumTheme.colors.gold, fontSize: 12, lineHeight: 18, marginTop: 4 },
  pebbleCard: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    gap: 10,
  },
  targetSwitch: { flexDirection: 'row', gap: 6 },
  targetBtn: {
    minWidth: 48,
    minHeight: 48,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: PlatinumTheme.colors.bg,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  targetOn: { backgroundColor: PlatinumTheme.colors.gold, borderColor: PlatinumTheme.colors.gold },
  targetTxt: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700' },
  pebbleCount: { color: PlatinumTheme.colors.cyan, fontSize: 44, fontWeight: '700', textAlign: 'center' },
  pebbleDaySub: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, textAlign: 'center' },
  pillarBox: {
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    gap: 8,
  },
  pillarTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700', flex: 1 },
  pillarCount: { color: PlatinumTheme.colors.cyan, fontSize: 18, fontWeight: '700' },
  pillarActions: { flexDirection: 'row', gap: 10 },
  undoBtn: {
    minWidth: 88,
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 12,
    paddingHorizontal: 14,
  },
  btnDisabled: { opacity: 0.4 },
  undoTxt: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700' },
  throwBtn: {
    flex: 1,
    minHeight: 52,
    backgroundColor: PlatinumTheme.colors.emerald,
    borderRadius: 12,
    paddingHorizontal: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  throwBtnDone: { backgroundColor: '#14532D' },
  throwTxt: { color: '#052E16', fontWeight: '700', fontSize: 14 },
  resetBtnFull: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 12,
    marginTop: 4,
  },
  resetTxt: { color: ld('#FCA5A5', '#800404'), fontSize: 13, fontWeight: '700' },
  nafrBox: {
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  saiBadge: { color: PlatinumTheme.colors.emerald, fontSize: 16, fontWeight: '700' },
  footerBox: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 12,
    padding: 12,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  footerTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 18, textAlign: 'center' },
});
