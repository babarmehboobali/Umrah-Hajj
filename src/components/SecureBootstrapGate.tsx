/**
 * P0-A / A3 (owner decisions D1+D2+D3+D6, 2026-12-07). The normal app runtime (radios, queues, onboarding) is mounted
 * only after the protected store opened and every private store hydrated from it. Otherwise chat stays closed with a
 * clear explanation, Retry, the D2 "new protected store" choice when a retry cannot help, a degraded offline SOS that
 * stores nothing (emergency calls), and Report a problem when manual reports are enabled. Nothing here deletes, clears
 * or resets stored data. Text comes from the phone's language (storageGateStrings; drafts are labelled, D6).
 */
import React, { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { useVaultStore } from '@/store/useVaultStore';
import { useRitualStore } from '@/store/useRitualStore';
import { useFriendsStore } from '@/store/useFriendsStore';
import { useFriendChatStore } from '@/features/nearby/useFriendChatStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useChatStore } from '@/store/useChatStore';
import { manualReportsEnabled } from '@/features/technicalReports/runtime';
import {
  canOfferNewProtectedStore, checkSecureBoot, chooseNewProtectedStore, degradedSosNumbers, retrySecureBoot,
  shouldMountApp, storageGateLanguage, storageProblemReport, type SecureBootState,
} from '@/features/secureBoot/secureBoot';
import { storageGateIsDraft, storageGateStrings } from '@/i18n/storageGateStrings';
import { uiIsRTL } from '@/i18n/rtlSync';

/** Every store that holds private data and must hydrate from the protected store before the app runs. */
export const SECURE_BOOT_STORES = [
  useAppStore, useMeshStore, useVaultStore, useRitualStore, useFriendsStore, useFriendChatStore, useMeshLinkStore, useChatStore,
];

export function SecureBootstrapGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SecureBootState>('checking');
  const [generation, setGeneration] = useState(0);
  const [offerNewStore, setOfferNewStore] = useState(false);
  const lang = useMemo(() => storageGateLanguage(), []);
  const s = storageGateStrings(lang);
  const rtl = uiIsRTL(lang);
  const numbers = useMemo(() => degradedSosNumbers(), []);

  useEffect(() => {
    let current = true;
    void checkSecureBoot(SECURE_BOOT_STORES).then((result) => {
      if (!current) return;
      setOfferNewStore(result === 'blocked' && canOfferNewProtectedStore());
      setState(result);
    });
    return () => { current = false; };
  }, [generation]);

  const recheck = useCallback(() => {
    setState('checking');
    setGeneration((x) => x + 1);
  }, []);
  const retry = useCallback(() => {
    retrySecureBoot();
    recheck();
  }, [recheck]);
  const newStore = useCallback(() => {
    Alert.alert(s.newStoreWarnTitle, s.newStoreWarnBody, [
      { text: s.cancel, style: 'cancel' },
      {
        text: s.newStoreConfirm,
        style: 'destructive',
        onPress: () => {
          void chooseNewProtectedStore().then((ok) => {
            if (!ok) Alert.alert(s.newStoreFailed);
            recheck();
          });
        },
      },
    ]);
  }, [s, recheck]);
  const report = useCallback(() => {
    void Share.share({ message: storageProblemReport(Constants.expoConfig?.version) }).catch(() => undefined);
  }, []);

  if (shouldMountApp(state)) return <>{children}</>;
  const align = { textAlign: rtl ? 'right' : 'center', writingDirection: rtl ? 'rtl' : 'ltr' } as const;
  // A4 r3 (owner decision 2026-12-07): emergency calls stay reachable during the checking phase too.
  const emergency = (
    <View style={styles.sos} accessible accessibilityLabel={s.sosTitle}>
      <Text style={[styles.sosTitle, align]} maxFontSizeMultiplier={2}>{s.sosTitle}</Text>
      <Text style={[styles.body, align]} maxFontSizeMultiplier={2}>{s.sosBody}</Text>
      {numbers.map((n) => (
        <Pressable key={n} accessibilityRole="button" onPress={() => void Linking.openURL(`tel:${n}`)} style={styles.sosButton}>
          <Text style={styles.buttonText} maxFontSizeMultiplier={2}>{s.call.replace('{number}', n)}</Text>
        </Pressable>
      ))}
    </View>
  );
  if (state === 'checking') {
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={styles.root} accessible accessibilityLabel={s.checking}>
          <ActivityIndicator size="large" color="#58D4C5" />
          <Text style={[styles.title, align]} maxFontSizeMultiplier={2}>{s.checking}</Text>
        </View>
        {emergency}
      </ScrollView>
    );
  }
  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      {storageGateIsDraft(lang) ? <Text style={[styles.draft, align]}>{s.draft}</Text> : null}
      <Text style={[styles.title, align]} accessibilityRole="header" maxFontSizeMultiplier={2}>{s.title}</Text>
      {/* A4 r3: when a retry can help (locked, or the 15 s threshold passed), say it is temporary (never data loss). */}
      {offerNewStore ? null : <Text style={[styles.body, align]} maxFontSizeMultiplier={2}>{s.temporary}</Text>}
      <Text style={[styles.body, align]} maxFontSizeMultiplier={2}>{s.body}</Text>
      {offerNewStore ? <Text style={[styles.body, align]} maxFontSizeMultiplier={2}>{s.recoveryBody}</Text> : null}
      <Pressable accessibilityRole="button" onPress={retry} style={styles.button}>
        <Text style={styles.buttonText} maxFontSizeMultiplier={2}>{s.retry}</Text>
      </Pressable>
      {offerNewStore ? (
        <Pressable accessibilityRole="button" onPress={newStore} style={styles.secondary}>
          <Text style={styles.buttonText} maxFontSizeMultiplier={2}>{s.newStore}</Text>
        </Pressable>
      ) : null}
      {emergency}
      {manualReportsEnabled ? (
        <Pressable accessibilityRole="button" onPress={report} style={styles.link}>
          <Text style={styles.linkText} maxFontSizeMultiplier={2}>{s.report}</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: 'center', justifyContent: 'center', gap: 20, paddingVertical: 24 },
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
