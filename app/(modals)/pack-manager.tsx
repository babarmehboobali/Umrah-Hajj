import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Switch, Alert, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import * as FileSystem from 'expo-file-system/legacy';
import * as Network from 'expo-network';
import Constants from 'expo-constants';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { includedOfflinePacks, sha256File } from '@/engines/OfflinePackManager';
import {
  PACK_MANIFEST_URL,
  PLANNED_PACKS,
  verifyPackManifest,
  downloadBlockReason,
  formatBytes,
  isOlder,
  getLocalizedPlannedPack,
  getLocalizedBlockReason,
  type PackEntry,
  type NetKind,
} from '@/engines/packCatalog';
import { usePackStore } from '@/store/usePackStore';
import { useAppStore } from '@/store/useAppStore';
import { recitationClaim, recitationRecordingsBundled } from '@/features/dua/recitationClaims';
import { audioVoiceEngine } from '@/engines/AudioVoiceEngine';
import { t, isRtlLanguage } from '@/i18n/translations';
import { closeUtilityFlow } from '@/ads';
import { BannerAdSlot } from '@/components/ads/BannerAdSlot';

type Live = { pct: number; phase: 'downloading' | 'verifying' };
const PACK_DIR = `${FileSystem.documentDirectory ?? ''}packs/`;

async function netKind(): Promise<NetKind> {
  try {
    const s = await Network.getNetworkStateAsync();
    if (!s.isConnected || s.isInternetReachable === false) return 'none';
    if (s.type === Network.NetworkStateType.WIFI || s.type === Network.NetworkStateType.ETHERNET) return 'wifi';
    if (s.type === Network.NetworkStateType.CELLULAR) return 'cellular';
    return 'other';
  } catch {
    return 'other';
  }
}

/**
 * v10.2 Pack Store. Included content + FREE downloadable packs from smartpathapps.com/packs/manifest.json.
 * Wi-Fi only (default ON), pause / resume, SHA-256 check of the downloaded FILE, storage used, delete.
 * If the manifest is not hosted yet, the planned packs show as "Not yet available" — never a fake download.
 */
export default function PackStoreModal() {
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);

  const { wifiOnly, setWifiOnly, installed, paused, markInstalled, remove, setPaused } = usePackStore();
  const [manifest, setManifest] = useState<PackEntry[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [free, setFree] = useState<number | null>(null);
  const [live, setLive] = useState<Record<string, Live>>({});
  const jobs = useRef<Record<string, { download: FileSystem.DownloadResumable; version: string }>>({});
  const starting = useRef(new Set<string>());

  const close = () => {
    router.back();
    closeUtilityFlow();
  };

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setFree(await FileSystem.getFreeDiskStorageAsync());
    } catch {
      setFree(null);
    }
    const appVersion = Constants.expoConfig?.version;
    const key: unknown = Constants.expoConfig?.extra?.packCatalogSigningKey;
    if (typeof key !== 'string' || !/^[0-9a-f]{64}$/.test(key) || !appVersion) {
      setManifest(null);
      setLoading(false);
      return;
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    try {
      const res = await fetch(PACK_MANIFEST_URL, { signal: ctl.signal, headers: { Accept: 'application/json' } });
      const manifest = res.ok ? verifyPackManifest(await res.json(), key, appVersion) : null;
      setManifest(manifest?.packs.length ? manifest.packs : null);
    } catch {
      setManifest(null);
    } finally {
      clearTimeout(timer);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const running = jobs.current;
    return () => {
      // Leaving the screen pauses running downloads so they can resume later.
      for (const [id, { download, version }] of Object.entries(running)) {
        void download.pauseAsync().then((r) => {
          if (r?.resumeData) setPaused(id, { version, resumeData: r.resumeData });
        }).catch(() => {});
      }
    };
  }, [refresh, setPaused]);

  const usedBytes = Object.values(installed).reduce((a, p) => a + p.sizeBytes, 0);

  const start = async (p: PackEntry) => {
    if (starting.current.has(p.id)) return;
    starting.current.add(p.id);
    try {
      const [net, currentFree] = await Promise.all([netKind(), FileSystem.getFreeDiskStorageAsync()]);
      const currentWifiOnly = usePackStore.getState().wifiOnly;
      const block = downloadBlockReason(net, currentWifiOnly, currentFree, p.sizeBytes);
      if (block) {
        const localizedBlock = getLocalizedBlockReason(net, currentWifiOnly, currentFree, p.sizeBytes, strings);
        Alert.alert(strings.packDownloadAlertTitle, localizedBlock ?? block, [{ text: strings.okBtn }]);
        return;
      }
      const info = await FileSystem.getInfoAsync(PACK_DIR);
      if (!info.exists) await FileSystem.makeDirectoryAsync(PACK_DIR, { intermediates: true });
      const dest = `${PACK_DIR}${p.id}-${p.version}.pack`;
      const onProg = (d: FileSystem.DownloadProgressData) => {
        const pct = Math.min(99, Math.round(d.totalBytesWritten / p.sizeBytes * 100));
        setLive((s) => ({ ...s, [p.id]: { pct, phase: 'downloading' } }));
      };
      const saved = usePackStore.getState().paused[p.id];
      // Old clients saved serialized state. Start those downloads cleanly with the current verified URL.
      const resume = saved?.version === p.version && !saved.resumeData.startsWith('{') ? saved.resumeData : undefined;
      const job = FileSystem.createDownloadResumable(p.url, dest, {}, onProg, resume);
      jobs.current[p.id] = { download: job, version: p.version };
      setLive((s) => ({ ...s, [p.id]: { pct: 0, phase: 'downloading' } }));
      const res = resume ? await job.resumeAsync() : await job.downloadAsync();
      delete jobs.current[p.id];
      if (!res?.uri) return; // paused
      setLive((s) => ({ ...s, [p.id]: { pct: 0, phase: 'verifying' } }));
      const file = await FileSystem.getInfoAsync(dest);
      const hash = file.exists && !file.isDirectory && file.size === p.sizeBytes && res.status >= 200 && res.status < 300
        ? await sha256File(dest, (pct) => setLive((s) => ({ ...s, [p.id]: { pct, phase: 'verifying' } })))
        : '';
      if (hash !== p.sha256) {
        await FileSystem.deleteAsync(dest, { idempotent: true });
        setPaused(p.id, null);
        Alert.alert(strings.packDownloadAlertTitle, strings.packChecksumFailedMsg, [{ text: strings.okBtn }]);
      } else {
        markInstalled({ id: p.id, version: p.version, path: dest, sizeBytes: p.sizeBytes, sha256: hash, installedMs: Date.now() });
      }
    } catch {
      Alert.alert(strings.packDownloadAlertTitle, strings.packDownloadStoppedMsg, [{ text: strings.okBtn }]);
    } finally {
      starting.current.delete(p.id);
      delete jobs.current[p.id];
      setLive((s) => {
        const n = { ...s };
        delete n[p.id];
        return n;
      });
      void refresh();
    }
  };

  const pause = async (p: PackEntry) => {
    const job = jobs.current[p.id];
    if (!job) return;
    try {
      const result = await job.download.pauseAsync();
      if (result?.resumeData) setPaused(p.id, { version: job.version, resumeData: result.resumeData });
    } catch {
      return;
    }
    delete jobs.current[p.id];
    setLive((s) => {
      const n = { ...s };
      delete n[p.id];
      return n;
    });
  };

  const del = (id: string, title: string) => {
    Alert.alert(
      strings.packDeleteConfirmTitle,
      strings.packDeleteConfirmMsg.replace('{title}', title),
      [
        { text: strings.cancel, style: 'cancel' },
        {
          text: strings.deleteBtn,
          style: 'destructive',
          onPress: async () => {
            const ip = usePackStore.getState().installed[id];
            if (ip) await FileSystem.deleteAsync(ip.path, { idempotent: true }).catch(() => {});
            remove(id);
            void refresh();
          },
        },
      ]
    );
  };

  const rowDir = rtl ? styles.rowReverse : styles.row;
  const textAlignStyle = { textAlign: rtl ? ('right' as const) : ('left' as const) };

  const storageText = free !== null
    ? strings.packStorageUsedWithFree
        .replace('{used}', formatBytes(usedBytes))
        .replace('{free}', formatBytes(free))
    : strings.packStorageUsedOnly.replace('{used}', formatBytes(usedBytes));

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={rowDir}>
          <Text allowFontScaling style={[styles.title, textAlignStyle]}>{strings.packStoreTitle}</Text>
          <TouchableOpacity
            onPress={close}
            style={styles.touchTarget}
            accessibilityRole="button"
            accessibilityLabel={strings.done}
          >
            <Text allowFontScaling style={styles.close}>{strings.done}</Text>
          </TouchableOpacity>
        </View>
        <Text allowFontScaling style={[styles.sub, textAlignStyle]}>{strings.packStoreSubtitle}</Text>

        <View style={styles.card}>
          <View style={rowDir}>
            <Text allowFontScaling style={[styles.packTitle, textAlignStyle]}>{strings.packWifiOnly}</Text>
            <Switch
              value={wifiOnly}
              onValueChange={setWifiOnly}
              accessibilityLabel={strings.packWifiOnly}
            />
          </View>
          <Text allowFontScaling style={[styles.sub, textAlignStyle]}>{storageText}</Text>
        </View>

        <Text allowFontScaling style={[styles.section, textAlignStyle]}>{strings.packIncludedSection}</Text>
        {/* ISL fix r5 (CR-R5-1): the recordings card only when the recordings are bundled. */}
        {includedOfflinePacks(recitationRecordingsBundled((id) => audioVoiceEngine.hasDuaAudio(id))).map((p) => {
          const localizedTitle = (p as unknown as { titleKey?: keyof typeof strings }).titleKey
            ? strings[(p as unknown as { titleKey: keyof typeof strings }).titleKey]
            : p.title;
          const localizedSubtitle = (p as unknown as { subtitleKey?: keyof typeof strings }).subtitleKey
            ? strings[(p as unknown as { subtitleKey: keyof typeof strings }).subtitleKey]
            : p.subtitle;
          return (
            <View key={p.id} style={styles.card}>
              <View style={rowDir}>
                <Text allowFontScaling style={[styles.packTitle, textAlignStyle]}>{localizedTitle}</Text>
                <Text allowFontScaling style={styles.sizeTag}>
                  {strings.packSizeMb.replace('{size}', String(p.sizeMb))}
                </Text>
              </View>
              <Text allowFontScaling style={[styles.sub, textAlignStyle]}>{localizedSubtitle}</Text>
              <Text allowFontScaling style={[styles.inst, textAlignStyle]}>{strings.packIncludedBadge}</Text>
            </View>
          );
        })}

        <Text allowFontScaling style={[styles.section, textAlignStyle]}>{strings.packFreeDownloadsSection}</Text>
        {loading ? <ActivityIndicator color={PlatinumTheme.colors.gold} accessibilityLabel={strings.loadingA11y} /> : null}
        {!loading && manifest
          ? manifest.map((p) => {
              const ip = installed[p.id];
              const l = live[p.id];
              const needsUpdate = ip && isOlder(ip.version, p.version);
              const progressLabel = l
                ? (l.phase === 'verifying' ? strings.packVerifyingPct : strings.packDownloadingPct).replace('{pct}', String(l.pct))
                : '';
              const actionLabel = needsUpdate
                ? strings.packUpdateBtn
                : paused[p.id]?.version === p.version
                  ? strings.packResumeBtn
                  : strings.packDownloadBtn.replace('{size}', formatBytes(p.sizeBytes));
              return (
                <View key={p.id} style={styles.card}>
                  <View style={rowDir}>
                    <Text allowFontScaling style={[styles.packTitle, textAlignStyle]}>{p.title}</Text>
                    <Text allowFontScaling style={styles.sizeTag}>{formatBytes(p.sizeBytes)}</Text>
                  </View>
                  <Text allowFontScaling style={[styles.sub, textAlignStyle]}>{p.description}</Text>
                  {p.contents.map((c) => (
                    <Text key={c} allowFontScaling style={[styles.bullet, textAlignStyle]}>• {c}</Text>
                  ))}
                  <Text allowFontScaling style={[styles.lic, textAlignStyle]}>
                    {strings.packLicenceWithVersion
                      .replace('{license}', p.license)
                      .replace('{version}', p.version)}
                  </Text>
                  {l ? (
                    <>
                      <View style={styles.track}><View style={[styles.fill, { width: `${l.pct}%` }]} /></View>
                      <View style={rowDir}>
                        <Text allowFontScaling style={[styles.sub, textAlignStyle]}>{progressLabel}</Text>
                        {l.phase === 'downloading' ? (
                          <TouchableOpacity
                            style={styles.btn}
                            onPress={() => void pause(p)}
                            accessibilityRole="button"
                            accessibilityLabel={strings.packPauseBtn}
                          >
                            <Text allowFontScaling style={styles.btnTxt}>{strings.packPauseBtn}</Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    </>
                  ) : ip && !needsUpdate ? (
                    <View style={rowDir}>
                      <Text allowFontScaling style={[styles.inst, textAlignStyle]}>{strings.packInstalledBadge}</Text>
                      <TouchableOpacity
                        style={styles.btnDel}
                        onPress={() => del(p.id, p.title)}
                        accessibilityRole="button"
                        accessibilityLabel={strings.deleteBtn}
                      >
                        <Text allowFontScaling style={styles.btnDelTxt}>{strings.deleteBtn}</Text>
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <TouchableOpacity
                      style={styles.btnWide}
                      onPress={() => void start(p)}
                      accessibilityRole="button"
                      accessibilityLabel={actionLabel}
                    >
                      <Text allowFontScaling style={styles.btnTxt}>{actionLabel}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              );
            })
          : null}
        {!loading && !manifest ? (
          <>
            <Text allowFontScaling style={[styles.note, textAlignStyle]}>{strings.packNotYetAvailableNote}</Text>
            {PLANNED_PACKS.map((p) => {
              const lp = getLocalizedPlannedPack(p, strings);
              return (
                <View key={p.id} style={[styles.card, { opacity: 0.6 }]}>
                  <View style={rowDir}>
                    <Text allowFontScaling style={[styles.packTitle, textAlignStyle]}>{lp.title}</Text>
                    <Text allowFontScaling style={styles.sizeTag}>≈{formatBytes(p.sizeBytes)}</Text>
                  </View>
                  <Text allowFontScaling style={[styles.sub, textAlignStyle]}>{lp.description}</Text>
                  <Text allowFontScaling style={[styles.lic, textAlignStyle]}>
                    {strings.packLicenceOnly.replace('{license}', p.license)}
                  </Text>
                  <Text allowFontScaling style={[styles.soon, textAlignStyle]}>{strings.packNotYetAvailableBadge}</Text>
                </View>
              );
            })}
            <TouchableOpacity
              style={styles.btnWide}
              onPress={() => void refresh()}
              accessibilityRole="button"
              accessibilityLabel={strings.packCheckAgainBtn}
            >
              <Text allowFontScaling style={styles.btnTxt}>{strings.packCheckAgainBtn}</Text>
            </TouchableOpacity>
          </>
        ) : null}
        <Text allowFontScaling style={[styles.attr, textAlignStyle]}>{recitationClaim('packAttribution', language, recitationRecordingsBundled((id) => audioVoiceEngine.hasDuaAudio(id)))}</Text>
      </ScrollView>
      <BannerAdSlot />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 18, gap: 16 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  rowReverse: { flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  touchTarget: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'center' },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 18, lineHeight: 24, fontWeight: '700', flexShrink: 1 },
  section: { color: PlatinumTheme.colors.gold, fontSize: 13, lineHeight: 18, fontWeight: '700', marginTop: 6, },
  close: { color: PlatinumTheme.colors.gold, fontSize: 15, lineHeight: 20, fontWeight: '700', padding: 6 },
  card: { backgroundColor: PlatinumTheme.colors.surface, borderRadius: 16, padding: 14, borderWidth: PlatinumTheme.shape.cardBorder, borderColor: PlatinumTheme.colors.border, gap: 6 },
  packTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 15, lineHeight: 21, fontWeight: '700', flex: 1, flexShrink: 1 },
  sizeTag: { color: PlatinumTheme.colors.cyan, fontSize: 12, lineHeight: 17, fontWeight: '700' },
  sub: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 18, flexShrink: 1 },
  bullet: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 18 },
  lic: { color: PlatinumTheme.colors.textMuted, fontSize: 11, lineHeight: 16 },
  inst: { color: PlatinumTheme.colors.emerald, fontSize: 12, lineHeight: 17, fontWeight: '700' },
  soon: { color: PlatinumTheme.colors.amber, fontSize: 12, lineHeight: 17, fontWeight: '700' },
  note: { color: PlatinumTheme.colors.textPrimary, fontSize: 13, lineHeight: 20 },
  track: { height: 8, borderRadius: 4, backgroundColor: PlatinumTheme.colors.surfaceElevated, overflow: 'hidden' },
  fill: { height: 8, backgroundColor: PlatinumTheme.colors.gold },
  btn: { backgroundColor: PlatinumTheme.colors.gold, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  btnWide: { backgroundColor: PlatinumTheme.colors.gold, borderRadius: 12, minHeight: 48, paddingHorizontal: 14, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
  btnTxt: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '700', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  btnDel: { borderWidth: 1, borderColor: PlatinumTheme.colors.danger, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  btnDelTxt: { color: PlatinumTheme.colors.danger, fontWeight: '700', fontSize: 13, lineHeight: 18 },
  attr: { color: PlatinumTheme.colors.textSecondary, fontSize: 11, lineHeight: 15, marginTop: 6 },
});
