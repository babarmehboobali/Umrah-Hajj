/**
 * "Files" (UI_FEATURE_REGISTER item 4, Hajj): videos and documents sent or received in chats on this phone, with the
 * real receive progress (chunks verified / announced, from src/mesh/bulkMedia.ts BulkProgress via RichChatEngine).
 * Read-only list built from Hajj Platinum components; tapping a row opens its chat, where the bubble downloads or opens
 * the file. Named "Files" in Hajj (never MeshDrop). No ads on this screen.
 */
import React, { useMemo } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { openThread } from '@/navigation/openThread';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumCard } from '@/components/ui/PlatinumCard';
import { PlatinumEmptyState } from '@/components/ui/PlatinumEmptyState';
import { PlatinumListRow } from '@/components/ui/PlatinumListRow';
import { AppType, usePlatinum } from '@/theme/usePlatinum';
import { hexA } from '@/theme/color';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { chatT, fill } from '@/i18n/chat';
import { formatBytes } from '@/mesh/ChatRich';
import { buildFileTransfers, progressA11yValue, type FileTransferRow } from '@/features/files/transfersModel';
import { filesStrings } from '@/features/files/filesStrings';

export default function FilesScreen() {
  const { c, x, row, align, rtl } = usePlatinum();
  const language = useAppStore((s) => s.language);
  const selfId = useAppStore((s) => s.profile.memberId);
  const messages = useMeshStore((s) => s.messages);
  const fs = filesStrings(language);
  const cc = chatT(language);
  const rows = useMemo(() => buildFileTransfers(messages, selfId), [messages, selfId]);

  const statusOf = (r: FileTransferRow): string => {
    const v = r.view;
    if (v.state === 'receiving') return fill(cc.bulkReceiving, { pct: v.pct });
    if (v.state === 'sent') return fs.sent;
    if (v.state === 'received') return fs.received;
    if (v.state === 'failed') return cc.bulkFailed;
    return fs.available;
  };
  const toneOf = (r: FileTransferRow) => (r.view.state === 'failed' ? x.dangerText : r.view.state === 'receiving' ? c.cyan : r.view.state === 'available' ? c.textMuted : c.emerald);

  const renderRow = ({ item: r }: { item: FileTransferRow }) => {
    const tone = toneOf(r);
    const status = statusOf(r);
    const who = r.mine ? fs.you : fill(fs.from, { name: r.peerName });
    const a11yValue = progressA11yValue(r.view);
    return (
      <View testID={`files-row-${r.id}`} accessibilityValue={a11yValue}>
        <PlatinumListRow
          title={r.name}
          subtitle={`${formatBytes(r.size)} · ${who} · ${status}`}
          accessibilityLabel={fill(fs.openChatA11y, { name: `${r.kind === 'video' ? cc.video : cc.document}: ${r.name}, ${formatBytes(r.size)}. ${who}. ${status}` })}
          onPress={() => openThread({ pathname: '/(modals)/thread', params: { id: r.thread, groupId: r.groupId } })}
          showChevron
          leading={
            <View style={[styles.icon, { backgroundColor: hexA(tone, 0.14) }]}>
              <Ionicons name={r.kind === 'video' ? 'videocam' : 'document-text'} size={22} color={tone} />
            </View>
          }
        />
        {r.view.state === 'receiving' ? (
          <View style={styles.progressWrap}>
            <View
              style={[styles.track, { backgroundColor: c.border, flexDirection: row }]}
              accessibilityRole="progressbar"
              accessibilityLabel={fs.progressLabel}
              accessibilityValue={a11yValue}
              testID={`files-progress-${r.id}`}
            >
              <View style={[styles.fill, { width: `${r.view.pct}%`, backgroundColor: c.cyan }]} />
            </View>
            <Text style={[AppType.micro, { color: c.textSecondary, textAlign: align }]} allowFontScaling>
              {fill(fs.parts, { got: r.view.got, n: r.view.n })}
            </Text>
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: c.bg }]} testID="files-screen">
      <View style={[styles.head, { flexDirection: row }]}>
        <Text style={[AppType.h1, { color: c.textPrimary, textAlign: align, flex: 1 }]} accessibilityRole="header" allowFontScaling>
          {fs.title}
        </Text>
        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={fs.close} hitSlop={10} style={styles.closeBtn} testID="files-close">
          <Text style={[AppType.title, { color: c.gold }]} allowFontScaling>{fs.close}</Text>
        </Pressable>
      </View>
      <Text style={[AppType.caption, styles.sub, { color: c.textSecondary, textAlign: align }]} allowFontScaling>{fs.subtitle}</Text>
      {rows.length === 0 ? (
        <PlatinumEmptyState icon="folder-open-outline" title={fs.emptyTitle} body={fs.emptyBody} />
      ) : (
        <PlatinumCard padded={false} style={styles.card}>
          <FlatList
            data={rows}
            keyExtractor={(r) => r.key}
            renderItem={renderRow}
            contentContainerStyle={styles.list}
            testID="files-list"
            extraData={rtl}
          />
        </PlatinumCard>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  head: { alignItems: 'center', gap: 8, paddingHorizontal: 18, paddingTop: 12 },
  closeBtn: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' },
  sub: { paddingHorizontal: 18, paddingBottom: 12 },
  card: { marginHorizontal: 16, flex: 1, marginBottom: 16, overflow: 'hidden' },
  list: { paddingHorizontal: 12, paddingBottom: 12 },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  progressWrap: { paddingHorizontal: 56, paddingBottom: 10, gap: 4 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
});
