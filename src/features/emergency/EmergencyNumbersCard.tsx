import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet, Linking, Modal, Pressable } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import {
  allEmergencyCountries,
  countryName,
  detectRegionCode,
  deviceRegionCode,
  dialableNumbers,
  formatEmergencyNumber,
  resolveEmergencyCountry,
  type EmergencyCountryPref,
} from '@/engines/EmergencyNumbers';

function copy(lang: string) {
  if (lang === 'ar') {
    return {
      title: 'أرقام الطوارئ',
      auto: 'تلقائي (الشريحة أو لغة الهاتف)',
      change: 'تغيير البلد',
      call: 'اتصال',
      detected: 'تم التعرّف',
      defaultHint: 'الافتراضي للحجاج: السعودية 911 / 997 / 998',
      close: 'إغلاق',
    };
  }
  if (lang === 'ur') {
    return {
      title: 'ایمرجنسی نمبر',
      auto: 'خودکار (سم یا فون کی زبان)',
      change: 'ملک تبدیل کریں',
      call: 'کال',
      detected: 'پتہ چلا',
      defaultHint: 'حجاج کے لیے ڈیفالٹ: سعودی عرب 911 / 997 / 998',
      close: 'بند کریں',
    };
  }
  return {
    title: 'Emergency numbers',
    auto: 'Automatic (SIM or phone language)',
    change: 'Change country',
    call: 'Call',
    detected: 'Detected',
    defaultHint: 'Pilgrim default: Saudi Arabia 911 / 997 / 998',
    close: 'Close',
  };
}

export function EmergencyNumbersCard({
  showPicker = true,
}: {
  showPicker?: boolean;
}) {
  const language = useAppStore((s) => s.language);
  const pref = useAppStore((s) => s.emergencyCountry);
  const setEmergencyCountry = useAppStore((s) => s.setEmergencyCountry);
  const [detected, setDetected] = useState<string | undefined>(deviceRegionCode());
  const [open, setOpen] = useState(false);
  const s = copy(language);
  const rtl = language === 'ar' || language === 'ur';

  useEffect(() => {
    let live = true;
    void detectRegionCode().then((c) => {
      if (live && c) setDetected(c);
    });
    return () => {
      live = false;
    };
  }, []);

  const resolved = useMemo(() => resolveEmergencyCountry(pref, detected), [pref, detected]);
  const nums = dialableNumbers(resolved.numbers);
  const countries = useMemo(() => allEmergencyCountries(), []);

  const pick = (v: EmergencyCountryPref) => {
    setEmergencyCountry(v);
    setOpen(false);
  };

  return (
    <View style={styles.card} testID="emergency-numbers-card">
      <Text style={[styles.title, rtl && styles.rtl]}>{s.title}</Text>
      <Text style={[styles.sub, rtl && styles.rtl]}>
        {countryName(resolved.region)} · {formatEmergencyNumber(resolved.numbers)}
      </Text>
      <Text style={[styles.hint, rtl && styles.rtl]}>
        {pref === 'auto' ? `${s.auto}${detected ? ` · ${s.detected}: ${countryName(detected)}` : ''}` : countryName(pref)}
        {resolved.source === 'default' ? ` · ${s.defaultHint}` : ''}
      </Text>
      <View style={[styles.row, rtl && styles.rowRtl]}>
        {nums.map((n) => (
          <TouchableOpacity
            key={n}
            style={styles.callBtn}
            onPress={() => void Linking.openURL(`tel:${n}`)}
            accessibilityRole="button"
            accessibilityLabel={`${s.call} ${n}`}
            testID={`emergency-dial-${n}`}
          >
            <Ionicons name="call" size={16} color="#FFF" />
            <Text style={styles.callTxt}>{s.call} {n}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {showPicker ? (
        <TouchableOpacity
          onPress={() => setOpen(true)}
          style={styles.change}
          accessibilityRole="button"
          testID="emergency-change-country"
        >
          <Text style={styles.changeTxt}>{s.change}</Text>
        </TouchableOpacity>
      ) : null}

      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={styles.modal}>
          <View style={[styles.modalBar, rtl && styles.rowRtl]}>
            <Text style={styles.title}>{s.change}</Text>
            <Pressable onPress={() => setOpen(false)} accessibilityRole="button" accessibilityLabel={s.close}>
              <Text style={styles.changeTxt}>{s.close}</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.list}>
            <TouchableOpacity
              style={[styles.item, pref === 'auto' && styles.itemOn]}
              onPress={() => pick('auto')}
              testID="emergency-country-auto"
            >
              <Text style={styles.itemTitle}>{s.auto}</Text>
              <Text style={styles.itemSub}>{detected ? `${countryName(detected)} · ${formatEmergencyNumber(resolveEmergencyCountry('auto', detected).numbers)}` : s.defaultHint}</Text>
            </TouchableOpacity>
            {countries.map((c) => (
              <TouchableOpacity
                key={c.code}
                style={[styles.item, pref === c.code && styles.itemOn]}
                onPress={() => pick(c.code)}
                testID={`emergency-country-${c.code}`}
              >
                <Text style={styles.itemTitle}>{c.name}</Text>
                <Text style={styles.itemSub}>{formatEmergencyNumber(c.numbers)}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: PlatinumTheme.colors.surface, borderRadius: 16, padding: 14, gap: 8, borderWidth: PlatinumTheme.shape.cardBorder, borderColor: PlatinumTheme.colors.border },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 16, fontWeight: '700' },
  sub: { color: PlatinumTheme.colors.textPrimary, fontSize: 15, fontWeight: '600' },
  hint: { color: PlatinumTheme.colors.textMuted, fontSize: 12, lineHeight: 18 },
  rtl: { textAlign: 'right' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  rowRtl: { flexDirection: 'row-reverse' },
  callBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: PlatinumTheme.colors.danger, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, minHeight: 44 },
  callTxt: { color: '#FFF', fontWeight: '700', fontSize: 14 },
  change: { minHeight: 44, justifyContent: 'center' },
  changeTxt: { color: PlatinumTheme.colors.gold, fontWeight: '700', fontSize: 15 },
  modal: { flex: 1, backgroundColor: PlatinumTheme.colors.bg, paddingTop: 48 },
  modalBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 12 },
  list: { padding: 16, gap: 8, paddingBottom: 48 },
  item: { backgroundColor: PlatinumTheme.colors.surface, borderRadius: 12, padding: 14, borderWidth: 1, borderColor: PlatinumTheme.colors.border },
  itemOn: { borderColor: PlatinumTheme.colors.gold, borderWidth: 2 },
  itemTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 16, fontWeight: '700' },
  itemSub: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, marginTop: 2 },
});
