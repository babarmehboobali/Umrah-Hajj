/** v11.2.0 "Start Umrah" timer card (Tawaf tab = full, elderly mode = large/simple). */
import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, Share, StyleSheet, Switch, Text, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import * as Haptics from '@/utils/haptics';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';
import { gatedNoteText } from '@/features/worship/gatedReligiousText';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { useUmrahTimerStore } from './useUmrahTimerStore';
import { maybeAskForReview } from '@/features/review/inAppReview';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { umrahTimerPalette } from './umrahTimerPalette';
import {
  UMRAH_PHASES,
  elapsedMs,
  formatClock,
  isPaused,
  lapDurations,
  phaseDurations,
  summaryText,
  type UmrahPhaseKey,
  type UmrahSession,
} from './umrahTimerMachine';

function usePhaseLabels() {
  const language = useAppStore((s) => s.language);
  const tr = t(language);
  return useMemo(
    () => ({
      tr,
      language,
      phases: { ihram: tr.umrahPhaseIhram, tawaf: tr.umrahPhaseTawaf, sai: tr.umrahPhaseSai, halq: tr.umrahPhaseHalq } as Record<UmrahPhaseKey, string>,
    }),
    [tr, language],
  );
}

/** 1 s tick only while a session runs (no timer when idle/paused). */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

function shareSummary(s: UmrahSession, labels: ReturnType<typeof usePhaseLabels>) {
  const date = new Date(s.startedAtMs).toLocaleDateString(labels.language);
  const text = summaryText(
    s,
    { header: labels.tr.umrahTimerShareHeader, total: labels.tr.umrahTimerTotal, phases: labels.phases, lap: labels.tr.umrahTimerLap },
    date,
    Date.now(),
  );
  void Share.share({ message: text }).catch(() => {});
}

function UmrahTimerCardImpl({ large = false }: { large?: boolean }) {
  const labels = usePhaseLabels();
  const { tr } = labels;
  const { active, history, shareWithGroup, lastFinishedId, start, pause, resume, next, finish, cancel, dismissSummary, setShareWithGroup } =
    useUmrahTimerStore(
      useShallow((s) => ({
        active: s.active,
        history: s.history,
        shareWithGroup: s.shareWithGroup,
        lastFinishedId: s.lastFinishedId,
        start: s.start,
        pause: s.pause,
        resume: s.resume,
        next: s.next,
        finish: s.finish,
        cancel: s.cancel,
        dismissSummary: s.dismissSummary,
        setShareWithGroup: s.setShareWithGroup,
      })),
    );
  const myName = useAppStore((s) => s.profile.displayName);
  const paused = active ? isPaused(active) : false;
  const now = useNow(!!active && !paused);
  const [showHistory, setShowHistory] = useState(false);

  // Optional: tell the group when I move to the next step (opt-in, plain group message).
  const lastPhase = useRef<string | null>(active?.phase ?? null);
  useEffect(() => {
    const ph = active?.phase ?? null;
    if (ph && ph !== lastPhase.current && shareWithGroup && active && ph !== 'done') {
      const msg = tr.umrahTimerGroupStatus
        .replace('{name}', myName || '—')
        .replace('{phase}', labels.phases[ph as UmrahPhaseKey])
        .replace('{elapsed}', formatClock(elapsedMs(active, Date.now())));
      void p2pMeshController.sendTextMessage(msg).catch(() => null);
    }
    lastPhase.current = ph;
  }, [active?.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const finished = lastFinishedId ? history.find((h) => h.id === lastFinishedId) ?? null : null;
  useEffect(() => {
    if (finished) void maybeAskForReview('umrah_finished');
  }, [finished?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const tap = (fn: () => void) => () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    fn();
  };

  if (!active) {
    return (
      <View style={[styles.card, large && styles.cardLarge]}>
        {finished ? (
          <View style={styles.summary}>
            {/* ISL fix r3 (C7): the completion title carries the Taqabbal du'a, a gated ritual note; release shows the
                neutral "Umrah timer" title until it is approved. */}
            <Text style={[styles.title, large && styles.titleLarge]}>
              {gatedNoteText('umrah-timer-summary-title', 'umrahTimerSummaryTitle', labels.language) ?? tr.umrahTimerTitle}
            </Text>
            <Text style={styles.total}>
              {tr.umrahTimerTotal}: {formatClock(elapsedMs(finished, finished.finishedAtMs ?? Date.now()))}
            </Text>
            <PhaseList s={finished} now={finished.finishedAtMs ?? Date.now()} labels={labels} />
            <View style={styles.row}>
              <Btn icon="share-outline" label={tr.umrahTimerShare} onPress={() => shareSummary(finished, labels)} />
              <Btn icon="close" label={tr.close} onPress={dismissSummary} subtle />
            </View>
          </View>
        ) : null}
        <Pressable
          onPress={tap(start)}
          style={({ pressed }) => [styles.startBtn, large && styles.startBtnLarge, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={tr.umrahTimerStart}
        >
          <Ionicons name="play" size={large ? 32 : 24} color={C.onButton} />
          <Text style={[styles.startTxt, large && styles.startTxtLarge]}>{tr.umrahTimerStart}</Text>
        </Pressable>
        {!large && history.length > 0 ? (
          <View>
            <Pressable onPress={() => setShowHistory((v) => !v)} style={styles.linkRow} accessibilityRole="button" accessibilityState={{ expanded: showHistory }}>
              <Text style={styles.link}>{tr.umrahTimerHistory} ({history.length})</Text>
              <Ionicons name={showHistory ? 'chevron-up' : 'chevron-down'} size={18} color={C.accent} />
            </Pressable>
            {showHistory
              ? history.map((h) => (
                  <Pressable key={h.id} onPress={() => shareSummary(h, labels)} style={styles.histRow} accessibilityRole="button" accessibilityHint={tr.umrahTimerShare}>
                    <Text style={styles.histDate}>{new Date(h.startedAtMs).toLocaleDateString(labels.language)}</Text>
                    <Text style={styles.histTotal}>{formatClock(elapsedMs(h, h.finishedAtMs ?? h.startedAtMs))}</Text>
                    <Ionicons name="share-outline" size={18} color={C.muted} />
                  </Pressable>
                ))
              : null}
          </View>
        ) : null}
      </View>
    );
  }

  const phase = active.phase === 'done' ? 'halq' : active.phase;
  return (
    <View style={[styles.card, large && styles.cardLarge]} accessibilityLabel={`${tr.umrahTimerTitle}: ${labels.phases[phase]}`}>
      <View style={styles.progressHead}>
        <Text style={styles.progressHeadTxt}>{tr.tawafInProgress}</Text>
        <Pressable
          onPress={tap(paused ? resume : pause)}
          style={({ pressed }) => [styles.pauseBtn, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={paused ? tr.actionResume : tr.tawafPause}
        >
          <Ionicons name={paused ? 'play' : 'pause'} size={18} color={C.ink} />
          <Text style={styles.pauseBtnTxt}>{paused ? tr.actionResume : tr.tawafPause}</Text>
        </Pressable>
      </View>
      <View style={styles.headRow}>
        <Text style={[styles.phase, large && styles.phaseLarge]}>{labels.phases[phase]}</Text>
        {paused ? <Text style={styles.paused}>{tr.umrahTimerPaused}</Text> : null}
      </View>
      <Text style={[styles.clock, large && styles.clockLarge]} accessibilityLiveRegion="none" accessibilityLabel={`${tr.umrahTimerElapsed} ${formatClock(elapsedMs(active, now))}`}>
        {formatClock(elapsedMs(active, now))}
      </Text>
      {!large ? <PhaseList s={active} now={now} labels={labels} /> : null}
      <View style={styles.row}>
        <Btn icon={paused ? 'play' : 'pause'} label={paused ? tr.actionResume : tr.actionPause} onPress={tap(paused ? resume : pause)} large={large} subtle />
        <Btn icon="play-skip-forward" label={phase === 'halq' ? tr.umrahTimerFinish : tr.umrahTimerNextPhase} onPress={tap(phase === 'halq' ? finish : next)} large={large} />
      </View>
      {!large ? (
        <>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>{tr.umrahTimerShareGroup}</Text>
            <Switch value={shareWithGroup} onValueChange={setShareWithGroup} accessibilityLabel={tr.umrahTimerShareGroup} />
          </View>
          <Pressable
            onPress={() =>
              Alert.alert(tr.umrahTimerDiscard, undefined, [
                { text: tr.cancel, style: 'cancel' },
                { text: tr.umrahTimerDiscard, style: 'destructive', onPress: cancel },
              ])
            }
            style={styles.linkRow}
            accessibilityRole="button"
          >
            <Text style={styles.linkMuted}>{tr.umrahTimerDiscard}</Text>
          </Pressable>
        </>
      ) : null}
    </View>
  );
}

function PhaseList({ s, now, labels }: { s: UmrahSession; now: number; labels: ReturnType<typeof usePhaseLabels> }) {
  const d = phaseDurations(s, now);
  return (
    <View style={styles.phases}>
      {UMRAH_PHASES.filter((k) => s.phaseStartMs[k] !== undefined).map((k) => {
        const laps = k === 'tawaf' || k === 'sai' ? lapDurations(s, k) : [];
        return (
          <View key={k}>
            <View style={styles.phaseRow}>
              <Text style={[styles.phaseName, s.phase === k && styles.phaseNameActive]}>{labels.phases[k]}</Text>
              <Text style={styles.phaseTime}>{formatClock(d[k])}</Text>
            </View>
            {laps.length > 0 ? (
              <Text style={styles.laps}>{laps.map((ms, i) => `${i + 1}: ${formatClock(ms)}`).join('   ')}</Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function Btn({ icon, label, onPress, subtle, large }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void; subtle?: boolean; large?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.btn, subtle && styles.btnSubtle, large && styles.btnLarge, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons name={icon} size={large ? 26 : 20} color={subtle ? C.ink : C.onButton} />
      <Text style={[styles.btnTxt, subtle && styles.btnTxtSubtle, large && styles.btnTxtLarge]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

export const UmrahTimerCard = memo(UmrahTimerCardImpl);

// QA 2026-12-01: palette slots (was a fixed cream card with a fixed green accent on every theme).
const C = umrahTimerPalette(PlatinumTheme.colors);

const styles = StyleSheet.create({
  card: { backgroundColor: C.surface, borderRadius: 16, padding: 16, gap: 12, marginVertical: 8, borderWidth: PlatinumTheme.shape.cardBorder, borderColor: C.line },
  cardLarge: { padding: 20 },
  summary: { gap: 8, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  title: { color: C.ink, fontSize: 18, fontWeight: '700' },
  titleLarge: { fontSize: 24 },
  total: { color: C.ink, fontSize: 16, fontWeight: '600' },
  startBtn: { minHeight: 56, borderRadius: 14, backgroundColor: C.button, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  startBtnLarge: { minHeight: 80 },
  startTxt: { color: C.onButton, fontSize: 18, fontWeight: '700' },
  startTxtLarge: { fontSize: 26 },
  pressed: { opacity: 0.8 },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  phase: { color: C.accent, fontSize: 16, fontWeight: '700' },
  phaseLarge: { fontSize: 24 },
  paused: { color: C.paused, fontSize: 14, fontWeight: '600' },
  clock: { color: C.ink, fontSize: 40, fontWeight: '700', fontVariant: ['tabular-nums'] },
  clockLarge: { fontSize: 56 },
  phases: { gap: 6 },
  phaseRow: { flexDirection: 'row', justifyContent: 'space-between' },
  phaseName: { color: C.muted, fontSize: 15 },
  phaseNameActive: { color: C.ink, fontWeight: '700' },
  phaseTime: { color: C.ink, fontSize: 15, fontVariant: ['tabular-nums'] },
  laps: { color: C.muted, fontSize: 13, marginTop: 2, fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', gap: 12 },
  btn: { flex: 1, minHeight: 52, borderRadius: 12, backgroundColor: C.button, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12 },
  btnSubtle: { backgroundColor: C.subtle },
  btnLarge: { minHeight: 72 },
  btnTxt: { color: C.onButton, fontSize: 16, fontWeight: '700' },
  btnTxtSubtle: { color: C.ink },
  btnTxtLarge: { fontSize: 20 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, gap: 12 },
  switchLabel: { color: C.ink, fontSize: 15, flex: 1 },
  linkRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6 },
  link: { color: C.accent, fontSize: 15, fontWeight: '600' },
  linkMuted: { color: C.muted, fontSize: 14 },
  histRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  histDate: { color: C.ink, fontSize: 15, flex: 1 },
  histTotal: { color: C.ink, fontSize: 15, fontVariant: ['tabular-nums'] },
  progressHead: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 },
  progressHeadTxt: { flex: 1, color: C.ink, fontSize: 16, fontWeight: '700' },
  pauseBtn: { minHeight: 48, minWidth: 48, paddingHorizontal: 12, borderRadius: 12, backgroundColor: C.subtle, flexDirection: 'row', alignItems: 'center', gap: 6 },
  pauseBtnTxt: { color: C.ink, fontSize: 15, fontWeight: '700' },
});
