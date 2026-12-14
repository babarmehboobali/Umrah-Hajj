import React, { useEffect, useState } from 'react';
import { PermissionsAndroid, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import QRCode from 'react-native-qrcode-svg';

type Installer = { sizeBytes: number; sha256: string; certificate: string; version: string };
type Ready = { state: 'ready'; url: string; ssid?: string; password?: string; wifiQr?: string };
type ShareEvent = Ready | { state: 'starting' | 'expired' | 'stopped' | 'error'; message?: string }
  | { state: 'progress'; bytes: number };
type OfflineInstall = {
  enabled(): boolean;
  prepare(): Promise<Installer>;
  start(mode: 'hotspot' | 'wifi'): Promise<void>;
  stop(): Promise<void>;
  systemShare(): Promise<void>;
  addListener(event: 'onOfflineShareEvent', handler: (value: ShareEvent) => void): { remove(): void };
};
const native = Platform.OS === 'android' && process.env.EXPO_PUBLIC_SMARTPATH_FRIENDS_SHARE === '1'
  ? requireOptionalNativeModule<OfflineInstall>('AstraOfflineInstall') : null;

export function OfflineAppShare() {
  if (!native?.enabled()) return null;
  return <SharePanel native={native} />;
}

function SharePanel({ native }: { native: OfflineInstall }) {
  const [installer, setInstaller] = useState<Installer>();
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState<Ready>();
  const [starting, setStarting] = useState(false);
  const [written, setWritten] = useState(0);
  const [message, setMessage] = useState('');
  useEffect(() => {
    const subscription = native.addListener('onOfflineShareEvent', (event) => {
      if (event.state === 'ready') {
        setStarting(false);
        setSession(event);
        setWritten(0);
      } else if (event.state === 'progress') {
        setWritten(event.bytes);
      } else if (event.state === 'starting') {
        setStarting(true);
      } else {
        setSession(undefined);
        setStarting(false);
        if (event.state === 'expired') setMessage('The download link expired. Start a new session to share again.');
        else if (event.state === 'error') setMessage(event.message ?? 'Local sharing could not start.');
      }
    });
    return () => {
      subscription.remove();
      void native.stop().catch(() => {});
    };
  }, [native]);

  async function run(operation: () => Promise<unknown>) {
    setBusy(true);
    setMessage('');
    try { await operation(); }
    catch { setMessage('The verified installer or selected sharing option is unavailable.'); }
    finally { setBusy(false); }
  }

  async function start(mode: 'hotspot' | 'wifi') {
    if (mode === 'hotspot') {
      const permission = Number(Platform.Version) >= 33
        ? PermissionsAndroid.PERMISSIONS.NEARBY_WIFI_DEVICES
        : PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION;
      const result = await PermissionsAndroid.request(permission);
      if (result !== PermissionsAndroid.RESULTS.GRANTED) {
        setMessage('Wi-Fi permission was denied. You can still use the Android share menu.');
        return;
      }
    }
    await native.start(mode);
  }

  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.title}>Share App Offline</Text>
      <Text style={styles.body}>Share this Friends QA installer with someone you trust. Android will ask them to review and approve installation. It opens a separate QA app with its own chats and identity.</Text>
      {!installer ? (
        <Action label={busy ? 'Checking installer…' : 'Check this installer'} disabled={busy}
          onPress={() => void run(async () => setInstaller(await native.prepare()))} />
      ) : (
        <>
          <Text style={styles.body}>Friends QA {installer.version} · {(installer.sizeBytes / 1048576).toFixed(1)} MiB</Text>
          <Text selectable style={styles.data}>SHA-256 {installer.sha256}</Text>
          {session ? (
            <>
              {session.wifiQr ? (
                <>
                  <Text style={styles.heading}>1. Join the temporary Wi-Fi</Text>
                  <View accessible accessibilityLabel="Wi-Fi connection QR" style={styles.qr}><QRCode value={session.wifiQr} size={170} /></View>
                  <Text selectable style={styles.body}>Network {session.ssid}{'\n'}Password {session.password}</Text>
                </>
              ) : <Text style={styles.heading}>1. Connect both phones to the same Wi-Fi</Text>}
              <Text style={styles.heading}>2. Open the download page</Text>
              <View accessible accessibilityLabel="Download page QR" style={styles.qr}><QRCode value={session.url} size={170} /></View>
              <Text selectable style={styles.data}>{session.url}</Text>
              <Text style={styles.body}>Scan with the receiving phone’s camera or enter the link in its browser. Keep this screen open. The session expires after 10 minutes.</Text>
              <Text accessibilityLiveRegion="polite" style={styles.body}>{(written / 1048576).toFixed(1)} MiB written to downloads</Text>
              <Action label="Stop sharing" onPress={() => void run(() => native.stop())} />
            </>
          ) : starting ? (
            <>
              <Text accessibilityLiveRegion="polite" style={styles.body}>Starting local sharing…</Text>
              <Action label="Cancel" onPress={() => void run(() => native.stop())} />
            </>
          ) : (
            <>
              <Action label="Start temporary Wi-Fi hotspot" disabled={busy} onPress={() => void run(() => start('hotspot'))} />
              <Action label="Share on the same Wi-Fi" disabled={busy} onPress={() => void run(() => start('wifi'))} />
              <Action label="Open Android share menu" disabled={busy} onPress={() => void run(() => native.systemShare())} />
              <Text style={styles.body}>Quick Share, Bluetooth or saving to Files may be offered by Android on some phones.</Text>
            </>
          )}
        </>
      )}
      {message ? <Text accessibilityLiveRegion="polite" style={styles.body}>{message}</Text> : null}
    </View>
  );
}
function Action({ label, disabled, onPress }: { label: string; disabled?: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={[styles.button, disabled && styles.disabled]}><Text style={styles.buttonText}>{label}</Text></Pressable>;
}
const styles = StyleSheet.create({
  panel: { marginTop: 18, padding: 16, alignSelf: 'stretch', backgroundColor: '#f3f7fb', borderRadius: 14, gap: 10 },
  title: { color: '#142b41', fontSize: 20, fontWeight: '700' },
  heading: { color: '#142b41', fontSize: 16, fontWeight: '700' },
  body: { color: '#1d364e', fontSize: 14, lineHeight: 20 },
  data: { color: '#1d364e', fontSize: 13 },
  qr: { backgroundColor: '#fff', padding: 12, alignSelf: 'center' },
  button: { backgroundColor: '#174a78', borderRadius: 10, minHeight: 48, padding: 12, justifyContent: 'center' },
  buttonText: { color: '#fff', fontWeight: '600', textAlign: 'center' },
  disabled: { opacity: 0.6 },
});
