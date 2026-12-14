import React, { useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useMeshStore } from '@/store/useMeshStore';
import { useAppStore } from '@/store/useAppStore';
import { isRtlLanguage } from '@/i18n/translations';
import { chatT } from '@/i18n/chat';
import { highlightRanges, messageSearchText, searchMessages, type SearchFilter } from '@/features/chat/chatSearch';
import { messageBelongsToThread, resolveMessageGroupAndThread, clockLabel, dayLabel } from '@/mesh/ChatModel';
import type { MeshMessage } from '@/types';
import { openThread } from '@/navigation/openThread';

const C = PlatinumTheme.colors;

/** 1.1.3 global search + "Media, links and docs" (when opened with a thread). Everything is local to this phone. */
export default function ChatSearchScreen() {
  const { thread, title } = useLocalSearchParams<{ thread?: string; title?: string }>();
  const language = useAppStore((s) => s.language);
  const selfId = useAppStore((s) => s.profile.memberId);
  const messages = useMeshStore((s) => s.messages);
  const activeGroupId = useMeshStore((s) => s.activeGroupId);
  const groups = useMeshStore((s) => s.groups);
  const cc = chatT(language);
  const rtl = isRtlLanguage(language);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<SearchFilter>(thread ? 'media' : 'all');
  const fallbackGid = activeGroupId ?? groups[0]?.groupId;

  const results = useMemo(
    () =>
      searchMessages(
        messages,
        q,
        filter,
        thread ? (m) => messageBelongsToThread(m, thread, fallbackGid, selfId) : undefined,
      ),
    [messages, q, filter, thread, fallbackGid, selfId],
  );

  const filters: Array<[SearchFilter, string]> = [
    ['all', cc.filterAll],
    ['starred', cc.filterStarred],
    ['media', cc.filterMedia],
    ['links', cc.filterLinks],
    ['docs', cc.filterDocs],
  ];
  const now = Date.now();
  const align = { textAlign: rtl ? 'right' : 'left' } as const;

  const open = (m: MeshMessage) => {
    const tid = thread ?? resolveMessageGroupAndThread(m, fallbackGid, selfId).thread;
    openThread({ pathname: '/(modals)/thread', params: { id: tid, focus: m.id } });
  };

  const renderText = (text: string) => {
    const ranges = highlightRanges(text, q);
    if (!ranges.length) return text;
    const parts: React.ReactNode[] = [];
    let at = 0;
    ranges.forEach(([s, e], i) => {
      if (s > at) parts.push(text.slice(at, s));
      parts.push(
        <Text key={i} style={styles.hit}>
          {text.slice(s, e)}
        </Text>,
      );
      at = e;
    });
    if (at < text.length) parts.push(text.slice(at));
    return parts;
  };

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={[styles.header, rtl && styles.rowRev]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel={cc.close}>
          <Ionicons name={rtl ? 'arrow-forward' : 'arrow-back'} size={24} color={C.textPrimary} />
        </TouchableOpacity>
        <Text style={[styles.title, align]} numberOfLines={1} accessibilityRole="header" allowFontScaling>
          {thread ? `${cc.mediaLinksDocs}${title ? ` · ${title}` : ''}` : cc.searchAll}
        </Text>
      </View>
      <View style={[styles.searchBox, rtl && styles.rowRev]}>
        <Ionicons name="search" size={18} color={C.textMuted} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder={cc.searchHint}
          placeholderTextColor={C.textMuted}
          style={[styles.input, align]}
          autoFocus={!thread}
          accessibilityLabel={cc.searchAll}
          allowFontScaling
        />
      </View>
      <View style={[styles.filters, rtl && styles.rowRev]} accessibilityRole="tablist">
        {filters.map(([k, label]) => (
          <TouchableOpacity
            key={k}
            onPress={() => setFilter(k)}
            style={[styles.chip, filter === k && styles.chipOn]}
            accessibilityRole="tab"
            accessibilityState={{ selected: filter === k }}
          >
            <Text style={[styles.chipTxt, filter === k && styles.chipTxtOn]} allowFontScaling>
              {label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      <FlatList
        data={results}
        keyExtractor={(m) => m.id}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <Text style={styles.empty} allowFontScaling>
            {q || filter !== 'all' ? cc.noResults : cc.searchHint}
          </Text>
        }
        renderItem={({ item: m }) => {
          const txt = messageSearchText(m) || '…';
          return (
            <TouchableOpacity onPress={() => open(m)} style={styles.row} accessibilityRole="button" accessibilityLabel={`${m.senderName ?? ''}: ${txt}`}>
              <View style={[styles.rowTop, rtl && styles.rowRev]}>
                <Text style={[styles.name, align]} numberOfLines={1} allowFontScaling>
                  {m.senderId === selfId ? '✓' : (m.senderName ?? `#${m.senderId}`)}
                  {m.starred ? ' ★' : ''}
                </Text>
                <Text style={styles.time} allowFontScaling>
                  {dayLabel(m.timestampMs, now)} {clockLabel(m.timestampMs)}
                </Text>
              </View>
              <Text style={[styles.body, align]} numberOfLines={3} allowFontScaling>
                {renderText(txt)}
              </Text>
            </TouchableOpacity>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, minHeight: 56, gap: 4 },
  rowRev: { flexDirection: 'row-reverse' },
  iconBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: C.textPrimary, fontSize: 18, fontWeight: '700' },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 12, paddingHorizontal: 12, minHeight: 48, borderRadius: 24, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border },
  input: { flex: 1, color: C.textPrimary, fontSize: 16, minHeight: 48 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 12 },
  chip: { minHeight: 48, paddingHorizontal: 14, borderRadius: 18, justifyContent: 'center', backgroundColor: C.surface, borderWidth: 1, borderColor: C.border },
  chipOn: { backgroundColor: C.gold, borderColor: C.gold },
  chipTxt: { color: C.textSecondary, fontSize: 14, fontWeight: '600' },
  chipTxtOn: { color: C.inkOnGold },
  empty: { color: C.textMuted, textAlign: 'center', padding: 32, fontSize: 15 },
  row: { paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border, minHeight: 56 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  name: { flex: 1, color: C.gold, fontWeight: '700', fontSize: 14 },
  time: { color: C.textMuted, fontSize: 12 },
  body: { color: C.textPrimary, fontSize: 15, marginTop: 4 },
  hit: { backgroundColor: C.emeraldSoft, color: C.textStrong, fontWeight: '700' },
});
