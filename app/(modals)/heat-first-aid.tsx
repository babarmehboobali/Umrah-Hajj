import { ld } from '@/theme/lightAware';
import React from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useSacredScreen } from '@/hooks/useSacredScreen';
import { useAppStore } from '@/store/useAppStore';
import { t, isRtlLanguage } from '@/i18n/translations';
import { EmergencyNumbersCard } from '@/features/emergency/EmergencyNumbersCard';

export default function HeatFirstAidModal() {
  useSacredScreen(); // Sacred / emergency screen: never show ads
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const isRtl = isRtlLanguage(language);

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={[styles.headerRow, isRtl && styles.rowRtl]}>
          <View style={styles.titleBlock}>
            <Text style={styles.title}>{strings.heatFirstAidTitle}</Text>
            <Text style={styles.arBanner}>إسعافات ضربة الشمس والإجهاد الحراري</Text>
          </View>
          <TouchableOpacity
            style={styles.closeBtn}
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel={strings.closeLabel}
          >
            <Ionicons name="close" size={24} color={PlatinumTheme.colors.textStrong} />
          </TouchableOpacity>
        </View>

        <EmergencyNumbersCard />

        {/* WARNING SIGNS */}
        <View style={styles.sectionCard}>
          <View style={[styles.sectionHead, isRtl && styles.rowRtl]}>
            <Ionicons name="warning" size={22} color={ld('#FBBF24', '#785702')} />
            <Text style={styles.sectionTitle}>{strings.heatSignsHeading}</Text>
          </View>
          <Text style={styles.arSub}>علامات الخطر: دوخة، ارتباك، سخونة الجلد، توقف التعرق، إغماء، تسارع النبض</Text>

          <View style={styles.bulletList}>
            <Text style={[styles.bulletItem, isRtl && styles.textRtl]}>• {strings.heatSign1}</Text>
            <Text style={[styles.bulletItem, isRtl && styles.textRtl]}>• {strings.heatSign2}</Text>
            <Text style={[styles.bulletItem, isRtl && styles.textRtl]}>• {strings.heatSign3}</Text>
            <Text style={[styles.bulletItem, isRtl && styles.textRtl]}>• {strings.heatSign4}</Text>
          </View>
        </View>

        {/* WHAT TO DO */}
        <View style={[styles.sectionCard, styles.doCard]}>
          <View style={[styles.sectionHead, isRtl && styles.rowRtl]}>
            <Ionicons name="checkmark-circle" size={22} color={PlatinumTheme.colors.emerald} />
            <Text style={[styles.sectionTitle, { color: ld('#6EE7B7', '#116946') }]}>{strings.heatDoHeading}</Text>
          </View>
          <Text style={styles.arSub}>افعل فوراً: انقله للظل، برّد جسمه بالماء، أرشفه الماء إذا كان واعياً، اتصل بـ ٩١١</Text>

          <View style={styles.bulletList}>
            <Text style={[styles.bulletItem, isRtl && styles.textRtl]}>1. {strings.heatDo1}</Text>
            <Text style={[styles.bulletItem, isRtl && styles.textRtl]}>2. {strings.heatDo2}</Text>
            <Text style={[styles.bulletItem, isRtl && styles.textRtl]}>3. {strings.heatDo3}</Text>
            <Text style={[styles.bulletItem, isRtl && styles.textRtl]}>4. {strings.heatDo4}</Text>
          </View>
        </View>

        {/* WHAT NOT TO DO */}
        <View style={[styles.sectionCard, styles.dontCard]}>
          <View style={[styles.sectionHead, isRtl && styles.rowRtl]}>
            <Ionicons name="close-circle" size={22} color="#F87171" />
            <Text style={[styles.sectionTitle, { color: ld('#FCA5A5', '#800404') }]}>{strings.heatDontHeading}</Text>
          </View>
          <Text style={styles.arSub}>تجنب: لا تعطِ الماء لشخص فاقد الوعي، ولا تؤخر طلب الإسعاف</Text>

          <View style={styles.bulletList}>
            <Text style={[styles.bulletItem, isRtl && styles.textRtl]}>✕ {strings.heatDont1}</Text>
            <Text style={[styles.bulletItem, isRtl && styles.textRtl]}>✕ {strings.heatDont2}</Text>
            <Text style={[styles.bulletItem, isRtl && styles.textRtl]}>✕ {strings.heatDont3}</Text>
          </View>
        </View>

        <View style={styles.footerBox}>
          <Text style={styles.footerText}>{strings.heatFirstAidDisclaimer}</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: ld('#05080B', '#E6EDF4') },
  body: { padding: 16, gap: 14, paddingBottom: 32 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  rowRtl: { flexDirection: 'row-reverse' },
  titleBlock: { flex: 1, gap: 4 },
  title: { color: PlatinumTheme.colors.elderlyYellow, fontSize: 20, fontWeight: '700' },
  arBanner: { color: ld('#FDE68A', '#6E5902'), fontSize: 16, fontWeight: '700', textAlign: 'right' },
  closeBtn: {
    minWidth: 48,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emergencyCallBtn: {
    minHeight: 60,
    backgroundColor: '#B91C1C',
    borderRadius: 16,
    paddingHorizontal: 18,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderWidth: 2,
    borderColor: '#FCA5A5',
  },
  emergencyCallTextWrap: { flex: 1, gap: 2 },
  emergencyCallTitle: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  emergencyCallAr: { color: ld('#FEE2E2', '#800404'), fontSize: 15, fontWeight: '700' },
  sectionCard: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 16,
    gap: 10,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  doCard: { borderColor: '#065F46', backgroundColor: ld('#071C16', '#E4F6F1') },
  dontCard: { borderColor: '#7F1D1D', backgroundColor: ld('#1C0A0A', '#F6E5E5') },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionTitle: { color: ld('#FDE68A', '#6E5902'), fontSize: 17, fontWeight: '700', flex: 1 },
  arSub: { color: ld('#E5E7EB', '#2B3A42'), fontSize: 14, fontWeight: '700', textAlign: 'right', lineHeight: 20 },
  bulletList: { gap: 8, marginTop: 2 },
  bulletItem: { color: PlatinumTheme.colors.textPrimary, fontSize: 16, fontWeight: '700', lineHeight: 23 },
  textRtl: { textAlign: 'right' },
  footerBox: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.surfaceElevated,
  },
  footerText: { color: PlatinumTheme.colors.textMuted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
});
