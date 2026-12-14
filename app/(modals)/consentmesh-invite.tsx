import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Button, Platform, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as DocumentPicker from 'expo-document-picker';
import { File, FileMode, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import QRCode from 'react-native-qrcode-svg';
import { UmrahP2PBridge } from '@modules/umrah-p2p-bridge';
import { RelayConsentPanel } from '@/features/consentMesh/RelayConsentPanel';
import { consentMeshEnabled } from '@/features/consentMesh/flags';
import { confirmInvitation, createInvitation, declineInvitation, previewInvitation } from '@/features/consentMesh/invitations';
import { invitationDigest, MAX_INVITE_LENGTH, verifyInvitation, type InviteClaims } from '@/features/consentMesh/invitationWire';

export default function ConsentMeshInvitationScreen() {
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState('');
  const [targetKey, setTargetKey] = useState('');
  const [outgoing, setOutgoing] = useState<{ token: string; response: boolean }>();
  const [preview, setPreview] = useState<{ token: string; claims: InviteClaims }>();
  const [compared, setCompared] = useState(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [scan, setScan] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const inProgress = useRef(false);
  const scanCaptured = useRef(false);

  useEffect(() => {
    const claims = outgoing && verifyInvitation(outgoing.token, Date.now());
    if (!claims) return;
    const timeout = setTimeout(() => {
      setOutgoing(undefined);
      setShowQr(false);
    }, Math.max(0, claims.expiresAt - Date.now()));
    return () => clearTimeout(timeout);
  }, [outgoing]);

  async function act(action: () => Promise<void>) {
    if (inProgress.current) return;
    inProgress.current = true;
    setBusy(true);
    try { await action(); }
    catch (error) { setStatus(error instanceof Error ? error.message : 'The invitation action failed.'); }
    finally { setBusy(false); inProgress.current = false; }
  }

  async function inspect(token: string) {
    setPreview(undefined);
    setCompared(false);
    if (token.length > MAX_INVITE_LENGTH || (Platform.OS === 'android' && !UmrahP2PBridge.checkConsentMeshToken(token))) {
      throw new Error('This is not a supported SmartPath invitation code.');
    }
    setPreview({ token, claims: await previewInvitation(token) });
    setStatus('');
  }

  async function importFile() {
    const picked = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: false, type: '*/*' });
    if (picked.canceled) return;
    const asset = picked.assets[0];
    if (!asset || !asset.name.endsWith('.rminvite') || (asset.size != null && asset.size > MAX_INVITE_LENGTH)) {
      throw new Error('Choose a SmartPath .rminvite file within the size limit.');
    }
    const file = new File(asset.uri);
    const reader = file.open(FileMode.ReadOnly);
    try {
      const buffer = new Uint8Array(MAX_INVITE_LENGTH + 1);
      let size = 0;
      while (size < buffer.length) {
        const bytes = await reader.readBytes(buffer.length - size);
        if (!bytes.length) break;
        buffer.set(bytes, size);
        size += bytes.length;
      }
      const bytes = buffer.subarray(0, size);
      if (size > MAX_INVITE_LENGTH || bytes.some(byte => byte > 127)) throw new Error('Invalid invitation file.');
      await inspect(new TextDecoder().decode(bytes));
    } finally { reader.close(); }
  }

  async function shareFile(token: string) {
    const now = Date.now();
    const claims = verifyInvitation(token, now);
    if (!claims) throw new Error('The code expired.');
    if (!await Sharing.isAvailableAsync()) throw new Error('File sharing is unavailable. Use the QR or share the code.');
    for (const entry of Paths.cache.list()) {
      const expires = entry instanceof File && /^smartpath-invite-(\d+)-[0-9a-f]{64}\.rminvite$/.exec(entry.name);
      if (expires && Number(expires[1]) <= now) entry.delete();
    }
    // A chooser can hand off the URI after it closes. Give each exact code its own file.
    const file = new File(Paths.cache, `smartpath-invite-${claims.expiresAt}-${invitationDigest(token)}.rminvite`);
    if (!file.exists) {
      file.create();
      file.write(token);
    }
    await Sharing.shareAsync(file.uri, { mimeType: 'application/octet-stream', dialogTitle: 'Share SmartPath invitation' });
    setStatus('Sharing opened. Friendship still requires a matching signed acceptance.');
  }

  if (!consentMeshEnabled) return <View style={[styles.page, { paddingTop: insets.top + 12 }]}>
    <Text>Signed invitations are unavailable.</Text><Button title="Back" onPress={() => router.back()} />
  </View>;

  return (
    <ScrollView contentContainerStyle={[styles.page, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 24 }]}
      keyboardShouldPersistTaps="handled">
      <Button title="Back" onPress={() => router.back()} />
      <Text accessibilityRole="header" style={styles.heading}>Signed invitations</Text>
      <Text style={styles.body}>Exchange an invitation and a signed acceptance. Compare the full identity key with your contact before confirming.</Text>
      <Text style={styles.label}>Recipient identity key (optional)</Text>
      <TextInput accessibilityLabel="Recipient identity key" style={styles.input} autoCapitalize="none" autoCorrect={false}
        maxLength={80} value={targetKey} onChangeText={setTargetKey} />
      <Button disabled={busy} title="Create a 10-minute invitation" onPress={() => void act(async () => {
        const target = targetKey.replace(/\s/g, '').toLowerCase();
        if (target && !/^[0-9a-f]{64}$/.test(target)) throw new Error('Enter the full 64-character recipient identity key.');
        setOutgoing({ token: await createInvitation(target || null), response: false });
        setShowQr(false);
        setStatus('Invitation saved. Share it only with the person you intend to add.');
      })} />
      {outgoing && <View style={styles.section}>
        <Text style={styles.body}>{outgoing.response ? 'Return this signed acceptance to the inviter.' : 'Your invitation is ready to share.'}</Text>
        <Text style={styles.label}>Your identity key for this exchange</Text>
        <Text selectable style={styles.key}>{verifyInvitation(outgoing.token, Date.now())?.key.match(/.{1,8}/g)?.join(' ')}</Text>
        <Button title={showQr ? 'Hide QR' : 'Show QR'} disabled={busy} onPress={() => {
          if (!verifyInvitation(outgoing.token, Date.now())) { setShowQr(false); setStatus('The code expired.'); return; }
          setShowQr(!showQr);
        }} />
        {showQr && <View accessible accessibilityLabel="Signed invitation QR code" style={styles.qr}>
          <QRCode value={outgoing.token} size={220} ecl="M" quietZone={12} />
        </View>}
        <Button title="Share code" disabled={busy} onPress={() => void act(async () => {
          if (!verifyInvitation(outgoing.token, Date.now())) throw new Error('The code expired.');
          await Share.share({ message: outgoing.token });
          setStatus('Sharing opened. Friendship still requires a matching signed acceptance.');
        })} />
        <Button title="Share invitation file" disabled={busy} onPress={() => void act(() => shareFile(outgoing.token))} />
      </View>}
      <Text style={styles.label}>Review a received code</Text>
      <TextInput accessibilityLabel="Received invitation code" style={styles.input} autoCapitalize="none" autoCorrect={false}
        maxLength={MAX_INVITE_LENGTH + 1} multiline value={draft} onChangeText={setDraft} />
      <Button title="Review pasted code" disabled={busy || !draft.trim()} onPress={() => void act(() => inspect(draft.trim()))} />
      <Button title="Open an invitation file" disabled={busy} onPress={() => void act(importFile)} />
      <Button title={scan ? 'Close camera' : 'Scan invitation QR'} disabled={busy} onPress={() => void act(async () => {
        if (scan) { setScan(false); return; }
        if (!permission?.granted && !(await requestPermission()).granted) throw new Error('Camera permission was declined. Paste the code or open the invitation file.');
        scanCaptured.current = false;
        setScan(true);
      })} />
      {scan && <CameraView style={styles.camera} barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={({ data }) => {
        if (scanCaptured.current) return;
        scanCaptured.current = true;
        setScan(false);
        void act(() => inspect(data));
      }} />}
      {preview && <View style={styles.section}>
        <Text style={styles.label}>{preview.claims.kind === 'offer' ? 'Invitation' : 'Acceptance'} identity key</Text>
        <Text selectable style={styles.key}>{preview.claims.key.match(/.{1,8}/g)?.join(' ')}</Text>
        <Button disabled={busy || compared} title={compared ? 'Identity compared' : 'I compared this full identity key'}
          onPress={() => setCompared(true)} />
        <Button disabled={busy || !compared} title={preview.claims.kind === 'offer' ? 'Accept and create response' : 'Confirm friendship'}
          onPress={() => void act(async () => {
            const response = await confirmInvitation(preview.token, preview.claims.key);
            if (response) setOutgoing({ token: response, response: true });
            setShowQr(false);
            setPreview(undefined);
            setStatus(response ? 'Contact saved here. Return the signed response to complete the exchange.' : 'Matching acceptance verified. Contact saved.');
          })} />
        <Button title="Decline" disabled={busy} onPress={() => void act(async () => {
          await declineInvitation(preview.token, false);
          setPreview(undefined);
          setStatus('Invitation declined on this device.');
        })} />
        <Button title="Block this identity" disabled={busy} onPress={() => void act(async () => {
          await declineInvitation(preview.token, true);
          setPreview(undefined);
          setStatus('This identity is blocked on this device.');
        })} />
      </View>}
      <RelayConsentPanel />
      {busy && <ActivityIndicator />}
      {!!status && <Text accessibilityLiveRegion="polite" style={styles.body}>{status}</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { backgroundColor: '#f4f7f8', flexGrow: 1, paddingHorizontal: 20, gap: 12 },
  heading: { color: '#162a31', fontSize: 26, fontWeight: '700' },
  body: { color: '#213a44', fontSize: 16 },
  label: { color: '#162a31', fontSize: 17, fontWeight: '600' },
  section: { backgroundColor: '#fff', borderColor: '#c4d4da', borderWidth: 1, borderRadius: 12, gap: 10, padding: 14 },
  qr: { alignSelf: 'center', padding: 8, backgroundColor: '#fff' },
  key: { color: '#162a31', fontSize: 17, letterSpacing: 1, writingDirection: 'ltr' },
  input: { minHeight: 64, borderColor: '#8299a2', borderWidth: 1, borderRadius: 8, padding: 10, color: '#162a31' },
  camera: { height: 250, borderRadius: 12, overflow: 'hidden' },
});
