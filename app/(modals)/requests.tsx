/**
 * v11.4.1 (t255u/t258u): Requests inbox. Messages from linked networks arrive as professional contact requests
 * (name, network, short verifiable ID, first-message preview) with Accept / Decline / Block. Accepting opens a
 * normal 1:1 thread. Accepted contacts are listed below ("Linked chats") with an unread badge. Public broadcasts
 * stay in the Linked networks panel and never appear here; background relay is unaffected by any choice here.
 */
import { sendNearbyFriendAck } from '@/features/nearby/nearbyFriends';
import { ui140 } from '@/i18n/ui140';
import { openFriendProfile } from '@/features/profile/useMemberSheetStore';
import React from 'react';
import { View, Text, FlatList, TouchableOpacity, StyleSheet, Alert, Share } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { t, isRtlLanguage } from '@/i18n/translations';
import { hexA } from '@/theme/themes';
import { NETWORK_LABEL } from '@/interop/flags';
import { useForeignContactsStore, pendingIncoming, acceptedContacts, formatReportsForExport, type ForeignContact } from '@/interop/contacts/foreignContacts';
import { incomingDirectRequests, useFriendsStore, type FriendRequestItem } from '@/store/useFriendsStore';
import { SUPPORT_EMAIL } from '@/config/legal';
import * as Linking from 'expo-linking';

export default function RequestsModal() {
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);

  const contacts = useForeignContactsStore((s) => s.contacts);
  const accept = useForeignContactsStore((s) => s.accept);
  const decline = useForeignContactsStore((s) => s.decline);
  const block = useForeignContactsStore((s) => s.block);
  const report = useForeignContactsStore((s) => s.report);
  const reports = useForeignContactsStore((s) => s.reports);
  const friendRequests = useFriendsStore((s) => s.requests);
  const acceptDirect = useFriendsStore((s) => s.acceptRequest);
  const rejectDirect = useFriendsStore((s) => s.rejectForSession);
  const directPending = incomingDirectRequests(friendRequests);

  const state = { contacts } as any;
  const pending = pendingIncoming(state);
  const accepted = acceptedContacts(state);

  const openThread = (c: ForeignContact) => router.push({ pathname: '/(modals)/foreign-thread', params: { key: c.key } });
  const confirmBlock = (c: ForeignContact) => Alert.alert(strings.foreignBlockTitle, strings.foreignBlockBody, [
    { text: strings.cancel, style: 'cancel' },
    { text: strings.reqBlock, style: 'destructive', onPress: () => block(c.key) },
  ]);

  const confirmReport = (c: ForeignContact) => Alert.alert(strings.reqReportTitle, strings.reqReportBody, [
    { text: strings.cancel, style: 'cancel' },
    {
      text: strings.reqReport,
      onPress: () => {
        report(c.key);
        Alert.alert(strings.reqReportSaved, undefined, [
          { text: strings.reqDecline, onPress: () => decline(c.key) },
          { text: strings.reqBlock, style: 'destructive', onPress: () => block(c.key) },
          { text: strings.done, style: 'cancel' },
        ]);
      },
    },
  ]);

  const confirmRejectDirect = (r: FriendRequestItem) => Alert.alert(strings.reqReject, strings.reqRejectSessionBody, [
    { text: strings.cancel, style: 'cancel' },
    { text: strings.reqReject, style: 'destructive', onPress: () => rejectDirect(r.userId) },
  ]);

  const confirmReportDirect = (r: FriendRequestItem) => Alert.alert(strings.reqReportTitle, strings.reqReportBody, [
    { text: strings.cancel, style: 'cancel' },
    {
      text: strings.reqReport,
      onPress: () => {
        Alert.alert(strings.reqReportSaved, undefined, [
          { text: strings.reqReject, onPress: () => rejectDirect(r.userId) },
          { text: strings.done, style: 'cancel' },
        ]);
      },
    },
  ]);

  const exportReports = async () => {
    const list = useForeignContactsStore.getState().reports ?? [];
    if (!list.length) {
      Alert.alert(strings.reqReportsEmpty);
      return;
    }
    const message = formatReportsForExport(list);
    try {
      await Share.share({ message, title: strings.reqReportsExport });
    } catch {
      try {
        await Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(strings.reqReportsExport)}&body=${encodeURIComponent(message)}`);
      } catch {
        /* ignore */
      }
    }
  };

  const sections: Array<
    | { type: 'header'; title: string; sub?: string }
    | { type: 'pending'; c: ForeignContact }
    | { type: 'accepted'; c: ForeignContact }
    | { type: 'empty'; which: 'pending' | 'accepted' | 'direct' }
    | { type: 'direct'; r: FriendRequestItem }
  > = [];
  sections.push({ type: 'header', title: strings.reqDirectSection });
  if (directPending.length) directPending.forEach((r) => sections.push({ type: 'direct', r }));
  else sections.push({ type: 'empty', which: 'direct' });
  sections.push({ type: 'header', title: strings.reqPendingSection });
  if (pending.length) pending.forEach((c) => sections.push({ type: 'pending', c }));
  else sections.push({ type: 'empty', which: 'pending' });
  sections.push({ type: 'header', title: strings.reqAcceptedSection });
  if (accepted.length) accepted.forEach((c) => sections.push({ type: 'accepted', c }));
  else sections.push({ type: 'empty', which: 'accepted' });

  return (
    <SafeAreaView style={styles.container}>
      <View style={[styles.header, rtl && styles.rowRev]}>
        <TouchableOpacity onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={strings.done} hitSlop={8} style={styles.hbtn}>
          <Ionicons name={rtl ? 'chevron-forward' : 'chevron-back'} size={24} color={PlatinumTheme.colors.textPrimary} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, rtl && styles.textRight]} accessibilityRole="header">{strings.reqInboxTitle}</Text>
          <Text style={[styles.sub, rtl && styles.textRight]}>{strings.reqInboxSubtitle}</Text>
        </View>
        <TouchableOpacity onPress={() => void exportReports()} accessibilityRole="button" accessibilityLabel={strings.reqReportsExport} hitSlop={8} style={styles.hbtn}>
          <Ionicons name="share-outline" size={22} color={reports?.length ? PlatinumTheme.colors.gold : PlatinumTheme.colors.textMuted} />
        </TouchableOpacity>
      </View>

      <FlatList
        data={sections}
        keyExtractor={(_, i) => String(i)}
        contentContainerStyle={{ paddingBottom: 30 }}
        renderItem={({ item }) => {
          if (item.type === 'header') return <Text style={[styles.section, rtl && styles.textRight]}>{item.title}</Text>;
          if (item.type === 'empty') return (
            <View style={styles.emptyCard}>
              <Ionicons name={item.which === 'direct' ? 'phone-portrait-outline' : item.which === 'pending' ? 'mail-open-outline' : 'chatbubbles-outline'} size={26} color={PlatinumTheme.colors.textMuted} />
              <Text style={styles.emptyTxt}>{item.which === 'direct' ? strings.reqDirectEmpty : item.which === 'pending' ? strings.reqEmptyPending : strings.reqEmptyAccepted}</Text>
            </View>
          );
          if (item.type === 'direct') {
            const r = item.r;
            return (
              <View style={styles.card}>
                <View style={[styles.cardTop, rtl && styles.rowRev]}>
                  <TouchableOpacity style={[styles.cardTop, rtl && styles.rowRev, { flex: 1 }]} onPress={() => openFriendProfile(r.userId)} accessibilityRole="button" accessibilityLabel={`${ui140(language).profile}: ${r.displayName}`} testID={`requestProfile-${r.userId}`}>
                    <View style={styles.avatar}><Text style={styles.avatarTxt}>{(r.displayName[0] ?? '?').toUpperCase()}</Text></View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.name, rtl && styles.textRight]} numberOfLines={1}>{r.displayName}</Text>
                      <View style={[styles.badgeRow, rtl && styles.rowRev]}>
                        <View style={styles.badge}><Text style={styles.badgeTxt}>{strings.reqDirectNetwork}</Text></View>
                      </View>
                    </View>
                  </TouchableOpacity>
                </View>
                <View style={[styles.actions, rtl && styles.rowRev]}>
                  <TouchableOpacity style={[styles.btn, styles.accept]} onPress={() => { if (acceptDirect(r.userId)) void sendNearbyFriendAck(r.userId); }} accessibilityRole="button" accessibilityLabel={strings.reqAccept}>
                    <Text style={styles.acceptTxt}>{strings.reqAccept}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.btn, styles.decline]} onPress={() => confirmRejectDirect(r)} accessibilityRole="button" accessibilityLabel={strings.reqReject}>
                    <Text style={styles.declineTxt}>{strings.reqReject}</Text>
                  </TouchableOpacity>
                </View>
                <TouchableOpacity onPress={() => confirmReportDirect(r)} accessibilityRole="button" style={styles.reportBtn} accessibilityLabel={strings.reqReport}>
                  <Text style={styles.reportTxt}>{strings.reqReport}</Text>
                </TouchableOpacity>
              </View>
            );
          }
          const c = item.c;
          const net = NETWORK_LABEL[c.network];
          if (item.type === 'pending') return (
            <View style={styles.card}>
              <View style={[styles.cardTop, rtl && styles.rowRev]}>
                <View style={styles.avatar}><Text style={styles.avatarTxt}>{(c.displayName[0] ?? '?').toUpperCase()}</Text></View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.name, rtl && styles.textRight]} numberOfLines={1}>{c.displayName}</Text>
                  <View style={[styles.badgeRow, rtl && styles.rowRev]}>
                    <View style={styles.badge}><Text style={styles.badgeTxt}>{net}</Text></View>
                    <Text style={styles.fp}>{strings.reqIdShort.replace('{fp}', c.fingerprint)}{c.verified ? ' ✓' : ''}</Text>
                  </View>
                </View>
              </View>
              {!!c.preview && <Text style={[styles.preview, rtl && styles.textRight]} numberOfLines={2}>{c.preview}</Text>}
              <View style={[styles.actions, rtl && styles.rowRev]}>
                <TouchableOpacity style={[styles.btn, styles.accept]} onPress={() => { accept(c.key); openThread(c); }} accessibilityRole="button">
                  <Text style={styles.acceptTxt}>{strings.reqAccept}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.btn, styles.decline]} onPress={() => decline(c.key)} accessibilityRole="button">
                  <Text style={styles.declineTxt}>{strings.reqDecline}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.btn, styles.blockBtn]} onPress={() => confirmBlock(c)} accessibilityRole="button">
                  <Text style={styles.blockTxt}>{strings.reqBlock}</Text>
                </TouchableOpacity>
              </View>
              <TouchableOpacity onPress={() => confirmReport(c)} accessibilityRole="button" style={styles.reportBtn}>
                <Text style={styles.reportTxt}>{strings.reqReport}</Text>
              </TouchableOpacity>
            </View>
          );
          // accepted row
          return (
            <TouchableOpacity style={[styles.row, rtl && styles.rowRev]} onPress={() => openThread(c)} accessibilityRole="button">
              <View style={styles.avatar}><Text style={styles.avatarTxt}>{(c.displayName[0] ?? '?').toUpperCase()}</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.name, rtl && styles.textRight]} numberOfLines={1}>{c.displayName}</Text>
                <Text style={[styles.rowPreview, rtl && styles.textRight]} numberOfLines={1}>{net}{c.preview ? ` · ${c.preview}` : ''}</Text>
              </View>
              {c.unread > 0 && <View style={styles.unread}><Text style={styles.unreadTxt}>{c.unread > 99 ? '99+' : c.unread}</Text></View>}
              <Ionicons name={rtl ? 'chevron-back' : 'chevron-forward'} size={18} color={PlatinumTheme.colors.textMuted} />
            </TouchableOpacity>
          );
        }}
      />
    </SafeAreaView>
  );
}

const C = PlatinumTheme.colors;
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
  rowRev: { flexDirection: 'row-reverse' },
  hbtn: { padding: 6 },
  title: { color: C.textPrimary, fontSize: 20, fontWeight: '800' },
  sub: { color: C.textMuted, fontSize: 12, marginTop: 1 },
  textRight: { textAlign: 'right' },
  section: { color: C.textSecondary, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, paddingHorizontal: 16, paddingTop: 18, paddingBottom: 6 },
  card: { backgroundColor: C.surface, marginHorizontal: 12, marginVertical: 5, borderRadius: 14, padding: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: hexA(C.gold, 0.2), alignItems: 'center', justifyContent: 'center' },
  avatarTxt: { color: C.gold, fontSize: 18, fontWeight: '700' },
  name: { color: C.textPrimary, fontSize: 16, fontWeight: '700' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3 },
  badge: { backgroundColor: hexA(C.emerald, 0.2), borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
  badgeTxt: { color: C.emerald, fontSize: 11, fontWeight: '600' },
  fp: { color: C.textMuted, fontSize: 11 },
  preview: { color: C.textSecondary, fontSize: 14, marginTop: 10, lineHeight: 19 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  btn: { flex: 1, borderRadius: 14, paddingVertical: 10, alignItems: 'center' },
  accept: { backgroundColor: C.gold },
  acceptTxt: { color: C.inkOnGold, fontWeight: '700', fontSize: 14 },
  decline: { backgroundColor: C.surfaceElevated },
  declineTxt: { color: C.textSecondary, fontWeight: '600', fontSize: 14 },
  blockBtn: { backgroundColor: hexA(C.danger, 0.16) },
  blockTxt: { color: C.danger, fontWeight: '600', fontSize: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  rowPreview: { color: C.textMuted, fontSize: 13, marginTop: 2 },
  unread: { minWidth: 20, height: 20, borderRadius: 14, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  unreadTxt: { color: C.inkOnGold, fontSize: 11, fontWeight: '800' },
  emptyCard: { alignItems: 'center', gap: 8, paddingVertical: 24, marginHorizontal: 12 },
  emptyTxt: { color: C.textMuted, fontSize: 13, textAlign: 'center', paddingHorizontal: 30, lineHeight: 18 },
  reportBtn: { marginTop: 8, alignSelf: 'flex-start', paddingVertical: 4 },
  reportTxt: { color: C.textMuted, fontSize: 13, fontWeight: '600', textDecorationLine: 'underline' },
});
