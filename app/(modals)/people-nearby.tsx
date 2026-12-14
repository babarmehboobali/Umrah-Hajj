import {QrEntry} from '@/features/qrConnect/QrEntry';
/**
 * 11.6.0 (t470u): People nearby across SmartPath apps. Everyone close by with Hajj & Umrah Offline Chat or RoamMesh
 * shows up with a guest name, which app they use, and signal (direct / hops). "Add" sends a signed friend request;
 * after they accept you can chat 1:1 privately (X25519). Long-press to block. Groups are never mixed.
 * 11.7.0: Platinum rows (presence avatar, app + signal badges, 48 dp Add button, haptic on send).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { PlatinumExtras as X } from '@/theme/platinumTokens';
import { PresenceAvatar } from '@/components/ui/PresenceAvatar';
import { PlatinumBadge } from '@/components/ui/PlatinumBadge';
import * as Haptics from '@/utils/haptics';
import { useAppStore } from '@/store/useAppStore';
import { useFriendsStore } from '@/store/useFriendsStore';
import { radioLinkLabel } from '@/i18n/radioLinks';
import { isRtlLanguage, t } from '@/i18n/translations';
import { v116T, type V116Strings } from '@/i18n/v116';
import { LinkedPeopleSection } from '@/components/LinkedPeopleSection';
import { usePeopleNearbyStore } from '@/features/nearby/usePeopleNearbyStore';
import { hasStoredRequest, useFriendChatStore } from '@/features/nearby/useFriendChatStore';
import { sendNearbyFriendRequest } from '@/features/nearby/nearbyFriends';
import { guestNick, visibleNearbyPeople, type SmartPathApp } from '@/features/nearby/nearbyPolicy';
import { nearbyPersonName } from '@/features/nearby/nearbyFriendsPolicy';

const C = PlatinumTheme.colors;

function appLabel(app: SmartPathApp | undefined, r: V116Strings): string {
  return app === 'hu' ? r.nbAppHajj : app === 'other' ? r.nbAppOther : r.nbAppRoam;
}

export default function PeopleNearbyModal() {
  const language = useAppStore((s) => s.language);
  const r = v116T(language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const textAlign = rtl ? 'right' : 'left';
  const visible = usePeopleNearbyStore((s) => s.visible);
  const peopleMap = usePeopleNearbyStore((s) => s.people);
  const blocked = usePeopleNearbyStore((s) => s.blocked);
  const radioLinks = usePeopleNearbyStore((s) => s.radioLinks);
  const pendingReqs = useFriendChatStore((s) => s.pendingReqs);
  const requested = useFriendChatStore((s) => s.requested);
  // 11.7.1 (t511u/t512u): people we know as friends show their real name and a Message button, not "Guest-####".
  const nearbyToUser = useFriendChatStore((s) => s.nearbyToUser);
  const friendList = useFriendsStore((s) => s.friends);
  const incoming = useFriendsStore((s) => s.requests.filter((q) => q.direction === 'incoming').length);
  const [tick, setTick] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setTick(Date.now()), 10_000);
    return () => clearInterval(id);
  }, []);
  const people = useMemo(() => visibleNearbyPeople(peopleMap, blocked, Math.max(tick, Date.now())), [peopleMap, blocked, tick]);

  const onAdd = async (nid: number) => {
    const res = await sendNearbyFriendRequest(nid);
    if (res.ok) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      Alert.alert(r.nbAdd, res.confirmed ? strings.deliveryDelivered : strings.friendsRequestSentMesh);
    } else if (res.reason === 'rate') Alert.alert(r.nbAdd, r.nbRequestRate);
    else if (res.reason === 'queued') Alert.alert(r.nbAdd, strings.friendsRequestQueuedOffline);
    else if (res.reason === 'radio') Alert.alert(r.nbAdd, r.fcNoRadio);
  };

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={[styles.header, rtl && styles.rowRev]}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back" hitSlop={12}>
          <Ionicons name={rtl ? 'chevron-forward' : 'chevron-back'} size={24} color={C.textPrimary} />
        </Pressable>
        <Text style={[styles.title, { textAlign, flex: 1 }]}>{r.pnTitle}</Text>
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <QrEntry/>
        <View style={[styles.card, rtl && styles.rowRev, { flexDirection: rtl ? 'row-reverse' : 'row', alignItems: 'center' }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { textAlign }]}>{r.pnVisible}</Text>
            <Text style={[styles.hint, { textAlign }]}>{r.pnVisibleHint}</Text>
          </View>
          <Switch value={visible} onValueChange={(on) => usePeopleNearbyStore.getState().setVisible(on)} accessibilityLabel={r.pnVisible} />
        </View>
        {visible ? (
          <>
            <Text style={[styles.cardTitle, { textAlign }]}>
              {people.length ? r.nbPeople.replace('{n}', String(people.length)) : r.nbPeopleSearching}
            </Text>
            {people.map((p) => {
              const nid = Number(p.senderKey.replace(/\D/g, '')) || 0;
              const friendUid = nearbyToUser[nid];
              const friend = friendUid ? friendList.find((f) => f.userId === friendUid) : undefined;
              const name = nearbyPersonName(p.nick, friend?.displayName, guestNick(nid));
              const asked = Boolean(requested[nid]);
              const requestLabel = hasStoredRequest(pendingReqs, nid, requested[nid]) ? strings.deliveryDelivered : r.nbRequested;
              return (
                <Pressable
                  key={p.senderKey}
                  style={[styles.row, rtl && styles.rowRev]}
                  onLongPress={() =>
                    Alert.alert(name, undefined, [
                      { text: r.nbBlock, style: 'destructive', onPress: () => usePeopleNearbyStore.getState().block(p.senderKey) },
                      { text: strings.cancel, style: 'cancel' },
                    ])
                  }
                  accessibilityHint={r.nbBlock}
                >
                  <PresenceAvatar
                    name={name}
                    size={42}
                    presence={p.hops <= 1 ? 'direct' : 'hop'}
                    initials={(name.trim().charAt(0) || '?').toUpperCase()}
                    fallbackColor={C.surfaceElevated}
                    pulse={p.hops <= 1}
                  />
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={[styles.name, { textAlign }]} numberOfLines={1}>{name}</Text>
                    <View style={[styles.metaRow, rtl && styles.rowRev]}>
                      <PlatinumBadge label={appLabel(p.app, r)} tone="primary" />
                      <PlatinumBadge label={p.hops <= 1 ? r.nbDirect : r.nbHops.replace('{n}', String(p.hops))} tone={p.hops <= 1 ? 'success' : 'neutral'} mono />
                    </View>
                  </View>
                  {friend ? (
                    <Pressable
                      style={styles.addBtn}
                      onPress={() => router.push({ pathname: '/(modals)/friend-chat', params: { userId: friend.userId } } as never)}
                      accessibilityRole="button"
                      accessibilityLabel={`${strings.friendsMessageBtn} ${name}`}
                    >
                      <Ionicons name="chatbubble-outline" size={16} color={C.inkOnGold} />
                      <Text style={styles.addTxt}>{strings.friendsMessageBtn}</Text>
                    </Pressable>
                  ) : (
                  <Pressable
                    style={[styles.addBtn, asked && styles.addBtnDone]}
                    disabled={asked || !nid}
                    onPress={() => void onAdd(nid)}
                    accessibilityRole="button"
                    accessibilityLabel={`${asked ? requestLabel : r.nbAdd} ${name}`}
                  >
                    <Ionicons name={asked ? 'checkmark' : 'person-add-outline'} size={16} color={asked ? C.textMuted : C.inkOnGold} />
                    <Text style={[styles.addTxt, asked && styles.addTxtDone]}>{asked ? requestLabel : r.nbAdd}</Text>
                  </Pressable>
                  )}
                </Pressable>
              );
            })}
            {incoming > 0 ? (
              <Pressable onPress={() => router.push('/(modals)/friends' as never)} accessibilityRole="button">
                <Text style={[styles.link, { textAlign }]}>{r.nbRequestsWaiting.replace('{n}', String(incoming))}</Text>
              </Pressable>
            ) : null}
            <Text style={[styles.hint, { textAlign }]}>{radioLinkLabel(language, radioLinks)}</Text>
          </>
        ) : null}
        <LinkedPeopleSection />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
  rowRev: { flexDirection: 'row-reverse' },
  title: { color: C.textPrimary, fontSize: 18, fontWeight: '700' },
  body: { padding: 14, gap: 10 },
  card: { padding: 14, borderRadius: 22, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, gap: 10 },
  cardTitle: { color: C.textPrimary, fontSize: 15, fontWeight: '700' },
  hint: { color: C.textMuted, fontSize: 12, lineHeight: 17 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 16, backgroundColor: C.surfaceElevated, minHeight: 60 },
  name: { color: C.textPrimary, fontSize: 15, fontWeight: '600' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  addBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14, backgroundColor: C.gold, minHeight: 48, minWidth: 48 },
  addBtnDone: { backgroundColor: C.surface, borderWidth: 1, borderColor: X.borderStrong },
  addTxt: { color: C.inkOnGold, fontSize: 14, fontWeight: '700' },
  addTxtDone: { color: C.textSecondary },
  link: { color: C.cyan, fontSize: 14, fontWeight: '700' },
});
