import {confirmInvitation as confirmQr} from '@/features/qrConnect/actions';
import {qrWords} from '@/features/qrConnect/strings';
import {QrEntry} from '@/features/qrConnect/QrEntry';
import { ld } from '@/theme/lightAware';
import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardSafeView } from '@/components/ui';
import { router } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { isRtlLanguage, t } from '@/i18n/translations';
import { extractProfileQrLink, profileIdentity, verifyProfileQr, type ProfileQrClaims } from '@/engines/ProfileIdentity';
import { contactLabel } from '@/features/profile/contactSelection';
import * as Haptics from '@/utils/haptics';

export default function ProfileQrScanModal() {
  const { profile, language } = useAppStore();
  const tr = t(language);
  const rtl = isRtlLanguage(language);

  const [permission, requestPermission] = useCameraPermissions();
  const [scannedOnce, setScannedOnce] = useState(false);
  const [pasteInput, setPasteInput] = useState('');
  const [verifiedClaims, setVerifiedClaims] = useState<ProfileQrClaims | null>(null);
  const [rawVerifiedUri, setRawVerifiedUri] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // The signed id is what "cannot add yourself" compares against (profile.userId may be empty).
  useEffect(() => {
    void profileIdentity.ensure().catch(() => undefined);
  }, []);

  const handleCandidateQr = (raw: string) => {
    if(raw.length>8192){setVerifiedClaims(null);setRawVerifiedUri(null);setErrorMsg(tr.friendsInvalidQr);return;}
    // Stage 1 H2: the pasted text may be our own share text ("<name> (<id>)" + newline + link): take the link out of it.
    const link = extractProfileQrLink(raw) ?? raw.trim();
    const res = verifyProfileQr(link);
    if (!res.valid || !res.claims) {
      setErrorMsg(res.error ?? tr.friendsInvalidQr);
      setVerifiedClaims(null);
      setRawVerifiedUri(null);
      return;
    }
    if (res.claims.userId === profile.userId || res.claims.userId === profileIdentity.userId()) {
      setErrorMsg(tr.friendsCannotAddSelf);
      setVerifiedClaims(null);
      setRawVerifiedUri(null);
      return;
    }
    setErrorMsg(null);
    setVerifiedClaims(res.claims);
    setRawVerifiedUri(link);
  };

  const confirmFromPreview = async (action:'add'|'request') => {
    if(!rawVerifiedUri || !verifiedClaims)return;
    try {
      const result=await confirmQr(rawVerifiedUri,action);
      Alert.alert(tr.friendsTitle,qrWords(language)[result]);
      if(['added','already','pending','sent','receipt'].includes(result))router.back();
    }catch{Alert.alert(tr.friendsTitle,qrWords(language).blocked);}
  };
  const confirmAddDirectly=()=>void confirmFromPreview('add');
  const confirmSendMeshRequest=()=>confirmFromPreview('request');

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardSafeView bottomInsetApplied>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <QrEntry/>
        <View style={[styles.row, rtl && styles.rtlRow]}>
          <Text style={styles.title}>{tr.friendsScanQrBtn}</Text>
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel={tr.profileClose}
          >
            <Text style={styles.close}>{tr.profileClose}</Text>
          </TouchableOpacity>
        </View>

        {!permission?.granted ? (
          <View style={styles.card}>
            <Text style={styles.helperTxt}>{tr.friendsCameraPermHint}</Text>
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={() => void requestPermission()}
              accessibilityRole="button"
              accessibilityLabel={tr.friendsGrantCameraBtn}
            >
              <Text style={styles.primaryBtnTxt}>{tr.friendsGrantCameraBtn}</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.cameraBox}>
            <CameraView
              style={styles.camera}
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={({ data }) => {
                if (scannedOnce) return;
                setScannedOnce(true);
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                handleCandidateQr(data);
              }}
            />
          </View>
        )}

        {/* Offline Paste Fallback */}
        <View style={styles.card}>
          <Text style={styles.label}>{tr.friendsPasteLinkLabel}</Text>
          <TextInput
            style={styles.input}
            value={pasteInput}
            onChangeText={setPasteInput}
            placeholder="umrah://u/..."
            placeholderTextColor={PlatinumTheme.colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel={tr.friendsPasteLinkLabel}
          />
          <TouchableOpacity
            style={styles.outlineBtn}
            onPress={() => handleCandidateQr(pasteInput)}
            accessibilityRole="button"
            accessibilityLabel={tr.friendsVerifyQrBtn}
          >
            <Text style={styles.outlineBtnTxt}>{tr.friendsVerifyQrBtn}</Text>
          </TouchableOpacity>
        </View>

        {errorMsg ? (
          <View style={styles.errBox}>
            <Text style={styles.errTxt}>{errorMsg}</Text>
            <TouchableOpacity
              style={styles.outlineBtn}
              onPress={() => {
                setScannedOnce(false);
                setErrorMsg(null);
              }}
              accessibilityRole="button"
              accessibilityLabel={tr.friendsScanAgainBtn}
            >
              <Text style={styles.outlineBtnTxt}>{tr.friendsScanAgainBtn}</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {verifiedClaims ? (
          <View style={styles.confirmCard}>
            <Text style={styles.confirmTitle}>
              {tr.friendsConfirmAddPrompt} {verifiedClaims.name} ({contactLabel(verifiedClaims.userId,verifiedClaims.ed25519Pk)})?
            </Text>
            <Text style={styles.confirmMeta}>
              #{verifiedClaims.memberId} • {verifiedClaims.role}
            </Text>
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={confirmAddDirectly}
              accessibilityRole="button"
              accessibilityLabel={tr.friendsConfirmAddBtn}
            >
              <Text style={styles.primaryBtnTxt}>{tr.friendsConfirmAddBtn}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.outlineBtn}
              onPress={() => void confirmSendMeshRequest()}
              accessibilityRole="button"
              accessibilityLabel={tr.friendsSendRequestBtn}
            >
              <Text style={styles.outlineBtnTxt}>{tr.friendsSendRequestBtn}</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </ScrollView>
      </KeyboardSafeView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 16, gap: 14, paddingBottom: 36 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rtlRow: { flexDirection: 'row-reverse' },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 20, fontWeight: '700' },
  closeBtn: { minWidth: 48, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  close: { color: PlatinumTheme.colors.gold, fontSize: 15, fontWeight: '700' },
  cameraBox: {
    height: 260,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: PlatinumTheme.colors.gold,
  },
  camera: { flex: 1 },
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 14,
    gap: 10,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  helperTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 14 },
  label: { color: PlatinumTheme.colors.gold, fontSize: 13, fontWeight: '700' },
  input: {
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.bg,
    color: PlatinumTheme.colors.textStrong,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 14,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  primaryBtn: {
    minHeight: 52,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.gold,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  primaryBtnTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 15, fontWeight: '700' },
  outlineBtn: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: PlatinumTheme.colors.gold,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  outlineBtnTxt: { color: PlatinumTheme.colors.gold, fontSize: 14, fontWeight: '700' },
  errBox: {
    backgroundColor: ld('#2A1215', '#F4E6E8'),
    borderRadius: 14,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: '#991B1B',
  },
  errTxt: { color: ld('#FECACA', '#820202'), fontSize: 14, fontWeight: '700' },
  confirmCard: {
    backgroundColor: ld('#0B1F17', '#E5F6EF'),
    borderRadius: 16,
    padding: 16,
    gap: 10,
    borderWidth: 1.5,
    borderColor: PlatinumTheme.colors.emerald,
  },
  confirmTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 17, fontWeight: '700' },
  confirmMeta: { color: ld('#6EE7B7', '#116946'), fontSize: 13, fontWeight: '700' },
});
