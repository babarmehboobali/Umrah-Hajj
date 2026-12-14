/**
 * t476u/t477u: People nearby — people from LINKED networks (BitChat-compatible apps such as BitChat / Zemzeme /
 * airhop and BitChat relay boxes via our clean-room adapter; Nostr and other internet links). Each row says
 * "via <network>". View / mention only: no friend request (these adapters carry public traffic only), never
 * auto-friended, never auto-joined to anything. Long-press hides a person. Kid mode keeps linked networks off.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { PresenceAvatar } from '@/components/ui/PresenceAvatar';
import { PlatinumBadge } from '@/components/ui/PlatinumBadge';
import { useAppStore } from '@/store/useAppStore';
import { isRtlLanguage, t } from '@/i18n/translations';
import { v116T as roamT } from '@/i18n/v116';
import { usePeopleNearbyStore as useStore } from '@/features/nearby/usePeopleNearbyStore';

import { useInteropStore } from '@/interop/useInteropStore';
import { NETWORK_LABEL } from '@/interop/flags';
import { linkedNetworkName, visibleLinkedPeople } from '@/features/nearby/linkedPeople';

const C = PlatinumTheme.colors;

export function LinkedPeopleSection({ empty = null }: { empty?: React.ReactNode } = {}) {
  const language = useAppStore((s) => s.language);
  const r = roamT(language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const textAlign = rtl ? 'right' : 'left';
  const adultOk = true;
  const flags = useInteropStore((s) => s.flags);
  const linkedOn = flags.enabled && flags.bitchat.enabled;
  const linkedMap = useStore((s) => s.linked);
  const blocked = useStore((s) => s.blocked);
  const [tick, setTick] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setTick(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);
  const people = useMemo(() => visibleLinkedPeople(linkedMap, blocked, Math.max(tick, Date.now())), [linkedMap, blocked, tick]);

  if (!adultOk) return <>{empty}</>;
  if (!linkedOn) {
    return (
      <>
        {empty}
        <View style={styles.prompt}>
        <Text style={[styles.hint, { textAlign }]}>{r.nbLinkedOff}</Text>
        <Pressable
          style={styles.onBtn}
          onPress={() => {
            const st = useInteropStore.getState();
            st.setMaster(true);
            st.setNetwork('bitchat', true);
          }}
          accessibilityRole="button"
          accessibilityLabel={r.nbLinkedOnBtn}
        >
          <Ionicons name="git-network-outline" size={16} color={C.inkOnGold} />
          <Text style={styles.onTxt}>{r.nbLinkedOnBtn}</Text>
        </Pressable>
        </View>
      </>
    );
  }
  if (!people.length) return <>{empty}</>;
  return (
    <View style={styles.box}>
      <Text style={[styles.title, { textAlign }]}>{r.nbLinkedTitle.replace('{n}', String(people.length))}</Text>
      {people.slice(0, 40).map((p) => (
        <Pressable
          key={p.key}
          style={[styles.row, rtl && styles.rowRev]}
          onLongPress={() =>
            Alert.alert(p.nick, undefined, [
              { text: r.nbBlock, style: 'destructive', onPress: () => useStore.getState().block(p.key) },
              { text: strings.cancel, style: 'cancel' },
            ])
          }
          accessibilityHint={r.nbViewOnly}
        >
          <PresenceAvatar name={p.nick} size={40} presence="linked" initials={(p.nick.trim().charAt(0) || '?').toUpperCase()} fallbackColor={C.surface} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={[styles.name, { textAlign }]} numberOfLines={1}>{p.nick}</Text>
            <View style={[styles.metaRow, rtl && styles.rowRev]}>
              {/* One consistent colour (violet) for every linked-network label. */}
              <PlatinumBadge tone="linked" label={r.nbVia.replace('{net}', linkedNetworkName(p.network, NETWORK_LABEL as Record<string, string>))} />
              <Text style={[styles.meta, { textAlign }]} numberOfLines={1}>
                {p.via === 'radio' ? r.nbDirect : p.via === 'tunnel' ? r.nbViaMesh : r.nbViaInternet}
              </Text>
            </View>
          </View>
        </Pressable>
      ))}
      <Text style={[styles.hint, { textAlign }]}>{r.nbViewOnly}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 6, marginTop: 6 },
  prompt: { gap: 8, marginTop: 6, padding: 12, borderRadius: 16, backgroundColor: C.surfaceElevated },
  title: { color: C.textPrimary, fontSize: 14, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 16, backgroundColor: C.surfaceElevated, minHeight: 60 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  rowRev: { flexDirection: 'row-reverse' },
  name: { color: C.textPrimary, fontSize: 14, fontWeight: '600' },
  meta: { color: C.textMuted, fontSize: 12 },
  hint: { color: C.textMuted, fontSize: 12, lineHeight: 17 },
  onBtn: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14, backgroundColor: C.gold, minHeight: 48 },
  onTxt: { color: C.inkOnGold, fontSize: 13, fontWeight: '700' },
});
