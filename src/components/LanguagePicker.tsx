import React, { useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { ALL_SUPPORTED_LANGUAGES, MACHINE_TRANSLATED, t, isRtlLanguage } from '@/i18n/translations';
import { LANGUAGE_NATIVE_NAMES, LANGUAGE_ENGLISH_NAMES } from '@/i18n/languageNames';
import { useAppStore } from '@/store/useAppStore';
import type { SupportedLanguage } from '@/types';

const INPUT_BORDER = '#8FB8B0';

/** v11.4.2: searchable full-width 56 dp rows, 18 sp native name, checkmark, search both names. */
export const LanguagePicker: React.FC<{ value: SupportedLanguage; onChange: (l: SupportedLanguage) => void }> = ({
  value,
  onChange,
}) => {
  const language = useAppStore((s) => s.language);
  const tr = t(language);
  const rtl = isRtlLanguage(language);
  const [q, setQ] = useState('');

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return ALL_SUPPORTED_LANGUAGES.filter(
      (c) =>
        !s ||
        c.includes(s) ||
        LANGUAGE_NATIVE_NAMES[c].toLowerCase().includes(s) ||
        LANGUAGE_ENGLISH_NAMES[c].toLowerCase().includes(s),
    );
  }, [q]);

  const searchPlaceholder = tr.searchLanguagesPlaceholder.replace(
    '{count}',
    String(ALL_SUPPORTED_LANGUAGES.length),
  );

  return (
    <View style={styles.container}>
      <TextInput
        allowFontScaling
        value={q}
        onChangeText={setQ}
        placeholder={searchPlaceholder}
        placeholderTextColor={PlatinumTheme.colors.textMuted}
        style={[styles.search, { textAlign: rtl ? 'right' : 'left' }]}
        accessibilityLabel={tr.searchLanguagesA11y}
      />
      <View style={styles.list}>
        {list.map((code) => {
          const isBeta = MACHINE_TRANSLATED.includes(code);
          const selected = value === code;
          const a11yLabel = isBeta
            ? `${LANGUAGE_ENGLISH_NAMES[code]} (${tr.translationInProgress})`
            : LANGUAGE_ENGLISH_NAMES[code];
          return (
            <TouchableOpacity
              key={code}
              style={[styles.row, rtl && styles.rowRtl, selected && styles.rowOn]}
              onPress={() => onChange(code)}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={a11yLabel}
            >
              <View style={styles.names}>
                <Text
                  allowFontScaling
                  style={[styles.native, selected && styles.nativeOn, { textAlign: rtl ? 'right' : 'left' }]}
                >
                  {LANGUAGE_NATIVE_NAMES[code]}
                </Text>
                <Text
                  allowFontScaling
                  style={[styles.english, { textAlign: rtl ? 'right' : 'left' }]}
                >
                  {LANGUAGE_ENGLISH_NAMES[code]}
                  {isBeta ? ` · ${tr.translationInProgress}` : ''}
                </Text>
              </View>
              {selected ? (
                <Ionicons name="checkmark" size={22} color={PlatinumTheme.colors.gold} />
              ) : null}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { gap: 8 },
  search: {
    minHeight: 56,
    borderWidth: 1,
    borderColor: INPUT_BORDER,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: PlatinumTheme.colors.textStrong,
    backgroundColor: PlatinumTheme.colors.surface,
    fontSize: 16,
    lineHeight: 22,
  },
  list: { gap: 4 },
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  rowRtl: { flexDirection: 'row-reverse' },
  rowOn: { borderColor: PlatinumTheme.colors.gold },
  names: { flex: 1 },
  native: { color: PlatinumTheme.colors.textPrimary, fontWeight: '600', fontSize: 18, lineHeight: 24 },
  nativeOn: { color: PlatinumTheme.colors.gold },
  english: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 1 },
});
