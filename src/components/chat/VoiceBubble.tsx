import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert, ActivityIndicator } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import * as Haptics from '@/utils/haptics';
import { audioVoiceEngine, VOICE_ISSUE_TEXT, type PlaybackState } from '@/engines/AudioVoiceEngine';
import { useAppStore } from '@/store/useAppStore';
import { useChatStore } from '@/store/useChatStore';
import { formatDuration } from '@/mesh/ChatModel';
import { t, isRtlLanguage } from '@/i18n/translations';
import type { MeshMessage } from '@/types';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { PlatinumExtras as X } from '@/theme/platinumTokens';
import { usePlatinum } from '@/theme/usePlatinum';
import { communicationUi } from '@/i18n/communicationUi';

const SPEED_STEPS = [1, 1.5, 2] as const;
type PlaybackSpeed = (typeof SPEED_STEPS)[number];

/** Deterministic pseudo-waveform from the message id (no audio analysis needed). */
function bars(id: string, n = 28): number[] {
  let h = 2166136261;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    h = Math.imul(h ^ (id.charCodeAt(i % id.length) + i), 16777619) >>> 0;
    out.push(0.25 + ((h % 1000) / 1000) * 0.75);
  }
  return out;
}

export function usePlayback(): PlaybackState {
  const [st, setSt] = useState<PlaybackState>(audioVoiceEngine.getPlayback());
  useEffect(() => audioVoiceEngine.subscribePlayback(setSt), []);
  return st;
}

/** v11.3 voice bubble: tap play/pause, waveform progress, 1x/1.5x/2x speed pill, duration, unread dot. Never auto-plays. */
export const VoiceBubble: React.FC<{ msg: MeshMessage; mine: boolean }> = ({ msg, mine }) => {
  const language = useAppStore((s) => s.language);
  const voiceEarpiece = useAppStore((s) => s.voiceEarpiece);
  const strings = t(language);
  const copy = communicationUi(language);
  const { c: colors, x: extras, minTap } = usePlatinum();
  const rtl = isRtlLanguage(language);
  const pb = usePlayback();
  const played = useChatStore((s) => !!s.played[msg.id]);
  const markPlayed = useChatStore((s) => s.markPlayed);
  const [rate, setRate] = useState<PlaybackSpeed>(1);
  const [loading, setLoading] = useState(false);
  const pendingRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const active = pb.id === msg.id;
  const isPlaying = active && pb.playing;
  const rawDuration = active && pb.durationSec > 0 ? pb.durationSec : msg.voiceDurationSec ?? 0;
  const dur = Number.isFinite(rawDuration) ? Math.max(0, rawDuration) : 0;
  const position = Number.isFinite(pb.positionSec) ? Math.max(0, pb.positionSec) : 0;
  const progress = active && dur > 0 ? Math.min(1, position / dur) : 0;
  const wave = useMemo(() => bars(msg.id), [msg.id]);
  const unplayed = !mine && !played;

  const showPlaybackError = () => {
    if (mountedRef.current) Alert.alert(strings.voiceTitle, strings.voicePlaybackFailed);
  };

  const onPress = async () => {
    // A ref closes the interval before React commits the disabled/loading state.
    if (pendingRef.current) return;
    pendingRef.current = true;
    setLoading(true);
    void Haptics.selectionAsync().catch(() => undefined);
    try {
      const ok = await audioVoiceEngine.toggleMessage(msg.id, {
        voiceUri: msg.voiceUri,
        opusUri: msg.opusUri,
        opusBase64: msg.opusBase64,
        durationSec: msg.voiceDurationSec,
      });
      if (!mountedRef.current) return;
      if (!ok) {
        Alert.alert(
          strings.voiceTitle,
          audioVoiceEngine.lastIssue ? VOICE_ISSUE_TEXT[audioVoiceEngine.lastIssue] : strings.voicePlaybackFailed
        );
      } else {
        markPlayed(msg.id);
        if (rate !== 1 && typeof audioVoiceEngine.setPlaybackRate === 'function') {
          await audioVoiceEngine.setPlaybackRate(rate);
        }
      }
    } catch {
      showPlaybackError();
    } finally {
      pendingRef.current = false;
      if (mountedRef.current) setLoading(false);
    }
  };

  const onCycleSpeed = async () => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setLoading(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    const idx = SPEED_STEPS.indexOf(rate);
    const next: PlaybackSpeed = SPEED_STEPS[(idx + 1) % SPEED_STEPS.length] ?? 1;
    try {
      if (active && typeof audioVoiceEngine.setPlaybackRate === 'function') {
        await audioVoiceEngine.setPlaybackRate(next);
      }
      if (mountedRef.current) setRate(next);
    } catch {
      showPlaybackError();
    } finally {
      pendingRef.current = false;
      if (mountedRef.current) setLoading(false);
    }
  };

  const durationText = active
    ? strings.voiceDurationProgress
        .replace('{current}', formatDuration(position))
        .replace('{total}', formatDuration(dur))
    : strings.voiceDurationTotal.replace('{total}', formatDuration(dur));

  const durationA11y = active
    ? strings.voiceDurationProgressA11y
        .replace('{current}', formatDuration(position))
        .replace('{total}', formatDuration(dur))
    : strings.voiceDurationTotalA11y.replace('{total}', formatDuration(dur));

  const outputModeLabel = voiceEarpiece ? strings.voiceOutputEarpiece : strings.voiceOutputSpeaker;

  return (
    <View style={[styles.wrap, rtl ? styles.rowReverse : styles.rowNormal]}>
      <TouchableOpacity
        onPress={onPress}
        disabled={loading}
        style={[styles.play, { width: minTap, height: minTap, backgroundColor: colors.gold }]}
        accessibilityRole="button"
        accessibilityLabel={isPlaying ? strings.voicePauseA11y : strings.voicePlayA11y}
        accessibilityState={{ selected: isPlaying, disabled: loading, busy: loading }}
      >
        {loading ? <ActivityIndicator size="small" color={colors.inkOnGold} /> : <Ionicons name={isPlaying ? 'pause' : 'play'} size={22} color={colors.inkOnGold} />}
      </TouchableOpacity>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={[styles.wave, rtl ? styles.rowReverse : styles.rowNormal]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {wave.map((v, i) => (
            <View
              key={i}
              style={[
                styles.bar,
                {
                  height: 4 + v * 22,
                  backgroundColor:
                    i / wave.length <= progress && active ? colors.gold : unplayed ? extras.platinum : colors.textMuted,
                },
              ]}
            />
          ))}
        </View>
        <View style={[styles.meta, rtl ? styles.rowReverse : styles.rowNormal]}>
          <Text style={[styles.dur, { color: mine ? extras.bubbleOutText : extras.bubbleInText }]} accessibilityLabel={durationA11y} allowFontScaling>
            {durationText}
          </Text>
          {active ? (
            <Text style={[styles.outputMode, { color: mine ? extras.bubbleOutText : extras.bubbleInText }]} allowFontScaling>
              {outputModeLabel}
            </Text>
          ) : null}
          {unplayed ? <View style={[styles.dot, { backgroundColor: colors.gold }]} accessibilityLabel={strings.voiceUnplayedA11y} /> : null}
          <TouchableOpacity
            onPress={onCycleSpeed}
            disabled={loading}
            accessibilityState={{ disabled: loading, busy: loading }}
            style={[styles.speedPill, { minWidth: minTap, minHeight: minTap, backgroundColor: colors.surface, borderColor: active ? colors.gold : colors.border, marginLeft: rtl ? 0 : 'auto', marginRight: rtl ? 'auto' : 0 }]}
            accessibilityRole="button"
            accessibilityLabel={`${copy.speed}: ${rate}×`}
          >
            <Text style={[styles.speedTxt, { color: colors.textPrimary }]} allowFontScaling>
              {rate}×
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    gap: 10,
    minWidth: 168,
    maxWidth: '100%',
    flexShrink: 1,
    paddingVertical: 2,
  },
  rowNormal: {
    flexDirection: 'row',
  },
  rowReverse: {
    flexDirection: 'row-reverse',
  },
  play: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: PlatinumTheme.colors.emerald,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playUnread: {
    backgroundColor: PlatinumTheme.colors.gold,
  },
  wave: {
    alignItems: 'center',
    gap: 2,
    height: 28,
  },
  bar: {
    flex: 1,
    borderRadius: 2,
    minWidth: 0,
  },
  meta: {
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
    flexWrap: 'wrap',
  },
  dur: {
    color: PlatinumTheme.colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
  },
  outputMode: {
    color: PlatinumTheme.colors.cyan,
    fontSize: 12,
    fontWeight: '700',
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: PlatinumTheme.colors.gold,
  },
  speedPill: {
    paddingHorizontal: 7,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: X.surfaceGlass,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  speedPillActive: {
    borderColor: PlatinumTheme.colors.cyan,
    backgroundColor: X.primarySoft,
  },
  speedTxt: {
    color: PlatinumTheme.colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
  },
  speedTxtActive: {
    color: PlatinumTheme.colors.cyan,
  },
});
