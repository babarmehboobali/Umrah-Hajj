import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@/components/ui/Icon';
import { usePlatinum } from '@/theme/usePlatinum';
import { SIZES } from '@/theme/designTokens';
import { useAppStore } from '@/store/useAppStore';
import { tree140 } from '@/i18n/settingsTree140';
import { hajjRedesignCopy } from '@/components/redesignHajj/strings';
import { SETTINGS_SECTION_ICONS, SETTINGS_SECTION_IDS, type SettingsSectionId } from './settingsTree';

export function openSettingsSection(id: SettingsSectionId) {
  router.push({ pathname: '/(modals)/settings', params: { section: id } } as never);
}

/** The existing section order and all controls are retained; small groups make the hub easier to scan. */
export function SettingsHub({ bottomPad = 24, embedded = false }: { bottomPad?: number; embedded?: boolean }) {
  const { c: C, x, rtl, minTap } = usePlatinum();
  const styles = makeStyles();
  const language = useAppStore((s) => s.language);
  const profile = useAppStore((s) => s.profile);
  const tr = tree140(language);
  const copy = hajjRedesignCopy(language);
  const align = { textAlign: rtl ? ('right' as const) : ('left' as const) };
  const groups = [
    { title: copy.connectionGroup, ids: SETTINGS_SECTION_IDS.slice(1, 5) },
    { title: copy.personalGroup, ids: SETTINGS_SECTION_IDS.slice(5, 7) },
    { title: copy.deviceGroup, ids: SETTINGS_SECTION_IDS.slice(7, 9) },
    { title: copy.supportGroup, ids: SETTINGS_SECTION_IDS.slice(9) },
  ];
  const content = <>
    <TouchableOpacity
      testID="settings-profile-card"
      style={[styles.profileCard, { backgroundColor: C.surface, borderColor: C.border }, rtl && styles.rev]}
      onPress={() => openSettingsSection('profile')}
      accessibilityRole="button"
      accessibilityLabel={`${profile.displayName || tr.secTitle.profile}. ${tr.editProfile}`}
    >
      <View style={[styles.avatar, { backgroundColor: x.primarySoft }]}>
        <Text style={[styles.avatarTxt, { color: C.gold }]}>{(profile.displayName || '?').trim().charAt(0).toUpperCase() || '?'}</Text>
      </View>
      <View style={styles.flex}>
        <Text style={[styles.name, { color: C.textPrimary }, align]}>{profile.displayName || tr.secTitle.profile}</Text>
        <Text style={[styles.sub, { color: C.textSecondary }, align]}>{tr.editProfile}</Text>
      </View>
      <Ionicons name={rtl ? 'chevron-back' : 'chevron-forward'} size={20} color={C.textMuted} />
    </TouchableOpacity>
    <View style={[styles.quickRow, rtl && styles.rev]}>
      <TouchableOpacity
        testID="settings-quick-qr"
        style={[styles.quickAction, { minHeight: minTap, backgroundColor: C.surfaceElevated }, rtl && styles.rev]}
        onPress={() => router.push({ pathname: '/(modals)/profile-setup', params: { showQr: '1' } } as never)}
        accessibilityRole="button"
        accessibilityLabel={tr.myQr}
      >
        <Ionicons name="qr-code-outline" size={20} color={C.gold} />
        <Text style={[styles.quickText, { color: C.textPrimary }, align]}>{tr.myQr}</Text>
      </TouchableOpacity>
      <TouchableOpacity
        testID="settings-quick-backup"
        style={[styles.quickAction, { minHeight: minTap, backgroundColor: C.surfaceElevated }, rtl && styles.rev]}
        onPress={() => router.push('/(modals)/backup')}
        accessibilityRole="button"
        accessibilityLabel={tr.backupKeys}
      >
        <Ionicons name="key-outline" size={20} color={C.gold} />
        <Text style={[styles.quickText, { color: C.textPrimary }, align]}>{tr.backupKeys}</Text>
      </TouchableOpacity>
    </View>
    {groups.map((group) => <View key={group.ids[0]} style={styles.group}>
      <Text style={[styles.groupTitle, { color: C.textSecondary }, align]} accessibilityRole="header">{group.title}</Text>
      <View style={[styles.card, { backgroundColor: C.surface, borderColor: C.border }]}>
        {group.ids.map((id, i) => (
          <TouchableOpacity
            key={id}
            testID={`settings-section-${id}`}
            style={[styles.row, { minHeight: Math.max(72, minTap) }, rtl && styles.rev, i < group.ids.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border }]}
            onPress={() => openSettingsSection(id)}
            accessibilityRole="button"
            accessibilityLabel={`${tr.secTitle[id]}. ${tr.secSub[id]}`}
          >
            <View style={[styles.iconWrap, { backgroundColor: id === 'privacy' ? x.primarySoft : C.surfaceElevated }]}>
              <Ionicons name={SETTINGS_SECTION_ICONS[id] as never} size={SIZES.icon} color={C.gold} />
            </View>
            <View style={styles.flex}>
              <Text style={[styles.title, { color: C.textPrimary }, align]} allowFontScaling>{tr.secTitle[id]}</Text>
              <Text style={[styles.sub, { color: C.textSecondary }, align]} allowFontScaling>{tr.secSub[id]}</Text>
            </View>
            <Ionicons name={rtl ? 'chevron-back' : 'chevron-forward'} size={18} color={C.textMuted} />
          </TouchableOpacity>
        ))}
      </View>
    </View>)}
  </>;
  // The section modal already scrolls; avoid nesting vertical scroll views there.
  return embedded
    ? <View style={[styles.body, { paddingBottom: bottomPad }]} testID="settingsHub">{content}</View>
    : <ScrollView contentContainerStyle={[styles.body, { paddingBottom: bottomPad }]} testID="settingsHub">{content}</ScrollView>;
}

const makeStyles = () => StyleSheet.create({
  body: { padding: 16, gap: 16 },
  flex: { flex: 1, minWidth: 0 },
  rev: { flexDirection: 'row-reverse' },
  profileCard: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 96, padding: 18, borderRadius: 24, borderWidth: 1 },
  avatar: { width: 58, height: 58, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  avatarTxt: { fontSize: 24, fontWeight: '700' },
  name: { fontSize: 21, lineHeight: 29, fontWeight: '700' },
  quickRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  quickAction: { flex: 1, minWidth: 136, flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 16, gap: 9 },
  quickText: { flex: 1, fontSize: 14, lineHeight: 21, fontWeight: '600' },
  group: { gap: 9 },
  groupTitle: { fontSize: 13, lineHeight: 20, fontWeight: '600', paddingHorizontal: 4, marginTop: 6 },
  card: { borderRadius: 22, borderWidth: 1, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingHorizontal: 15, paddingVertical: 13 },
  iconWrap: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, lineHeight: 23, fontWeight: '600' },
  sub: { fontSize: 13, lineHeight: 20, marginTop: 2 },
});
