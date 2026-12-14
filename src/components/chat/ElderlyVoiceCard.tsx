import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Animated, Alert } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import * as Haptics from '@/utils/haptics';
import { useMeshStore } from '@/store/useMeshStore';
import { useChatStore } from '@/store/useChatStore';
import { useAppStore } from '@/store/useAppStore';
import { audioVoiceEngine, VOICE_ISSUE_TEXT } from '@/engines/AudioVoiceEngine';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { Avatar } from './Avatar';
import { ProfileAvatar } from '@/features/profile/ProfileAvatar';
import { usePlayback } from './VoiceBubble';
import { formatDuration, threadMemberId } from '@/mesh/ChatModel';
import type { MeshMessage } from '@/types';
import { isRtlLanguage, t as tr } from '@/i18n/translations';
import { shouldRemind } from '@/engines/ElderlyAnnouncer';
import { PlatinumTheme } from '@/theme/platinumTheme';

/** Unplayed incoming voice messages, oldest first (elderly listening queue). */
export function useUnplayedVoice(): MeshMessage[] {
  const messages = useMeshStore((s) => s.messages);
  const played = useChatStore((s) => s.played);
  const selfId = useAppStore((s) => s.profile.memberId);
  return useMemo(() => messages.filter((m) => m.type === 'voice' && m.senderId !== selfId && !played[m.id]).reverse(), [messages, played, selfId]);
}

/**
- v10.2 elderly listening (user: "how will elderly listen to the voice" / "auto voice can't be heard in traffic").
- Never auto-plays. A new voice message shows ONE giant Listen button, with a strong vibration and a flashing
- card (plus a gentle chime) repeating until it is played. Then: Play again, Next message, Slow 0.75×,
- Hold to ear (earpiece), the text caption in big letters, and a big Reply-by-voice button.
 */
export const ElderlyVoiceCard: React.FC = () => {
  const queue = useUnplayedVoice();
  const messages = useMeshStore((s) => s.messages);
  const markPlayed = useChatStore((s) => s.markPlayed);
  const { voiceSlow, setVoiceSlow, voiceEarpiece, setVoiceEarpiece, quietMode, language } = useAppStore();
  const s = tr(language);
  const rtl = isRtlLanguage(language);
  const pb = usePlayback();
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [talking, setTalking] = useState(false);
  const flash = useRef(new Animated.Value(0)).current;
  const current = currentId ? messages.find((m) => m.id === currentId) ?? null : null;
  const next = queue.find((m) => m.id !== currentId) ?? null;
  const showing = current ?? next;

  // v11.2.0 reminder: chime + vibration every 30 s, only for the first 3 minutes after the newest unplayed
  // message was first seen (was every 6 s forever — tiring and battery-hungry). Quiet mode = no chime.
  const firstSeenRef = useRef<{ id: string; ms: number } | null>(null);
  useEffect(() => {
    if (!next || current) return;
    const newest = queue[queue.length - 1] ?? next;
    if (!firstSeenRef.current || firstSeenRef.current.id !== newest.id) firstSeenRef.current = { id: newest.id, ms: Date.now() };
    const since = firstSeenRef.current.ms;
    let last = 0;
    const tick = () => {
      const now = Date.now();
      if (!shouldRemind(since, last, now)) return;
      last = now;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      setTimeout(() => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {}), 350);
      Animated.sequence([
        Animated.timing(flash, { toValue: 1, duration: 250, useNativeDriver: false }),
        Animated.timing(flash, { toValue: 0, duration: 450, useNativeDriver: false }),
        Animated.timing(flash, { toValue: 1, duration: 250, useNativeDriver: false }),
        Animated.timing(flash, { toValue: 0, duration: 450, useNativeDriver: false }),
      ]).start();
      if (!quietMode) void audioVoiceEngine.playTestChime();
    };
    tick();
    const timer = setInterval(tick, 5000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next?.id, current?.id, queue.length, quietMode]);

  useEffect(() => {
    audioVoiceEngine.setPlaybackRate(voiceSlow ? 0.75 : 1);
  }, [voiceSlow]);
  useEffect(() => {
    audioVoiceEngine.setEarpiece(voiceEarpiece);
  }, [voiceEarpiece]);

  if (!showing) return null;

  const play = async (m: MeshMessage, restart: boolean) => {
    setCurrentId(m.id);
    const src = { voiceUri: m.voiceUri, opusUri: m.opusUri, opusBase64: m.opusBase64, durationSec: m.voiceDurationSec };
    const ok = restart ? await audioVoiceEngine.replayMessage(m.id, src) : await audioVoiceEngine.toggleMessage(m.id, src);
    if (!ok) Alert.alert(s.voiceAlertTitle, audioVoiceEngine.lastIssue ? VOICE_ISSUE_TEXT[audioVoiceEngine.lastIssue] : s.voiceCouldNotPlay);
    else markPlayed(m.id);
  };

  const startTalk = async () => {
    const issue = await audioVoiceEngine.startRecording();
    if (issue) {
      Alert.alert(s.voiceAlertTitle, VOICE_ISSUE_TEXT[issue]);
      return;
    }
    setTalking(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
  };
  const stopTalk = async () => {
    if (!audioVoiceEngine.isRecording()) return;
    setTalking(false);
    const clip = await audioVoiceEngine.stopAndEncodeOpus();
    if (!clip.ok) {
      Alert.alert(s.voiceAlertTitle, VOICE_ISSUE_TEXT[clip.issue]);
      return;
    }
    const to = threadMemberId(showing.thread ?? 'group') ?? undefined;
    const sent = await p2pMeshController.sendOpusVoiceNote(clip.durationSec, undefined, clip.opusBase64, { to });
    if (sent) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const isPlayingThis = pb.id === showing.id && pb.playing;
  const bg = flash.interpolate({ inputRange: [0, 1], outputRange: ['#0B2A4A', '#FACC15'] });
  const textAlignStyle = { textAlign: (rtl ? 'right' : 'left') as 'right' | 'left' };

  if (!current) {
    return (
      <Animated.View style={[styles.card, { backgroundColor: bg }]}>
        <View style={[styles.who, rtl && styles.rowReverse]}>
          <ProfileAvatar memberId={showing.senderId} name={showing.senderName} size={64} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.name, textAlignStyle]} numberOfLines={1} allowFontScaling>
              {showing.senderName}
            </Text>
            <Text style={[styles.sub, textAlignStyle]} allowFontScaling>
              {s.voiceMessageLabel} • {formatDuration(showing.voiceDurationSec ?? 0)}
              {queue.length > 1 ? ` • ${queue.length} ${s.voiceWaiting}` : ''}
            </Text>
          </View>
        </View>
        {showing.text ? (
          <Text style={[styles.captionBig, textAlignStyle]} numberOfLines={3} allowFontScaling>
            “{showing.text}”
          </Text>
        ) : null}
        <TouchableOpacity
          style={[styles.listen, rtl && styles.rowReverse]}
          onPress={() => void play(showing, false)}
          accessibilityRole="button"
          accessibilityLabel={s.listenToVoiceFromA11y.replace('{name}', showing.senderName)}
        >
          <Ionicons name="play" size={44} color="#000" />
          <Text style={styles.listenTxt} allowFontScaling>
            {s.listen}
          </Text>
        </TouchableOpacity>
      </Animated.View>
    );
  }

  return (
    <View style={[styles.card, { backgroundColor: '#0B2A4A' }]}>
      <View style={[styles.who, rtl && styles.rowReverse]}>
        <Avatar memberId={current.senderId} name={current.senderName} size={56} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.name, textAlignStyle]} numberOfLines={1} allowFontScaling>
            {current.senderName}
          </Text>
          <Text style={[styles.sub, textAlignStyle]} allowFontScaling>
            {isPlayingThis
              ? s.playingProgressLabel
                  .replace('{current}', formatDuration(pb.positionSec))
                  .replace('{total}', formatDuration(pb.durationSec || current.voiceDurationSec || 0))
              : `${s.voiceAlertTitle} • ${formatDuration(current.voiceDurationSec ?? 0)}`}
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => {
            audioVoiceEngine.stopPlayback();
            setCurrentId(null);
          }}
          style={styles.closeBtn}
          accessibilityRole="button"
          accessibilityLabel={s.close}
        >
          <Ionicons name="close" size={30} color="#FFF" />
        </TouchableOpacity>
      </View>
      {current.text ? (
        <Text style={[styles.captionBig, textAlignStyle]} numberOfLines={4} allowFontScaling>
          “{current.text}”
        </Text>
      ) : null}
      <View style={[styles.row, rtl && styles.rowReverse]}>
        <TouchableOpacity
          style={[styles.big, { backgroundColor: '#FACC15' }]}
          onPress={() => void play(current, true)}
          accessibilityRole="button"
          accessibilityLabel={s.playAgain}
        >
          <Ionicons name="refresh" size={30} color="#000" />
          <Text style={styles.bigTxtDark} allowFontScaling>
            {s.playAgain}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.big, { backgroundColor: next ? '#8FB8B0' : '#2E423A' }]}
          disabled={!next}
          onPress={() => next && void play(next, true)}
          accessibilityRole="button"
          accessibilityLabel={next ? s.nextMessage : s.noNextMessageA11y}
        >
          <Ionicons name="play-skip-forward" size={30} color="#000" />
          <Text style={styles.bigTxtDark} allowFontScaling>
            {next ? s.nextMessage : s.emptyDashLabel}
          </Text>
        </TouchableOpacity>
      </View>
      <View style={[styles.row, rtl && styles.rowReverse]}>
        <TouchableOpacity
          style={[styles.toggle, rtl && styles.rowReverse, voiceSlow && styles.toggleOn]}
          onPress={() => setVoiceSlow(!voiceSlow)}
          accessibilityRole="switch"
          accessibilityLabel={s.slowPlayback}
          accessibilityState={{ checked: voiceSlow }}
        >
          <Ionicons name="speedometer" size={22} color={voiceSlow ? '#000' : '#FFF'} />
          <Text style={[styles.toggleTxt, voiceSlow && { color: '#000' }]} allowFontScaling>
            {s.slowPlayback}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.toggle, rtl && styles.rowReverse, voiceEarpiece && styles.toggleOn]}
          onPress={() => setVoiceEarpiece(!voiceEarpiece)}
          accessibilityRole="switch"
          accessibilityLabel={voiceEarpiece ? s.phoneToEar : s.loudspeaker}
          accessibilityState={{ checked: voiceEarpiece }}
        >
          <Ionicons name="ear" size={22} color={voiceEarpiece ? '#000' : '#FFF'} />
          <Text style={[styles.toggleTxt, voiceEarpiece && { color: '#000' }]} allowFontScaling>
            {voiceEarpiece ? s.phoneToEar : s.loudspeaker}
          </Text>
        </TouchableOpacity>
      </View>
      <TouchableOpacity
        style={[styles.reply, rtl && styles.rowReverse, talking && { backgroundColor: '#FACC15' }]}
        onPressIn={() => void startTalk()}
        onPressOut={() => void stopTalk()}
        activeOpacity={0.9}
        accessibilityRole="button"
        accessibilityLabel={s.holdToReplyByVoiceA11y}
      >
        <Ionicons name="mic" size={34} color="#000" />
        <Text style={styles.bigTxtDark} allowFontScaling>
          {talking ? s.speaking : s.replyByVoice}
        </Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  card: { borderRadius: 22, padding: 14, gap: 10, borderWidth: 3, borderColor: '#FACC15', marginBottom: 12 },
  who: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowReverse: { flexDirection: 'row-reverse' },
  name: { color: '#FFF', fontSize: 24, fontWeight: '700', textAlign: 'left' },
  sub: { color: PlatinumTheme.colors.textPrimary, fontSize: 16, fontWeight: '700', textAlign: 'left' },
  captionBig: { color: '#FFF', fontSize: 20, fontWeight: '700', lineHeight: 28, textAlign: 'left' },
  listen: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: '#22C55E', borderRadius: 20, minHeight: 92 },
  listenTxt: { color: '#000', fontSize: 36, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 10 },
  big: { flex: 1, minHeight: 74, borderRadius: 18, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 8 },
  bigTxtDark: { color: '#000', fontSize: 18, fontWeight: '700', textAlign: 'center' },
  toggle: { flex: 1, minHeight: 56, borderRadius: 16, borderWidth: 2, borderColor: '#FFF', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 8 },
  toggleOn: { backgroundColor: '#FFF' },
  toggleTxt: { color: '#FFF', fontSize: 16, fontWeight: '700', textAlign: 'center' },
  reply: { minHeight: 76, borderRadius: 18, backgroundColor: PlatinumTheme.colors.emerald, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 12 },
  closeBtn: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
});

