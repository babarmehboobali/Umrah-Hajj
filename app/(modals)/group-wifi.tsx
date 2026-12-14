/**
 * v11.2 range — Group Wi-Fi: the leader (Android 8+) starts an offline LocalOnlyHotspot and shows a WIFI: QR code;
 * others join by scanning it with their camera (iPhone and Android) or in-app on Android 10+. The mesh then also runs
 * over LAN UDP 41447. No internet, no new wire format. iPhones cannot host (shown honestly).
 */
import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, Platform, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import QRCode from 'react-native-qrcode-svg';
import { router } from 'expo-router';
import { KeyboardSafeView } from '@/components/ui';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { UmrahP2PBridge, type RadioCapabilities } from '@modules/umrah-p2p-bridge';
import { formatWifiQrPayload, parseWifiQrPayload } from '@/engines/HotspotQr';
import { t, isRtlLanguage } from '@/i18n/translations';
import { closeUtilityFlow } from '@/ads';

interface HostState {
  ssid: string;
  passphrase: string;
  qr: string;
}

export default function GroupWifiModal() {
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const isIos = Platform.OS === 'ios';
  const [caps, setCaps] = useState<RadioCapabilities | null>(null);
  const [host, setHost] = useState<HostState | null>(null);
  const [busy, setBusy] = useState(false);
  const [hostError, setHostError] = useState<string | null>(null);
  const [joinText, setJoinText] = useState('');
  const [joinPass, setJoinPass] = useState('');
  const [joinStatus, setJoinStatus] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);

  useEffect(() => {
    void UmrahP2PBridge.getRadioCapabilities().then(setCaps);
    void UmrahP2PBridge.getLinks().then((l) => setJoined(Boolean(l?.hotspotJoined)));
  }, []);

  // After "pending" (system dialog on screen), watch for the link for up to a minute.
  const [pendingSince, setPendingSince] = useState<number | null>(null);
  useEffect(() => {
    if (pendingSince === null) return;
    const timer = setInterval(() => {
      void UmrahP2PBridge.getLinks().then((l) => {
        if (l?.hotspotJoined) {
          setJoined(true);
          setJoinStatus(strings.groupWifiJoined);
          setPendingSince(null);
        } else if (Date.now() - pendingSince > 60_000) {
          setJoinStatus(strings.groupWifiJoinFailed);
          setPendingSince(null);
        }
      });
    }, 2000);
    return () => clearInterval(timer);
  }, [pendingSince, strings.groupWifiJoined, strings.groupWifiJoinFailed]);

  const canHost = !isIos && caps?.localOnlyHotspot === true;
  const canJoinInApp = !isIos && caps?.hotspotJoin === true;

  const startHost = async () => {
    setBusy(true);
    setHostError(null);
    const r = await UmrahP2PBridge.startLocalHotspot();
    setBusy(false);
    if (r.ok && r.ssid) {
      const pass = r.passphrase ?? '';
      let qr = r.qrPayload ?? '';
      try {
        qr = formatWifiQrPayload(r.ssid, pass);
      } catch {
        /* keep the native QR text */
      }
      setHost({ ssid: r.ssid, passphrase: pass, qr });
    } else {
      setHostError(r.error?.startsWith('permission') ? strings.groupWifiPermissionMissing : strings.groupWifiStartFailed);
    }
  };

  const stopHost = async () => {
    await UmrahP2PBridge.stopLocalHotspot();
    setHost(null);
  };

  const join = async () => {
    const parsed = parseWifiQrPayload(joinText);
    const ssid = parsed?.ssid ?? joinText.trim();
    const pass = parsed ? parsed.passphrase : joinPass;
    if (!ssid) {
      setJoinStatus(strings.groupWifiMissingName);
      return;
    }
    setBusy(true);
    const r = await UmrahP2PBridge.joinLocalHotspot(ssid, pass);
    setBusy(false);
    if (r.state === 'joined') {
      setJoined(true);
      setJoinStatus(strings.groupWifiJoined);
    } else if (r.state === 'pending') {
      setJoinStatus(strings.groupWifiPending);
      setPendingSince(Date.now());
    } else if (r.state === 'unsupported') {
      setJoinStatus(strings.groupWifiJoinOld);
    } else {
      setJoinStatus(strings.groupWifiJoinFailed);
    }
  };

  const leave = async () => {
    await UmrahP2PBridge.leaveLocalHotspot();
    setJoined(false);
    setJoinStatus(null);
  };

  const ta = rtl ? styles.textRight : null;

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardSafeView bottomInsetApplied>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <View style={[styles.row, rtl && styles.rowReverse]}>
            <Text style={[styles.title, ta]} allowFontScaling>{strings.groupWifiTitle}</Text>
            <TouchableOpacity
              onPress={() => { router.back(); closeUtilityFlow(); }}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={strings.groupWifiDone}
              style={styles.closeBtn}
            >
              <Text style={styles.close} allowFontScaling>{strings.groupWifiDone}</Text>
            </TouchableOpacity>
          </View>
          <Text style={[styles.sub, ta]} allowFontScaling>{strings.groupWifiIntro}</Text>

          {/* Leader: host */}
          <View style={styles.card}>
            <Text style={[styles.cardLabel, ta]} allowFontScaling>{strings.groupWifiHostTitle}</Text>
            {isIos || (caps && !caps.localOnlyHotspot) ? (
              <Text style={[styles.note, ta]} allowFontScaling>{isIos ? strings.groupWifiHostIos : strings.rangeCapNo}</Text>
            ) : host ? (
              <>
                <View style={styles.qrWrap} accessible accessibilityLabel={strings.groupWifiScanHint}>
                  <QRCode value={host.qr} size={210} backgroundColor="#FFFFFF" color={PlatinumTheme.colors.inkOnGold} />
                </View>
                <Text style={[styles.note, ta]} allowFontScaling>{strings.groupWifiScanHint}</Text>
                <Text style={[styles.kv, ta]} allowFontScaling selectable>{`${strings.groupWifiName}: ${host.ssid}`}</Text>
                <Text style={[styles.kv, ta]} allowFontScaling selectable>{`${strings.groupWifiPassword}: ${host.passphrase}`}</Text>
                <Text style={[styles.note, ta]} allowFontScaling>{strings.groupWifiBatteryNote}</Text>
                <TouchableOpacity style={styles.secondaryBtn} onPress={() => void stopHost()} accessibilityRole="button" accessibilityLabel={strings.groupWifiStop}>
                  <Text style={styles.secondaryTxt} allowFontScaling>{strings.groupWifiStop}</Text>
                </TouchableOpacity>
              </>
            ) : (
              <TouchableOpacity
                style={[styles.primaryBtn, (!canHost || busy) && styles.disabled]}
                disabled={!canHost || busy}
                onPress={() => void startHost()}
                accessibilityRole="button"
                accessibilityLabel={strings.groupWifiStart}
              >
                {busy ? <ActivityIndicator color="#052E16" /> : <Text style={styles.primaryTxt} allowFontScaling>{strings.groupWifiStart}</Text>}
              </TouchableOpacity>
            )}
            {hostError && <Text style={[styles.error, ta]} allowFontScaling>{hostError}</Text>}
          </View>

          {/* Member: join */}
          <View style={styles.card}>
            <Text style={[styles.cardLabel, ta]} allowFontScaling>{strings.groupWifiJoinTitle}</Text>
            {isIos ? (
              <Text style={[styles.note, ta]} allowFontScaling>{strings.groupWifiJoinIos}</Text>
            ) : joined ? (
              <>
                <Text style={[styles.ok, ta]} allowFontScaling>{strings.groupWifiJoined}</Text>
                <TouchableOpacity style={styles.secondaryBtn} onPress={() => void leave()} accessibilityRole="button" accessibilityLabel={strings.groupWifiLeave}>
                  <Text style={styles.secondaryTxt} allowFontScaling>{strings.groupWifiLeave}</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <TextInput
                  style={[styles.input, ta]}
                  value={joinText}
                  onChangeText={setJoinText}
                  placeholder={strings.groupWifiPastePlaceholder}
                  placeholderTextColor={PlatinumTheme.colors.textSecondary}
                  autoCapitalize="none"
                  autoCorrect={false}
                  accessibilityLabel={strings.groupWifiName}
                />
                {!joinText.trim().toUpperCase().startsWith('WIFI:') && (
                  <TextInput
                    style={[styles.input, ta]}
                    value={joinPass}
                    onChangeText={setJoinPass}
                    placeholder={strings.groupWifiPasswordPlaceholder}
                    placeholderTextColor={PlatinumTheme.colors.textSecondary}
                    autoCapitalize="none"
                    autoCorrect={false}
                    secureTextEntry
                    accessibilityLabel={strings.groupWifiPassword}
                  />
                )}
                <TouchableOpacity
                  style={[styles.primaryBtn, (!canJoinInApp || busy) && styles.disabled]}
                  disabled={!canJoinInApp || busy}
                  onPress={() => void join()}
                  accessibilityRole="button"
                  accessibilityLabel={strings.groupWifiJoin}
                >
                  <Text style={styles.primaryTxt} allowFontScaling>{strings.groupWifiJoin}</Text>
                </TouchableOpacity>
                {caps && !caps.hotspotJoin && <Text style={[styles.note, ta]} allowFontScaling>{strings.groupWifiJoinOld}</Text>}
              </>
            )}
            {joinStatus && !joined && <Text style={[styles.note, ta]} allowFontScaling>{joinStatus}</Text>}
            {!isIos && (
              <TouchableOpacity style={styles.secondaryBtn} onPress={() => void UmrahP2PBridge.openWifiSettings()} accessibilityRole="button" accessibilityLabel={strings.groupWifiOpenSettings}>
                <Text style={styles.secondaryTxt} allowFontScaling>{strings.groupWifiOpenSettings}</Text>
              </TouchableOpacity>
            )}
          </View>
        </ScrollView>
      </KeyboardSafeView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 16, gap: 16, paddingBottom: 32 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  rowReverse: { flexDirection: 'row-reverse' },
  textRight: { textAlign: 'right' },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 18, fontWeight: '700', lineHeight: 26 },
  closeBtn: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'center' },
  close: { color: PlatinumTheme.colors.gold, fontSize: 15, fontWeight: '700', lineHeight: 22 },
  sub: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, lineHeight: 19 },
  card: { backgroundColor: PlatinumTheme.colors.surface, borderRadius: 20, padding: 14, borderWidth: PlatinumTheme.shape.cardBorder, borderColor: PlatinumTheme.colors.border, gap: 10 },
  cardLabel: { color: PlatinumTheme.colors.gold, fontSize: 12, fontWeight: '700', lineHeight: 18 },
  note: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, lineHeight: 19 },
  ok: { color: PlatinumTheme.colors.emerald, fontSize: 14, fontWeight: '700', lineHeight: 20 },
  error: { color: '#F87171', fontSize: 13, fontWeight: '700', lineHeight: 19 },
  kv: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700', lineHeight: 20 },
  qrWrap: { alignSelf: 'center', backgroundColor: '#FFFFFF', padding: 12, borderRadius: 14 },
  input: { backgroundColor: PlatinumTheme.colors.surfaceElevated, color: PlatinumTheme.colors.textStrong, borderRadius: 14, paddingHorizontal: 12, minHeight: 48, fontSize: 15, borderWidth: 1, borderColor: PlatinumTheme.colors.border },
  primaryBtn: { backgroundColor: PlatinumTheme.colors.emerald, borderRadius: 14, minHeight: 52, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 14 },
  primaryTxt: { color: '#052E16', fontSize: 16, fontWeight: '700', lineHeight: 22, textAlign: 'center' },
  secondaryBtn: { backgroundColor: PlatinumTheme.colors.surfaceElevated, borderRadius: 14, minHeight: 48, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12 },
  secondaryTxt: { color: PlatinumTheme.colors.cyan, fontSize: 14, fontWeight: '700', lineHeight: 20, textAlign: 'center' },
  disabled: { opacity: 0.5 },
});
