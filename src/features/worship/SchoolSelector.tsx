/**
 * Owner decision §6 / ISL-OD-5: school selector. "Sunni (four schools)" is active; "Ja'fari (Shia)" is shown, clearly
 * labelled and disabled, with the reason, until sourced and reviewed Ja'fari content exists. 48 dp, radio semantics.
 */
import React, { memo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { isRtlLanguage } from '@/i18n/translations';
import { pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';
import { SCHOOL_TRADITIONS, type SchoolTradition } from './schoolTradition';

function SchoolSelectorImpl({ language, value = 'sunni_four' }: { language: string; value?: SchoolTradition }) {
  const s = pilgrimToolsStrings(language);
  const rtl = isRtlLanguage(language);
  const align = { textAlign: rtl ? ('right' as const) : ('left' as const), writingDirection: rtl ? ('rtl' as const) : ('ltr' as const) };
  return (
    <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={s.schoolSelectorTitle}>
      <Text style={[styles.title, align]} allowFontScaling>
        {s.schoolSelectorTitle}
      </Text>
      {SCHOOL_TRADITIONS.map((t) => {
        const label = t.id === 'jafari' ? s.schoolJafari : s.schoolSunniFour;
        const selected = value === t.id && t.enabled;
        return (
          <TouchableOpacity
            key={t.id}
            style={[styles.option, selected && styles.optionOn, !t.enabled && styles.optionOff]}
            disabled={!t.enabled}
            accessibilityRole="radio"
            accessibilityState={{ disabled: !t.enabled, selected, checked: selected }}
            accessibilityLabel={label}
            accessibilityHint={t.enabled ? undefined : s.schoolJafariPending}
          >
            <Text style={[styles.optionTxt, align]} allowFontScaling>
              {label}
            </Text>
            {!t.enabled ? (
              <Text style={[styles.pending, align]} allowFontScaling>
                {s.schoolJafariPending}
              </Text>
            ) : null}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export const SchoolSelector = memo(SchoolSelectorImpl);

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700', lineHeight: 20 },
  option: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: PlatinumTheme.colors.border, gap: 4 },
  optionOn: { borderColor: PlatinumTheme.colors.gold, borderWidth: 2 },
  optionOff: { borderStyle: 'dashed', opacity: 0.85 },
  optionTxt: { color: PlatinumTheme.colors.textPrimary, fontSize: 14, fontWeight: '600', lineHeight: 20 },
  pending: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 18 },
});
