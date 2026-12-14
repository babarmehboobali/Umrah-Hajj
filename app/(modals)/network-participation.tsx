import React from 'react';
import { ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { isRtlLanguage } from '@/i18n/translations';
import { UMESH_SETTINGS_VISIBLE } from '@/umesh/flags';
import { useUmeshStore } from '@/umesh/useUmeshStore';
import { formatBytes, umeshStrings } from '@/umesh/strings';
import type { ParticipationSettings } from '@/umesh/core/participation';

const DAILY = [5, 20, 50, 200].map((mb) => mb * 1024 * 1024);
const MONTHLY = [50, 200, 1024, 5120].map((mb) => mb * 1024 * 1024);
const STORAGE = [1, 2, 8, 32].map((mb) => mb * 1024 * 1024);
const BATTERY = [15, 30, 50];

/**
 * Network participation: what this phone does for OTHER people. Every switch starts off. Own messaging is never
 * affected by this screen. The entry in Settings is hidden while UMESH_SETTINGS_VISIBLE is false.
 */
export default function NetworkParticipationModal() {
  const language = useAppStore((s) => s.language);
  const s = umeshStrings(language);
  const rtl = isRtlLanguage(language);
  const p = useUmeshStore((st) => st.participation);
  const stats = useUmeshStore((st) => st.stats);
  const set = useUmeshStore((st) => st.setParticipation);
  const stopNow = useUmeshStore((st) => st.stopNow);
  const align = { textAlign: rtl ? ('right' as const) : ('left' as const) };
  const on = p.scope !== 'off' && !p.stopped;

  const Toggle = ({ label, hint, value, onChange, disabled }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) => (
    <View style={[styles.row, rtl && styles.rowRtl]}>
      <View style={styles.rowText}>
        <Text style={[styles.label, align, disabled && styles.dim]}>{label}</Text>
        {hint ? <Text style={[styles.hint, align]}>{hint}</Text> : null}
      </View>
      <Switch value={value} onValueChange={onChange} disabled={disabled} accessibilityLabel={label} />
    </View>
  );

  const Choice = <T extends number | string>({ label, options, value, format, onPick }: { label: string; options: readonly T[]; value: T; format: (v: T) => string; onPick: (v: T) => void }) => (
    <View style={styles.block}>
      <Text style={[styles.label, align]}>{label}</Text>
      <View style={[styles.chips, rtl && styles.rowRtl]}>
        {options.map((o) => (
          <TouchableOpacity key={String(o)} onPress={() => onPick(o)} style={[styles.chip, o === value && styles.chipOn]} accessibilityRole="button" accessibilityState={{ selected: o === value }}>
            <Text style={[styles.chipText, o === value && styles.chipTextOn]}>{format(o)}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );

  if (!UMESH_SETTINGS_VISIBLE) {
    return (
      <SafeAreaView style={styles.safe}>
        <Text style={[styles.title, align]}>{s.title}</Text>
        <Text style={[styles.hint, align, styles.pad]}>{s.notEnabled}</Text>
        <TouchableOpacity onPress={() => router.back()} style={styles.primary}><Text style={styles.primaryText}>OK</Text></TouchableOpacity>
      </SafeAreaView>
    );
  }

  const enable = (patch: Partial<ParticipationSettings>) => set({ ...patch, scope: p.scope === 'off' ? 'friends' : p.scope, stopped: false });

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.title, align]}>{s.title}</Text>
        <Text style={[styles.hint, align]}>{s.intro}</Text>

        {p.stopped ? (
          <View style={styles.card}>
            <Text style={[styles.label, align]}>{s.stopped}</Text>
            <TouchableOpacity onPress={() => set({ stopped: false })} style={styles.primary}><Text style={styles.primaryText}>{s.resume}</Text></TouchableOpacity>
          </View>
        ) : null}

        <View style={styles.card}>
          <Toggle label={s.localForwarding} hint={s.localForwardingHint} value={p.localForwarding && on} onChange={(v) => (v ? enable({ localForwarding: true }) : set({ localForwarding: false }))} />
          <Toggle label={s.internetBridging} hint={s.internetBridgingHint} value={p.internetBridging && on} onChange={(v) => (v ? enable({ internetBridging: true }) : set({ internetBridging: false }))} />
          <Toggle label={s.unmeteredWifi} value={p.allowUnmeteredWifi} disabled={!p.internetBridging} onChange={(v) => set({ allowUnmeteredWifi: v })} />
          <Toggle label={s.metered} hint={s.meteredHint} value={p.allowMetered} disabled={!p.internetBridging} onChange={(v) => set({ allowMetered: v })} />
        </View>

        <View style={styles.card}>
          <Choice label={s.scope} options={['friends', 'community'] as const} value={p.scope === 'off' ? 'friends' : p.scope} format={(v) => (v === 'friends' ? s.scopeFriends : s.scopeCommunity)} onPick={(v) => set({ scope: v })} />
          <Choice label={s.dailyLimit} options={DAILY} value={p.dailyBytesLimit} format={formatBytes} onPick={(v) => set({ dailyBytesLimit: v })} />
          <Choice label={s.monthlyLimit} options={MONTHLY} value={p.monthlyBytesLimit} format={formatBytes} onPick={(v) => set({ monthlyBytesLimit: v })} />
          <Choice label={s.storageLimit} options={STORAGE} value={p.maxRelayStorageBytes} format={formatBytes} onPick={(v) => set({ maxRelayStorageBytes: v })} />
          <Choice label={s.minBattery} options={BATTERY} value={p.minBatteryPct} format={(v) => `${v}%`} onPick={(v) => set({ minBatteryPct: v })} />
          <Toggle label={s.pauseSaver} value={p.pauseOnBatterySaver} onChange={(v) => set({ pauseOnBatterySaver: v })} />
          <Toggle label={s.pauseHot} value={p.pauseOnOverheat} onChange={(v) => set({ pauseOnOverheat: v })} />
        </View>

        <View style={styles.card}>
          <Text style={[styles.section, align]}>{s.statsTitle}</Text>
          {[
            [s.status, !stats ? s.idle : stats.active ? s.active : stats.carrying.allow || stats.bridging.allow ? s.idle : s.paused],
            [s.carried, String(stats?.carriedForOthers ?? 0)],
            [s.forwarded, String(stats?.forwardedForOthers ?? 0)],
            [s.confirmed, String(stats?.confirmedDelivered ?? 0)],
            [s.storageUsed, `${formatBytes(stats?.storageBytes ?? 0)} / ${formatBytes(p.maxRelayStorageBytes)}`],
            [s.dataToday, formatBytes(stats?.internetBytesToday ?? 0)],
            [s.dataMonth, formatBytes(stats?.internetBytesMonth ?? 0)],
            [s.remaining, formatBytes(stats?.remainingTodayBytes ?? p.dailyBytesLimit)],
            [s.battery, s.reasons[stats?.carrying.reason ?? 'not_enabled'] ?? s.paused],
          ].map(([k, v]) => (
            <View key={k} style={[styles.row, rtl && styles.rowRtl]}>
              <Text style={[styles.hint, align]}>{k}</Text>
              <Text style={styles.value}>{v}</Text>
            </View>
          ))}
          <Text style={[styles.hint, align, styles.pad]}>{s.privacy}</Text>
        </View>

        <TouchableOpacity onPress={stopNow} style={styles.danger} accessibilityRole="button">
          <Text style={styles.dangerText}>{s.stopNow}</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const c = PlatinumTheme.colors;
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.bg },
  content: { padding: 16, gap: 12 },
  title: { fontSize: 22, fontWeight: '700', color: c.textStrong, marginBottom: 6 },
  section: { fontSize: 15, fontWeight: '700', color: c.textStrong, marginBottom: 6 },
  card: { backgroundColor: c.surface, borderRadius: 14, padding: 14, gap: 10, borderWidth: 1, borderColor: c.border },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44 },
  rowRtl: { flexDirection: 'row-reverse' },
  rowText: { flex: 1 },
  block: { gap: 6 },
  label: { fontSize: 16, color: c.textStrong },
  hint: { fontSize: 13, color: c.textSecondary, lineHeight: 18 },
  value: { fontSize: 14, color: c.textStrong, fontWeight: '600' },
  dim: { opacity: 0.5 },
  pad: { paddingTop: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, minHeight: 36, justifyContent: 'center', borderRadius: 18, borderWidth: 1, borderColor: c.border },
  chipOn: { backgroundColor: c.gold, borderColor: c.gold },
  chipText: { color: c.textStrong, fontSize: 14 },
  chipTextOn: { color: c.inkOnGold },
  primary: { marginTop: 8, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: c.gold, paddingHorizontal: 16 },
  primaryText: { color: c.inkOnGold, fontWeight: '700' },
  danger: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.danger },
  dangerText: { color: c.danger, fontWeight: '700', fontSize: 16 },
});
