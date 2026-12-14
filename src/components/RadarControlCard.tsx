import React, { useState } from 'react';
import { ActivityIndicator, Alert, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { startMeshSession, switchActiveGroup, userStartRadio, userStopRadio } from '@/engines/MeshSession';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { isRtlLanguage, t } from '@/i18n/translations';

/** v10.3: multi-group aware radar card ' create, join, switch active group, or toggle live radio. */
export function RadarControlCard() {
  const language = useAppStore((s) => s.language);
  const radarArmed = useAppStore((s) => s.radarArmed);
  const groups = useMeshStore((s) => s.groups);
  const group = useMeshStore((s) => s.group);
  const meshActive = useMeshStore((s) => s.meshActive);
  const capHit = useMeshStore((s) => s.groupCapHit);
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState(p2pMeshController.lastStartIssue);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      Alert.alert(strings.radarAlertTitle, String((err as Error)?.message ?? err));
    } finally {
      setIssue(p2pMeshController.lastStartIssue);
      setBusy(false);
    }
  };

  if (!group) {
    // v11.4.2 (t296u): no group yet, but the radio still runs by default to carry other phones' sealed messages
    // (community relay) and extend everyone's range. The user can stop it; their choice is remembered.
    const relayRunning = radarArmed && p2pMeshController.isRunning();
    return (
      <View style={styles.card}>
        <View style={[styles.row, rtl && styles.rowReverse]}>
          <Ionicons
            name={relayRunning ? 'radio' : 'radio-outline'}
            size={18}
            color={relayRunning ? PlatinumTheme.colors.emerald : PlatinumTheme.colors.amber}
          />
          <Text style={[styles.body, { flex: 1 }, rtl && styles.rtlText]}>{strings.settingsCommunityRelay}</Text>
          <TouchableOpacity
            style={[styles.btn, relayRunning ? styles.secondary : styles.primary, { flex: 0, paddingHorizontal: 16 }]}
            disabled={busy}
            onPress={() => (relayRunning ? (userStopRadio(), setIssue(null)) : void run(() => userStartRadio()))}
            accessibilityRole="button"
            accessibilityLabel={relayRunning ? strings.stopRadar : strings.startRadar}
          >
            {busy ? (
              <ActivityIndicator color={PlatinumTheme.colors.gold} />
            ) : (
              <Text style={relayRunning ? styles.secondaryTxt : styles.primaryTxt}>
                {relayRunning ? strings.stopRadar : strings.startRadar}
              </Text>
            )}
          </TouchableOpacity>
        </View>
        <Text style={[styles.body, rtl && styles.rtlText]}>{strings.noGroupBody}</Text>
        <View style={[styles.row, rtl && styles.rowReverse]}>
          <TouchableOpacity
            style={[styles.btn, styles.primary, rtl && styles.rowReverse]}
            disabled={busy}
            onPress={() => router.push('/(modals)/group-create')}
            accessibilityRole="button"
            accessibilityLabel={strings.createGroup}
          >
            <Ionicons name="add-circle-outline" size={18} color={PlatinumTheme.colors.inkOnGold} />
            <Text style={styles.primaryTxt}>{strings.createGroup}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.btn, styles.secondary, rtl && styles.rowReverse]}
            onPress={() => router.push('/(modals)/qr-pairing')}
            accessibilityRole="button"
            accessibilityLabel={strings.joinGroup}
          >
            <Ionicons name="qr-code-outline" size={18} color={PlatinumTheme.colors.gold} />
            <Text style={styles.secondaryTxt}>{strings.joinGroup}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const running = radarArmed && p2pMeshController.isRunning();
  const otherGroups = groups.filter((g) => g.groupId !== group.groupId);
  const subLabel =
    groups.length > 1
      ? strings.radarGroupsCountTapToEdit.replace('{count}', String(groups.length))
      : strings.radarTapToEditGroupAndInvite;

  return (
    <View style={styles.card}>
      <View style={[styles.row, rtl && styles.rowReverse]}>
        <Ionicons
          name={meshActive ? 'radio' : 'radio-outline'}
          size={18}
          color={meshActive ? PlatinumTheme.colors.emerald : PlatinumTheme.colors.amber}
        />
        <TouchableOpacity
          style={{ flex: 1 }}
          onPress={() => router.push({ pathname: '/(modals)/group-edit', params: { groupId: group.groupId } })}
          accessibilityRole="button"
          accessibilityLabel={group.groupName}
        >
          <Text style={[styles.title, rtl && styles.rtlText]} numberOfLines={1}>
            {group.groupName}
          </Text>
          <Text style={[styles.sub, rtl && styles.rtlText]} numberOfLines={1}>
            {subLabel}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.btn, running ? styles.secondary : styles.primary, { flex: 0, paddingHorizontal: 16 }]}
          disabled={busy}
          onPress={() => (running ? (userStopRadio(), setIssue(null)) : void run(() => startMeshSession(group)))}
          accessibilityRole="button"
          accessibilityLabel={running ? strings.stopRadar : strings.startRadar}
        >
          {busy ? (
            <ActivityIndicator color={PlatinumTheme.colors.gold} />
          ) : (
            <Text style={running ? styles.secondaryTxt : styles.primaryTxt}>
              {running ? strings.stopRadar : strings.startRadar}
            </Text>
          )}
        </TouchableOpacity>
      </View>

      {otherGroups.length > 0 ? (
        <View style={[styles.switchRow, rtl && styles.rowReverse]}>
          {otherGroups.slice(0, 3).map((g) => (
            <TouchableOpacity
              key={g.groupId}
              style={[styles.pill, rtl && styles.rowReverse]}
              disabled={busy}
              onPress={() => void run(() => switchActiveGroup(g.groupId))}
              accessibilityRole="button"
              accessibilityLabel={g.groupName}
            >
              <Ionicons name="swap-horizontal" size={13} color={PlatinumTheme.colors.cyan} />
              <Text style={[styles.pillTxt, rtl && styles.rtlText]} numberOfLines={1}>
                {g.groupName}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

      <View style={[styles.footerActions, rtl && styles.rowReverse]}>
        <TouchableOpacity
          style={[styles.linkBtn, rtl && styles.rowReverse]}
          onPress={() => router.push('/(modals)/group-create')}
          accessibilityRole="button"
          accessibilityLabel={strings.newGroup}
        >
          <Ionicons name="add" size={16} color={PlatinumTheme.colors.gold} />
          <Text style={styles.linkTxt}>{strings.newGroup}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.linkBtn, rtl && styles.rowReverse]}
          onPress={() => router.push('/(modals)/qr-pairing')}
          accessibilityRole="button"
          accessibilityLabel={strings.joinGroup}
        >
          <Ionicons name="qr-code-outline" size={15} color={PlatinumTheme.colors.cyan} />
          <Text style={[styles.linkTxt, { color: PlatinumTheme.colors.cyan }]}>{strings.joinGroup}</Text>
        </TouchableOpacity>
      </View>

      {running && issue === 'permissions_denied' ? (
        <Text style={[styles.warn, rtl && styles.rtlText]} onPress={() => void Linking.openSettings()}>
          {strings.radioPermsDenied}
        </Text>
      ) : null}
      {running && issue === 'radio_unavailable' ? (
        <Text style={[styles.warn, rtl && styles.rtlText]}>{strings.radioUnavailable}</Text>
      ) : null}
      {capHit ? <Text style={[styles.warn, rtl && styles.rtlText]}>{strings.groupCapReached}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    gap: 10,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowReverse: { flexDirection: 'row-reverse' },
  rtlText: { textAlign: 'right' },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 15, fontWeight: '700', textAlign: 'left', lineHeight: 21 },
  sub: { color: PlatinumTheme.colors.textSecondary, fontSize: 11, textAlign: 'left', lineHeight: 16 },
  body: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, lineHeight: 19, textAlign: 'left' },
  btn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: { backgroundColor: PlatinumTheme.colors.gold },
  primaryTxt: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '700', fontSize: 14 },
  secondary: { borderWidth: 1, borderColor: PlatinumTheme.colors.gold },
  secondaryTxt: { color: PlatinumTheme.colors.gold, fontWeight: '700', fontSize: 14 },
  switchRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 999,
    paddingHorizontal: 11,
    minHeight: 48,
    maxWidth: '48%',
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  pillTxt: { color: PlatinumTheme.colors.textPrimary, fontSize: 12, fontWeight: '700' },
  footerActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: PlatinumTheme.colors.border,
    paddingTop: 8,
  },
  linkBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 48, paddingHorizontal: 6 },
  linkTxt: { color: PlatinumTheme.colors.gold, fontSize: 12, fontWeight: '700' },
  warn: { color: PlatinumTheme.colors.amber, fontSize: 12, lineHeight: 17, textAlign: 'left' },
});
