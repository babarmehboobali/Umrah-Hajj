import {qrWords} from '@/features/qrConnect/strings';
import {ownInvitation,ownGroupAllowed} from '@/features/qrConnect/actions';
import {wakeQr} from '@/features/qrConnect/inbox';
import {QrEntry} from '@/features/qrConnect/QrEntry';
import { ld } from '@/theme/lightAware';
import { OfflineAppShare } from '@/features/offlineAppShare/OfflineAppShare';
import React, { useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, Share, StyleSheet, Alert } from 'react-native';
import { Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardSafeView } from '@/components/ui';
import { QrPlate } from '@/features/qr/QrPlate';
import Constants from 'expo-constants';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from '@/utils/haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useMeshStore } from '@/store/useMeshStore';
import { useAppStore } from '@/store/useAppStore';
import { zeroTrustSecurity } from '@/engines/ZeroTrustSecurity';
import { secureKeyVault } from '@/engines/SecureKeyVault';
import { findGroupByInviteCode, generateInviteCode, INVITE_CODE_TTL_MS } from '@/engines/GroupInvite';
import { startMeshSession, blankHotel, withJoinMethod } from '@/engines/MeshSession';
import { t, isRtlLanguage } from '@/i18n/translations';

export default function QrPairingModal() {
  const params = useLocalSearchParams<{ groupId?: string; mode?: 'show' | 'scan' | 'app_share' }>();
  const language = useAppStore((s) => s.language);
  const tr = t(language);
  const rtl = isRtlLanguage(language);
  const { groups, group: activeGroup, updateGroupMeta } = useMeshStore();
  const { localPressureHpa } = useAppStore();

  const targetGroup = useMemo(
    () => groups.find((g) => g.groupId === params.groupId) ?? activeGroup ?? groups[0] ?? null,
    [groups, params.groupId, activeGroup]
  );

  const [mode, setMode] = useState<'show' | 'scan' | 'app_share'>(
    params.mode ?? (targetGroup ? 'show' : 'scan')
  );
  const [pastePayload, setPastePayload] = useState('');
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [handlingScan, setHandlingScan] = useState(false);

  const [permission, requestPermission] = useCameraPermissions();
  const hasPermission = Boolean(permission?.granted);
  const [publicQr,setPublicQr]=useState('');
  React.useEffect(()=>{
    let active=true;setPublicQr('');
    if(targetGroup)void ownInvitation(targetGroup.groupId).then(v=>{if(active)setPublicQr(v??'');}).catch(()=>{});
    return ()=>{active=false;};
  },[targetGroup]);
  const qrString=targetGroup && ownGroupAllowed(targetGroup.groupId) ? publicQr : '';
  const storeUrl = (Constants.expoConfig?.extra?.storeShareUrl as string) || 'https://smartpathapps.com/umrah-radar';

  const bindPayload = async (raw:string, _method:'qr'|'invite'='qr') => {
    wakeQr(raw);router.push('/(modals)/qr-connect');
  };

  const handleJoinByCode = async () => {
    const lookup = findGroupByInviteCode(groups, inviteCodeInput);
    if (lookup.expired) {
      Alert.alert(tr.inviteCodeExpiredTitle, tr.inviteCodeExpiredBody);
      return;
    }
    if (lookup.group) {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await startMeshSession(withJoinMethod(lookup.group, 'code'));
      Alert.alert(
        tr.joinedOfflineGroupTitle,
        tr.switchedOfflineGroupBody.replace('{groupName}', lookup.group.groupName)
      );
      router.back();
      return;
    }
    Alert.alert(tr.inviteCodeOfflineTitle, tr.inviteCodeHonestHint);
  };

  const onBarcodeScanned = ({ data }: { data: string }) => {
    if (handlingScan) return;
    if (data && data.length <= 8192) {
      setHandlingScan(true);
      void bindPayload(data).finally(() => setHandlingScan(false));
    }
  };

  const handleShareLink = async () => {
    if (!targetGroup) return;
    const words = qrWords(language);
    try {
      const link = await ownInvitation(targetGroup.groupId);
      if (!link || !ownGroupAllowed(targetGroup.groupId)) {
        Alert.alert(words.group, words.blocked);
        return;
      }
      await Share.share({ message: [words.group + ' · ' + targetGroup.groupName, words.approval, link].join('\n') });
    } catch {
      Alert.alert(words.group, words.blocked);
    }
  };

  const handleRotateGroup = async () => {
    if (!targetGroup) return;
    const fresh = await zeroTrustSecurity.generateNewGroup(
      targetGroup.groupName ?? tr.defaultFamilyGroupName,
      targetGroup.hotel ?? blankHotel(),
      localPressureHpa
    );
    const nextCode = generateInviteCode();
    const expires = Date.now() + INVITE_CODE_TTL_MS;
    await secureKeyVault.saveGroupKey(fresh.groupKeyBase64, targetGroup.groupId);
    updateGroupMeta(targetGroup.groupId, {
      groupKeyBase64: fresh.groupKeyBase64,
      groupHashHex: fresh.groupHashHex,
      inviteCode: nextCode,
      inviteCodeExpiresMs: expires,
    });
    if (targetGroup.groupId === activeGroup?.groupId) {
      const updated = useMeshStore.getState().groups.find((g) => g.groupId === targetGroup.groupId);
      if (updated) await startMeshSession(updated);
    }
  };

  const textAlignStyle = { textAlign: rtl ? ('right' as const) : ('left' as const) };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardSafeView bottomInsetApplied>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <QrEntry/>
        <View style={[styles.row, rtl && styles.rowReverse]}>
          <Text allowFontScaling style={[styles.title, textAlignStyle]}>
            {tr.inviteWithQrOrLinkTitle}
          </Text>
          <TouchableOpacity
            onPress={() => router.back()}
            style={[styles.doneBtn, rtl && styles.doneBtnRtl]}
            accessibilityRole="button"
            accessibilityLabel={tr.done}
          >
            <Text allowFontScaling style={styles.close}>
              {tr.done}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.segment, rtl && styles.rowReverse]}>
          <TouchableOpacity
            style={[styles.segBtn, mode === 'show' && styles.segActive]}
            onPress={() => setMode('show')}
            accessibilityRole="button"
            accessibilityState={{ selected: mode === 'show' }}
            accessibilityLabel={tr.groupQrTab}
          >
            <Text allowFontScaling style={[styles.segTxt, mode === 'show' && styles.segTxtActive]}>
              {tr.groupQrTab}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.segBtn, mode === 'scan' && styles.segActive]}
            onPress={() => {
              setMode('scan');
              if (!hasPermission) void requestPermission();
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: mode === 'scan' }}
            accessibilityLabel={tr.scanQrTab}
          >
            <Text allowFontScaling style={[styles.segTxt, mode === 'scan' && styles.segTxtActive]}>
              {tr.scanQrTab}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.segBtn, mode === 'app_share' && styles.segActive]}
            onPress={() => setMode('app_share')}
            accessibilityRole="button"
            accessibilityState={{ selected: mode === 'app_share' }}
            accessibilityLabel={tr.shareAppTab}
          >
            <Text allowFontScaling style={[styles.segTxt, mode === 'app_share' && styles.segTxtActive]}>
              {tr.shareAppTab}
            </Text>
          </TouchableOpacity>
        </View>

        {mode === 'show' && qrString && targetGroup ? (
          <View style={styles.qrCard}>
            <View style={styles.qrBox}>
              <QrPlate value={qrString} size={200} testID="group-invite-qr" />
            </View>
            <Text allowFontScaling style={styles.groupName}>
              {targetGroup.groupName}
            </Text>
            {targetGroup.inviteCode ? (
              <View style={[styles.codePill, rtl && styles.rowReverse]}>
                <Text allowFontScaling style={styles.codePillLabel}>
                  {tr.inviteCodeLabel}:{' '}
                </Text>
                <Text allowFontScaling style={styles.codePillVal}>
                  {targetGroup.inviteCode}
                </Text>
              </View>
            ) : null}
            <Text allowFontScaling style={styles.hash}>
              {qrWords(language).approval}
            </Text>
            <TouchableOpacity
              style={styles.waBtn}
              onPress={() => void handleShareLink()}
              accessibilityRole="button"
              accessibilityLabel={tr.shareInviteLinkBtn}
            >
              <Text allowFontScaling style={styles.waTxt}>
                {tr.shareInviteLinkBtn}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.rotateBtn}
              onPress={() => void handleRotateGroup()}
              accessibilityRole="button"
              accessibilityLabel={tr.rotateGroupKeyBtn}
            >
              <Text allowFontScaling style={styles.rotateTxt}>
                {tr.rotateGroupKeyBtn}
              </Text>
            </TouchableOpacity>
          </View>
        ) : mode === 'app_share' ? (
          <View style={styles.qrCard}>
            <View style={styles.qrBox}>
              <QrPlate value={storeUrl} size={200} testID="app-share-qr" />
            </View>
            <Text allowFontScaling style={styles.groupName}>
              {tr.shareTheAppTitle}
            </Text>
            <Text allowFontScaling style={styles.sub}>
              {tr.shareTheAppSubtitle}
            </Text>
            <TouchableOpacity
              style={styles.waBtn}
              accessibilityRole="button"
              accessibilityLabel={tr.shareStoreLinkBtn}
              onPress={() =>
                void Share.share({
                  message: tr.shareStoreAppMessage.replace('{storeUrl}', storeUrl),
                })
              }
            >
              <Text allowFontScaling style={styles.waTxt}>
                {tr.shareStoreLinkBtn}
              </Text>
            </TouchableOpacity>
            <OfflineAppShare />
          </View>
        ) : (
          <View style={styles.scannerBox}>
            {hasPermission ? (
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                active={mode === 'scan'}
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={handlingScan ? undefined : onBarcodeScanned}
              />
            ) : (
              <View style={styles.noCam}>
                <Text allowFontScaling style={styles.sub}>
                  {permission && !permission.canAskAgain
                    ? tr.cameraPermissionDeniedHelp
                    : tr.cameraPermissionRequestHelp}
                </Text>
                <TouchableOpacity
                  style={styles.joinBtn}
                  accessibilityRole="button"
                  accessibilityLabel={
                    permission && !permission.canAskAgain ? tr.openSettingsBtn : tr.turnOnCameraBtn
                  }
                  onPress={() =>
                    void (permission && !permission.canAskAgain ? Linking.openSettings() : requestPermission())
                  }
                >
                  <Text allowFontScaling style={styles.joinTxt}>
                    {permission && !permission.canAskAgain ? tr.openSettingsBtn : tr.turnOnCameraBtn}
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}

        <Text allowFontScaling style={[styles.section, textAlignStyle]}>
          {tr.enterInviteCodeSection}
        </Text>
        <Text allowFontScaling style={[styles.honestNote, textAlignStyle]}>
          {tr.inviteCodeHonestHint}
        </Text>
        <View style={[styles.codeRow, rtl && styles.rowReverse]}>
          <TextInput
            allowFontScaling
            style={[styles.input, styles.codeInput]}
            placeholder={tr.inviteCodePlaceholder}
            placeholderTextColor={PlatinumTheme.colors.textMuted}
            value={inviteCodeInput}
            onChangeText={setInviteCodeInput}
            autoCapitalize="characters"
            maxLength={6}
            accessibilityLabel={tr.enterInviteCodeSection}
          />
          <TouchableOpacity
            style={styles.codeJoinBtn}
            onPress={() => void handleJoinByCode()}
            accessibilityRole="button"
            accessibilityLabel={tr.joinWithCodeBtn}
          >
            <Text allowFontScaling style={styles.joinTxt}>
              {tr.joinWithCodeBtn}
            </Text>
          </TouchableOpacity>
        </View>

        <Text allowFontScaling style={[styles.section, textAlignStyle]}>
          {tr.orPasteAnInviteSection}
        </Text>
        <TextInput
          allowFontScaling
          style={[styles.input, textAlignStyle]}
          placeholder={tr.pasteInvitePayloadPlaceholder}
          placeholderTextColor={PlatinumTheme.colors.textMuted}
          value={pastePayload}
          onChangeText={setPastePayload}
          multiline
          accessibilityLabel={tr.orPasteAnInviteSection}
        />
        <TouchableOpacity
          style={styles.joinBtn}
          onPress={() => void bindPayload(pastePayload, 'invite')}
          accessibilityRole="button"
          accessibilityLabel={tr.joinGroup}
        >
          <Text allowFontScaling style={styles.joinTxt}>
            {tr.joinGroup}
          </Text>
        </TouchableOpacity>
      </ScrollView>
      </KeyboardSafeView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 18, gap: 14, paddingBottom: 32 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  rowReverse: { flexDirection: 'row-reverse' },
  title: { flex: 1, color: PlatinumTheme.colors.textStrong, fontSize: 17, lineHeight: 23, fontWeight: '700' },
  doneBtn: { minHeight: 48, minWidth: 56, alignItems: 'flex-end', justifyContent: 'center' },
  doneBtnRtl: { alignItems: 'flex-start' },
  close: { color: PlatinumTheme.colors.gold, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  sub: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 18, textAlign: 'center' },
  segment: {
    flexDirection: 'row',
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 14,
    padding: 4,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  segBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 9,
    paddingHorizontal: 6,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segActive: { backgroundColor: PlatinumTheme.colors.surfaceElevated },
  segTxt: {
    color: PlatinumTheme.colors.textSecondary,
    fontWeight: '700',
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
  },
  segTxtActive: { color: PlatinumTheme.colors.gold },
  qrCard: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 20,
    padding: 18,
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.goldDim,
  },
  qrBox: { padding: 14, backgroundColor: '#FFF', borderRadius: 20 },
  groupName: { color: PlatinumTheme.colors.textStrong, fontSize: 16, lineHeight: 22, fontWeight: '700', textAlign: 'center' },
  codePill: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: PlatinumTheme.colors.bg,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.goldDim,
  },
  codePillLabel: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 17 },
  codePillVal: { color: PlatinumTheme.colors.gold, fontSize: 15, lineHeight: 20, fontWeight: '700', letterSpacing: 2 },
  hash: { color: PlatinumTheme.colors.cyan, fontSize: 11, lineHeight: 16, textAlign: 'center' },
  waBtn: {
    width: '100%',
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.emerald,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  waTxt: { color: '#052E16', fontWeight: '700', fontSize: 13, lineHeight: 18, textAlign: 'center' },
  rotateBtn: {
    width: '100%',
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rotateTxt: { color: PlatinumTheme.colors.gold, fontSize: 12, lineHeight: 17, fontWeight: '700', textAlign: 'center' },
  scannerBox: {
    minHeight: 250,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: ld('#091820', '#E4F0F6'),
    borderWidth: 1.5,
    borderColor: PlatinumTheme.colors.emerald,
  },
  noCam: { flex: 1, minHeight: 250, alignItems: 'center', justifyContent: 'center', padding: 20, gap: 12 },
  section: { color: PlatinumTheme.colors.gold, fontSize: 13, lineHeight: 18, fontWeight: '700', marginTop: 4, textAlign: 'left' },
  honestNote: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 18, textAlign: 'left' },
  codeRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  codeInput: { flex: 1, minHeight: 50, letterSpacing: 3, fontWeight: '700', fontSize: 16, lineHeight: 22, textAlign: 'center' },
  codeJoinBtn: {
    backgroundColor: PlatinumTheme.colors.gold,
    minHeight: 50,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    backgroundColor: PlatinumTheme.colors.surface,
    color: PlatinumTheme.colors.textStrong,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    minHeight: 68,
    fontSize: 14,
    lineHeight: 20,
  },
  joinBtn: {
    backgroundColor: PlatinumTheme.colors.emerald,
    borderRadius: 14,
    minHeight: 52,
    paddingHorizontal: 18,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  joinTxt: { color: '#052E16', fontWeight: '700', fontSize: 15, lineHeight: 20, textAlign: 'center' },
});
