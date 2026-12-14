import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardSafeView } from '@/components/ui';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { useFriendsStore } from '@/store/useFriendsStore';
import { createAndStartGroup } from '@/engines/MeshSession';
import { pickPhoto, makeAvatar } from '@/engines/ImageTools';
import { t, isRtlLanguage } from '@/i18n/translations';

export default function GroupCreateModal() {
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [photoUri, setPhotoUri] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  const handlePickPhoto = async () => {
    try {
      const picked = await pickPhoto('library', true);
      if (!picked) return;
      const avatar = await makeAvatar(picked);
      setPhotoUri(avatar?.uri ?? picked.uri);
    } catch {
      Alert.alert(strings.groupPhotoErrorTitle, strings.groupPhotoErrorBody);
    }
  };

  const handleCreate = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      Alert.alert(strings.groupNameRequiredTitle, strings.groupNameRequiredBody);
      return;
    }
    setBusy(true);
    try {
      const created = await createAndStartGroup(trimmed, { photoUri, description });
      const showQr = () => router.replace({ pathname: '/(modals)/qr-pairing', params: { groupId: created.groupId, mode: 'show' } });
      // 1.4.0 / 11.9.0 (t563u-t565u): with friends saved, offer to pick them right away (WhatsApp style); the QR path stays.
      if (useFriendsStore.getState().friends.length > 0) {
        Alert.alert(strings.groupCreateAskTitle, undefined, [
          { text: strings.groupCreateChooseFriends, onPress: () => router.replace({ pathname: '/(modals)/group-edit', params: { groupId: created.groupId, addFriends: '1' } }) },
          { text: strings.groupCreateShowQr, onPress: showQr },
        ], { cancelable: false });
      } else showQr();
    } catch (err) {
      Alert.alert(strings.groupCreateErrorTitle, String((err as Error)?.message ?? err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardSafeView bottomInsetApplied>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={[styles.header, rtl && styles.rowReverse]}>
          <Text style={[styles.title, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
            {strings.createGroup}
          </Text>
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel={strings.cancel}
          >
            <Text style={styles.closeTxt} allowFontScaling>
              {strings.cancel}
            </Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={styles.photoPicker}
          onPress={() => void handlePickPhoto()}
          accessibilityRole="button"
          accessibilityLabel={strings.addGroupPhoto}
        >
          {photoUri ? (
            <Image source={{ uri: photoUri }} style={styles.photoImg} />
          ) : (
            <View style={styles.photoPlaceholder}>
              <Ionicons name="camera" size={28} color={PlatinumTheme.colors.gold} />
              <Text style={styles.photoHint} allowFontScaling>
                {strings.addGroupPhoto}
              </Text>
            </View>
          )}
        </TouchableOpacity>

        <View style={styles.field}>
          <Text style={[styles.label, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
            {strings.groupNameLabel}
          </Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder={strings.groupNamePlaceholder}
            placeholderTextColor={PlatinumTheme.colors.textMuted}
            style={[styles.input, { textAlign: rtl ? 'right' : 'left' }]}
            maxLength={36}
            autoFocus
            allowFontScaling
          />
        </View>

        <View style={styles.field}>
          <Text style={[styles.label, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
            {strings.groupDescriptionLabel}
          </Text>
          <TextInput
            value={description}
            onChangeText={setDescription}
            placeholder={strings.groupDescriptionPlaceholder}
            placeholderTextColor={PlatinumTheme.colors.textMuted}
            style={[styles.input, styles.multiline, { textAlign: rtl ? 'right' : 'left' }]}
            maxLength={140}
            multiline
            allowFontScaling
          />
        </View>

        <Text style={[styles.note, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
          {strings.createGroupOfflineNote}
        </Text>

        <TouchableOpacity
          style={[styles.createBtn, rtl && styles.rowReverse, !name.trim() && styles.createBtnDisabled]}
          disabled={busy || !name.trim()}
          onPress={() => void handleCreate()}
          accessibilityRole="button"
          accessibilityLabel={strings.createAndShowInvite}
        >
          {busy ? (
            <ActivityIndicator color={PlatinumTheme.colors.inkOnGold} />
          ) : (
            <>
              <Ionicons name="qr-code" size={20} color={PlatinumTheme.colors.inkOnGold} />
              <Text style={styles.createTxt} allowFontScaling>
                {strings.createAndShowInvite}
              </Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
      </KeyboardSafeView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 18, gap: 16 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  rowReverse: { flexDirection: 'row-reverse' },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 20, lineHeight: 26, fontWeight: '700' },
  closeBtn: { minHeight: 48, minWidth: 64, alignItems: 'flex-end', justifyContent: 'center' },
  closeTxt: { color: PlatinumTheme.colors.gold, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  photoPicker: {
    alignSelf: 'center',
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1.5,
    borderColor: PlatinumTheme.colors.goldDim,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoImg: { width: 96, height: 96 },
  photoPlaceholder: { alignItems: 'center', gap: 4, paddingHorizontal: 6 },
  photoHint: { color: PlatinumTheme.colors.gold, fontSize: 11, lineHeight: 14, fontWeight: '700', textAlign: 'center' },
  field: { gap: 6 },
  label: { color: PlatinumTheme.colors.textPrimary, fontSize: 13, lineHeight: 18, fontWeight: '700', textAlign: 'left' },
  input: {
    backgroundColor: PlatinumTheme.colors.surface,
    color: PlatinumTheme.colors.textStrong,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 50,
    fontSize: 15,
    lineHeight: 20,
    textAlign: 'left',
  },
  multiline: { minHeight: 80, textAlignVertical: 'top' },
  note: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 18, textAlign: 'left' },
  createBtn: {
    backgroundColor: PlatinumTheme.colors.gold,
    minHeight: 54,
    borderRadius: 14,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
    marginTop: 4,
  },
  createBtnDisabled: { opacity: 0.45 },
  createTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 15, lineHeight: 20, fontWeight: '700' },
});
