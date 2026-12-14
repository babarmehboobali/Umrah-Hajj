import React from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { audioVoiceEngine } from '@/engines/AudioVoiceEngine';
import { t, isRtlLanguage } from '@/i18n/translations';

/**
 * Drop-in Settings section for Walkie-Talkie controls:
 * - Volume-key PTT toggle (wired to useAppStore.volumeButtonPtt + honest native status note)
 * - Phone-to-ear earpiece routing toggle (with honest proximity sensor limitation note)
 */
export const WalkieSettingsBlock: React.FC = () => {
  const {
    language,
    volumeButtonPtt,
    toggleVolumeButtonPtt,
    voiceEarpiece,
    setVoiceEarpiece,
  } = useAppStore();

  const strings = t(language);
  const rtl = isRtlLanguage(language);

  const handleToggleEarpiece = (next: boolean) => {
    setVoiceEarpiece(next);
    audioVoiceEngine.setEarpiece(next);
  };

  return (
    <View style={styles.card}>
      <View style={[styles.sectionHeader, rtl && styles.rowRtl]}>
        <Ionicons name="mic" size={18} color={PlatinumTheme.colors.cyan} />
        <Text style={styles.sectionTitle}>{strings.walkieSettingsTitle}</Text>
      </View>

      <View style={[styles.row, rtl && styles.rowRtl]}>
        <View style={styles.textCol}>
          <Text style={styles.label}>{strings.volumePttLabel}</Text>
          <Text style={styles.sub}>{strings.volumePttNativeNote}</Text>
        </View>
        <Switch
          value={Boolean(volumeButtonPtt)}
          onValueChange={toggleVolumeButtonPtt}
          accessibilityLabel={strings.volumePttLabel}
          trackColor={{ false: PlatinumTheme.colors.border, true: PlatinumTheme.colors.cyan }}
        />
      </View>

      <View style={styles.divider} />

      <View style={[styles.row, rtl && styles.rowRtl]}>
        <View style={styles.textCol}>
          <Text style={styles.label}>{strings.walkieEarpieceSettingLabel}</Text>
          <Text style={styles.sub}>{strings.walkieProximityNote}</Text>
        </View>
        <Switch
          value={Boolean(voiceEarpiece)}
          onValueChange={handleToggleEarpiece}
          accessibilityLabel={strings.walkieEarpieceSettingLabel}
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
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  sectionTitle: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 48,
  },
  textCol: {
    flex: 1,
    gap: 4,
  },
  label: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  sub: {
    color: PlatinumTheme.colors.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
  divider: {
    height: 1,
    backgroundColor: PlatinumTheme.colors.border,
  },
});
