import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { isRtlLanguage } from '@/i18n/translations';
import { UMESH_DIRECT_ENABLED, UMESH_ENABLED, UMESH_HUB_ENABLED } from '@/umesh/flags';
import { UMESH_APP_ID, UMESH_BOOTSTRAP_KEYS_B64U, UMESH_DEFAULT_HUBS } from '@/umesh/config';
import { umeshRuntime } from '@/umesh/runtime';
import { useUmeshStore } from '@/umesh/useUmeshStore';
import { formatBytes, umeshStrings } from '@/umesh/strings';
import { UMESH_CORE_VERSION } from '@/umesh/core';
import { PROTOCOL_VERSION } from '@/umesh/core/handshake';

/**
 * Read-only state of the unified mesh for testers and support. Shows switches, counts and reasons — never keys,
 * addresses, contacts or message contents.
 */
export default function MeshDiagnosticsModal() {
  const language = useAppStore((s) => s.language);
  const s = umeshStrings(language);
  const rtl = isRtlLanguage(language);
  const stats = useUmeshStore((st) => st.stats);
  const p = useUmeshStore((st) => st.participation);
  const rows: Array<[string, string]> = [
    ['Core', `${UMESH_CORE_VERSION} · protocol ${PROTOCOL_VERSION} · app ${UMESH_APP_ID}`],
    ['Unified mesh', UMESH_ENABLED ? (umeshRuntime.running ? 'running' : 'enabled, not started') : 'off (flag)'],
    ['Hub client', UMESH_HUB_ENABLED ? `${UMESH_DEFAULT_HUBS.length} endpoint(s), ${UMESH_BOOTSTRAP_KEYS_B64U.length} pinned key(s)` : 'off (flag)'],
    ['Direct sessions', UMESH_DIRECT_ENABLED ? 'on' : 'off (flag)'],
    ['Links', String(stats?.links ?? 0)],
    ['Own messages queued', String(stats?.ownQueued ?? 0)],
    ['Awaiting receipt', String(stats?.awaitingReceipt ?? 0)],
    [s.carried, String(stats?.carriedForOthers ?? 0)],
    [s.forwarded, String(stats?.forwardedForOthers ?? 0)],
    [s.confirmed, String(stats?.confirmedDelivered ?? 0)],
    ['Refused', String(stats?.refused ?? 0)],
    [s.storageUsed, `${formatBytes(stats?.storageBytes ?? 0)} / ${formatBytes(p.maxRelayStorageBytes)}`],
    [s.dataToday, `${formatBytes(stats?.internetBytesToday ?? 0)} / ${formatBytes(p.dailyBytesLimit)}`],
    [s.dataMonth, `${formatBytes(stats?.internetBytesMonth ?? 0)} / ${formatBytes(p.monthlyBytesLimit)}`],
    ['Carrying', s.reasons[stats?.carrying.reason ?? 'not_enabled'] ?? '—'],
    ['Bridging', s.reasons[stats?.bridging.reason ?? 'not_enabled'] ?? '—'],
  ];
  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.title, { textAlign: rtl ? 'right' : 'left' }]}>{s.diagTitle}</Text>
        {!UMESH_ENABLED ? <Text style={styles.hint}>{s.notEnabled}</Text> : null}
        <View style={styles.card}>
          {rows.map(([k, v]) => (
            <View key={k} style={[styles.row, rtl && styles.rowRtl]}>
              <Text style={styles.hint}>{k}</Text>
              <Text style={styles.value} selectable>{v}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const c = PlatinumTheme.colors;
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.bg },
  content: { padding: 16, gap: 12 },
  title: { fontSize: 22, fontWeight: '700', color: c.textStrong },
  card: { backgroundColor: c.surface, borderRadius: 14, padding: 14, gap: 8, borderWidth: 1, borderColor: c.border },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, minHeight: 28 },
  rowRtl: { flexDirection: 'row-reverse' },
  hint: { fontSize: 13, color: c.textSecondary },
  value: { fontSize: 13, color: c.textStrong, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
});
