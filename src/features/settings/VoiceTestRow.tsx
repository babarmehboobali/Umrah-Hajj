import React, { useState } from 'react';
import { Alert, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { audioVoiceEngine, VOICE_ISSUE_TEXT } from '@/engines/AudioVoiceEngine';
import type { TranslationStrings } from '@/i18n/translations';

const C = PlatinumTheme.colors;

/** v11.3.0: microphone + speaker loop-back test, moved from the bottom of Chats into Settings. */
export function VoiceTestRow({ strings, rtl }: { strings: TranslationStrings; rtl: boolean }) {
  const [testing, setTesting] = useState<'idle' | 'recording' | 'playing'>('idle');
  const run = async () => {
    if (testing !== 'idle') return;
    const res = await audioVoiceEngine.runLoopback(3, setTesting);
    setTesting('idle');
    if (res.ok) {
      Alert.alert(strings.voiceTestPassedTitle, strings.voiceTestPassedBody);
    } else if (res.issue === 'mic_denied') {
      Alert.alert(strings.micOffTitle, VOICE_ISSUE_TEXT.mic_denied, [
        { text: strings.notNow, style: 'cancel' },
        { text: strings.openSettings, onPress: () => void Linking.openSettings() },
      ]);
    } else if (res.issue) {
      Alert.alert(strings.voiceTitle, VOICE_ISSUE_TEXT[res.issue]);
    }
  };
  const label =
    testing === 'recording' ? strings.testMyVoiceRecording : testing === 'playing' ? strings.testMyVoicePlaying : strings.testMyVoiceIdle;
  return (
    <TouchableOpacity
      style={[styles.row, rtl && styles.rtl]}
      onPress={() => void run()}
      accessibilityRole="button"
      accessibilityLabel={strings.testMyVoiceIdle}
    >
      <View style={styles.icon}>
        <Ionicons name="mic-outline" size={20} color={testing !== 'idle' ? C.emerald : C.gold} />
      </View>
      <Text style={[styles.txt, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 16, borderRadius: 16, backgroundColor: C.surface },
  rtl: { flexDirection: 'row-reverse' },
  icon: { width: 32, alignItems: 'center' },
  txt: { flex: 1, color: C.textPrimary, fontSize: 16, lineHeight: 22 },
});
