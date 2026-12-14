/**
 * P0-A / A4 (owner directive 2026-12-07, Stage 2; decisions D3 + D6). Mounted after the secure boot gate. When an
 * established identity (profile signing seed or private-message key) is lost or changed, this screen explains it. A new
 * identity is created only after the user confirmed the warning; Retry checks again (e.g. after unlocking the phone);
 * "Continue without private chat" mounts the app with identity-bound actions failing closed. Emergency calls stay
 * reachable, and no text here promises delivery of an offline alert. Nothing here deletes, clears or resets stored data.
 */
import React, { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { checkIdentityStartup, confirmIdentityRecovery, identityProblemReport, type IdentityRecoveryNeed } from '@/features/identityRecovery/identityRecovery';
import { degradedSosNumbers, storageGateLanguage } from '@/features/secureBoot/secureBoot';
import { manualReportsEnabled } from '@/features/technicalReports/runtime';
import { storageGateIsDraft, storageGateStrings } from '@/i18n/storageGateStrings';
import { identityGateStrings } from '@/i18n/identityGateStrings';
import { uiIsRTL } from '@/i18n/rtlSync';

type State = 'checking' | 'ok' | 'needed' | 'unavailable' | 'later';

export function IdentityRecoveryGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>('checking');
  const [need, setNeed] = useState<IdentityRecoveryNeed | null>(null);
  const [generation, setGeneration] = useState(0);
  const [busy, setBusy] = useState(false);
  const lang = useMemo(() => storageGateLanguage(), []);
  const base = storageGateStrings(lang);
  const s = identityGateStrings(lang);
  const rtl = uiIsRTL(lang);
  const numbers = useMemo(() => degradedSosNumbers(), []);

  useEffect(() => {
    let current = true;
    // A4 r3: no identity is active while secure storage does not work (or the 15 s threshold passed): Retry screen.
    void checkIdentityStartup().then((result) => {
      if (!current) return;
      setNeed(result.kind === 'needed' ? result.need : null);
      setState(result.kind);
    });
    return () => { current = false; };
  }, [generation]);

  const retry = useCallback(() => {
    setState('checking');
    setGeneration((x) => x + 1);
  }, []);
  const startNew = useCallback(() => {
    Alert.alert(s.warnTitle, s.warnBody, [
      { text: base.cancel, style: 'cancel' },
      {
        text: s.confirm,
        style: 'destructive',
        onPress: () => {
          setBusy(true);
          void confirmIdentityRecovery(true).then((ok) => {
            setBusy(false);
            if (!ok) Alert.alert(s.failed);
            retry();
          });
        },
      },
    ]);
  }, [s, base, retry]);
  const report = useCallback(() => {
    if (!need) return;
    void Share.share({ message: identityProblemReport(need, Constants.expoConfig?.version) }).catch(() => undefined);
  }, [need]);

  if (state === 'ok' || state === 'later') return <>{children}</>;
  const align = { textAlign: rtl ? 'right' : 'center', writingDirection: rtl ? 'rtl' : 'ltr' } as const;
  // A4 r3: emergency calls stay reachable on every screen of this gate, the checking phase included.
  const emergency = (
    <View style={styles.sos} accessible accessibilityLabel={base.sosTitle}>
      <Text style={[styles.sosTitle, align]} maxFontSizeMultiplier={2}>{base.sosTitle}</Text>
      <Text style={[styles.body, align]} maxFontSizeMultiplier={2}>{s.sosBody}</Text>
      {numbers.map((n) => (
        <Pressable key={n} accessibilityRole="button" onPress={() => void Linking.openURL(`tel:${n}`)} style={styles.sosButton}>
          <Text style={styles.buttonText} maxFontSizeMultiplier={2}>{base.call.replace('{number}', n)}</Text>
        </Pressable>
      ))}
    </View>
  );
  if (state === 'checking') {
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={styles.checking} accessible accessibilityLabel={base.checking}>
          <ActivityIndicator size="large" color="#58D4C5" />
        </View>
        {emergency}
      </ScrollView>
    );
  }
  if (state === 'unavailable') {
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        {storageGateIsDraft(lang) ? <Text style={[styles.draft, align]}>{base.draft}</Text> : null}
        <Text style={[styles.title, align]} accessibilityRole="header" maxFontSizeMultiplier={2}>{base.temporary}</Text>
        <Text style={[styles.body, align]} maxFontSizeMultiplier={2}>{s.unavailableBody}</Text>
        <Pressable accessibilityRole="button" onPress={retry} style={styles.button}>
          <Text style={styles.buttonText} maxFontSizeMultiplier={2}>{base.retry}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => setState('later')} style={styles.secondary}>
          <Text style={styles.buttonText} maxFontSizeMultiplier={2}>{s.later}</Text>
        </Pressable>
        {emergency}
      </ScrollView>
    );
  }
  const changed = need?.profile === 'changed' || need?.privateKey === 'changed';
  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      {storageGateIsDraft(lang) ? <Text style={[styles.draft, align]}>{base.draft}</Text> : null}
      <Text style={[styles.title, align]} accessibilityRole="header" maxFontSizeMultiplier={2}>{s.title}</Text>
      <Text style={[styles.body, align]} maxFontSizeMultiplier={2}>{changed ? s.changedBody : s.lostBody}</Text>
      <Text style={[styles.body, align]} maxFontSizeMultiplier={2}>{s.keptBody}</Text>
      <Pressable accessibilityRole="button" onPress={retry} style={styles.button} disabled={busy}>
        <Text style={styles.buttonText} maxFontSizeMultiplier={2}>{base.retry}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={startNew} style={styles.secondary} disabled={busy}>
        <Text style={styles.buttonText} maxFontSizeMultiplier={2}>{s.newIdentity}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => setState('later')} style={styles.secondary} disabled={busy}>
        <Text style={styles.buttonText} maxFontSizeMultiplier={2}>{s.later}</Text>
      </Pressable>
      {emergency}
      {manualReportsEnabled ? (
        <Pressable accessibilityRole="button" onPress={report} style={styles.link}>
          <Text style={styles.linkText} maxFontSizeMultiplier={2}>{base.report}</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  checking: { alignItems: 'center', justifyContent: 'center', paddingVertical: 24 },
  scroll: { flex: 1, backgroundColor: '#101923' },
  content: { flexGrow: 1, paddingHorizontal: 24, paddingVertical: 48, justifyContent: 'center', gap: 18 },
  draft: { fontSize: 13, color: '#F2C94C' },
  title: { fontSize: 22, fontWeight: '700', color: '#F3F8FF' },
  body: { fontSize: 16, lineHeight: 24, color: '#D8E0EB' },
  button: { backgroundColor: '#18776E', paddingHorizontal: 24, paddingVertical: 15, borderRadius: 14, alignItems: 'center' },
  secondary: { backgroundColor: '#3B4A5C', paddingHorizontal: 24, paddingVertical: 15, borderRadius: 14, alignItems: 'center' },
  buttonText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700', textAlign: 'center' },
  sos: { marginTop: 12, padding: 16, borderRadius: 16, backgroundColor: '#3A1518', gap: 12 },
  sosTitle: { fontSize: 19, fontWeight: '700', color: '#FFD7D7' },
  sosButton: { backgroundColor: '#C62828', paddingHorizontal: 24, paddingVertical: 15, borderRadius: 14, alignItems: 'center' },
  link: { alignItems: 'center', paddingVertical: 12 },
  linkText: { color: '#9CC7FF', fontSize: 16, textDecorationLine: 'underline' },
});
