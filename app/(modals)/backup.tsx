/**
 * 11.6.0 optional encrypted backup: export identity + groups as a password-encrypted text file (share sheet), or restore
 * it on a new phone by pasting that text. No ads on this screen. Needs an app restart after a restore.
 */
import React, { useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { Ionicons } from '@/components/ui/Icon';
import { Screen } from '@/components/ui';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { v116T } from '@/i18n/v116';
import { isRtlLanguage, t } from '@/i18n/translations';
import { passwordIsStrongEnough, BACKUP_MIN_PASSWORD } from '@/mesh/BackupCrypto';
import { IdentityRestoreError, createBackupText, restoreBackupText } from '@/engines/IdentityBackup';
import { backupRestoreStrings, fillUserIds, restoreErrorMessage, restoreResultMessage } from '@/i18n/backupRestoreStrings';

export default function BackupScreen() {
  const language = useAppStore((s) => s.language);
  const r = v116T(language);
  const strings = t(language);
  const a5 = backupRestoreStrings(language);
  const rtl = isRtlLanguage(language);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const C = PlatinumTheme.colors;
  const ok = passwordIsStrongEnough(pw);
  const align = { textAlign: rtl ? ('right' as const) : ('left' as const) };

  const doExport = async () => {
    if (!ok || busy) return;
    setBusy(true);
    try {
      const text = await createBackupText(pw);
      const uri = `${FileSystem.cacheDirectory}HajjUmrahOfflineChat-backup.rmbk.txt`;
      await FileSystem.writeAsStringAsync(uri, text);
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { dialogTitle: r.backupExportBtn, mimeType: 'text/plain' });
      else Alert.alert(r.backupTitle, r.backupFailed);
      Alert.alert(r.backupTitle, r.backupExported);
    } catch (e) {
      // A5: a backup is never created without every protected key (an unreadable key blocks it).
      Alert.alert(r.backupTitle, e instanceof IdentityRestoreError || !(e instanceof Error && /bad_|weak_/.test(e.message)) ? a5.exportBlocked : r.backupFailed);
    } finally {
      setBusy(false);
    }
  };

  const doRestore = () => {
    if (!ok || busy) return;
    // Restoring replaces this phone's identity and keys: ask first.
    Alert.alert(r.backupImportBtn, r.backupWarning, [
      { text: strings.commonCancel, style: 'cancel' },
      { text: strings.okBtn, style: 'destructive', onPress: () => void runRestore() },
    ]);
  };
  // A5: the restore is transactional. A backup of another identity changes nothing until the user confirms the
  // replacement in a second, explicit dialog (the backup text is kept in memory for that one retry only).
  const runRestore = async (replaceIdentity = false, pasted?: string) => {
    setBusy(true);
    let text = pasted;
    try {
      text = text ?? (await Clipboard.getStringAsync());
      const res = await restoreBackupText(text, pw, { replaceIdentity });
      Alert.alert(r.backupTitle, res.mode === 'groups-only' ? restoreResultMessage(a5, res) : `${restoreResultMessage(a5, res)} ${r.backupRestored}`, [
        { text: strings.okBtn, onPress: () => (Platform.OS === 'android' ? BackHandler.exitApp() : router.back()) },
      ]);
    } catch (e) {
      if (e instanceof IdentityRestoreError && e.code === 'different_identity' && !replaceIdentity && text) {
        const keep = text;
        Alert.alert(a5.otherTitle, fillUserIds(a5.otherBody, e.info?.backupUserId ?? '', e.info?.phoneUserId ?? ''), [
          { text: a5.cancel, style: 'cancel' },
          { text: a5.otherConfirm, style: 'destructive', onPress: () => void runRestore(true, keep) },
        ]);
      } else if (e instanceof IdentityRestoreError) {
        // A5 fix r5 (section 5): the message says what happened (refused, pending recovery, failed and preserved).
        const msg = restoreErrorMessage(a5, e.code);
        Alert.alert(r.backupTitle, msg);
      } else {
        Alert.alert(r.backupTitle, r.backupFailed);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={[styles.head, rtl && styles.rtl]}>
          <TouchableOpacity onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={strings.commonBack} style={styles.back}>
            <Ionicons name={rtl ? 'chevron-forward' : 'chevron-back'} size={24} color={C.textPrimary} />
          </TouchableOpacity>
          <Text style={[styles.title, { color: C.textPrimary }]} maxFontSizeMultiplier={1.6}>{r.backupTitle}</Text>
        </View>
        <Text style={[styles.sub, align, { color: C.textSecondary }]} maxFontSizeMultiplier={1.7}>{r.backupSub}</Text>
        <Text style={[styles.label, align, { color: C.textSecondary }]} maxFontSizeMultiplier={1.6}>{r.backupPasswordLabel}</Text>
        <TextInput
          value={pw}
          onChangeText={setPw}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="newPassword"
          accessibilityLabel={r.backupPasswordLabel}
          style={[styles.input, align, { color: C.textPrimary, backgroundColor: C.surface, borderColor: ok ? C.border : C.amber }]}
          testID="backup-password"
        />
        <Text style={[styles.hint, align, { color: C.textMuted }]}>{pw.length}/{BACKUP_MIN_PASSWORD}+</Text>
        <Text style={[styles.warn, align, { color: C.amber }]} maxFontSizeMultiplier={1.7}>{r.backupWarning}</Text>
        <TouchableOpacity
          style={[styles.btn, { backgroundColor: C.gold, opacity: ok && !busy ? 1 : 0.45 }, rtl && styles.rtl]}
          disabled={!ok || busy}
          onPress={doExport}
          accessibilityRole="button"
          accessibilityLabel={r.backupExportBtn}
          testID="backup-export"
        >
          <Ionicons name="share-outline" size={20} color={C.inkOnGold} />
          <Text style={[styles.btnTxt, { color: C.inkOnGold }]}>{r.backupExportBtn}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.btn2, { borderColor: C.gold, opacity: ok && !busy ? 1 : 0.45 }, rtl && styles.rtl]}
          disabled={!ok || busy}
          onPress={doRestore}
          accessibilityRole="button"
          accessibilityLabel={r.backupImportBtn}
          testID="backup-restore"
        >
          <Ionicons name="download-outline" size={20} color={C.gold} />
          <Text style={[styles.btnTxt, { color: C.gold }]}>{r.backupImportBtn}</Text>
        </TouchableOpacity>
        {busy ? <ActivityIndicator color={C.gold} /> : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: 20, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rtl: { flexDirection: 'row-reverse' },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, fontSize: 20, fontWeight: '700' },
  sub: { fontSize: 15, lineHeight: 22 },
  label: { fontSize: 14, fontWeight: '600', marginTop: 8 },
  input: { minHeight: 52, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, fontSize: 16 },
  hint: { fontSize: 12 },
  warn: { fontSize: 14, lineHeight: 20 },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 52, borderRadius: 26, marginTop: 8 },
  btn2: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 52, borderRadius: 26, borderWidth: 2 },
  btnTxt: { fontSize: 16, fontWeight: '700' },
});
