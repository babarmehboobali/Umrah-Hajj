/** Theme picker: hand-tuned neutral palettes, previewed as small mock screens. All free. */
import React, { useState } from 'react';
import { BackHandler, Platform, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { THEMES, THEME_IDS, type ThemeId, type ThemePref } from '@/theme/themes';
import { ACTIVE_THEME_PREF, saveThemeForNextLaunch } from '@/theme/themeBootstrap';
import type { TranslationStrings } from '@/i18n/translations';
import { v116T } from '@/i18n/v116';
import { useAppStore } from '@/store/useAppStore';
import { reloadAppAsync } from 'expo';
import { THEME_TILE_FALLBACK, THEME_TILE_GAP, themeGridLayout } from './themeGridLayout';

const NAME_KEY: Record<Exclude<ThemePref, 'daylight' | 'system' | 'platinum'>, keyof TranslationStrings> = {
  madinah: 'themeMadinah',
  haram: 'themeHaram',
  sand: 'themeSand',
  night: 'themeNight',
  contrast: 'themeContrast',
  kaaba: 'themeKaaba',
  rose: 'themeRose',
  ottoman: 'themeOttoman',
  mihrab: 'themeMihrab',
  pearl: 'themePearl',
  olive: 'themeOlive',
};
const PICKER_IDS: ThemePref[] = [...THEME_IDS, 'system'];

export function ThemePicker({ strings, rtl }: { strings: TranslationStrings; rtl: boolean }) {
  const v116 = v116T(useAppStore((st) => st.language));
  const [chosen, setChosen] = useState<ThemePref>(ACTIVE_THEME_PREF);
  const pending = chosen !== ACTIVE_THEME_PREF;
  const [gridWidth, setGridWidth] = useState(0);
  const grid = themeGridLayout(gridWidth);
  return (
    <View style={styles.wrap}>
      <View style={[styles.grid, rtl && styles.rtl]} onLayout={(e) => setGridWidth(e.nativeEvent.layout.width)} testID="theme-grid">
        {PICKER_IDS.map((id) => {
          const shown: ThemeId = id === 'system' ? 'daylight' : id;
          const [bg, card, accent] = THEMES[shown].swatch;
          const c = THEMES[shown].colors;
          const selected = chosen === id;
          // 11.7.0: 'Platinum' is the design's name and stays the same in every language.
          const label = id === 'platinum' ? 'Platinum' : id === 'daylight' ? v116.themeDaylight : id === 'system' ? v116.themeSystem : String(strings[NAME_KEY[id]]);
          return (
            <Pressable
              key={id}
              onPress={() => {
                if (saveThemeForNextLaunch(id)) {
                  setChosen(id);
                  // Apply immediately (StyleSheets are built at start-up). Fall back to "next open" if reload is unavailable.
                  // By design (QA 2026-12-01): the reload restarts the JS app, so it opens on the Chats tab again and Android may
                  // re-show its own "Turn on Bluetooth" system dialog (not themeable) if Bluetooth is still off.
                  void Promise.resolve(reloadAppAsync()).catch(() => {});
                }
              }}
              style={[styles.tile, { width: grid.tileWidth }, selected && styles.tileOn]}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={label}
            >
              <View style={[styles.preview, { backgroundColor: bg }]}>
                <View style={[styles.mockBar, { backgroundColor: card }]} />
                <View style={[styles.mockLine, { backgroundColor: c.textPrimary, width: '70%' }]} />
                <View style={[styles.mockLine, { backgroundColor: c.textMuted, width: '45%' }]} />
                <View style={[styles.mockBtn, { backgroundColor: accent }]} />
                {/* QA 2026-12-01: the dark half is drawn last (with its own mock bar) so the light bar no longer runs over it. */}
                {id === 'system' ? (
                  <View style={[styles.sysHalf, { backgroundColor: THEMES.platinum.swatch[0] }]} testID="theme-system-dark-half">
                    <View style={[styles.mockBar, { backgroundColor: THEMES.platinum.swatch[1] }]} />
                    <View style={[styles.mockLine, { backgroundColor: THEMES.platinum.colors.textPrimary, width: '70%' }]} />
                  </View>
                ) : null}
              </View>
              <View style={[styles.nameRow, rtl && styles.rtl]}>
                <Text style={styles.name} numberOfLines={2} allowFontScaling maxFontSizeMultiplier={1.6}>
                  {label}
                </Text>
                {selected ? <Ionicons name="checkmark-circle" size={18} color={PlatinumTheme.colors.gold} /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      {pending ? (
        <View style={[styles.pendingRow, rtl && styles.rtl]}>
          <Text style={[styles.pendingTxt, { textAlign: rtl ? 'right' : 'left' }]} maxFontSizeMultiplier={1.8}>
            {strings.themeAppliesNextStart}
          </Text>
          {Platform.OS === 'android' ? (
            <TouchableOpacity style={styles.closeBtn} onPress={() => BackHandler.exitApp()} accessibilityRole="button">
              <Text style={styles.closeTxt}>{strings.themeCloseNow}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12, paddingVertical: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: THEME_TILE_GAP },
  rtl: { flexDirection: 'row-reverse' },
  tile: {
    width: THEME_TILE_FALLBACK,
    borderRadius: 18,
    padding: 6,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    backgroundColor: PlatinumTheme.colors.surface,
    gap: 6,
  },
  tileOn: { borderColor: PlatinumTheme.colors.gold, borderWidth: 2 },
  preview: { height: 88, borderRadius: 13, padding: 8, gap: 6, overflow: 'hidden' },
  sysHalf: { position: 'absolute', right: 0, top: 0, bottom: 0, width: '50%', paddingVertical: 8, paddingEnd: 8, gap: 6 },
  mockBar: { height: 14, borderRadius: 4 },
  mockLine: { height: 6, borderRadius: 3 },
  mockBtn: { marginTop: 'auto', height: 16, width: 44, borderRadius: 8 },
  nameRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 24, gap: 4 },
  name: { color: PlatinumTheme.colors.textPrimary, fontSize: 14, lineHeight: 18, fontWeight: '600', flexShrink: 1 },
  pendingRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  pendingTxt: { flex: 1, color: PlatinumTheme.colors.textSecondary, fontSize: 14, lineHeight: 20 },
  closeBtn: {
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: 24,
    justifyContent: 'center',
    backgroundColor: PlatinumTheme.colors.gold,
  },
  closeTxt: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '600', fontSize: 15 },
});
