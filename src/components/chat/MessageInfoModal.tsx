import React, { useMemo } from 'react';
import { routeLineFor } from '@/features/chat/routeLine';
import { messageInfoBuckets, type InfoBuckets } from '@/features/chat/messageInfoModel';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  SafeAreaView,
} from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { t } from '@/i18n/translations';
import { useAppStore } from '@/store/useAppStore';
import { useChatStore } from '@/store/useChatStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import type { MeshMessage } from '@/types';
import type { ChatPerson } from './ThreadModals';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { appLocale } from '@/i18n/appLocale';

export interface MessageInfoModalProps {
  visible: boolean;
  message: MeshMessage | null;
  members: ChatPerson[];
  myId: number;
  onClose: () => void;
}

function formatDateTime(ts: number | undefined): string {
  if (!ts || !Number.isFinite(ts)) return '—';
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const mon = d.toLocaleString(appLocale(), { month: 'short' });
  return `${mon} ${d.getDate()}, ${hh}:${mm}`;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const a = parts[0]?.[0] ?? '?';
  const b = parts[1]?.[0] ?? '';
  return (a + b).toUpperCase();
}

/** WhatsApp-style Message Info modal: preview, E2E badge, Sent/Edited times, Read by / Delivered to / Waiting for. */
export const MessageInfoModal: React.FC<MessageInfoModalProps> = ({
  visible,
  message,
  members,
  myId,
  onClose,
}) => {
  const strings = t(useAppStore((s) => s.language));
  const readAtBy = useChatStore((s) => s.readAtBy);
  const readBy = useChatStore((s) => s.readBy);
  const deliveries = useMeshLinkStore((s) => s.deliveries);
  const routesByMsg = useMeshLinkStore((s) => s.routesByMsg);

  // B3.4 task D: every known group member without a receipt is waiting (never 'reached'); see messageInfoModel.
  const buckets: InfoBuckets<ChatPerson> = useMemo(() => {
    if (!message) return { readList: [], deliveredList: [], waitingList: [], allReached: false };
    const delivery = deliveries[message.id];
    const byId = new Map(members.map((m) => [m.memberId, m]));
    return messageInfoBuckets<ChatPerson>({
      message: { id: message.id, senderId: message.senderId, timestampMs: message.timestampMs, toId: message.toId },
      members,
      myId,
      readAt: readAtBy[message.id] ?? {},
      readIds: readBy[message.id] ?? [],
      acked: delivery?.ackedBy ?? [],
      recipients: delivery?.recipients ?? [],
      person: (id) => byId.get(id) ?? { memberId: id, displayName: strings.infoMember.replace('{id}', String(id)) },
    });
  }, [message, members, myId, readAtBy, readBy, deliveries, strings]);

  if (!message) return null;

  const previewText = message.deletedForAll
    ? strings.chatDeletedTombstone
    : message.text?.trim()
      ? message.text
      : message.voiceUri || message.opusUri || message.opusBase64
        ? `Voice note (${message.voiceDurationSec ?? 0}s)`
        : message.imageUri
          ? 'Photo attachment'
          : message.location
            ? `Location: ${message.location.label ?? 'Shared pin'}`
            : message.contact
              ? `Contact: ${message.contact.name}`
              : message.file
                ? `File: ${message.file.name}`
                : 'Mesh message';

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.root}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} style={styles.backBtn} hitSlop={6} accessibilityRole="button" accessibilityLabel={strings.i18nCloseInfo}>
            <Ionicons name="close" size={24} color={PlatinumTheme.colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.headerTitle} allowFontScaling>
            Message Info
          </Text>
          {message.toId !== undefined && message.e2e ? (
            <View style={styles.e2eBadge}>
              <Ionicons name="lock-closed" size={12} color={PlatinumTheme.colors.emerald} />
              <Text style={styles.e2eTxt}>E2E</Text>
            </View>
          ) : (
            <View style={{ width: 36 }} />
          )}
        </View>

        <ScrollView contentContainerStyle={styles.scroll}>
          {/* Message Preview Bubble */}
          <View style={styles.previewBox}>
            <Text style={styles.previewText} numberOfLines={5} allowFontScaling>
              {previewText}
            </Text>
            <View style={styles.metaStrip}>
              <Text style={styles.metaItem}>Sent {formatDateTime(message.timestampMs)}</Text>
              {message.editedAtMs ? (
                <View style={styles.editedBadge}>
                  <Ionicons name="pencil" size={11} color={PlatinumTheme.colors.gold} />
                  <Text style={styles.editedTxt}>{strings.chatInfoEditedAt} {formatDateTime(message.editedAtMs)}</Text>
                </View>
              ) : null}
            </View>
            <View style={styles.e2eNote}>
              <Ionicons name="shield-checkmark-outline" size={14} color={PlatinumTheme.colors.emerald} />
              <Text style={styles.e2eNoteTxt} allowFontScaling>
                End-to-end encrypted over offline mesh. Relay nodes cannot read plaintext.
              </Text>
            </View>
          </View>

          {/* Review t386u: honest route indicator (LinkRouter) */}
          {(() => {
            if (!message || message.senderId !== myId) return null;
            // B3.3 item 14: never 'no route yet' for a message someone already received or read.
            const line = routeLineFor(routesByMsg[message.id] ?? [], buckets.readList.length + buckets.deliveredList.length > 0, strings);
            return line ? (
              <View style={styles.section}>
                <Text style={styles.emptyTxt} allowFontScaling testID="info-routes">{line}</Text>
              </View>
            ) : null;
          })()}

          {/* Read By */}
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Ionicons name="checkmark-done" size={18} color={PlatinumTheme.colors.cyan} />
              <Text style={styles.sectionTitle} allowFontScaling>
                {strings.infoReadBy.replace('{n}', String(buckets.readList.length))}
              </Text>
            </View>
            {buckets.readList.length === 0 ? (
              <Text style={styles.emptyTxt}>{strings.infoNoneYet}</Text>
            ) : (
              buckets.readList.map(({ member, ts }) => (
                <View key={member.memberId} style={styles.memberRow}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarTxt}>{initialsOf(member.displayName)}</Text>
                  </View>
                  <Text style={styles.memberName} numberOfLines={1} allowFontScaling>
                    {member.displayName}
                  </Text>
                  <Text style={styles.timestamp}>{formatDateTime(ts)}</Text>
                </View>
              ))
            )}
          </View>

          {/* Delivered To */}
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Ionicons name="checkmark-done" size={18} color={PlatinumTheme.colors.textMuted} />
              <Text style={styles.sectionTitle} allowFontScaling>
                {strings.infoDeliveredTo.replace('{n}', String(buckets.deliveredList.length))}
              </Text>
            </View>
            {buckets.deliveredList.length === 0 ? (
              <Text style={styles.emptyTxt}>{strings.i18nNonePending}</Text>
            ) : (
              buckets.deliveredList.map(({ member, ts }) => (
                <View key={member.memberId} style={styles.memberRow}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarTxt}>{initialsOf(member.displayName)}</Text>
                  </View>
                  <Text style={styles.memberName} numberOfLines={1} allowFontScaling>
                    {member.displayName}
                  </Text>
                  <Text style={styles.timestamp}>{ts ? formatDateTime(ts) : strings.infoDelivered}</Text>
                </View>
              ))
            )}
          </View>

          {/* Waiting For */}
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Ionicons name="time-outline" size={18} color={PlatinumTheme.colors.gold} />
              <Text style={styles.sectionTitle} allowFontScaling>
                {strings.infoWaitingForN.replace('{n}', String(buckets.waitingList.length))}
              </Text>
            </View>
            {buckets.waitingList.length === 0 ? (
              <Text style={styles.emptyTxt}>{buckets.allReached ? strings.i18nAllReached : strings.infoNoneYet}</Text>
            ) : (
              buckets.waitingList.map((member) => (
                <View key={member.memberId} style={styles.memberRow}>
                  <View style={[styles.avatar, styles.avatarMuted]}>
                    <Text style={styles.avatarTxt}>{initialsOf(member.displayName)}</Text>
                  </View>
                  <Text style={styles.memberName} numberOfLines={1} allowFontScaling>
                    {member.displayName}
                  </Text>
                  <Text style={styles.waitingTag}>{strings.i18nInMeshQueue}</Text>
                </View>
              ))
            )}
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: PlatinumTheme.colors.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: PlatinumTheme.colors.border,
    backgroundColor: PlatinumTheme.colors.surface,
  },
  backBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 18,
    fontWeight: '700',
    marginLeft: 6,
  },
  e2eBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(95, 181, 138, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(95, 181, 138, 0.35)',
  },
  e2eTxt: {
    color: PlatinumTheme.colors.emerald,
    fontSize: 11,
    fontWeight: '700',
  },
  scroll: {
    padding: 16,
    gap: 16,
    paddingBottom: 40,
  },
  previewBox: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    gap: 8,
  },
  previewText: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 15,
    lineHeight: 21,
  },
  metaStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
  },
  metaItem: {
    color: PlatinumTheme.colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
  },
  editedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: 'rgba(217, 195, 160, 0.14)',
  },
  editedTxt: {
    color: PlatinumTheme.colors.gold,
    fontSize: 11,
    fontWeight: '700',
  },
  e2eNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: PlatinumTheme.colors.border,
  },
  e2eNoteTxt: {
    flex: 1,
    color: PlatinumTheme.colors.textMuted,
    fontSize: 11,
  },
  section: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: PlatinumTheme.colors.border,
  },
  sectionTitle: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  emptyTxt: {
    color: PlatinumTheme.colors.textMuted,
    fontSize: 13,
    fontStyle: 'italic',
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(95, 181, 138, 0.2)',
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.emerald,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarMuted: {
    backgroundColor: PlatinumTheme.colors.bg,
    borderColor: PlatinumTheme.colors.border,
  },
  avatarTxt: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  memberName: {
    flex: 1,
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  timestamp: {
    color: PlatinumTheme.colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  waitingTag: {
    color: PlatinumTheme.colors.gold,
    fontSize: 11,
    fontWeight: '700',
  },
});
