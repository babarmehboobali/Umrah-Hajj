import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { t, isRtlLanguage } from '@/i18n/translations';
import { SAFETY_SCAM_CHECKLIST, TRUSTED_TRANSPORT_OPTIONS } from '@/data/safetyTaxis';

export default function SafetyTaxisModal() {
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const dict = strings as unknown as Record<string, string>;
  const textAlignStyle = { textAlign: rtl ? ('right' as const) : ('left' as const) };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={[styles.headerRow, rtl && styles.rowRtl]}>
          <Text style={[styles.title, textAlignStyle]} accessibilityRole="header">
            {strings.safetyScreenTitle}
          </Text>
          <TouchableOpacity
            style={styles.closeBtn}
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel={strings.done}
          >
            <Text style={styles.closeTxt}>{strings.done}</Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.disclaimerBox, rtl && styles.rowRtl]}>
          <Ionicons name="information-circle-outline" size={20} color={PlatinumTheme.colors.cyan} />
          <Text style={[styles.disclaimerTxt, textAlignStyle]}>
            {strings.safetyTariffDisclaimer}
          </Text>
        </View>

        <Text style={[styles.sectionTitle, textAlignStyle]}>
          {strings.safetyChecklistHeading}
        </Text>

        {SAFETY_SCAM_CHECKLIST.map((item) => (
          <View key={item.id} style={styles.card}>
            <View style={[styles.cardHeader, rtl && styles.rowRtl]}>
              <Ionicons name={item.icon} size={22} color={PlatinumTheme.colors.gold} />
              <Text style={[styles.cardTitle, textAlignStyle]}>
                {dict[item.titleKey] || item.id}
              </Text>
            </View>
            <Text style={[styles.cardBody, textAlignStyle]}>
              {dict[item.detailKey] || ''}
            </Text>
          </View>
        ))}

        <Text style={[styles.sectionTitle, textAlignStyle]}>
          {strings.safetyTransportHeading}
        </Text>
        <Text style={[styles.sectionSub, textAlignStyle]}>
          {strings.safetyTransportSub}
        </Text>

        {TRUSTED_TRANSPORT_OPTIONS.map((opt) => (
          <View key={opt.id} style={styles.card}>
            <View style={[styles.transportHeader, rtl && styles.rowRtl]}>
              <View style={[styles.cardHeader, rtl && styles.rowRtl, { flex: 1 }]}>
                <Ionicons name={opt.icon} size={22} color={PlatinumTheme.colors.emerald} />
                <Text style={[styles.cardTitle, textAlignStyle]}>{opt.name}</Text>
              </View>
              {opt.needsInternet && (
                <View style={styles.internetBadge}>
                  <Text style={styles.internetBadgeTxt}>
                    {strings.safetyNeedsInternet}
                  </Text>
                </View>
              )}
            </View>
            <Text style={[styles.categoryTxt, textAlignStyle]}>
              {dict[opt.categoryKey] || ''}
            </Text>
            <Text style={[styles.cardBody, textAlignStyle]}>
              {dict[opt.notesKey] || ''}
            </Text>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 18, gap: 14, paddingBottom: 36 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowRtl: { flexDirection: 'row-reverse' },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 20, fontWeight: '700', flexShrink: 1 },
  closeBtn: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  closeTxt: { color: PlatinumTheme.colors.gold, fontSize: 16, fontWeight: '700' },
  disclaimerBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 12,
    padding: 13,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  disclaimerTxt: {
    flex: 1,
    color: PlatinumTheme.colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  sectionTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 18, fontWeight: '700', marginTop: 4 },
  sectionSub: { color: PlatinumTheme.colors.textMuted, fontSize: 13, lineHeight: 18 },
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 14,
    padding: 15,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    gap: 8,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  transportHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  cardTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 16, fontWeight: '700', flex: 1 },
  categoryTxt: { color: PlatinumTheme.colors.gold, fontSize: 13, fontWeight: '700' },
  cardBody: { color: PlatinumTheme.colors.textSecondary, fontSize: 15, lineHeight: 22 },
  internetBadge: {
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  internetBadgeTxt: { color: PlatinumTheme.colors.cyan, fontSize: 11, fontWeight: '700' },
});
