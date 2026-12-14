/**
 * ISL-OD-2: the recitation area of a du'a card. Playable → the existing DuaControls. Otherwise an honest empty state
 * and a disabled "Recitation pack (not available yet)" slot (48 dp, labelled, state announced as disabled).
 */
import React, { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { audioVoiceEngine } from '@/engines/AudioVoiceEngine';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { isRtlLanguage } from '@/i18n/translations';
import { pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';
import { DuaControls } from './DuaControls';
import { recitationSlotState } from './recitationSlotState';

function RecitationSlotImpl({ id, language, large = false }: { id: string; language: string; large?: boolean }) {
  const state = recitationSlotState(id, (d) => audioVoiceEngine.hasDuaAudio(d));
  if (state.kind === 'playable') return <DuaControls id={id} large={large} />;
  if (state.kind === 'none') return null;
  const s = pilgrimToolsStrings(language);
  const rtl = isRtlLanguage(language);
  const align = { textAlign: rtl ? ('right' as const) : ('left' as const), writingDirection: rtl ? ('rtl' as const) : ('ltr' as const) };
  return (
    <View style={styles.box}>
      <Text style={[styles.title, align, large && styles.large]} allowFontScaling accessibilityRole="header">
        {s.recitationEmptyTitle}
      </Text>
      <Text style={[styles.body, align]} allowFontScaling>
        {s.recitationEmptyBody}
      </Text>
      <View
        style={[styles.slot, rtl && styles.rowReverse]}
        accessible
        accessibilityRole="button"
        accessibilityLabel={s.recitationPackSlotA11y}
        accessibilityState={{ disabled: true }}
      >
        <Ionicons name="cloud-download" size={18} color={PlatinumTheme.colors.textMuted} />
        <Text style={[styles.slotTxt, align]} allowFontScaling>
          {s.recitationPackSlot}
        </Text>
      </View>
    </View>
  );
}

export const RecitationSlot = memo(RecitationSlotImpl);

const styles = StyleSheet.create({
  box: { gap: 6, borderWidth: 1, borderColor: PlatinumTheme.colors.border, borderRadius: 12, padding: 10 },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700', lineHeight: 20 },
  large: { fontSize: 18, lineHeight: 26 },
  body: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, lineHeight: 19 },
  slot: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: PlatinumTheme.colors.border, opacity: 0.8 },
  rowReverse: { flexDirection: 'row-reverse' },
  slotTxt: { flex: 1, color: PlatinumTheme.colors.textMuted, fontSize: 14, fontWeight: '600' },
});
