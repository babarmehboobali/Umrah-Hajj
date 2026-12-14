import React, { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { freshStatuses, useStatusStore, type StatusItem } from '@/store/useStatusStore';
import { richChatEngine } from '@/engines/RichChatEngine';
import { isRtlLanguage } from '@/i18n/translations';
import { chatT, fill } from '@/i18n/chat';
import { STATUS_MAX_TEXT } from '@/mesh/ChatRich';
import { STATUS_COLORS, statusAgeLabel, statusColor } from '@/features/chat/statusColors';

const C = PlatinumTheme.colors;

/** 1.1.3 text statuses: 24 h, shared with my group over the mesh (chat_ctrl 'status'; old versions ignore it). */
export default function StatusScreen() {
  const language = useAppStore((s) => s.language);
  const selfId = useAppStore((s) => s.profile.memberId);
  const receipts = useAppStore((s) => s.privacyReadReceipts);
  const items = useStatusStore((s) => s.items);
  const seenByMe = useStatusStore((s) => s.seenByMe);
  const seenBy = useStatusStore((s) => s.seenBy);
  const cc = chatT(language);
  const rtl = isRtlLanguage(language);
  const align = { textAlign: rtl ? 'right' : 'left' } as const;
  const [composer, setComposer] = useState(false);
  const [txt, setTxt] = useState('');
  const [bg, setBg] = useState(0);
  const [viewing, setViewing] = useState<StatusItem | null>(null);
  const now = Date.now();

  useEffect(() => useStatusStore.getState().prune(Date.now()), []);

  const fresh = useMemo(() => freshStatuses(items, now), [items, Math.floor(now / 60_000)]);
  const mine = fresh.filter((s) => s.from === selfId);
  const others = fresh.filter((s) => s.from !== selfId).sort((a, b) => Number(Boolean(seenByMe[a.sid])) - Number(Boolean(seenByMe[b.sid])) || b.at - a.at);

  const post = async () => {
    const t = txt.trim();
    if (!t) return;
    const ok = await richChatEngine.postStatus(t, bg);
    if (ok) {
      setTxt('');
      setComposer(false);
    } else Alert.alert(cc.status, cc.readFailed);
  };

  const open = (s: StatusItem) => {
    setViewing(s);
    if (s.from !== selfId && !seenByMe[s.sid]) {
      if (receipts) void richChatEngine.markStatusSeen(s.sid, s.from);
      else useStatusStore.getState().markSeen(s.sid);
    }
  };

  const age = (at: number) => statusAgeLabel(at, now, cc.statusAgo, cc.statusHoursAgo);

  const Row = ({ s }: { s: StatusItem }) => (
    <TouchableOpacity onPress={() => open(s)} style={[styles.row, rtl && styles.rowRev]} accessibilityRole="button" accessibilityLabel={`${s.name}: ${s.txt}`}>
      <View style={[styles.ring, { borderColor: s.from === selfId || seenByMe[s.sid] ? C.border : C.gold }]}>
        <View style={[styles.dot, { backgroundColor: statusColor(s.bg) }]}>
          <Text style={styles.dotTxt} numberOfLines={1}>
            {s.txt.slice(0, 2)}
          </Text>
        </View>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.name, align]} numberOfLines={1} allowFontScaling>
          {s.from === selfId ? cc.myStatus : s.name}
        </Text>
        <Text style={[styles.sub, align]} numberOfLines={1} allowFontScaling>
          {age(s.at)}
          {s.from === selfId ? ` · ${fill(cc.statusSeenBy, { n: String((seenBy[s.sid] ?? []).length) })}` : ''}
        </Text>
      </View>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={[styles.header, rtl && styles.rowRev]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel={cc.close}>
          <Ionicons name={rtl ? 'arrow-forward' : 'arrow-back'} size={24} color={C.textPrimary} />
        </TouchableOpacity>
        <Text style={[styles.title, align]} accessibilityRole="header" allowFontScaling>
          {cc.status}
        </Text>
        <TouchableOpacity onPress={() => setComposer(true)} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel={cc.addStatus}>
          <Ionicons name="add-circle" size={28} color={C.gold} />
        </TouchableOpacity>
      </View>
      <FlatList
        data={[...mine, ...others]}
        keyExtractor={(s) => `${s.from}:${s.sid}`}
        renderItem={({ item }) => <Row s={item} />}
        ListHeaderComponent={
          <Text style={[styles.note, align]} allowFontScaling>
            {cc.statusNote}
          </Text>
        }
        ListEmptyComponent={
          <TouchableOpacity onPress={() => setComposer(true)} style={styles.emptyBtn} accessibilityRole="button">
            <Text style={styles.empty} allowFontScaling>
              {cc.statusEmpty}
            </Text>
            <Text style={[styles.empty, { color: C.gold, fontWeight: '700' }]} allowFontScaling>
              {cc.addStatus}
            </Text>
          </TouchableOpacity>
        }
      />

      <Modal visible={composer} animationType="slide" onRequestClose={() => setComposer(false)}>
        <View style={[styles.full, { backgroundColor: statusColor(bg) }]}>
          <TextInput
            value={txt}
            onChangeText={(v) => setTxt(v.slice(0, STATUS_MAX_TEXT))}
            placeholder={cc.statusPlaceholder}
            placeholderTextColor="rgba(255,255,255,0.7)"
            style={styles.bigInput}
            multiline
            autoFocus
            accessibilityLabel={cc.statusPlaceholder}
            allowFontScaling
          />
          <View style={styles.swatches} accessibilityRole="radiogroup">
            {STATUS_COLORS.map((c, i) => (
              <TouchableOpacity
                key={c}
                onPress={() => setBg(i)}
                style={[styles.swatch, { backgroundColor: c }, bg === i && styles.swatchOn]}
                accessibilityRole="radio"
                accessibilityState={{ checked: bg === i }}
                accessibilityLabel={`${i + 1}`}
              />
            ))}
          </View>
          <View style={[styles.actions, rtl && styles.rowRev]}>
            <TouchableOpacity onPress={() => setComposer(false)} style={styles.actBtn} accessibilityRole="button">
              <Text style={styles.actTxt}>{cc.close}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => void post()} style={[styles.actBtn, styles.actPrimary]} accessibilityRole="button" disabled={!txt.trim()}>
              <Text style={[styles.actTxt, { color: '#0B1220' }]}>{cc.statusPost}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={viewing !== null} animationType="fade" onRequestClose={() => setViewing(null)}>
        {viewing ? (
          <TouchableOpacity activeOpacity={1} onPress={() => setViewing(null)} style={[styles.full, { backgroundColor: statusColor(viewing.bg) }]} accessibilityRole="button" accessibilityLabel={cc.close}>
            <Text style={styles.viewName} allowFontScaling>
              {viewing.from === selfId ? cc.myStatus : viewing.name} · {age(viewing.at)}
            </Text>
            <Text style={styles.viewTxt} allowFontScaling>
              {viewing.txt}
            </Text>
            {viewing.from === selfId ? (
              <View style={[styles.actions, rtl && styles.rowRev]}>
                <Text style={styles.actTxt}>{fill(cc.statusSeenBy, { n: String((seenBy[viewing.sid] ?? []).length) })}</Text>
                <TouchableOpacity
                  onPress={() => {
                    void richChatEngine.deleteStatus(viewing.sid);
                    setViewing(null);
                  }}
                  style={styles.actBtn}
                  accessibilityRole="button"
                >
                  <Text style={styles.actTxt}>{cc.statusDelete}</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </TouchableOpacity>
        ) : null}
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, minHeight: 56 },
  rowRev: { flexDirection: 'row-reverse' },
  iconBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: C.textPrimary, fontSize: 20, fontWeight: '700' },
  note: { color: C.textMuted, fontSize: 13, paddingHorizontal: 16, paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, minHeight: 64 },
  ring: { width: 52, height: 52, borderRadius: 26, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  dotTxt: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
  name: { color: C.textPrimary, fontSize: 16, fontWeight: '700' },
  sub: { color: C.textMuted, fontSize: 13, marginTop: 2 },
  emptyBtn: { padding: 32, alignItems: 'center', gap: 8 },
  empty: { color: C.textMuted, fontSize: 15, textAlign: 'center' },
  full: { flex: 1, justifyContent: 'center', padding: 24 },
  bigInput: { color: '#FFFFFF', fontSize: 28, fontWeight: '700', textAlign: 'center', minHeight: 160 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, marginTop: 24 },
  swatch: { width: 48, height: 48, borderRadius: 24, borderWidth: 2, borderColor: 'rgba(255,255,255,0.4)' },
  swatchOn: { borderColor: '#FFFFFF', borderWidth: 4 },
  actions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 32, gap: 12 },
  actBtn: { minHeight: 48, paddingHorizontal: 20, borderRadius: 24, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.25)' },
  actPrimary: { backgroundColor: '#FFFFFF' },
  actTxt: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  viewName: { color: 'rgba(255,255,255,0.85)', fontSize: 14, textAlign: 'center', marginBottom: 24 },
  viewTxt: { color: '#FFFFFF', fontSize: 30, fontWeight: '700', textAlign: 'center' },
});
