/** v11.2.0 dua player controls: Play / Pause / Resume + Stop + progress. 48 dp+ targets, state from player events. */
import React, { memo, useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import * as Haptics from '@/utils/haptics';
import { useFocusEffect } from 'expo-router';
import { audioVoiceEngine, type PlaybackState } from '@/engines/AudioVoiceEngine';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';
import { duaUiState, formatSec, primaryAction } from './duaPlayerState';

function usePlaybackState(): PlaybackState {
  const [st, setSt] = useState<PlaybackState>(audioVoiceEngine.getPlayback());
  useEffect(() => audioVoiceEngine.subscribePlayback(setSt), []);
  return st;
}

/** Screen-level hook: stops any dua when the screen loses focus or unmounts. */
export function useStopDuaOnBlur(): void {
  useFocusEffect(
    useCallback(() => {
      return () => audioVoiceEngine.stopDua();
    }, []),
  );
  useEffect(() => () => audioVoiceEngine.stopDua(), []);
}

function DuaControlsImpl({ id, large = false, dark = true }: { id: string; large?: boolean; dark?: boolean }) {
  const language = useAppStore((s) => s.language);
  const tr = t(language);
  const pb = usePlaybackState();
  const [pending, setPending] = useState<string | null>(null);
  const ui = duaUiState(pb, id, pending);
  const action = primaryAction(ui.status);
  useEffect(() => {
    if (pending && pb.id === `dua:${pending}`) setPending(null);
  }, [pb.id, pending]);

  const onPrimary = async () => {
    void Haptics.selectionAsync().catch(() => {});
    if (ui.status === 'idle') setPending(id);
    const ok = await audioVoiceEngine.toggleDua(id);
    if (!ok) {
      setPending(null);
      Alert.alert(tr.recitation, tr.recitationAlertBody);
    }
  };
  const onStop = () => {
    void Haptics.selectionAsync().catch(() => {});
    setPending(null);
    audioVoiceEngine.stopDua(id);
  };

  const label = action === 'pause' ? tr.actionPause : action === 'resume' ? tr.actionResume : tr.actionPlay;
  const icon = action === 'pause' ? 'pause' : 'play';
  const fg = dark ? '#F1F5F9' : '#1F2A24';
  const active = ui.status === 'playing' || ui.status === 'paused';
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <Pressable
          onPress={() => void onPrimary()}
          style={({ pressed }) => [styles.btn, styles.primary, large && styles.btnLarge, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ busy: ui.status === 'loading' }}
        >
          {ui.status === 'loading' ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name={icon} size={large ? 26 : 20} color="#FFFFFF" />}
          <Text style={[styles.primaryTxt, large && styles.txtLarge]}>{label}</Text>
        </Pressable>
        {active ? (
          <Pressable
            onPress={onStop}
            style={({ pressed }) => [styles.btn, styles.stop, large && styles.btnLarge, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={tr.actionStop}
          >
            <Ionicons name="stop" size={large ? 24 : 18} color={fg} />
            <Text style={[styles.stopTxt, { color: fg }, large && styles.txtLarge]}>{tr.actionStop}</Text>
          </Pressable>
        ) : null}
      </View>
      {active ? (
        <View style={styles.progressRow} accessible accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(ui.progress * 100) }}>
          <View style={[styles.track, { backgroundColor: dark ? 'rgba(255,255,255,0.18)' : '#E3DDCF' }]}>
            <View style={[styles.fill, { width: `${Math.round(ui.progress * 100)}%` }]} />
          </View>
          <Text style={[styles.time, { color: fg }]}>
            {formatSec(ui.positionSec)}
            {ui.durationSec > 0 ? ` / ${formatSec(ui.durationSec)}` : ''}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export const DuaControls = memo(DuaControlsImpl);

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  btn: { minHeight: 48, minWidth: 48, borderRadius: 12, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnLarge: { minHeight: 60 },
  primary: { backgroundColor: '#1F6B4F' },
  stop: { borderWidth: 1, borderColor: 'rgba(148,163,184,0.5)' },
  pressed: { opacity: 0.8 },
  primaryTxt: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  stopTxt: { fontSize: 16, fontWeight: '600' },
  txtLarge: { fontSize: 20 },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  track: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, backgroundColor: '#3FA37A' },
  time: { fontSize: 13, fontVariant: ['tabular-nums'] },
});
