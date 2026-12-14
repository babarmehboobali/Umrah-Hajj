import React from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { isRtlLanguage } from '@/i18n/translations';
import { voiceCaptionStrings } from '@/i18n/voiceCaptionStrings';
import { captionAvailable } from '@/engines/SpeechCaption';

/**
 * B3.4 part 2, DF-3 (owner decision OD-9): Settings > Voice. Voice-note captions are made on this phone only and are off
 * until the user turns them on; each caption is then reviewed (send, edit or skip) before it is sent. Sending without
 * review is a separate opt-in, available only while captions are on. Without on-device recognition captions are
 * unavailable (never a cloud fallback).
 */
export const VoiceCaptionSettings: React.FC = () => {
  const language = useAppStore((s) => s.language);
  const enabled = useAppStore((s) => s.voiceCaptionsEnabled === true);
  const autoSend = useAppStore((s) => s.voiceCaptionsAutoSend === true);
  const s = voiceCaptionStrings(language);
  const rtl = isRtlLanguage(language);
  const align = { textAlign: rtl ? ('right' as const) : ('left' as const) };
  const onDevice = captionAvailable();

  return (
    <View style={styles.card}>
      <View style={[styles.sectionHeader, rtl && styles.rowRtl]}>
        <Ionicons name="text" size={18} color={PlatinumTheme.colors.cyan} />
        <Text style={[styles.sectionTitle, align]} allowFontScaling>{s.settingTitle}</Text>
      </View>

      <View style={[styles.row, rtl && styles.rowRtl]}>
        <View style={styles.textCol}>
          <Text style={[styles.label, align]} allowFontScaling>{s.settingTitle}</Text>
          <Text style={[styles.sub, align]} allowFontScaling>{s.settingDesc}</Text>
        </View>
        <Switch
          testID="voice-captions-enabled"
          value={enabled}
          onValueChange={(v) => useAppStore.getState().setVoiceCaptionsEnabled(v)}
          accessibilityLabel={s.settingTitle}
          trackColor={{ false: PlatinumTheme.colors.border, true: PlatinumTheme.colors.cyan }}
        />
      </View>
      {enabled && !onDevice ? (
        <Text style={[styles.note, align]} allowFontScaling>{s.unavailable}</Text>
      ) : null}

      <View style={styles.divider} />

      <View style={[styles.row, rtl && styles.rowRtl, !enabled && styles.dim]}>
        <View style={styles.textCol}>
          <Text style={[styles.label, align]} allowFontScaling>{s.autoTitle}</Text>
          <Text style={[styles.sub, align]} allowFontScaling>{s.autoDesc}</Text>
        </View>
        <Switch
          testID="voice-captions-auto"
          value={enabled && autoSend}
          disabled={!enabled}
          onValueChange={(v) => useAppStore.getState().setVoiceCaptionsAutoSend(v)}
          accessibilityLabel={s.autoTitle}
          trackColor={{ false: PlatinumTheme.colors.border, true: PlatinumTheme.colors.cyan }}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderColor: PlatinumTheme.colors.border,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderRadius: 16,
    padding: 14,
    gap: 12,
  },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowRtl: { flexDirection: 'row-reverse' },
  sectionTitle: { flex: 1, color: PlatinumTheme.colors.textPrimary, fontSize: 15, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 48 },
  dim: { opacity: 0.5 },
  textCol: { flex: 1, gap: 4 },
  label: { color: PlatinumTheme.colors.textPrimary, fontSize: 15, fontWeight: '700' },
  sub: { color: PlatinumTheme.colors.textMuted, fontSize: 12, lineHeight: 17 },
  note: { color: PlatinumTheme.colors.gold, fontSize: 12, lineHeight: 17 },
  divider: { height: 1, backgroundColor: PlatinumTheme.colors.border },
});
