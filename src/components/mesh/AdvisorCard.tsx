/**
 * Communication Advisor card (port of RoamMesh 5.1 `AdvisorCard.tsx`, Hajj styling): explains why delivery is blocked
 * or delayed and offers the one supported fix. Actions only open the right settings screen; nothing is changed without
 * the user. Colours come from the active Hajj palette (usePlatinum); layout mirrors for ar/ur.
 */
import React from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@/components/ui/Icon';
import { UmrahP2PBridge } from '@modules/umrah-p2p-bridge';
import { AppType, platinumShadow, usePlatinum } from '@/theme/usePlatinum';
import { hexA } from '@/theme/color';
import { adviceTarget, visibleAdvice, type Advice, type AdviceAction, type AdviceId } from '@/features/comms/commEngine';
import { advisorStrings } from '@/features/comms/advisorStrings';

export function runAdviceAction(a: AdviceAction): void {
  const t = adviceTarget(a);
  if (t.kind === 'route') {
    router.push({ pathname: t.pathname, params: t.params } as never);
    return;
  }
  if (t.kind !== 'system') return;
  const fallback = () => void Linking.openSettings();
  if (t.screen === 'app') fallback();
  else if (t.screen === 'bluetooth') void UmrahP2PBridge.openBluetoothSettings().then((ok) => (ok ? undefined : fallback())).catch(fallback);
  else void UmrahP2PBridge.openLocationSettings().then((ok) => (ok ? undefined : fallback())).catch(fallback);
}

export function AdvisorCard({ advice, language, max = 2, onDismiss }: { advice: Advice[]; language: string; max?: number; onDismiss?: (id: AdviceId) => void }) {
  const { c, x, row, align } = usePlatinum();
  const s = advisorStrings(language);
  // Round 2 (device A12): 'bridge_unavailable' is never cut off by the two-item limit.
  const shown = visibleAdvice(advice, max);
  const toneOf = (a: Advice) => (a.severity === 'blocker' ? x.dangerText : a.severity === 'warning' ? c.amber : a.severity === 'ok' ? c.emerald : c.cyan);
  const iconOf = (a: Advice) => (a.severity === 'blocker' ? 'alert-circle' : a.severity === 'warning' ? 'warning-outline' : a.severity === 'ok' ? 'checkmark-circle' : 'information-circle-outline');
  return (
    <View style={[styles.card, platinumShadow('card'), { backgroundColor: c.surface, borderColor: x.borderStrong }]} testID="comm-advisor">
      <View style={[styles.head, { flexDirection: row }]}>
        <Ionicons name="bulb-outline" size={18} color={c.gold} />
        <Text style={[AppType.title, { color: c.textPrimary, textAlign: align, flex: 1 }]} accessibilityRole="header" allowFontScaling>
          {s.title}
        </Text>
      </View>
      {shown.map((a, i) => {
        const tone = toneOf(a);
        const item = s.items[a.id];
        return (
          <View key={a.id} style={[styles.item, { flexDirection: row }, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: x.borderSubtle }]} testID={`advice-${a.id}`}>
            <View style={[styles.icon, { backgroundColor: hexA(tone, 0.14) }]}>
              <Ionicons name={iconOf(a) as never} size={20} color={tone} />
            </View>
            <View style={styles.flex}>
              <View style={[styles.titleRow, { flexDirection: row }]}>
                <Text style={[AppType.bodyMedium, styles.flex, { color: c.textPrimary, textAlign: align }]} allowFontScaling>{item.title}</Text>
                {a.dismissible && onDismiss ? (
                  <Pressable
                    onPress={() => onDismiss(a.id)}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={s.dismiss}
                    testID={`advice-${a.id}-dismiss`}
                    style={({ pressed }) => [styles.dismiss, pressed && { opacity: 0.7 }]}
                  >
                    <Ionicons name="close" size={18} color={c.textMuted} />
                  </Pressable>
                ) : null}
              </View>
              <Text style={[AppType.caption, { color: c.textSecondary, textAlign: align }]} allowFontScaling>{item.body(a.count)}</Text>
              {a.action !== 'none' ? (
                <Pressable
                  onPress={() => runAdviceAction(a.action)}
                  accessibilityRole="button"
                  accessibilityLabel={s.actions[a.action]}
                  testID={`advice-action-${a.id}`}
                  style={({ pressed }) => [styles.btn, { borderColor: tone, alignSelf: align === 'right' ? 'flex-end' : 'flex-start' }, pressed && { opacity: 0.8 }]}
                >
                  <Text style={[AppType.label, { color: tone }]} allowFontScaling>{s.actions[a.action]}</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 4 },
  head: { alignItems: 'center', gap: 8, paddingBottom: 4 },
  item: { gap: 12, paddingVertical: 8, alignItems: 'flex-start' },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1, gap: 2 },
  titleRow: { alignItems: 'center', gap: 8 },
  dismiss: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  btn: { marginTop: 6, minHeight: 48, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, justifyContent: 'center' },
});
