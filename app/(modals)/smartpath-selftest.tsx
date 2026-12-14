/**
 * QA-only self-test of the experimental SmartPath engine. Reachable only when the build-time flag
 * EXPO_PUBLIC_SMARTPATH_ENGINE=1 is set; otherwise it redirects home (every app/ route is deep-linkable).
 * UI register item 7: screen copy in en/ar/ur (small table, English fallback) and mirrored for RTL. The PASS / FAIL
 * token and the technical detail lines stay English and left-to-right on purpose: the QA harness reads them.
 */
import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, router } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { SMARTPATH_ENGINE_ENABLED, SMARTPATH_ENGINE_SEND_MODE } from '@/config/featureFlags';
import type { SelfTestResult } from '@/features/smartpath/engineSelfTest';
import { useAppStore } from '@/store/useAppStore';
import { isRtlLanguage } from '@/i18n/translations';
import { engineReceiveStatusLine, engineStatusStrings } from '@/features/smartpath/engineStatus';

export default function SmartPathSelfTestRoute() {
  if (!SMARTPATH_ENGINE_ENABLED) return <Redirect href="/" />;
  return <SmartPathSelfTest />;
}

function SmartPathSelfTest() {
  const [result, setResult] = useState<SelfTestResult | null>(null);
  const language = useAppStore((st) => st.language);
  const s = engineStatusStrings(language);
  const rtl = isRtlLanguage(language);
  const align = { textAlign: rtl ? ('right' as const) : ('left' as const) };
  const spoken = (st: SelfTestResult['status']) => (st === 'PASS' ? s.statusPass : st === 'FAIL' ? s.statusFail : s.statusUnavailable);

  const [running, setRunning] = useState(false);
  const run = async () => {
    if (running) return;
    setRunning(true);
    setResult(null);
    // Loaded only here, so the engine module is never touched unless a tester runs the check.
    try {
      const { getInfoEngine } = require('@modules/smartpath-infoengine') as typeof import('@modules/smartpath-infoengine');
      const { runEngineSelfTest } = require('@/features/smartpath/engineSelfTest') as typeof import('@/features/smartpath/engineSelfTest');
      // Async only so the memory line is read once every self-test runtime has closed.
      const r = await runEngineSelfTest(getInfoEngine());
      setResult({ ...r, lines: [...r.lines, ...sidecarStatusLines()] });
    } catch (e) {
      setResult({ status: 'FAIL', lines: [], error: e instanceof Error ? e.message : String(e) });
    } finally {
      setRunning(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} testID="smartpath-selftest">
      <ScrollView contentContainerStyle={styles.body}>
        <View style={[styles.head, rtl && styles.rowReverse]}>
          <Text style={[styles.title, align]} allowFontScaling accessibilityRole="header">
            {s.title}
          </Text>
          <TouchableOpacity onPress={() => router.back()} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel={s.close} hitSlop={10} testID="smartpath-selftest-close">
            <Text style={styles.close} allowFontScaling>{s.close}</Text>
          </TouchableOpacity>
        </View>
        <Text style={[styles.small, align]} allowFontScaling>
          {s.intro}
        </Text>
        <Text style={[styles.small, align]} allowFontScaling testID="smartpath-selftest-rx">
          {engineReceiveStatusLine(liveCounters(), language)}
        </Text>
        <TouchableOpacity style={styles.button} onPress={() => void run()} disabled={running} accessibilityRole="button" accessibilityLabel={s.run} accessibilityState={{ disabled: running, busy: running }} testID="smartpath-selftest-run">
          <Text style={styles.buttonTxt} allowFontScaling>{s.run}</Text>
        </TouchableOpacity>
        {result ? (
          <View style={styles.card}>
            <Text
              style={[styles.status, align, result.status === 'PASS' ? styles.pass : styles.fail]}
              testID="smartpath-selftest-result"
              accessibilityLiveRegion="polite"
              accessibilityLabel={s.resultA11y.replace('{status}', spoken(result.status))}
              allowFontScaling
            >
              {result.status}
            </Text>
            <Text style={[styles.small, align]} allowFontScaling>{s.detailsNote}</Text>
            <Text style={[styles.detail, styles.ltr]} testID="smartpath-selftest-detail" selectable allowFontScaling>
              {[...result.lines, ...(result.error ? [`Error: ${result.error}`] : [])].join('\n')}
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

/** Counters of the live sidecar runtime, or null when none runs (read-only). */
function liveCounters(): Readonly<Record<string, number>> | null {
  try {
    const { p2pMeshController } = require('@/engines/P2PMeshBridge') as typeof import('@/engines/P2PMeshBridge');
    return p2pMeshController.engineCounters();
  } catch {
    return null;
  }
}

/** rm-ie-v1 group sidecar runtime state of the live mesh session (QA only): send mode, advert mask, counters. */
function sidecarStatusLines(): string[] {
  try {
    const { p2pMeshController } = require('@/engines/P2PMeshBridge') as typeof import('@/engines/P2PMeshBridge');
    const c = p2pMeshController.engineCounters();
    const head = `Group sidecar runtime · send mode ${SMARTPATH_ENGINE_SEND_MODE} · advert ${c ? String(c.advertMask ?? 0) : 'no runtime'}`;
    if (!c) return [head];
    const rest = Object.entries(c).filter(([k]) => k !== 'advertMask').map(([k, v]) => `${k} ${v}`);
    return [head, rest.length ? rest.join(' · ') : 'no counters yet'];
  } catch (e) {
    return [`Group sidecar runtime unavailable: ${e instanceof Error ? e.message : String(e)}`];
  }
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 18, gap: 16, paddingBottom: 30 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  rowReverse: { flexDirection: 'row-reverse' },
  /** Technical log lines stay left-to-right in every language. */
  ltr: { textAlign: 'left', writingDirection: 'ltr' },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 20, lineHeight: 26, fontWeight: '700' },
  closeBtn: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' },
  close: { color: PlatinumTheme.colors.gold, fontSize: 15, lineHeight: 20, fontWeight: '700', padding: 6 },
  small: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 17 },
  button: { minHeight: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: PlatinumTheme.colors.gold },
  buttonTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 15, fontWeight: '700' },
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 20,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    padding: 14,
    gap: 8,
  },
  status: { fontSize: 22, fontWeight: '800' },
  pass: { color: PlatinumTheme.colors.emerald },
  fail: { color: PlatinumTheme.colors.textStrong },
  detail: { color: PlatinumTheme.colors.textPrimary, fontSize: 13, lineHeight: 19 },
});
