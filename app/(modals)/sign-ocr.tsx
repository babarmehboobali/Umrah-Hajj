import { ld } from '@/theme/lightAware';
import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardSafeView } from '@/components/ui';
import { router } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { translateHaramArabicSign } from '@/engines/ArabicSignOcrEngine';
import { useAppStore } from '@/store/useAppStore';
import { t, isRtlLanguage } from '@/i18n/translations';

const SAMPLE_SIGNS = [
  'باب الملك فهد ٧٩ - المطاف - الدور الأول',
  'المسعى - الصفا - العربات الكهربائية',
  'مصلى النساء - دورات المياه - ماء زمزم',
  'الروضة الشريفة - باب السلام ٣٣٨',
  'حافلات الحرم - قطار الحرمين',
];

/**
 * v9+: Arabic sign phrasebook + entry into offline phrase cards.
 * The user types/pastes Arabic or taps a common sign and gets the offline meaning.
 */
export default function SignPhrasebookModal() {
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const [text, setText] = useState(SAMPLE_SIGNS[0]!);
  const result = translateHaramArabicSign(text, language);

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardSafeView bottomInsetApplied>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={[styles.row, rtl && styles.rowReverse]}>
          <Text style={[styles.title, rtl && styles.textRight]} allowFontScaling>
            {strings.signOcrTitle}
          </Text>
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.doneBtn}
            accessibilityRole="button"
            accessibilityLabel={strings.done}
          >
            <Text style={styles.close} allowFontScaling>
              {strings.done}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.navRow, rtl && styles.rowReverse]}>
          <TouchableOpacity
            style={styles.navBtn}
            onPress={() => router.push('/(modals)/phrase-cards')}
            accessibilityRole="button"
            accessibilityLabel={strings.phraseTitle}
          >
            <Text style={styles.navBtnTxt} allowFontScaling>
              {strings.phraseTitle}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.navBtn, styles.policeBtn]}
            onPress={() => router.push('/(modals)/show-to-police')}
            accessibilityRole="button"
            accessibilityLabel={strings.phraseShowPoliceBtn}
          >
            <Text style={styles.policeBtnTxt} allowFontScaling>
              {strings.phraseShowPoliceBtn}
            </Text>
          </TouchableOpacity>
        </View>

        <Text style={[styles.sub, rtl && styles.textRight]} allowFontScaling>
          {strings.signOcrSubtitle}
        </Text>
        <TextInput
          style={styles.input}
          value={text}
          onChangeText={setText}
          placeholder={strings.signOcrPlaceholder}
          placeholderTextColor={PlatinumTheme.colors.textMuted}
          multiline
          allowFontScaling
          accessibilityLabel={strings.signOcrInputA11y}
        />
        <View style={styles.resBox}>
          <Text style={[styles.resEn, rtl && styles.textRight]} allowFontScaling>
            {result.summaryEn}
          </Text>
          <Text style={styles.resUr} allowFontScaling>
            {result.summaryUr}
          </Text>
        </View>
        <Text style={[styles.section, rtl && styles.textRight]} allowFontScaling>
          {strings.signOcrCommonSigns}
        </Text>
        {SAMPLE_SIGNS.map((s) => (
          <TouchableOpacity
            key={s}
            style={styles.sample}
            onPress={() => setText(s)}
            accessibilityRole="button"
            accessibilityLabel={strings.signOcrSampleSignA11y.replace('{sign}', s)}
          >
            <Text style={styles.sampleAr} allowFontScaling>
              {s}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
      </KeyboardSafeView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  rowReverse: { flexDirection: 'row-reverse' },
  textRight: { textAlign: 'right' },
  body: { padding: 16, gap: 16 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { flex: 1, color: PlatinumTheme.colors.textStrong, fontSize: 18, fontWeight: '700', textAlign: 'left', flexWrap: 'wrap' },
  doneBtn: { minWidth: 56, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  close: { color: PlatinumTheme.colors.gold, fontSize: 15, fontWeight: '700', padding: 6 },
  navRow: { flexDirection: 'row', gap: 10 },
  navBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  navBtnTxt: { color: PlatinumTheme.colors.gold, fontSize: 13, fontWeight: '700', textAlign: 'center', flexWrap: 'wrap' },
  policeBtn: { backgroundColor: '#B91C1C', borderColor: '#FCA5A5' },
  policeBtnTxt: { color: '#FFF', fontSize: 13, fontWeight: '700', textAlign: 'center', flexWrap: 'wrap' },
  sub: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, textAlign: 'left', flexWrap: 'wrap' },
  section: { color: PlatinumTheme.colors.gold, fontSize: 13, fontWeight: '700', textAlign: 'left' },
  resBox: { backgroundColor: ld('#0B252E', '#E4F1F6'), borderRadius: 14, padding: 14, borderWidth: 1, borderColor: PlatinumTheme.colors.cyan, gap: 6 },
  resEn: { color: PlatinumTheme.colors.textStrong, fontSize: 15, fontWeight: '700', textAlign: 'left', flexWrap: 'wrap' },
  resUr: { color: PlatinumTheme.colors.gold, fontSize: 15, textAlign: 'right', writingDirection: 'rtl', flexWrap: 'wrap' },
  input: { backgroundColor: PlatinumTheme.colors.surface, color: PlatinumTheme.colors.gold, fontSize: 17, textAlign: 'right', writingDirection: 'rtl', padding: 12, borderRadius: 12, borderWidth: 1, borderColor: PlatinumTheme.colors.border, minHeight: 70 },
  sample: { backgroundColor: PlatinumTheme.colors.surface, padding: 12, borderRadius: 16, borderWidth: PlatinumTheme.shape.cardBorder, borderColor: PlatinumTheme.colors.border, minHeight: 48, justifyContent: 'center' },
  sampleAr: { color: PlatinumTheme.colors.textStrong, fontSize: 15, textAlign: 'right', writingDirection: 'rtl', flexWrap: 'wrap' },
});
