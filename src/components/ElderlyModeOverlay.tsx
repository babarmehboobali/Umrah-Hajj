/**
 * v11.2.0 elderly mode — rebuilt for speed.
 *
 * Why it was slow: the overlay is mounted at the root and subscribed to whole stores (every radar tick,
 * every chat message re-rendered it) and ran the compass + GPS even while elderly mode was OFF.
 * Now: the outer gate subscribes to ONE boolean; each card is memoised and subscribes only to what it
 * shows; the arrow card owns the compass/GPS so sensors run only while elderly mode is visible.
 *
 * High contrast stays (large type, strong colours), but copy is sentence case.
 */
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import * as Haptics from '@/utils/haptics';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useRitualStore } from '@/store/useRitualStore';
import { useElderlySettingsStore } from '@/store/useElderlySettingsStore';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { pttController } from '@/engines/PttController';
import { audioVoiceEngine, VOICE_ISSUE_TEXT } from '@/engines/AudioVoiceEngine';
import { voiceGuidanceEngine } from '@/engines/VoiceGuidanceEngine';
import { buildTtsText, elderlyAnnouncer } from '@/engines/ElderlyAnnouncer';
import { memberPhone } from '@/engines/PhoneCall';
import { useCompassHeading } from '@/hooks/useCompassHeading';
import { useLiveLocation } from '@/hooks/useLiveLocation';
import { bearingDegrees, haversineMeters } from '@/engines/HaramGeoEngine';
import { buildReduceConfirmCopy } from '@/engines/ritualCounter';
import { isRtlLanguage, t, type TranslationStrings } from '@/i18n/translations';
import { ElderlyVoiceCard, useUnplayedVoice } from '@/components/chat/ElderlyVoiceCard';
import { CallButton } from '@/components/CallButton';
import { LiveTalkerBanner } from '@/components/LiveTalkerBanner';
import { UmrahTimerCard } from '@/features/umrahTimer/UmrahTimerCard';

const C = {
  bg: '#0B1410',
  card: '#14201A',
  line: '#2C3B33',
  ink: '#FFFFFF',
  sub: '#D5DED8',
  accent: '#F2C94C',
  talk: '#3DBE7A',
  sos: '#C62828',
  lap: '#7CC4E8',
};

function useStrings(): { s: TranslationStrings; rtl: boolean; language: ReturnType<typeof useAppStore.getState>['language'] } {
  const language = useAppStore((st) => st.language);
  return useMemo(() => ({ s: t(language), rtl: isRtlLanguage(language), language }), [language]);
}

function speakIfAllowed(phrase: string) {
  const { quietMode, language } = useAppStore.getState();
  const enabled = useElderlySettingsStore.getState().voiceGuidanceEnabled;
  voiceGuidanceEngine.speakCue(phrase, { enabled, quietMode, language });
}

// ------------------------------------------------------------------ header
const Header = memo(function Header() {
  const { s, rtl, language } = useStrings();
  const quietMode = useAppStore((st) => st.quietMode);
  const setElderlyMode = useAppStore((st) => st.setElderlyMode);
  const { voiceGuidanceEnabled, setVoiceGuidanceEnabled } = useElderlySettingsStore(
    useShallow((st) => ({ voiceGuidanceEnabled: st.voiceGuidanceEnabled, setVoiceGuidanceEnabled: st.setVoiceGuidanceEnabled })),
  );
  const unplayedCount = useUnplayedVoice().length;
  const on = voiceGuidanceEnabled && !quietMode;
  const toggle = () => {
    const next = !voiceGuidanceEnabled;
    setVoiceGuidanceEnabled(next);
    if (next && !quietMode) voiceGuidanceEngine.speakCue(s.elderlyVoiceGuidanceOnCue, { enabled: true, quietMode: false, language });
  };
  return (
    <View style={[styles.topRow, rtl && styles.rowReverse]}>
      <Text style={[styles.brand, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
        {s.elderlyTitle}
      </Text>
      <View style={[styles.topActions, rtl && styles.rowReverse]}>
        <TouchableOpacity
          style={[styles.chip, on && styles.chipOn, rtl && styles.rowReverse]}
          onPress={toggle}
          accessibilityRole="switch"
          accessibilityLabel={s.elderlyVoiceGuidanceLabel}
          accessibilityState={{ checked: voiceGuidanceEnabled }}
        >
          <Ionicons name={on ? 'volume-high' : 'volume-mute'} size={22} color={on ? '#000' : C.ink} />
          <Text style={[styles.chipTxt, on && { color: '#000' }]} allowFontScaling>
            {s.elderlyVoiceCueShort}
          </Text>
        </TouchableOpacity>
        {unplayedCount > 0 ? (
          <View style={[styles.voiceCount, rtl && styles.rowReverse]} accessibilityLabel={s.unplayedVoiceCountA11y.replace('{count}', String(unplayedCount))}>
            <Ionicons name="mic" size={22} color="#000" />
            <Text style={styles.voiceCountTxt}>{unplayedCount}</Text>
          </View>
        ) : null}
        <TouchableOpacity style={styles.chip} onPress={() => setElderlyMode(false)} accessibilityRole="button" accessibilityLabel={s.exitFullApp}>
          <Text style={styles.chipTxt} allowFontScaling>
            {s.exitFullApp}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
});

// ------------------------------------------------------------------ replay last message
const ReplayLastButton = memo(function ReplayLastButton() {
  const { s, rtl } = useStrings();
  const selfId = useAppStore((st) => st.profile.memberId);
  const last = useMeshStore(
    useCallback(
      (st) => {
        for (let i = st.messages.length - 1; i >= 0; i--) {
          const m = st.messages[i]!;
          if (m.senderId !== selfId && (m.type === 'voice' || m.type === 'text') && (!m.thread || m.thread === 'group' || (m.thread.startsWith('g:') && !m.thread.includes(':dm:')))) return m;
        }
        return null;
      },
      [selfId],
    ),
  );
  const onPress = async () => {
    void Haptics.selectionAsync().catch(() => {});
    if (!last) {
      Alert.alert(s.elderlyReplayLast, s.elderlyNothingToReplay);
      return;
    }
    if (last.type === 'voice') {
      const ok = await audioVoiceEngine.replayMessage(last.id, {
        voiceUri: last.voiceUri,
        opusUri: last.opusUri,
        opusBase64: last.opusBase64,
        durationSec: last.voiceDurationSec,
      });
      if (!ok) Alert.alert(s.voiceAlertTitle, audioVoiceEngine.lastIssue ? VOICE_ISSUE_TEXT[audioVoiceEngine.lastIssue] : s.voiceCouldNotPlay);
      return;
    }
    const spoke = await elderlyAnnouncer.speakNow(buildTtsText(s.elderlyTtsMessageFrom, last.senderName, last.text ?? ''));
    if (!spoke) Alert.alert(last.senderName, last.text ?? '');
  };
  return (
    <TouchableOpacity
      style={[styles.replay, rtl && styles.rowReverse]}
      onPress={() => void onPress()}
      accessibilityRole="button"
      accessibilityLabel={s.elderlyReplayLast}
    >
      <Ionicons name="refresh" size={30} color="#000" />
      <View style={{ flexShrink: 1 }}>
        <Text style={styles.replayTxt} allowFontScaling>
          {s.elderlyReplayLast}
        </Text>
        {last ? (
          <Text style={styles.replaySub} numberOfLines={1} allowFontScaling>
            {last.senderName}
          </Text>
        ) : null}
      </View>
    </TouchableOpacity>
  );
});

// ------------------------------------------------------------------ talk
const TalkCard = memo(function TalkCard() {
  const { s } = useStrings();
  const [talking, setTalking] = useState(() => pttController.getState().isTalking);
  useEffect(() => pttController.subscribe((st) => setTalking(st.isTalking)), []);
  const start = () => {
    setTalking(true); // instant feedback; the controller confirms or reverts
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    void pttController.startPtt({ source: 'elderly_button' }).then((ok) => {
      if (!ok) setTalking(false);
    });
  };
  const stop = () => {
    void pttController.stopPtt().then(() => setTalking(false));
  };
  return (
    <View style={{ gap: 8 }}>
      <LiveTalkerBanner talking={talking} large />
      <TouchableOpacity
        style={[styles.bigCard, { backgroundColor: talking ? C.accent : C.talk, borderColor: talking ? '#FFF3C4' : '#7EE2AC' }]}
        onPressIn={start}
        onPressOut={stop}
        activeOpacity={0.9}
        accessibilityRole="button"
        accessibilityLabel={talking ? s.speaking : s.holdToTalk}
      >
        <Ionicons name="mic" size={56} color="#000" />
        <Text style={styles.darkTitle} allowFontScaling>
          {talking ? s.speaking : s.holdToTalk}
        </Text>
        <Text style={styles.darkSub} allowFontScaling>
          {s.walkieTalkieNoSimSub}
        </Text>
      </TouchableOpacity>
    </View>
  );
});

// ------------------------------------------------------------------ arrow (owns sensors)
const ArrowCard = memo(function ArrowCard() {
  const { s, language } = useStrings();
  const quietMode = useAppStore((st) => st.quietMode);
  const voiceGuidanceEnabled = useElderlySettingsStore((st) => st.voiceGuidanceEnabled);
  const anchor = useMeshStore(useShallow((st) => st.anchors.find((a) => a.id === st.activeWayfinderPinId) ?? st.anchors[0]));
  const headingDeg = useCompassHeading();
  const liveLoc = useLiveLocation();
  const targetCoord = anchor?.coord ?? liveLoc.nearestGate.coord;
  const targetName = anchor ? anchor.label : liveLoc.nearestGate.nameEn;
  const targetBearing = bearingDegrees(liveLoc.coord, targetCoord);
  const distMeters = Math.round(haversineMeters(liveLoc.coord, targetCoord));
  const rel = Math.round((targetBearing - headingDeg + 360) % 360);
  useEffect(() => {
    if (!voiceGuidanceEnabled || quietMode) return;
    voiceGuidanceEngine.maybeSpeakTargetAligned(rel, targetName, { enabled: voiceGuidanceEnabled, quietMode, language });
  }, [voiceGuidanceEnabled, quietMode, rel, targetName, language]);
  return (
    <View style={[styles.bigCard, { backgroundColor: C.card, borderColor: C.accent }]} accessible accessibilityLabel={`${s.followArrow}. ${targetName}, ${distMeters} ${s.metersUnitShort}`}>
      <View style={{ transform: [{ rotate: `${rel}deg` }] }}>
        <Ionicons name="arrow-up-circle" size={68} color={C.accent} />
      </View>
      <Text style={styles.lightTitle} allowFontScaling>
        {s.followArrow}
      </Text>
      <Text style={styles.lightSub} allowFontScaling>
        {anchor ? `${anchor.label} · ${anchor.floor}` : liveLoc.nearestGate.nameEn} · ~{distMeters}
        {s.metersUnitShort}
      </Text>
    </View>
  );
});

// ------------------------------------------------------------------ SOS
const SosCard = memo(function SosCard() {
  const { s } = useStrings();
  const onPress = async () => {
    useMeshStore.getState().setSosActive(true);
    await p2pMeshController.setSos(true);
    speakIfAllowed(s.elderlyCueSosSent);
    useAppStore.getState().setElderlyMode(false);
    router.push('/(modals)/sos-lost-card');
  };
  return (
    <TouchableOpacity style={[styles.bigCard, { backgroundColor: C.sos, borderColor: '#FFB4B4' }]} onPress={() => void onPress()} accessibilityRole="button" accessibilityLabel={s.sosLost}>
      <Ionicons name="warning" size={54} color="#FFF" />
      <Text style={styles.lightTitle} allowFontScaling>
        {s.sosLost}
      </Text>
      <Text style={styles.lightSub} allowFontScaling>
        {s.sosSub}
      </Text>
    </TouchableOpacity>
  );
});

// ------------------------------------------------------------------ call family (leader first, else a trusted member)
const CallFamilyCard = memo(function CallFamilyCard() {
  const { s } = useStrings();
  const admins = useMeshStore((st) => st.group?.admins);
  const trusted = useAppStore((st) => st.trustedMemberIds);
  const selfId = useAppStore((st) => st.profile.memberId);
  const target = useMeshLinkStore(
    useCallback(
      (st) => {
        const pick = (ids: number[] | undefined) => {
          for (const id of ids ?? []) {
            if (id === selfId) continue;
            const m = st.members[id];
            const ph = memberPhone(m);
            if (m) return `${id}|${m.name}|${ph ?? ''}`;
          }
          return null;
        };
        return pick(admins) ?? pick(trusted);
      },
      [admins, trusted, selfId],
    ),
  );
  if (!target) return null;
  const [idStr, name, phone] = target.split('|');
  const isLeader = (admins ?? []).includes(Number(idStr));
  return (
    <View style={styles.callWrap}>
      <CallButton memberId={Number(idStr)} phone={phone || null} name={name ?? ''} size="lg" label={isLeader ? s.callLeader : `${s.callLabel} · ${name}`} />
    </View>
  );
});

// ------------------------------------------------------------------ lap counter
const LapCard = memo(function LapCard() {
  const { s, rtl } = useStrings();
  const r = useRitualStore(
    useShallow((st) => ({
      phase: st.phase,
      tawafLap: st.tawafLap,
      saiLap: st.saiLap,
      incrementTawafLap: st.incrementTawafLap,
      incrementSaiLap: st.incrementSaiLap,
      decrementTawafLap: st.decrementTawafLap,
      decrementSaiLap: st.decrementSaiLap,
      resetTawafCount: st.resetTawafCount,
      resetSaiCount: st.resetSaiCount,
    })),
  );
  const [undoNote, setUndoNote] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const sai = r.phase === 'sai';
  const lap = sai ? r.saiLap : r.tawafLap;
  const label = sai ? s.saiRound : s.tawafRound;
  const cue = (n: number) => speakIfAllowed(s.elderlyRoundSpokenCue.replace('{label}', label).replace('{count}', String(n)).replace('{total}', '7'));
  const decrement = () => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    const n = Math.max(0, lap - 1);
    if (sai) r.decrementSaiLap();
    else r.decrementTawafLap();
    setUndoNote(s.undoneNowCount.replace('{count}', String(n)));
    cue(n);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setUndoNote(null), 2500);
  };
  const onUndo = () => {
    const confirmCopy = buildReduceConfirmCopy(lap, s);
    if (!confirmCopy) return;
    Alert.alert(confirmCopy.title, confirmCopy.body, [
      { text: confirmCopy.cancelLabel, style: 'cancel' },
      { text: confirmCopy.reduceLabel, style: 'destructive', onPress: decrement },
    ]);
  };
  const onTap = () => {
    // ISL fix r1 (D6): the store ignores a second tap within the duplicate-tap window; then nothing is spoken.
    const counted = sai ? r.incrementSaiLap() : r.incrementTawafLap();
    if (!counted) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    cue(Math.min(7, lap + 1));
  };
  const onLong = () =>
    Alert.alert(s.resetCountConfirmTitle, s.resetCountConfirmBody.replace('{label}', label), [
      { text: s.no, style: 'cancel' },
      { text: s.yesResetToZero, style: 'destructive', onPress: () => (sai ? r.resetSaiCount() : r.resetTawafCount()) },
    ]);
  return (
    <View style={[styles.bigCard, styles.lapRow, { backgroundColor: C.card, borderColor: C.lap }, rtl && styles.rowReverse]}>
      {/* Undo last round: −1 with a confirmation (buildReduceConfirmCopy) */}
      <TouchableOpacity style={styles.undoBtn} onPress={onUndo} accessibilityRole="button" accessibilityLabel={s.undoLastRoundA11y || s.undoRound}>
        <Text style={styles.undoTxt}>{s.minusOneLabel}</Text>
        <Text style={styles.undoSub} allowFontScaling>
          {s.undoRound.replace('−1', '').trim()}
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.lapMain}
        onPress={onTap}
        onLongPress={onLong}
        delayLongPress={900}
        accessibilityRole="button"
        accessibilityLabel={s.roundCounterA11y.replace('{label}', label).replace('{count}', String(lap)).replace('{total}', '7')}
      >
        <Text style={styles.lapNum}>{lap} / 7</Text>
        <Text style={styles.lightTitle} allowFontScaling>
          {label}
        </Text>
        <Text style={styles.lightSub} allowFontScaling>
          {undoNote ?? `${s.tapAfterRound} · ${s.holdToResetSub}`}
        </Text>
      </TouchableOpacity>
    </View>
  );
});

// ------------------------------------------------------------------ body + gate
const ElderlyBody = memo(function ElderlyBody() {
  return (
    <SafeAreaView style={styles.root}>
      <Header />
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <ElderlyVoiceCard />
        <ReplayLastButton />
        <TalkCard />
        <CallFamilyCard />
        <ArrowCard />
        <UmrahTimerCard large />
        <LapCard />
        <SosCard />
      </ScrollView>
    </SafeAreaView>
  );
});

/** Root-mounted gate: subscribes to a single boolean so nothing below renders or runs sensors while OFF. */
export const ElderlyModeOverlay: React.FC = () => {
  const elderlyMode = useAppStore((st) => st.elderlyMode);
  useEffect(() => {
    if (!elderlyMode) elderlyAnnouncer.stop();
  }, [elderlyMode]);
  if (!elderlyMode) return null;
  return <ElderlyBody />;
};

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, backgroundColor: C.bg, zIndex: 999, paddingHorizontal: 16, paddingTop: 8 },
  scroll: { gap: 16, paddingBottom: 32 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 8, flexWrap: 'wrap' },
  rowReverse: { flexDirection: 'row-reverse' },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  brand: { color: C.accent, fontSize: 20, fontWeight: '700' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.card, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: C.line, minHeight: 56, justifyContent: 'center' },
  chipOn: { backgroundColor: C.accent, borderColor: C.accent },
  chipTxt: { color: C.ink, fontSize: 16, fontWeight: '600' },
  voiceCount: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.accent, borderRadius: 12, paddingHorizontal: 16, minHeight: 56 },
  voiceCountTxt: { color: '#000', fontSize: 24, fontWeight: '700' },
  replay: { flexDirection: 'row', alignItems: 'center', gap: 16, backgroundColor: '#FFFFFF', borderRadius: 16, minHeight: 72, paddingHorizontal: 24 },
  replayTxt: { color: '#000', fontSize: 22, fontWeight: '700' },
  replaySub: { color: '#2B2B2B', fontSize: 16 },
  bigCard: { minHeight: 120, borderRadius: 16, alignItems: 'center', justifyContent: 'center', padding: 16, borderWidth: 2 },
  callWrap: { alignItems: 'stretch' },
  darkTitle: { color: '#000', fontSize: 24, fontWeight: '700', marginTop: 8, textAlign: 'center' },
  darkSub: { color: '#08210F', fontSize: 16, fontWeight: '500', marginTop: 4, textAlign: 'center' },
  lightTitle: { color: C.ink, fontSize: 22, fontWeight: '700', marginTop: 8, textAlign: 'center' },
  lightSub: { color: C.sub, fontSize: 16, marginTop: 4, textAlign: 'center' },
  lapRow: { flexDirection: 'row', gap: 8, padding: 8 },
  lapMain: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 96 },
  lapNum: { color: C.lap, fontSize: 48, fontWeight: '700' },
  undoBtn: { width: 104, alignSelf: 'stretch', borderRadius: 16, backgroundColor: '#E8833A', alignItems: 'center', justifyContent: 'center', minHeight: 96 },
  undoTxt: { color: '#000', fontSize: 40, fontWeight: '700' },
  undoSub: { color: '#000', fontSize: 16, fontWeight: '600', textAlign: 'center' },
});
