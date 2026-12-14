/**
 * B3.4 LB (owner decision OWNER_DECISIONS_LOW_BATTERY_BRIDGE_2026-12-03): shows the low-battery restriction on this
 * phone's own communication (below 15 %, not charging) and the explicit one-tap resume. Rendered only while the
 * restriction applies (the bridge reports paused_battery) or while the user's resume is active. The resume is the
 * user's own communication only and never affects volunteer forwarding (40 % floor).
 */
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { isRtlLanguage } from '@/i18n/translations';
import { b34pStrings } from '@/i18n/b34pStrings';
import { readableInk } from '@/theme/contrast';

const C = PlatinumTheme.colors;
const BTN_INK = readableInk(C.amber, [C.inkOnGold, C.bg, C.surface, C.textStrong]);

/** Which state the card shows (pure, tested): null = hidden. */
export function lowBatteryCardState(bridgeStatus: string | null | undefined, resumed: boolean): 'restricted' | 'resumed' | null {
  if (resumed) return 'resumed';
  return bridgeStatus === 'paused_battery' ? 'restricted' : null;
}

export function LowBatteryPersonalCard() {
  const language = useAppStore((s) => s.language);
  const resumed = useAppStore((s) => s.personalLowBatteryResume === true);
  const status = useMeshLinkStore((s) => s.bridgeStats?.status ?? null);
  const state = lowBatteryCardState(status, resumed);
  if (!state) return null;
  const s = b34pStrings(language);
  const rtl = isRtlLanguage(language);
  const align = rtl ? styles.textRight : null;
  return (
    <View style={styles.card} accessibilityRole="summary" testID="low-battery-personal-card">
      <Text style={[styles.title, align]} allowFontScaling>{s.lowBatteryTitle}</Text>
      <Text style={[styles.body, align]} allowFontScaling>{state === 'resumed' ? s.lowBatteryResumed : s.lowBatteryBody}</Text>
      <TouchableOpacity
        style={styles.btn}
        accessibilityRole="button"
        testID={state === 'resumed' ? 'low-battery-stop-resume' : 'low-battery-resume'}
        onPress={() => useAppStore.getState().setPersonalLowBatteryResume(state !== 'resumed')}
      >
        <Text style={styles.btnTxt} allowFontScaling>{state === 'resumed' ? s.lowBatteryStopResume : s.lowBatteryResume}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: C.surface, borderRadius: 20, padding: 12, gap: 8, borderWidth: PlatinumTheme.shape.cardBorder, borderColor: C.amber },
  title: { color: C.amber, fontSize: 16, fontWeight: '800' },
  body: { color: C.text, fontSize: 14, lineHeight: 20 },
  btn: { alignSelf: 'flex-start', minHeight: 44, paddingHorizontal: 16, borderRadius: 14, backgroundColor: C.amber, justifyContent: 'center' },
  btnTxt: { color: BTN_INK, fontSize: 15, fontWeight: '800' },
  textRight: { textAlign: 'right', writingDirection: 'rtl' },
});
