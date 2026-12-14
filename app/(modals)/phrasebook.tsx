import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardSafeView } from '@/components/ui';
import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { useSacredScreen } from '@/hooks/useSacredScreen';
import { useAppStore } from '@/store/useAppStore';
import { accessibleLineHeight, minTap } from '@/theme/scale';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { isRtlLanguage, t } from '@/i18n/translations';

interface PhraseCardItem {
  id: string;
  arabic: string;
  transliteration: string;
  meaningKey:
    | 'phraseMeaningLostHotel'
    | 'phraseMeaningGateHaram'
    | 'phraseMeaningZamzam'
    | 'phraseMeaningWheelchair'
    | 'phraseMeaningMedical'
    | 'phraseMeaningBusStation';
}

const OFFLINE_PHRASE_CARDS: PhraseCardItem[] = [
  {
    id: 'lost_hotel',
    arabic: 'أين هذا الفندق من فضلك؟',
    transliteration: 'Ayna hadha al-funduq min fadlik?',
    meaningKey: 'phraseMeaningLostHotel',
  },
  {
    id: 'gate_haram',
    arabic: 'أين باب الملك عبدالعزيز؟',
    transliteration: 'Ayna Bab al-Malik Abdulaziz?',
    meaningKey: 'phraseMeaningGateHaram',
  },
  {
    id: 'zamzam',
    arabic: 'أين ماء زمزم؟',
    transliteration: 'Ayna ma’ Zamzam?',
    meaningKey: 'phraseMeaningZamzam',
  },
  {
    id: 'wheelchair',
    arabic: 'أحتاج كرسي متحرك للطواف',
    transliteration: 'Ahtaj kursi mutaharrik lil-Tawaf',
    meaningKey: 'phraseMeaningWheelchair',
  },
  {
    id: 'medical',
    arabic: 'أحتاج طبيب أو إسعاف',
    transliteration: 'Ahtaj tabib aw is’af',
    meaningKey: 'phraseMeaningMedical',
  },
  {
    id: 'bus_station',
    arabic: 'أين موقف الحافلات؟',
    transliteration: 'Ayna mawqif al-hafilat?',
    meaningKey: 'phraseMeaningBusStation',
  },
];

export default function PhrasebookScreen(): React.JSX.Element {
  useSacredScreen();

  const language = useAppStore((s) => s.language);
  const tr = t(language);
  const rtl = isRtlLanguage(language);
  const [query, setQuery] = useState('');
  const textAlignStyle = { textAlign: rtl ? ('right' as const) : ('left' as const) };

  const localizedCards = useMemo(
    () =>
      OFFLINE_PHRASE_CARDS.map((item) => ({
        ...item,
        meaning: tr[item.meaningKey],
      })),
    [tr]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return localizedCards;
    return localizedCards.filter(
      (item) =>
        item.arabic.includes(q) ||
        item.transliteration.toLowerCase().includes(q) ||
        item.meaning.toLowerCase().includes(q)
    );
  }, [query, localizedCards]);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <KeyboardSafeView bottomInsetApplied>
        <ScrollView keyboardShouldPersistTaps="handled" style={styles.container} contentContainerStyle={styles.content}>
      <View style={[styles.headerRow, rtl && styles.rtlRow]}>
        <Pressable
          onPress={() => router.back()}
          style={styles.closeBtn}
          accessibilityRole="button"
          accessibilityLabel={tr.closeLabel}
        >
          <Ionicons name="close" size={26} color={PlatinumTheme.colors.textPrimary} />
        </Pressable>
        <Text style={[styles.title, textAlignStyle]} accessibilityRole="header">
          {tr.phrasebookTitle}
        </Text>
      </View>

      <View style={[styles.noticeBox, rtl && styles.rtlRow]}>
        <Ionicons
          name="information-circle-outline"
          size={22}
          color={PlatinumTheme.colors.accent}
        />
        <Text style={[styles.noticeText, textAlignStyle]}>
          {tr.phrasebookNoCameraNotice}
        </Text>
      </View>

      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder={tr.phrasebookSearchPlaceholder}
        placeholderTextColor={PlatinumTheme.colors.textMuted}
        style={[styles.input, textAlignStyle]}
        accessibilityLabel={tr.phrasebookSearchA11y}
      />

      {filtered.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={[styles.emptyText, textAlignStyle]}>
            {tr.phrasebookEmptyResults}
          </Text>
        </View>
      ) : (
        filtered.map((card) => (
          <View key={card.id} style={styles.card}>
            <Text style={styles.arabicText}>{card.arabic}</Text>
            <Text style={[styles.translitText, textAlignStyle]}>
              {card.transliteration}
            </Text>
            <Text style={[styles.englishText, textAlignStyle]}>{card.meaning}</Text>
          </View>
        ))
      )}
        </ScrollView>
      </KeyboardSafeView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: PlatinumTheme.colors.background,
  },
  content: {
    padding: 16,
    paddingBottom: 40,
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rtlRow: {
    flexDirection: 'row-reverse',
  },
  closeBtn: {
    minWidth: minTap(48),
    minHeight: minTap(48),
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    fontSize: 20,
    lineHeight: accessibleLineHeight(20),
    fontWeight: '700',
    color: PlatinumTheme.colors.textPrimary,
  },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  noticeText: {
    flex: 1,
    fontSize: 14,
    lineHeight: accessibleLineHeight(14),
    color: PlatinumTheme.colors.textSecondary,
  },
  input: {
    minHeight: minTap(52),
    borderRadius: 12,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    backgroundColor: PlatinumTheme.colors.surface,
    color: PlatinumTheme.colors.textPrimary,
    paddingHorizontal: 14,
    fontSize: 16,
  },
  emptyCard: {
    padding: 18,
    borderRadius: 14,
    backgroundColor: PlatinumTheme.colors.surface,
  },
  emptyText: {
    fontSize: 15,
    lineHeight: accessibleLineHeight(15),
    color: PlatinumTheme.colors.textSecondary,
  },
  card: {
    padding: 16,
    borderRadius: 14,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    gap: 6,
  },
  arabicText: {
    fontSize: 22,
    lineHeight: accessibleLineHeight(22, 1.5),
    fontWeight: '700',
    color: PlatinumTheme.colors.textPrimary,
    textAlign: 'right',
  },
  translitText: {
    fontSize: 15,
    lineHeight: accessibleLineHeight(15),
    color: PlatinumTheme.colors.accent,
    fontWeight: '600',
  },
  englishText: {
    fontSize: 16,
    lineHeight: accessibleLineHeight(16),
    color: PlatinumTheme.colors.textSecondary,
  },
});
