import React from 'react';
import { ScrollView, TouchableOpacity, Text, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { usePlatinum } from '@/theme/usePlatinum';
import { Ionicons } from '@/components/ui/Icon';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';
import { FEATURED_GUIDE_ROUTES, type GuideRouteId } from './guideRoutes';
import { fiqhToolTitle } from '@/features/guides/toolCardCopy';

const guideIcons: Partial<Record<GuideRouteId, keyof typeof Ionicons.glyphMap>> = {
  duas: 'book-outline',
  hajj_companion: 'calendar-outline',
  hajj_guides: 'map-outline',
  fiqh: 'help-circle-outline',
  wayfinder: 'compass-outline',
  timings: 'time-outline',
  toolkit: 'grid-outline',
};

function labelFor(id: GuideRouteId, s: ReturnType<typeof t>, lang: string): string {
  switch (id) {
    case 'duas':
      return s.duasTitle;
    case 'wayfinder':
      return s.tabWayfinder;
    case 'hajj_guides':
      return s.toolHajjGuidesTitle;
    case 'timings':
      return s.toolTimingsTitle;
    case 'fiqh':
      // ISL fix r6: "Prayer times, Qibla" while no ruling is shown (toolCardCopy.ts).
      return fiqhToolTitle(lang);
    case 'hajj_companion':
      return s.tawafFiveDayHajjBtn;
    case 'toolkit':
      return s.tabToolkit;
    default:
      return id;
  }
}

/** One-tap shortcuts from the Guides (tawaf) tab to every major pilgrim tool. */
export function GuideToolsRow({ rtl }: { rtl: boolean }) {
  const { c, x, minTap } = usePlatinum();
  const styles = makeStyles();
  const language = useAppStore((s) => s.language);
  const s = t(language);
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={[styles.row, rtl ? styles.rowReverse : undefined]}
      testID="guide-tools-row"
    >
      {FEATURED_GUIDE_ROUTES.map((r) => (
        <TouchableOpacity
          key={r.id}
          style={[styles.chip, { minHeight: Math.max(76, minTap) }]}
          onPress={() => router.push(r.path as never)}
          accessibilityRole="button"
          accessibilityLabel={labelFor(r.id, s, language)}
          testID={`guide-tool-${r.id}`}
        >
          <View style={[styles.icon, { backgroundColor: x.primarySoft }]}>
            <Ionicons name={guideIcons[r.id] ?? 'book-outline'} size={20} color={c.gold} />
          </View>
          <Text style={[styles.txt, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
            {labelFor(r.id, s, language)}
          </Text>
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
}

const makeStyles = () => StyleSheet.create({
  row: { gap: 10, paddingVertical: 4, alignItems: 'stretch' },
  rowReverse: { flexDirection: 'row-reverse' },
  chip: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 13,
    minWidth: 124,
    minHeight: 76,
    gap: 8,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    maxWidth: 220,
  },
  icon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  txt: { color: PlatinumTheme.colors.textPrimary, fontSize: 14, fontWeight: '600', lineHeight: 21 },
});
