import React, { useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, FlatList, StyleSheet, useWindowDimensions, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardSafeView } from '@/components/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { getLocalizedDuaCategories, type DuaCategory, type RitualDua } from '@/data/ritualDuas';
import { getContentChannel } from '@/content/contentChannel';
import { gatedRitualDuas } from '@/features/worship/gatedReligiousText';
import { ReviewNotice } from '@/features/worship/ReviewNotice';
import { useAppStore } from '@/store/useAppStore';
import { filterDuas } from '@/engines/duaFilter';
import { useStopDuaOnBlur } from '@/features/dua/DuaControls';
import { RecitationSlot } from '@/features/dua/RecitationSlot';
import { availableDuaCategory, duaDisplayStatus, secondaryUrduMeaning } from '@/features/dua/duaPresentation';
import { t, isRtlLanguage } from '@/i18n/translations';

/**
 * v10.2 Du'as screen — every du'a is reachable: category chips, search, a List view and a swipe Pager with
 * Prev / Next buttons and a "3 / 26" counter. Opened from Tawaf/Sa'i (pre-selecting the current ritual) and the guide.
 */
export default function DuasScreen() {
  const params = useLocalSearchParams<{ cat?: string }>();
  const language = useAppStore((s) => s.language);
  const big = useAppStore((s) => s.elderlyMode);
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const { width } = useWindowDimensions();
  const [cat, setCat] = useState<DuaCategory | 'all'>((params.cat as DuaCategory) || 'all');
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<'pager' | 'list'>('pager');
  const [index, setIndex] = useState(0);
  const pager = useRef<FlatList<RitualDua>>(null);
  useStopDuaOnBlur();

  // Fix r1, owner policy (a): only du'as approved by a religious reviewer appear in a release build (none yet).
  const contentChannel = getContentChannel();
  const localizedDuas = useMemo(() => gatedRitualDuas(language, contentChannel), [language, contentChannel]);
  const displayStatus = duaDisplayStatus(localizedDuas, contentChannel);
  const localizedCategories = useMemo(() => getLocalizedDuaCategories(language), [language]);
  const activeCategory = availableDuaCategory(localizedDuas, cat);
  const items = useMemo(() => filterDuas(localizedDuas, activeCategory, query), [localizedDuas, activeCategory, query]);
  const safeIndex = Math.min(index, Math.max(0, items.length - 1));

  const goTo = (i: number) => {
    if (i < 0 || i >= items.length) return;
    setIndex(i);
    pager.current?.scrollToIndex({ index: i, animated: true });
  };
  const pickCat = (c: DuaCategory | 'all') => {
    setCat(c);
    setIndex(0);
    pager.current?.scrollToOffset({ offset: 0, animated: false });
  };

  const renderDua = (d: RitualDua, fullWidth: boolean) => {
    const urduMeaning = secondaryUrduMeaning(d, language);
    return (
    <View style={[styles.card, fullWidth && { width: width - 32 }]}>
      <View style={[styles.cardHead, rtl && styles.rowReverse]}>
        <Text style={[styles.title, big && { fontSize: 18 }, rtl && styles.textRight]} allowFontScaling>
          {d.title}
        </Text>
      </View>
      <RecitationSlot id={d.id} language={language} large={big} />
      <Text style={[styles.arabic, big && { fontSize: 30, lineHeight: 50 }]} allowFontScaling>
        {d.arabic}
      </Text>
      <Text style={[styles.translit, big && { fontSize: 16 }, rtl && styles.textRight]} allowFontScaling>
        {d.transliteration}
      </Text>
      {d.translationEn ? (
        <Text style={[styles.en, big && { fontSize: 16 }, rtl && styles.textRight]} allowFontScaling>
          {d.translationEn}
        </Text>
      ) : null}
      {urduMeaning ? (
        <Text style={[styles.ur, big && { fontSize: 20 }]} allowFontScaling>
          {urduMeaning}
        </Text>
      ) : null}
      {d.source ? (
        <Text style={[styles.source, rtl && styles.textRight]} allowFontScaling>
          {strings.duasSourcePrefix.replace('{source}', d.source)}
        </Text>
      ) : null}
    </View>
    );
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardSafeView bottomInsetApplied>
      <View style={[styles.header, rtl && styles.rowReverse]}>
        <TouchableOpacity
          onPress={() => router.back()}
          hitSlop={10}
          style={styles.iconTouch}
          accessibilityRole="button"
          accessibilityLabel={strings.duasBack}
        >
          <Ionicons name={rtl ? 'arrow-forward' : 'arrow-back'} size={24} color={PlatinumTheme.colors.textStrong} />
        </TouchableOpacity>
        <Text style={[styles.h1, rtl && styles.textRight]} allowFontScaling>
          {strings.duasTitle}
        </Text>
        <View style={[styles.modeToggle, rtl && styles.rowReverse]}>
          <TouchableOpacity
            onPress={() => setMode('pager')}
            style={[styles.modeBtn, mode === 'pager' && styles.modeOn]}
            accessibilityRole="button"
            accessibilityLabel={strings.duasModePager}
          >
            <Ionicons name="albums" size={18} color={mode === 'pager' ? '#0F1A16' : '#FFF'} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setMode('list')}
            style={[styles.modeBtn, mode === 'list' && styles.modeOn]}
            accessibilityRole="button"
            accessibilityLabel={strings.duasModeList}
          >
            <Ionicons name="list" size={18} color={mode === 'list' ? '#0F1A16' : '#FFF'} />
          </TouchableOpacity>
        </View>
      </View>

      <View style={[styles.searchBox, rtl && styles.rowReverse]}>
        <Ionicons name="search" size={18} color={PlatinumTheme.colors.textMuted} />
        <TextInput
          style={[styles.search, rtl && styles.textRight]}
          value={query}
          onChangeText={(q) => {
            setQuery(q);
            setIndex(0);
          }}
          placeholder={strings.duasSearchPlaceholder}
          placeholderTextColor={PlatinumTheme.colors.textMuted}
          allowFontScaling
        />
        {query ? (
          <TouchableOpacity
            onPress={() => setQuery('')}
            style={styles.clearTouch}
            accessibilityRole="button"
            accessibilityLabel={strings.duasClearSearch}
          >
            <Ionicons name="close-circle" size={18} color={PlatinumTheme.colors.textMuted} />
          </TouchableOpacity>
        ) : null}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.chips}>
        {[
          { id: 'all' as const, label: strings.duasFilterAll.replace('{count}', String(localizedDuas.length)) },
          ...localizedCategories.filter((c) => localizedDuas.some((d) => d.phase === c.id)),
        ].map((c) => (
          <TouchableOpacity key={c.id} onPress={() => pickCat(c.id)} style={[styles.chip, activeCategory === c.id && styles.chipOn]}>
            <Text style={[styles.chipTxt, activeCategory === c.id && { color: PlatinumTheme.colors.inkOnGold }]} allowFontScaling>
              {c.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* The content gate decides what text exists; notices describe that returned text and this build's channel. */}
      <View style={styles.notices}>
        {localizedDuas.length === 0 ? (
          <ReviewNotice kind="hidden-until-reviewed" language={language} />
        ) : (
          <>
            {displayStatus.awaitingReview ? <ReviewNotice kind="awaiting" language={language} /> : null}
            {displayStatus.meaningFallback ? <ReviewNotice kind="meaning-fallback" language={language} /> : null}
          </>
        )}
      </View>

      {localizedDuas.length === 0 ? null : items.length === 0 ? (
        <Text style={styles.empty} allowFontScaling>
          {strings.duasEmptyQuery.replace('{query}', query)}
        </Text>
      ) : mode === 'list' ? (
        <FlatList
          data={items}
          keyExtractor={(d) => d.id}
          contentContainerStyle={{ padding: 16, gap: 12 }}
          renderItem={({ item }) => renderDua(item, false)}
        />
      ) : (
        <>
          <FlatList
            ref={pager}
            key={`${activeCategory}-${query}`}
            data={items}
            keyExtractor={(d) => d.id}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
            onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
            renderItem={({ item }) => (
              <ScrollView style={{ width }} contentContainerStyle={{ padding: 16 }}>
                {renderDua(item, true)}
              </ScrollView>
            )}
          />
          <View style={[styles.nav, rtl && styles.rowReverse]}>
            <TouchableOpacity
              style={[styles.navBtn, rtl && styles.rowReverse, safeIndex === 0 && styles.navOff]}
              disabled={safeIndex === 0}
              onPress={() => goTo(safeIndex - 1)}
              accessibilityRole="button"
              accessibilityLabel={strings.duasPrevA11y}
            >
              <Ionicons name={rtl ? 'chevron-forward' : 'chevron-back'} size={26} color={PlatinumTheme.colors.inkOnGold} />
              <Text style={styles.navTxt} allowFontScaling>
                {strings.duasPrev}
              </Text>
            </TouchableOpacity>
            <Text
              style={styles.counter}
              accessibilityLabel={strings.duasCounterA11y
                .replace('{current}', String(safeIndex + 1))
                .replace('{total}', String(items.length))}
              allowFontScaling
            >
              {strings.duasCounterFormat === '{current} / {total}' ? (
                <>{safeIndex + 1} / {items.length}</>
              ) : (
                strings.duasCounterFormat
                  .replace('{current}', String(safeIndex + 1))
                  .replace('{total}', String(items.length))
              )}
            </Text>
            <TouchableOpacity
              style={[styles.navBtn, rtl && styles.rowReverse, safeIndex >= items.length - 1 && styles.navOff]}
              disabled={safeIndex >= items.length - 1}
              onPress={() => goTo(safeIndex + 1)}
              accessibilityRole="button"
              accessibilityLabel={strings.duasNextA11y}
            >
              <Text style={styles.navTxt} allowFontScaling>
                {strings.duasNext}
              </Text>
              <Ionicons name={rtl ? 'chevron-back' : 'chevron-forward'} size={26} color={PlatinumTheme.colors.inkOnGold} />
            </TouchableOpacity>
          </View>
        </>
      )}
      </KeyboardSafeView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  notices: { paddingHorizontal: 16, gap: 6 },
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  rowReverse: { flexDirection: 'row-reverse' },
  textRight: { textAlign: 'right' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  iconTouch: { minWidth: 48, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  clearTouch: { minWidth: 48, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  h1: { flex: 1, color: PlatinumTheme.colors.textStrong, fontSize: 22, fontWeight: '700', textAlign: 'left' },
  modeToggle: { flexDirection: 'row', gap: 6 },
  modeBtn: { padding: 8, borderRadius: 10, borderWidth: 1, borderColor: PlatinumTheme.colors.border, minWidth: 48, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  modeOn: { backgroundColor: PlatinumTheme.colors.gold },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, paddingHorizontal: 12, borderRadius: 12, backgroundColor: PlatinumTheme.colors.surface, borderWidth: 1, borderColor: PlatinumTheme.colors.border, minHeight: 48 },
  search: { flex: 1, color: PlatinumTheme.colors.textStrong, paddingVertical: 10, textAlign: 'left' },
  chips: { paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: PlatinumTheme.colors.border, minHeight: 48, justifyContent: 'center' },
  chipOn: { backgroundColor: PlatinumTheme.colors.cyan, borderColor: PlatinumTheme.colors.cyan },
  chipTxt: { color: PlatinumTheme.colors.textPrimary, fontWeight: '700', fontSize: 13 },
  card: { backgroundColor: PlatinumTheme.colors.surface, borderRadius: 16, padding: 16, gap: 10, borderWidth: PlatinumTheme.shape.cardBorder, borderColor: PlatinumTheme.colors.border },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, color: PlatinumTheme.colors.cyan, fontSize: 14, fontWeight: '700', textAlign: 'left', flexWrap: 'wrap' },
  play: { backgroundColor: PlatinumTheme.colors.gold, borderRadius: 999, padding: 8, minWidth: 48, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  arabic: { color: PlatinumTheme.colors.gold, fontSize: 24, lineHeight: 40, fontWeight: '700', textAlign: 'right', writingDirection: 'rtl' },
  translit: { color: PlatinumTheme.colors.textPrimary, fontSize: 13, fontStyle: 'italic', textAlign: 'left', flexWrap: 'wrap' },
  en: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, textAlign: 'left', flexWrap: 'wrap' },
  ur: { color: PlatinumTheme.colors.textPrimary, fontSize: 17, lineHeight: 30, textAlign: 'right', writingDirection: 'rtl' },
  source: { color: PlatinumTheme.colors.textMuted, fontSize: 11, textAlign: 'left' },
  empty: { color: PlatinumTheme.colors.textMuted, textAlign: 'center', marginTop: 40, paddingHorizontal: 16 },
  nav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderColor: PlatinumTheme.colors.border },
  navBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: PlatinumTheme.colors.gold, borderRadius: 14, paddingHorizontal: 16, minHeight: 52 },
  navOff: { opacity: 0.35 },
  navTxt: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '700', fontSize: 16 },
  counter: { color: PlatinumTheme.colors.textStrong, fontSize: 20, fontWeight: '700' },
});
