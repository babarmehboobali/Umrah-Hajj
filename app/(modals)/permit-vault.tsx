import { ld } from '@/theme/lightAware';
import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  Alert,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardSafeView } from '@/components/ui';
import { Ionicons } from '@/components/ui/Icon';
import * as LocalAuthentication from 'expo-local-authentication';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';
import { router, useFocusEffect } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useVaultStore } from '@/store/useVaultStore';
import { useAppStore } from '@/store/useAppStore';
import { t, isRtlLanguage, type TranslationStrings } from '@/i18n/translations';
import {
  PERMIT_CATEGORIES,
  persistFileToVault,
  deleteVaultFileIfLocal,
  prepareVaultFileForViewing,
  cleanupVaultViewFiles,
  filterPermitsByCategory,
} from '@/engines/vaultStorage';
import type { PermitCategory, PermitDocument } from '@/types';
import { appLocale } from '@/i18n/appLocale';

const CATEGORY_LABEL_KEYS: Record<PermitCategory, keyof TranslationStrings> = {
  passport: 'vaultCatPassport',
  visa: 'vaultCatVisa',
  nusuk_umrah: 'vaultCatNusukUmrah',
  nusuk_rawdah: 'vaultCatNusukRawdah',
  hotel: 'vaultCatHotel',
  train: 'vaultCatTrain',
  flight: 'vaultCatFlight',
  other: 'vaultCatOther',
};

export default function PermitVaultModal() {
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);

  const { vaultLocked, setVaultLocked, permits, addPermit, removePermit, updatePermitFileUri } = useVaultStore();
  const [title, setTitle] = useState('');
  const [refCode, setRefCode] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<PermitCategory>('passport');
  const [filterCategory, setFilterCategory] = useState<PermitCategory | 'all'>('all');
  const [saving, setSaving] = useState(false);

  // Automatically re-lock when leaving the vault screen
  useFocusEffect(
    useCallback(() => {
      void cleanupVaultViewFiles();
      return () => {
        setVaultLocked(true);
        void cleanupVaultViewFiles();
      };
    }, [setVaultLocked])
  );

  const unlockVault = async () => {
    try {
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const isEnrolled = hasHardware ? await LocalAuthentication.isEnrolledAsync() : false;
      if (!hasHardware || !isEnrolled) {
        setVaultLocked(false);
        return;
      }
      const res = await LocalAuthentication.authenticateAsync({
        promptMessage: strings.vaultUnlockPrompt,
        cancelLabel: strings.cancel,
        fallbackLabel: strings.vaultUsePasscode,
      });
      if (res.success) {
        setVaultLocked(false);
      }
    } catch {
      Alert.alert(strings.vaultOfflineTitle, strings.vaultAuthFailed);
    }
  };

  const savePickedAsset = async (sourceUri: string, defaultName: string, mimeType?: string) => {
    setSaving(true);
    try {
      const persistedUri = await persistFileToVault(sourceUri, defaultName);
      addPermit({
        id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: title.trim() || defaultName,
        category: selectedCategory,
        referenceCode: refCode.trim() || 'OFFLINE',
        dateLabel: new Date().toLocaleDateString(appLocale()),
        fileUri: persistedUri,
        mimeType,
        notes: strings.vaultSavedOfflineNote,
        addedAtMs: Date.now(),
      });
      setTitle('');
      setRefCode('');
    } catch {
      Alert.alert(strings.vaultOfflineTitle, strings.vaultSaveError);
    } finally {
      setSaving(false);
    }
  };

  const attachDocumentFile = async () => {
    if (saving) return;
    const res = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/*'],
      copyToCacheDirectory: true,
    });
    if (res.canceled || !res.assets?.[0]) return;
    const asset = res.assets[0];
    await savePickedAsset(asset.uri, asset.name || 'document.pdf', asset.mimeType);
  };

  const attachPhotoFromLibrary = async () => {
    if (saving) return;
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(strings.vaultOfflineTitle, strings.vaultPhotoPermission);
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.9,
    });
    if (res.canceled || !res.assets?.[0]) return;
    const asset = res.assets[0];
    const fallbackName = asset.fileName || `photo_${Date.now()}.jpg`;
    await savePickedAsset(asset.uri, fallbackName, asset.mimeType ?? 'image/jpeg');
  };

  const capturePhotoWithCamera = async () => {
    if (saving) return;
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(strings.vaultOfflineTitle, strings.vaultCameraPermission);
      return;
    }
    const res = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.9,
    });
    if (res.canceled || !res.assets?.[0]) return;
    const asset = res.assets[0];
    const fallbackName = asset.fileName || `scan_${Date.now()}.jpg`;
    await savePickedAsset(asset.uri, fallbackName, asset.mimeType ?? 'image/jpeg');
  };

  const openPermit = async (doc: PermitDocument) => {
    if (!doc.fileUri) {
      Alert.alert(doc.title, `${strings.vaultRefLabel}: ${doc.referenceCode}\n${doc.notes}`);
      return;
    }
    if (await Sharing.isAvailableAsync()) {
      let view: Awaited<ReturnType<typeof prepareVaultFileForViewing>>;
      try {
        view = await prepareVaultFileForViewing(doc.fileUri);
      } catch {
        Alert.alert(strings.vaultOfflineTitle, strings.vaultOpenError);
        return;
      }
      if (view.migratedUri) updatePermitFileUri(doc.id, view.migratedUri);
      // The temporary decrypted copy is removed when the vault screen is left (viewer apps may still be reading it).
      await Sharing.shareAsync(view.viewUri, {
        dialogTitle: doc.title,
        mimeType: doc.mimeType,
        UTI: doc.mimeType === 'application/pdf' ? 'com.adobe.pdf' : undefined,
      });
    } else {
      Alert.alert(doc.title, `${strings.vaultRefLabel}: ${doc.referenceCode}`);
    }
  };

  const confirmDeletePermit = (doc: PermitDocument) => {
    Alert.alert(
      strings.vaultDeleteConfirmTitle,
      `${strings.vaultDeleteConfirmBody} (${doc.title})`,
      [
        { text: strings.cancel, style: 'cancel' },
        {
          text: strings.vaultDeleteBtn,
          style: 'destructive',
          onPress: () => {
            void deleteVaultFileIfLocal(doc.fileUri);
            removePermit(doc.id);
          },
        },
      ]
    );
  };

  const visiblePermits = filterPermitsByCategory(permits, filterCategory);

  const getCategoryLabel = (cat: PermitCategory): string => {
    const key = CATEGORY_LABEL_KEYS[cat];
    return strings[key];
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardSafeView bottomInsetApplied>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={[styles.headerRow, rtl && styles.rowRtl]}>
          <Text style={[styles.title, rtl && styles.textRtl]} accessibilityRole="header">
            {strings.vaultTitle}
          </Text>
          <View style={[styles.headerActions, rtl && styles.rowRtl]}>
            {!vaultLocked && (
              <TouchableOpacity
                style={styles.headerActionBtn}
                onPress={() => setVaultLocked(true)}
                accessibilityRole="button"
                accessibilityLabel={strings.vaultLockA11y}
              >
                <Ionicons name="lock-closed-outline" size={18} color={PlatinumTheme.colors.cyan} />
                <Text style={styles.lockBtnTxt}>{strings.vaultLockBtn}</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.headerActionBtn}
              onPress={() => {
                setVaultLocked(true);
                router.back();
              }}
              accessibilityRole="button"
              accessibilityLabel={strings.done}
            >
              <Text style={styles.close}>{strings.done}</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={[styles.honestNotice, rtl && styles.rowRtl]} accessibilityRole="text">
          <Ionicons name="shield-outline" size={20} color={PlatinumTheme.colors.gold} />
          <Text style={[styles.honestNoticeTxt, rtl && styles.textRtl]}>
            {strings.vaultHonestNotice}
          </Text>
        </View>

        {vaultLocked ? (
          <View style={styles.lockBox}>
            <Ionicons name="finger-print-outline" size={44} color={PlatinumTheme.colors.gold} />
            <Text style={styles.lockTitle}>{strings.vaultLockedTitle}</Text>
            <Text style={styles.lockSub}>{strings.vaultLockedSub}</Text>
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={unlockVault}
              accessibilityRole="button"
              accessibilityLabel={strings.vaultUnlockBtn}
            >
              <Text style={styles.primaryBtnTxt}>{strings.vaultUnlockBtn}</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {/* Add new document card */}
            <View style={styles.card}>
              <Text style={[styles.sectionHeading, rtl && styles.textRtl]}>
                {strings.vaultAddSectionTitle}
              </Text>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={[styles.chipRow, rtl && styles.rowRtl]}
              >
                {PERMIT_CATEGORIES.map((cat) => {
                  const active = selectedCategory === cat;
                  return (
                    <TouchableOpacity
                      key={cat}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => setSelectedCategory(cat)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[styles.chipTxt, active && styles.chipTxtActive]}>
                        {getCategoryLabel(cat)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <TextInput
                style={[styles.input, rtl && styles.inputRtl]}
                placeholder={strings.vaultTitlePlaceholder}
                placeholderTextColor={PlatinumTheme.colors.textMuted}
                value={title}
                onChangeText={setTitle}
                accessibilityLabel={strings.vaultTitleA11y}
              />
              <TextInput
                style={[styles.input, rtl && styles.inputRtl]}
                placeholder={strings.vaultRefPlaceholder}
                placeholderTextColor={PlatinumTheme.colors.textMuted}
                value={refCode}
                onChangeText={setRefCode}
                accessibilityLabel={strings.vaultRefA11y}
              />

              <TouchableOpacity
                style={[styles.primaryBtn, rtl && styles.rowRtl]}
                onPress={attachDocumentFile}
                disabled={saving}
                accessibilityRole="button"
                accessibilityLabel={strings.vaultAttachPdfBtn}
              >
                <Ionicons name="document-attach-outline" size={20} color={PlatinumTheme.colors.inkOnGold} />
                <Text style={styles.primaryBtnTxt}>{strings.vaultAttachPdfBtn}</Text>
              </TouchableOpacity>

              <View style={[styles.photoActionRow, rtl && styles.rowRtl]}>
                <TouchableOpacity
                  style={[styles.secondaryBtn, rtl && styles.rowRtl]}
                  onPress={capturePhotoWithCamera}
                  disabled={saving}
                  accessibilityRole="button"
                  accessibilityLabel={strings.vaultTakePhotoA11y}
                >
                  <Ionicons name="camera-outline" size={20} color={PlatinumTheme.colors.gold} />
                  <Text style={styles.secondaryBtnTxt}>{strings.vaultTakePhotoBtn}</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.secondaryBtn, rtl && styles.rowRtl]}
                  onPress={attachPhotoFromLibrary}
                  disabled={saving}
                  accessibilityRole="button"
                  accessibilityLabel={strings.vaultPickPhotoA11y}
                >
                  <Ionicons name="images-outline" size={20} color={PlatinumTheme.colors.gold} />
                  <Text style={styles.secondaryBtnTxt}>{strings.vaultPickPhotoBtn}</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Category filter bar */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[styles.chipRow, rtl && styles.rowRtl]}
            >
              <TouchableOpacity
                style={[styles.chip, filterCategory === 'all' && styles.chipActive]}
                onPress={() => setFilterCategory('all')}
                accessibilityRole="button"
                accessibilityState={{ selected: filterCategory === 'all' }}
              >
                <Text style={[styles.chipTxt, filterCategory === 'all' && styles.chipTxtActive]}>
                  {`${strings.vaultFilterAll} (${permits.length})`}
                </Text>
              </TouchableOpacity>
              {PERMIT_CATEGORIES.map((cat) => {
                const count = permits.filter((p) => p.category === cat).length;
                if (count === 0) return null;
                const active = filterCategory === cat;
                return (
                  <TouchableOpacity
                    key={cat}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setFilterCategory(cat)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.chipTxt, active && styles.chipTxtActive]}>
                      {`${getCategoryLabel(cat)} (${count})`}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* Stored documents */}
            {visiblePermits.length === 0 ? (
              <View style={styles.emptyBox}>
                <Ionicons name="folder-open-outline" size={32} color={PlatinumTheme.colors.textMuted} />
                <Text style={styles.emptyTxt}>{strings.vaultEmptyState}</Text>
              </View>
            ) : (
              visiblePermits.map((p) => (
                <View key={p.id} style={styles.card}>
                  <View style={[styles.docHeaderRow, rtl && styles.rowRtl]}>
                    <View style={styles.catBadge}>
                      <Text style={styles.catBadgeTxt}>{getCategoryLabel(p.category)}</Text>
                    </View>
                    <Text style={styles.docDate}>{p.dateLabel}</Text>
                  </View>
                  <Text style={[styles.docTitle, rtl && styles.textRtl]}>{p.title}</Text>
                  <Text style={[styles.docRef, rtl && styles.textRtl]}>
                    {`${strings.vaultRefLabel}: ${p.referenceCode}`}
                  </Text>
                  <View style={[styles.docBtnRow, rtl && styles.rowRtl]}>
                    <TouchableOpacity
                      style={[styles.openBtn, rtl && styles.rowRtl]}
                      onPress={() => void openPermit(p)}
                      accessibilityRole="button"
                      accessibilityLabel={`${strings.vaultOpenShareBtn} ${p.title}`}
                    >
                      <Ionicons name="open-outline" size={18} color={PlatinumTheme.colors.gold} />
                      <Text style={styles.openTxt}>{strings.vaultOpenShareBtn}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.delBtn, rtl && styles.rowRtl]}
                      onPress={() => confirmDeletePermit(p)}
                      accessibilityRole="button"
                      accessibilityLabel={`${strings.vaultDeleteBtn} ${p.title}`}
                    >
                      <Ionicons name="trash-outline" size={18} color={ld('#FCA5A5', '#800404')} />
                      <Text style={styles.delTxt}>{strings.vaultDeleteBtn}</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
          </>
        )}
      </ScrollView>
      </KeyboardSafeView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 18, gap: 14, paddingBottom: 36 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  rowRtl: { flexDirection: 'row-reverse' },
  textRtl: { textAlign: 'right' },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 20, fontWeight: '700', flexShrink: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerActionBtn: {
    minWidth: 48,
    minHeight: 48,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  lockBtnTxt: { color: PlatinumTheme.colors.cyan, fontWeight: '700', fontSize: 15 },
  close: { color: PlatinumTheme.colors.gold, fontSize: 16, fontWeight: '700' },
  honestNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 12,
    padding: 12,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  honestNoticeTxt: {
    flex: 1,
    color: PlatinumTheme.colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  lockBox: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    gap: 14,
    marginTop: 12,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  lockTitle: { color: PlatinumTheme.colors.gold, fontSize: 19, fontWeight: '700', textAlign: 'center' },
  lockSub: {
    color: PlatinumTheme.colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  sectionHeading: { color: PlatinumTheme.colors.textStrong, fontSize: 16, fontWeight: '700' },
  chipRow: { gap: 8, paddingVertical: 4 },
  chip: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.bg,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: PlatinumTheme.colors.gold,
    borderColor: PlatinumTheme.colors.gold,
  },
  chipTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, fontWeight: '700' },
  chipTxtActive: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '700' },
  primaryBtn: {
    minHeight: 50,
    backgroundColor: PlatinumTheme.colors.gold,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnTxt: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '700', fontSize: 15 },
  photoActionRow: { flexDirection: 'row', gap: 10 },
  secondaryBtn: {
    flex: 1,
    minHeight: 50,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  secondaryBtnTxt: { color: PlatinumTheme.colors.gold, fontWeight: '700', fontSize: 14, flexShrink: 1 },
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 14,
    padding: 15,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    gap: 10,
  },
  docHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  catBadge: {
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  catBadgeTxt: { color: PlatinumTheme.colors.cyan, fontSize: 12, fontWeight: '700' },
  docDate: { color: PlatinumTheme.colors.textMuted, fontSize: 12 },
  docTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 17, fontWeight: '700' },
  docRef: { color: PlatinumTheme.colors.emerald, fontSize: 13, fontWeight: '700' },
  docBtnRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  openBtn: {
    flex: 1,
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  openTxt: { color: PlatinumTheme.colors.gold, fontWeight: '700', fontSize: 14 },
  delBtn: {
    minHeight: 48,
    minWidth: 96,
    backgroundColor: ld('#3F1419', '#F6E4E6'),
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  delTxt: { color: ld('#FCA5A5', '#800404'), fontWeight: '700', fontSize: 14 },
  input: {
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.bg,
    color: PlatinumTheme.colors.textStrong,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  inputRtl: { textAlign: 'right' },
  emptyBox: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 14,
    padding: 24,
    alignItems: 'center',
    gap: 10,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  emptyTxt: {
    color: PlatinumTheme.colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  PlatformHint: { display: Platform.OS === 'ios' ? 'flex' : 'flex' },
});
