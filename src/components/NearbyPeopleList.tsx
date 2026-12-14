import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@/components/ui/Icon';
import { PresenceAvatar } from '@/components/ui/PresenceAvatar';
import { PlatinumTheme } from '@/theme/platinumTheme';
import * as Haptics from '@/utils/haptics';
import { useAppStore } from '@/store/useAppStore';
import { useFriendsStore } from '@/store/useFriendsStore';
import { usePeopleNearbyStore } from '@/features/nearby/usePeopleNearbyStore';
import { hasStoredRequest, useFriendChatStore } from '@/features/nearby/useFriendChatStore';
import { sendNearbyFriendRequest } from '@/features/nearby/nearbyFriends';
import { useMeshStore } from '@/store/useMeshStore';
import { LinkedPeopleSection } from '@/components/LinkedPeopleSection';
import { ensureMeshRadio } from '@/engines/MeshSession';
import { buildNearbyPeople } from '@/mesh/nearbyPeople';
import { radioLinkLabel } from '@/i18n/radioLinks';
import { isRtlLanguage, t } from '@/i18n/translations';
import { v116T } from '@/i18n/v116';
import { ui140 } from '@/i18n/ui140';
import { openFriendProfile, openNearbyProfile } from '@/features/profile/useMemberSheetStore';

const C = PlatinumTheme.colors;

/**
 * 1.4.0 / 11.9.0 (t601u/t602u): every phone around that shows a name, with Add friend / Request sent / Message.
 * No group and no QR needed. The radio is started here if it is not running (it respects the user's radio-off switch).
 */
export function NearbyPeopleList({ showHelp = true }: { showHelp?: boolean }) {
  const language = useAppStore((s) => s.language);
  const u = ui140(language);
  const r = v116T(language);
  const rtl = isRtlLanguage(language);
  const peopleMap = usePeopleNearbyStore((s) => s.people);
  const blocked = usePeopleNearbyStore((s) => s.blocked);
  const radioLinks = usePeopleNearbyStore((s) => s.radioLinks);
  const pendingReqs = useFriendChatStore((s) => s.pendingReqs);
  const requested = useFriendChatStore((s) => s.requested);
  const nearbyToUser = useFriendChatStore((s) => s.nearbyToUser);
  const friends = useFriendsStore((s) => s.friends);
  const meshActive = useMeshStore((s) => s.meshActive);
  const [tick, setTick] = useState(Date.now());
  const [busy, setBusy] = useState<number | null>(null);
  const align = { textAlign: rtl ? ('right' as const) : ('left' as const) };

  useEffect(() => {
    void ensureMeshRadio();
    const id = setInterval(() => setTick(Date.now()), 5_000);
    return () => clearInterval(id);
  }, []);

  const rows = useMemo(
    () => buildNearbyPeople({ people: peopleMap, blocked, nearbyToUser, requested, friends, now: Math.max(tick, Date.now()) }),
    [peopleMap, blocked, nearbyToUser, requested, friends, tick],
  );

  const add = async (nid: number) => {
    setBusy(nid);
    try {
      const res = await sendNearbyFriendRequest(nid);
      if (res.ok) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      else if (res.reason === 'queued') Alert.alert(u.addFriend, t(language).friendsRequestQueuedOffline);
      else if (res.reason === 'rate') Alert.alert(u.addFriend, r.nbRequestRate);
      else Alert.alert(u.addFriend, u.nearbyPeopleEmpty);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.wrap} accessibilityLiveRegion="polite">
      {showHelp ? <Text style={[styles.help, align]}>{u.nearbyPeopleHelp}</Text> : null}
      {!meshActive ? (
        <Pressable style={styles.startBtn} onPress={() => void ensureMeshRadio()} accessibilityRole="button">
          <Ionicons name="radio-outline" size={18} color={C.inkOnGold} />
          <Text style={styles.startTxt}>{u.startRadio}</Text>
        </Pressable>
      ) : null}
      {rows.map((p) => (
          <View key={p.key} style={[styles.row, rtl && styles.rowRev]}>
            <Pressable
              style={[styles.profileTap, rtl && { flexDirection: 'row-reverse' }]}
              onPress={() => (p.friendUserId ? openFriendProfile(p.friendUserId) : openNearbyProfile(p.nearbyId))}
              accessibilityRole="button"
              accessibilityLabel={`${u.profile}: ${p.name}`}
              testID={`nearbyProfile-${p.nearbyId}`}
            >
              <PresenceAvatar
                name={p.name}
                size={46}
                presence={p.hops <= 1 ? 'direct' : 'hop'}
                initials={(p.name.trim().charAt(0) || '?').toUpperCase()}
                fallbackColor={C.surfaceElevated}
                pulse={p.hops <= 1}
              />
              <View style={styles.text}>
                <Text style={[styles.name, align]} numberOfLines={1}>{p.name}</Text>
                <Text style={[styles.meta, align]} numberOfLines={1}>{p.hops <= 1 ? r.nbDirect : r.nbHops.replace('{n}', String(p.hops))}</Text>
              </View>
            </Pressable>
            {p.state === 'friend' && p.friendUserId ? (
              <Pressable
                style={styles.btn}
                onPress={() => router.push({ pathname: '/(modals)/friend-chat', params: { userId: p.friendUserId } } as never)}
                accessibilityRole="button"
                accessibilityLabel={`${u.message} ${p.name}`}
              >
                <Ionicons name="chatbubble-outline" size={15} color={C.inkOnGold} />
                <Text style={styles.btnTxt}>{u.message}</Text>
              </Pressable>
            ) : p.state === 'requested' ? (
              <View style={[styles.btn, styles.btnDone]}>
                <Ionicons name="checkmark" size={15} color={C.textMuted} />
                <Text style={[styles.btnTxt, styles.btnTxtDone]}>{hasStoredRequest(pendingReqs, p.nearbyId, requested[p.nearbyId]) ? t(language).deliveryDelivered : u.requestSent}</Text>
              </View>
            ) : (
              <Pressable
                style={[styles.btn, busy === p.nearbyId && { opacity: 0.6 }]}
                disabled={busy === p.nearbyId}
                onPress={() => void add(p.nearbyId)}
                accessibilityRole="button"
                accessibilityLabel={`${u.addFriend} ${p.name}`}
              >
                <Ionicons name="person-add-outline" size={15} color={C.inkOnGold} />
                <Text style={styles.btnTxt}>{u.addFriend}</Text>
              </Pressable>
            )}
          </View>
      ))}
      <LinkedPeopleSection empty={rows.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="people-outline" size={36} color={C.textMuted} />
          <Text style={[styles.emptyTxt, { textAlign: 'center' }]}>{u.nearbyPeopleEmpty}</Text>
        </View>
      ) : null} />
      {radioLinks > 0 ? <Text style={[styles.more, align]}>{radioLinkLabel(language, radioLinks)}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  profileTap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  wrap: { gap: 8 },
  help: { color: C.textSecondary, fontSize: 13, lineHeight: 19 },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 28, paddingHorizontal: 16 },
  emptyTxt: { color: C.textMuted, fontSize: 14, lineHeight: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
  rowRev: { flexDirection: 'row-reverse' },
  text: { flex: 1, flexShrink: 1, gap: 2 },
  name: { color: C.textStrong, fontSize: 16, fontWeight: '600' },
  meta: { color: C.textMuted, fontSize: 12 },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: C.gold, flexShrink: 0 },
  btnDone: { backgroundColor: 'transparent', borderWidth: 1, borderColor: C.border },
  btnTxt: { color: C.inkOnGold, fontSize: 13, fontWeight: '700' },
  btnTxtDone: { color: C.textMuted },
  startBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, borderRadius: 22, backgroundColor: C.gold, paddingHorizontal: 16 },
  startTxt: { color: C.inkOnGold, fontSize: 14, fontWeight: '700' },
  more: { color: C.textMuted, fontSize: 12, paddingTop: 6 },
});
