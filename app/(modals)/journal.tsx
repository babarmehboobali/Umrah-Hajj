import { ld } from '@/theme/lightAware';
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Image,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardSafeView } from '@/components/ui';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { useJournalStore, JournalEntry } from '@/store/useJournalStore';
import { PilgrimageKeepsakeCard } from '@/components/PilgrimageKeepsakeCard';
import { isRtlLanguage, t } from '@/i18n/translations';
import { appLocale } from '@/i18n/appLocale';

export default function JournalAndKeepsakeScreen() {
  const { language } = useAppStore();
  const { entries, addEntry, updateEntry, deleteEntry } = useJournalStore();
  const strings = t(language);
  const rtl = isRtlLanguage(language);

  const [tab, setTab] = useState<'journal' | 'keepsake'>('journal');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [placeLabel, setPlaceLabel] = useState('');
  const [body, setBody] = useState('');
  const [photoUriInput, setPhotoUriInput] = useState('');
  const [photoUris, setPhotoUris] = useState<string[]>([]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setPlaceLabel('');
    setBody('');
    setPhotoUriInput('');
    setPhotoUris([]);
  };

  const startEdit = (entry: JournalEntry) => {
    setEditingId(entry.id);
    setTitle(entry.title);
    setPlaceLabel(entry.placeLabel ?? '');
    setBody(entry.body);
    setPhotoUris(entry.photoUris);
    setTab('journal');
  };

  const handleAttachPhoto = () => {
    const trimmed = photoUriInput.trim();
    if (!trimmed) return;
    setPhotoUris((prev) => [...prev, trimmed]);
    setPhotoUriInput('');
  };

  const handleSaveEntry = async () => {
    if (!title.trim() && !body.trim()) {
      Alert.alert(strings.journalScreenTitle, strings.journalValidationEmpty);
      return;
    }

    if (editingId) {
      await updateEntry(editingId, {
        title: title || 'Reflection',
        body,
        placeLabel,
        photoUris,
      });
    } else {
      await addEntry({
        title: title || 'Reflection',
        body,
        placeLabel,
        photoUris,
      });
    }
    resetForm();
  };

  const confirmDelete = (entry: JournalEntry) => {
    Alert.alert(strings.commonDelete, entry.title, [
      { text: strings.commonCancel, style: 'cancel' },
      {
        text: strings.commonDelete,
        style: 'destructive',
        onPress: () => void deleteEntry(entry.id),
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardSafeView bottomInsetApplied>
      <View style={[styles.header, rtl && styles.rowReverse]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel={strings.commonBack}
        >
          <Ionicons name={rtl ? 'chevron-forward' : 'chevron-back'} size={24} color={PlatinumTheme.colors.textStrong} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{strings.journalScreenTitle}</Text>
        <View style={styles.headerSpacer} />
      </View>

      <View style={[styles.tabRow, rtl && styles.rowReverse]}>
        <TouchableOpacity
          style={[styles.tabBtn, tab === 'journal' && styles.tabBtnActive]}
          onPress={() => setTab('journal')}
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === 'journal' }}
        >
          <Ionicons
            name="book-outline"
            size={18}
            color={tab === 'journal' ? '#050A0E' : '#CFC8BA'}
          />
          <Text style={[styles.tabTxt, tab === 'journal' && styles.tabTxtActive]}>
            {strings.journalTabNotes}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabBtn, tab === 'keepsake' && styles.tabBtnActive]}
          onPress={() => setTab('keepsake')}
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === 'keepsake' }}
        >
          <Ionicons
            name="ribbon-outline"
            size={18}
            color={tab === 'keepsake' ? '#050A0E' : '#CFC8BA'}
          />
          <Text style={[styles.tabTxt, tab === 'keepsake' && styles.tabTxtActive]}>
            {strings.journalTabKeepsake}
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {tab === 'keepsake' ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{strings.keepsakeSectionTitle}</Text>
            <PilgrimageKeepsakeCard />
          </View>
        ) : (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                {editingId ? strings.journalEditTitle : strings.journalNewTitle}
              </Text>
              <Text style={styles.offlineHint}>{strings.journalOfflineOnlyNote}</Text>

              <TextInput
                style={styles.input}
                value={title}
                onChangeText={setTitle}
                placeholder={strings.journalTitlePlaceholder}
                placeholderTextColor={PlatinumTheme.colors.textMuted}
              />

              <TextInput
                style={styles.input}
                value={placeLabel}
                onChangeText={setPlaceLabel}
                placeholder={strings.journalPlacePlaceholder}
                placeholderTextColor={PlatinumTheme.colors.textMuted}
              />

              <TextInput
                style={[styles.input, styles.bodyInput]}
                value={body}
                onChangeText={setBody}
                placeholder={strings.journalBodyPlaceholder}
                placeholderTextColor={PlatinumTheme.colors.textMuted}
                multiline
                textAlignVertical="top"
              />

              <View style={[styles.photoAttachRow, rtl && styles.rowReverse]}>
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  value={photoUriInput}
                  onChangeText={setPhotoUriInput}
                  placeholder={strings.journalPhotoUriPlaceholder}
                  placeholderTextColor={PlatinumTheme.colors.textMuted}
                />
                <TouchableOpacity
                  style={styles.attachBtn}
                  onPress={handleAttachPhoto}
                  accessibilityRole="button"
                  accessibilityLabel={strings.journalAttachPhotoBtn}
                >
                  <Ionicons name="image-outline" size={20} color={PlatinumTheme.colors.textStrong} />
                </TouchableOpacity>
              </View>

              {photoUris.length > 0 ? (
                <View style={[styles.photoPreviewRow, rtl && styles.rowReverse]}>
                  {photoUris.map((uri, idx) => (
                    <View key={`${uri}_${idx}`} style={styles.thumbWrap}>
                      <Image source={{ uri }} style={styles.thumb} />
                      <TouchableOpacity
                        style={styles.removeThumbBtn}
                        onPress={() =>
                          setPhotoUris((prev) => prev.filter((_, i) => i !== idx))
                        }
                        accessibilityRole="button"
                        accessibilityLabel={strings.commonDelete}
                      >
                        <Ionicons name="close" size={14} color={PlatinumTheme.colors.textStrong} />
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              ) : null}

              <View style={[styles.formActions, rtl && styles.rowReverse]}>
                {editingId ? (
                  <TouchableOpacity
                    style={styles.cancelBtn}
                    onPress={resetForm}
                    accessibilityRole="button"
                  >
                    <Text style={styles.cancelBtnTxt}>{strings.commonCancel}</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  style={[styles.saveBtn, { flex: 1 }]}
                  onPress={() => void handleSaveEntry()}
                  accessibilityRole="button"
                >
                  <Ionicons name="save-outline" size={18} color="#052E16" />
                  <Text style={styles.saveBtnTxt}>{strings.journalSaveBtn}</Text>
                </TouchableOpacity>
              </View>
            </View>

            {entries.length === 0 ? (
              <Text style={styles.emptyTxt}>{strings.journalEmptyState}</Text>
            ) : (
              entries.map((entry) => (
                <View key={entry.id} style={styles.entryCard}>
                  <View style={[styles.entryTop, rtl && styles.rowReverse]}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.entryTitle}>{entry.title}</Text>
                      <Text style={styles.entryMeta}>
                        {new Date(entry.createdAtMs).toLocaleDateString(appLocale())}
                        {entry.placeLabel ? ` • ${entry.placeLabel}` : ''}
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={styles.iconBtn}
                      onPress={() => startEdit(entry)}
                      accessibilityRole="button"
                      accessibilityLabel={strings.journalEditTitle}
                    >
                      <Ionicons name="create-outline" size={18} color={PlatinumTheme.colors.textSecondary} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.iconBtn}
                      onPress={() => confirmDelete(entry)}
                      accessibilityRole="button"
                      accessibilityLabel={strings.commonDelete}
                    >
                      <Ionicons name="trash-outline" size={18} color={ld('#FCA5A5', '#800404')} />
                    </TouchableOpacity>
                  </View>

                  {entry.body ? <Text style={styles.entryBody}>{entry.body}</Text> : null}

                  {entry.photoUris.length > 0 ? (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      <View style={[styles.photoPreviewRow, rtl && styles.rowReverse]}>
                        {entry.photoUris.map((uri, i) => (
                          <Image
                            key={`${entry.id}_p_${i}`}
                            source={{ uri }}
                            style={styles.entryPhoto}
                          />
                        ))}
                      </View>
                    </ScrollView>
                  ) : null}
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: PlatinumTheme.colors.surfaceElevated,
  },
  rowReverse: { flexDirection: 'row-reverse' },
  backBtn: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surface,
  },
  headerTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 18, fontWeight: '700' },
  headerSpacer: { width: 48 },
  tabRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 12,
  },
  tabBtn: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.surfaceElevated,
  },
  tabBtnActive: {
    backgroundColor: PlatinumTheme.colors.gold,
    borderColor: PlatinumTheme.colors.gold,
  },
  tabTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 14, fontWeight: '700' },
  tabTxtActive: { color: PlatinumTheme.colors.bg },
  scroll: { padding: 16, gap: 14, paddingBottom: 36 },
  card: {
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.surfaceElevated,
    gap: 10,
  },
  cardTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 16, fontWeight: '700' },
  offlineHint: { color: PlatinumTheme.colors.textMuted, fontSize: 12 },
  input: {
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    paddingHorizontal: 12,
    color: PlatinumTheme.colors.textStrong,
    fontSize: 14,
  },
  bodyInput: { minHeight: 96, paddingTop: 12 },
  photoAttachRow: { flexDirection: 'row', gap: 8 },
  attachBtn: {
    minWidth: 48,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoPreviewRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  thumbWrap: { position: 'relative' },
  thumb: { width: 68, height: 68, borderRadius: 10, backgroundColor: PlatinumTheme.colors.surfaceElevated },
  removeThumbBtn: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
  },
  formActions: { flexDirection: 'row', gap: 8 },
  cancelBtn: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    justifyContent: 'center',
  },
  cancelBtnTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 14, fontWeight: '700' },
  saveBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.emerald,
  },
  saveBtnTxt: { color: '#052E16', fontSize: 15, fontWeight: '700' },
  emptyTxt: { color: PlatinumTheme.colors.textMuted, fontSize: 14, textAlign: 'center', paddingVertical: 16 },
  entryCard: {
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.surfaceElevated,
    gap: 8,
  },
  entryTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  entryTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 16, fontWeight: '700' },
  entryMeta: { color: PlatinumTheme.colors.cyan, fontSize: 12, fontWeight: '700', marginTop: 2 },
  iconBtn: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: PlatinumTheme.colors.surface,
  },
  entryBody: { color: PlatinumTheme.colors.textPrimary, fontSize: 14, lineHeight: 20 },
  entryPhoto: { width: 110, height: 110, borderRadius: 12, backgroundColor: PlatinumTheme.colors.surfaceElevated },
});
