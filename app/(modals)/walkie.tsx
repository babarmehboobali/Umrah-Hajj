/**
 * v11.3.0 walkie-talkie screen. One big talk button (hold, or slide up to lock), live level ring, channel picker
 * (whole group or one person), who's-talking banner, link quality and the recent clips for that channel.
 * No ads on this screen.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, FlatList, PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@/components/ui/Icon';
import * as Haptics from '@/utils/haptics';
import { useShallow } from 'zustand/react/shallow';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useChatStore } from '@/store/useChatStore';
import { useLivePttStore } from '@/engines/LivePttEngine';
import { pttController, type PttStateSnapshot } from '@/engines/PttController';
import { audioVoiceEngine, pcm16PeakLevel, MAX_PTT_SECONDS, VOICE_ISSUE_TEXT } from '@/engines/AudioVoiceEngine';
import { Avatar } from '@/components/chat/Avatar';
import { usePlayback } from '@/components/chat/VoiceBubble';
import { formatDuration } from '@/mesh/ChatModel';
import { isRtlLanguage, t } from '@/i18n/translations';
import { linkSummary, pttGestureStep, smoothLevel, voiceClipsFor, type PttGesture } from '@/features/walkie/walkieModel';
import { useNameResolver } from '@/features/profile/useNameResolver';
import type { MeshMessage } from '@/types';
import { enterSacredScreen } from '@/ads/adsGate';
import { appLocale } from '@/i18n/appLocale';

const C = PlatinumTheme.colors;
const BTN = 168;

export default function WalkieScreen() {
  const params = useLocalSearchParams<{ to?: string }>();
  const initialTarget = params.to && Number.isFinite(Number(params.to)) ? Number(params.to) : undefined;
  const { language, voiceEarpiece, setVoiceEarpiece, quietMode, selfId } = useAppStore(
    useShallow((s) => ({
      language: s.language,
      voiceEarpiece: s.voiceEarpiece,
      setVoiceEarpiece: s.setVoiceEarpiece,
      quietMode: s.quietMode,
      selfId: s.profile.memberId,
    })),
  );
  const s = t(language);
  const rtl = isRtlLanguage(language);
  const align = { textAlign: rtl ? ('right' as const) : ('left' as const) };
  const row = rtl ? styles.rowRtl : styles.row;

  const membersRec = useMeshLinkStore((st) => st.members);
  const members = useMemo(() => Object.values(membersRec), [membersRec]);
  const messages = useMeshStore((st) => st.messages);
  const talker = useLivePttStore((st) => st.talker);
  const outgoingLive = useLivePttStore((st) => st.outgoingLive);
  const [target, setTarget] = useState<number | undefined>(initialTarget);
  const [ptt, setPtt] = useState<PttStateSnapshot>(() => pttController.getState());
  const [gesture, setGesture] = useState<PttGesture>('idle');
  const gestureRef = useRef<PttGesture>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  // Link quality refresh every 5 s (cheap; members map is already live).
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => pttController.subscribe(setPtt), []);
  useEffect(() => enterSacredScreen(), []); // no ads on the walkie screen
  // The controller can stop on its own (25 s cap, errors): keep the gesture in sync.
  useEffect(() => {
    if (!ptt.isTalking && gestureRef.current !== 'idle') {
      gestureRef.current = 'idle';
      setGesture('idle');
    }
  }, [ptt.isTalking]);

  // Elapsed timer while talking.
  useEffect(() => {
    if (!ptt.isTalking) {
      setElapsed(0);
      return;
    }
    const started = Date.now();
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 250);
    return () => clearInterval(id);
  }, [ptt.isTalking]);

  // Live level ring from the recorder's PCM stream.
  const level = useRef(new Animated.Value(0)).current;
  const levelRef = useRef(0);
  useEffect(() => {
    if (!ptt.isTalking) {
      levelRef.current = 0;
      Animated.timing(level, { toValue: 0, duration: 180, useNativeDriver: true }).start();
      return;
    }
    const off = audioVoiceEngine.onPcm((pcm) => {
      levelRef.current = smoothLevel(levelRef.current, pcm16PeakLevel(pcm));
      level.setValue(levelRef.current);
    });
    return off;
  }, [ptt.isTalking, level]);

  useEffect(() => {
    audioVoiceEngine.setEarpiece(Boolean(voiceEarpiece));
  }, [voiceEarpiece]);

  // Stop cleanly if the screen closes mid-talk.
  useEffect(
    () => () => {
      if (pttController.isPtting()) void pttController.stopPtt();
    },
    [],
  );

  const apply = (ev: Parameters<typeof pttGestureStep>[1]) => {
    const { next, action } = pttGestureStep(gestureRef.current, ev);
    gestureRef.current = next;
    setGesture(next);
    if (action === 'start') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      void pttController.startPtt({ source: 'button', targetPeerId: target === undefined ? undefined : String(target) });
    } else if (action === 'lock') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    } else if (action === 'stop') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      void pttController.stopPtt();
    } else if (action === 'cancel') {
      void Haptics.selectionAsync().catch(() => {});
      void pttController.cancelPtt();
    }
  };
  const applyRef = useRef(apply);
  applyRef.current = apply;

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => applyRef.current({ type: 'down' }),
        onPanResponderMove: (_e, g) => applyRef.current({ type: 'move', dy: g.dy }),
        onPanResponderRelease: () => applyRef.current({ type: 'up' }),
        onPanResponderTerminate: () => applyRef.current({ type: 'up' }),
      }),
    [],
  );

  const link = linkSummary(members, selfId, now, target);
  const clips = useMemo(() => voiceClipsFor(messages, selfId, target), [messages, selfId, target]);
  const nameOf = useNameResolver();
  const people = useMemo(
    () => members.filter((m) => m.memberId !== selfId).sort((a, b) => b.lastHeardMs - a.lastHeardMs).slice(0, 30),
    [members, selfId],
  );
  const targetName = target === undefined ? s.walkieTargetGroup : nameOf(target, membersRec[target]?.name ?? '—');

  const talking = ptt.isTalking;
  const locked = gesture === 'locked';
  const left = Math.max(0, MAX_PTT_SECONDS - elapsed);
  const ringScale = level.interpolate({ inputRange: [0, 1], outputRange: [1, 1.32] });
  const ringOpacity = level.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0.75] });

  const linkText =
    link.kind === 'direct'
      ? s.walkieLinkDirect.replace('{n}', String(link.count))
      : link.kind === 'mesh'
        ? s.walkieLinkMesh.replace('{hops}', String(link.hops))
        : link.kind === 'bridge'
          ? s.walkieLinkBridge
          : s.walkieLinkNone;
  const linkIcon: keyof typeof Ionicons.glyphMap =
    link.kind === 'direct' ? 'bluetooth' : link.kind === 'mesh' ? 'git-network-outline' : link.kind === 'bridge' ? 'cloud-outline' : 'cloud-offline-outline';
  const linkColor = link.kind === 'none' ? C.amber : link.kind === 'bridge' ? C.cyan : C.emerald;

  let banner: { name: string; id?: number; text: string; live: boolean } | null = null;
  if (talker) banner = { name: talker.name, id: talker.memberId, text: s.liveTalkingNow.replace('{name}', nameOf(talker.memberId, talker.name)), live: true };
  else if (talking) banner = { name: s.walkieYou, id: selfId, text: outgoingLive ? s.liveYouAreLive : s.liveRecordedMode, live: outgoingLive };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={[styles.header, row]}>
        <Pressable onPress={() => router.back()} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel={s.commonBack}>
          <Ionicons name="close" size={26} color={C.textPrimary} />
        </Pressable>
        <View style={styles.headTitles}>
          <Text style={[styles.title, align]} maxFontSizeMultiplier={1.5}>{s.walkieScreenTitle}</Text>
          <View style={[styles.linkRow, row]} accessible accessibilityLabel={linkText}>
            <Ionicons name={linkIcon} size={14} color={linkColor} />
            <Text style={[styles.linkTxt, { color: linkColor }]} numberOfLines={1} maxFontSizeMultiplier={1.5}>{linkText}</Text>
          </View>
        </View>
        <Pressable
          onPress={() => {
            setVoiceEarpiece(!voiceEarpiece);
            void Haptics.selectionAsync().catch(() => {});
          }}
          style={[styles.iconBtn, voiceEarpiece && styles.iconBtnOn]}
          accessibilityRole="switch"
          accessibilityState={{ checked: Boolean(voiceEarpiece) }}
          accessibilityLabel={voiceEarpiece ? s.walkieEarpieceOn : s.walkieLoudspeakerOn}
        >
          <Ionicons name={voiceEarpiece ? 'ear-outline' : 'volume-high-outline'} size={22} color={voiceEarpiece ? C.inkOnGold : C.textPrimary} />
        </Pressable>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chips, row]} style={styles.chipsWrap}>
        <TargetChip label={s.walkieTargetGroup} selected={target === undefined} onPress={() => setTarget(undefined)} icon="people" disabled={talking} />
        {people.map((p) => (
          <TargetChip
            key={p.memberId}
            label={nameOf(p.memberId, p.name)}
            memberId={p.memberId}
            selected={target === p.memberId}
            onPress={() => setTarget(p.memberId)}
            disabled={talking}
          />
        ))}
      </ScrollView>

      <View style={styles.stage}>
        <View style={[styles.banner, banner?.live && styles.bannerLive, row]} accessibilityLiveRegion="polite">
          {banner ? (
            <>
              <Avatar memberId={banner.id} name={banner.name} size={36} />
              <Text style={[styles.bannerTxt, banner.live && styles.bannerTxtLive, align]} numberOfLines={2} maxFontSizeMultiplier={1.5}>{banner.text}</Text>
            </>
          ) : (
            <Text style={[styles.bannerIdle, align]} maxFontSizeMultiplier={1.5}>
              {quietMode ? s.walkieQuietModeNotice : s.walkieChannelFree}
            </Text>
          )}
        </View>

        <View style={styles.btnArea}>
          <Animated.View pointerEvents="none" style={[styles.ring, { opacity: talking ? ringOpacity : 0.18, transform: [{ scale: talking ? ringScale : 1 }] }]} />
          {talking && !locked ? (
            <View pointerEvents="none" style={styles.lockHint}>
              <Ionicons name="lock-closed-outline" size={18} color={C.textSecondary} />
              <Ionicons name="chevron-up" size={18} color={C.textMuted} />
            </View>
          ) : null}
          <View
            {...pan.panHandlers}
            style={[styles.ptt, talking && styles.pttOn, locked && styles.pttLocked]}
            accessible
            accessibilityRole="button"
            accessibilityLabel={talking ? (locked ? s.walkieLocked : s.walkieReleaseToSend) : `${s.holdToTalk}, ${targetName}`}
            accessibilityHint={s.walkieHoldHint}
            accessibilityState={{ busy: talking }}
            accessibilityActions={[{ name: 'activate' }]}
            onAccessibilityAction={() => {
              // Screen readers: double-tap toggles a locked talk.
              if (gestureRef.current === 'idle') {
                applyRef.current({ type: 'down' });
                applyRef.current({ type: 'move', dy: -999 });
              } else applyRef.current({ type: 'down' });
            }}
          >
            <Ionicons name={locked ? 'send' : 'mic'} size={56} color={talking ? C.inkOnGold : C.textPrimary} />
          </View>
        </View>

        <Text style={styles.status} maxFontSizeMultiplier={1.5}>
          {talking ? (locked ? s.walkieLocked : s.walkieReleaseToSend) : s.walkieHoldOrSlide}
        </Text>
        <View style={[styles.subRow, row]}>
          {talking ? (
            <>
              <Text style={styles.timer}>{formatDuration(elapsed)}</Text>
              <Text style={styles.timerLeft}>{s.walkieSecondsLeft.replace('{n}', String(left))}</Text>
              {locked ? (
                <Pressable onPress={() => applyRef.current({ type: 'cancel' })} style={styles.cancelBtn} accessibilityRole="button">
                  <Text style={styles.cancelTxt}>{s.walkieCancel}</Text>
                </Pressable>
              ) : null}
            </>
          ) : (
            <Text style={styles.toTxt} numberOfLines={1}>{s.walkieTalkTo} · {targetName}</Text>
          )}
        </View>
      </View>

      <View style={styles.listHead}>
        <Text style={[styles.section, align]}>{s.walkieRecent}</Text>
      </View>
      <FlatList
        data={clips}
        keyExtractor={(m) => m.id}
        renderItem={({ item }) => <ClipRow msg={item} mine={item.senderId === selfId} name={item.senderId === selfId ? s.walkieYou : nameOf(item.senderId, item.senderName)} rtl={rtl} />}
        ListEmptyComponent={<Text style={[styles.empty, align]}>{s.walkieNoClips}</Text>}
        contentContainerStyle={styles.list}
        initialNumToRender={8}
        windowSize={5}
      />
    </SafeAreaView>
  );
}

function TargetChip({ label, selected, onPress, memberId, icon, disabled }: { label: string; selected: boolean; onPress: () => void; memberId?: number; icon?: keyof typeof Ionicons.glyphMap; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[styles.chip, selected && styles.chipOn, disabled && !selected && styles.chipDisabled]}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled }}
      accessibilityLabel={label}
    >
      {icon ? <Ionicons name={icon} size={18} color={selected ? C.inkOnGold : C.textSecondary} /> : <Avatar memberId={memberId} name={label} size={28} />}
      <Text style={[styles.chipTxt, selected && styles.chipTxtOn]} numberOfLines={1} maxFontSizeMultiplier={1.4}>{label}</Text>
    </Pressable>
  );
}

function ClipRow({ msg, mine, name, rtl }: { msg: MeshMessage; mine: boolean; name: string; rtl: boolean }) {
  const pb = usePlayback();
  const played = useChatStore((st) => !!st.played[msg.id]);
  const markPlayed = useChatStore((st) => st.markPlayed);
  const language = useAppStore((st) => st.language);
  const s = t(language);
  const active = pb.id === msg.id;
  const playing = active && pb.playing;
  const dur = active && pb.durationSec > 0 ? pb.durationSec : msg.voiceDurationSec ?? 0;
  const progress = active && dur > 0 ? Math.min(1, pb.positionSec / dur) : 0;
  const unplayed = !mine && !played;
  const time = new Date(msg.timestampMs).toLocaleTimeString(appLocale(), { hour: '2-digit', minute: '2-digit' });
  const toggle = async () => {
    void Haptics.selectionAsync().catch(() => {});
    const ok = await audioVoiceEngine.toggleMessage(msg.id, { voiceUri: msg.voiceUri, opusUri: msg.opusUri, opusBase64: msg.opusBase64, durationSec: msg.voiceDurationSec });
    if (ok) markPlayed(msg.id);
    else Alert.alert(s.voiceTitle, audioVoiceEngine.lastIssue ? VOICE_ISSUE_TEXT[audioVoiceEngine.lastIssue] : s.voicePlaybackFailed);
  };
  return (
    <View style={[styles.clip, rtl ? styles.rowRtl : styles.row]}>
      <Avatar memberId={msg.senderId} name={name} size={40} />
      <View style={styles.clipMid}>
        <View style={[styles.clipTop, rtl ? styles.rowRtl : styles.row]}>
          <Text style={[styles.clipName, unplayed && styles.clipNameNew]} numberOfLines={1} maxFontSizeMultiplier={1.4}>{name}</Text>
          <Text style={styles.clipTime}>{time}</Text>
        </View>
        <View style={styles.track}>
          <View style={[styles.trackFill, { width: `${Math.round(progress * 100)}%` }]} />
        </View>
      </View>
      <Text style={styles.clipDur}>{formatDuration(dur)}</Text>
      <Pressable
        onPress={() => void toggle()}
        style={[styles.play, playing && styles.playOn]}
        accessibilityRole="button"
        accessibilityLabel={`${playing ? s.voicePause : s.voicePlay} · ${name} · ${formatDuration(dur)}`}
      >
        <Ionicons name={playing ? 'pause' : 'play'} size={20} color={playing ? C.inkOnGold : C.textPrimary} />
        {unplayed ? <View style={styles.dot} /> : null}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  row: { flexDirection: 'row' },
  rowRtl: { flexDirection: 'row-reverse' },
  header: { alignItems: 'center', paddingHorizontal: 8, paddingTop: 4, gap: 4 },
  headTitles: { flex: 1, gap: 2, paddingHorizontal: 4 },
  title: { ...PlatinumTheme.typography.title, color: C.textPrimary },
  linkRow: { alignItems: 'center', gap: 6 },
  linkTxt: { fontSize: 13, fontWeight: '500', flexShrink: 1 },
  iconBtn: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  iconBtnOn: { backgroundColor: C.gold },
  chipsWrap: { flexGrow: 0, marginTop: 8 },
  chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 4 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingStart: 8,
    paddingEnd: 14,
    borderRadius: 24,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
    maxWidth: 200,
  },
  chipOn: { backgroundColor: C.gold, borderColor: C.gold },
  chipDisabled: { opacity: 0.45 },
  chipTxt: { color: C.textSecondary, fontSize: 15, fontWeight: '500', flexShrink: 1 },
  chipTxtOn: { color: C.inkOnGold, fontWeight: '600' },
  stage: { alignItems: 'center', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8 },
  banner: {
    alignSelf: 'stretch',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    paddingHorizontal: 12,
    borderRadius: PlatinumTheme.radius.md,
    backgroundColor: C.surface,
  },
  bannerLive: { backgroundColor: C.emerald },
  bannerTxt: { flex: 1, color: C.textPrimary, fontSize: 16, fontWeight: '600' },
  bannerTxtLive: { color: C.inkOnGold },
  bannerIdle: { flex: 1, color: C.textMuted, fontSize: 15 },
  btnArea: { width: BTN + 80, height: BTN + 80, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  ring: { position: 'absolute', width: BTN + 40, height: BTN + 40, borderRadius: (BTN + 40) / 2, borderWidth: 10, borderColor: C.gold },
  lockHint: { position: 'absolute', top: 0, alignItems: 'center' },
  ptt: {
    width: BTN,
    height: BTN,
    borderRadius: BTN / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.surfaceElevated,
    borderWidth: 2,
    borderColor: C.gold,
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
  },
  pttOn: { backgroundColor: C.gold },
  pttLocked: { backgroundColor: C.emerald, borderColor: C.emerald },
  status: { color: C.textPrimary, fontSize: 17, fontWeight: '600', marginTop: 4, textAlign: 'center' },
  subRow: { alignItems: 'center', gap: 12, minHeight: 48 },
  timer: { color: C.textPrimary, fontSize: 15, fontVariant: ['tabular-nums'], fontWeight: '600' },
  timerLeft: { color: C.textMuted, fontSize: 14 },
  cancelBtn: { minHeight: 48, paddingHorizontal: 16, justifyContent: 'center' },
  cancelTxt: { color: C.danger, fontSize: 15, fontWeight: '600' },
  toTxt: { color: C.textMuted, fontSize: 14 },
  listHead: { paddingHorizontal: 20, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border },
  section: { ...PlatinumTheme.typography.caption, color: C.textMuted, paddingVertical: 8 },
  list: { paddingHorizontal: 16, paddingBottom: 24 },
  empty: { color: C.textMuted, fontSize: 15, paddingHorizontal: 4, paddingVertical: 12 },
  clip: { alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 6 },
  clipMid: { flex: 1, gap: 8 },
  clipTop: { alignItems: 'baseline', gap: 8 },
  clipName: { color: C.textSecondary, fontSize: 15, fontWeight: '500', flexShrink: 1 },
  clipNameNew: { color: C.textPrimary, fontWeight: '700' },
  clipTime: { color: C.textMuted, fontSize: 12 },
  track: { height: 3, borderRadius: 2, backgroundColor: C.border, overflow: 'hidden' },
  trackFill: { height: 3, backgroundColor: C.gold },
  clipDur: { color: C.textMuted, fontSize: 13, fontVariant: ['tabular-nums'], minWidth: 36, textAlign: 'right' },
  play: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: C.surfaceElevated },
  playOn: { backgroundColor: C.gold },
  dot: { position: 'absolute', top: 6, right: 6, width: 10, height: 10, borderRadius: 5, backgroundColor: C.emerald },
});
