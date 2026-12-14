import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Pressable,
  Image,
  SafeAreaView,
} from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { t, isRtlLanguage } from '@/i18n/translations';
import { chatT } from '@/i18n/chat';
import { qaPolish } from '@/i18n/qaPolish1201';
import { step3Strings } from '@/i18n/step3Strings';
import { useAppStore } from '@/store/useAppStore';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { PlatinumExtras as X } from '@/theme/platinumTokens';
import { attachTileColor, attachTileTestID, type AttachTileKey } from '@/components/chat/attachmentTiles';

export interface ChatPerson {
  memberId: number;
  displayName: string;
  role?: string;
  userId?: string;
  pk?: string;
}

export interface ForwardTarget {
  id: string;
  title: string;
  subtitle: string;
  isGroup: boolean;
  memberId?: number;
}

export const ForwardPickerModal: React.FC<{
  visible: boolean;
  targets: ForwardTarget[];
  count: number;
  onSelect: (target: ForwardTarget) => void;
  onClose: () => void;
}> = ({ visible, targets, count, onSelect, onClose }) => {
  const strings = t(useAppStore((s) => s.language));
  return (
  <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
    <Pressable style={styles.backdrop} onPress={onClose}>
      <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
        <View style={styles.sheetHeader}>
          <Text style={styles.sheetTitle} allowFontScaling>
            {strings.chatForwardTitle}
          </Text>
          <TouchableOpacity onPress={onClose} style={styles.closeIcon}>
            <Ionicons name="close" size={22} color={PlatinumTheme.colors.textMuted} />
          </TouchableOpacity>
        </View>
        <ScrollView style={{ maxHeight: 380 }}>
          {targets.length === 0 ? (
            <Text style={styles.emptyTxt}>{strings.i18nNoForwardTargets}</Text>
          ) : (
            targets.map((tgt) => (
              <TouchableOpacity
                key={tgt.id}
                style={styles.targetRow}
                onPress={() => {
                  onClose();
                  onSelect(tgt);
                }}
                accessibilityRole="button"
              >
                <View style={[styles.targetAvatar, tgt.isGroup && styles.targetAvatarGroup]}>
                  <Ionicons
                    name={tgt.isGroup ? 'people' : 'person'}
                    size={18}
                    color={tgt.isGroup ? X.platinum : PlatinumTheme.colors.gold}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.targetTitle} numberOfLines={1} allowFontScaling>
                    {tgt.title}
                  </Text>
                  <Text style={styles.targetSub} numberOfLines={1} allowFontScaling>
                    {tgt.subtitle}
                  </Text>
                </View>
                <Ionicons name="send" size={18} color={PlatinumTheme.colors.emerald} />
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      </Pressable>
    </Pressable>
  </Modal>
  );
};

export const AttachmentPickerModal: React.FC<{
  visible: boolean;
  onClose: () => void;
  onPickCamera: () => void;
  onPickGallery: () => void;
  onShareLocation: () => void;
  onOpenContactPicker: () => void;
  onOpenFilePicker: () => void;
  /** 1.1.3 */
  onPoll?: () => void;
  onLiveLocation?: () => void;
  onVideo?: () => void;
  onDocument?: () => void;
}> = ({
  visible,
  onClose,
  onPickCamera,
  onPickGallery,
  onShareLocation,
  onOpenContactPicker,
  onOpenFilePicker,
  onPoll,
  onLiveLocation,
  onVideo,
  onDocument,
}) => {
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const c = chatT(language);
  const rtl = isRtlLanguage(language);
  // UI register item 8: tile colours from the active palette (no fixed hex), RTL title and grid, a testID per tile.
  const tone = (key: AttachTileKey) => attachTileColor(key, PlatinumTheme.colors, X);
  const extra = [
    onDocument ? { key: 'anydoc' as const, label: c.document, icon: 'document-attach' as const, onPress: onDocument } : null,
    onVideo ? { key: 'vid' as const, label: c.video, icon: 'videocam' as const, onPress: onVideo } : null,
    onPoll ? { key: 'poll' as const, label: c.pollCreate, icon: 'stats-chart' as const, onPress: onPoll } : null,
    onLiveLocation ? { key: 'live' as const, label: c.liveLocation, icon: 'navigate' as const, onPress: onLiveLocation } : null,
  ].filter((x): x is NonNullable<typeof x> => x !== null);
  const actions = [
    { key: 'cam' as const, label: strings.threadAttachPhotoCamera, icon: 'camera' as const, onPress: onPickCamera },
    { key: 'gal' as const, label: strings.threadAttachPhotoGallery, icon: 'images' as const, onPress: onPickGallery },
    { key: 'loc' as const, label: strings.chatAttachLocation, icon: 'location' as const, onPress: onShareLocation },
    { key: 'con' as const, label: strings.chatAttachContact, icon: 'person-add' as const, onPress: onOpenContactPicker },
    { key: 'doc' as const, label: strings.chatAttachPermit, icon: 'document-text' as const, onPress: onOpenFilePicker },
    ...extra,
  ].map((a) => ({ ...a, color: tone(a.key) }));

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()} testID="attach-sheet">
          <Text style={[styles.sheetTitle, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling accessibilityRole="header">
            {c.shareViaMesh}
          </Text>
          <View style={[styles.grid, rtl && styles.gridRtl]}>
            {actions.map((a) => (
              <TouchableOpacity
                key={a.key}
                style={styles.gridItem}
                onPress={() => {
                  onClose();
                  a.onPress();
                }}
                accessibilityRole="button"
                accessibilityLabel={a.label}
                testID={attachTileTestID(a.key)}
              >
                <View style={[styles.gridIcon, { borderColor: a.color }]}>
                  <Ionicons name={a.icon} size={24} color={a.color} />
                </View>
                <Text style={styles.gridLabel} allowFontScaling>
                  {a.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

export const ContactShareModal: React.FC<{
  visible: boolean;
  myCard: ChatPerson;
  members: ChatPerson[];
  onSelect: (contact: ChatPerson) => void;
  onClose: () => void;
}> = ({ visible, myCard, members, onSelect, onClose }) => {
  const strings = t(useAppStore((s) => s.language));
  return (
  <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
    <Pressable style={styles.backdrop} onPress={onClose}>
      <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
        <View style={styles.sheetHeader}>
          <Text style={styles.sheetTitle}>{strings.chatAttachContact}</Text>
          <TouchableOpacity onPress={onClose} style={styles.closeIcon}>
            <Ionicons name="close" size={22} color={PlatinumTheme.colors.textMuted} />
          </TouchableOpacity>
        </View>
        <ScrollView style={{ maxHeight: 340 }}>
          <TouchableOpacity
            style={styles.targetRow}
            onPress={() => {
              onClose();
              onSelect(myCard);
            }}
          >
            <View style={[styles.targetAvatar, styles.targetAvatarGroup]}>
              <Ionicons name="id-card" size={18} color={PlatinumTheme.colors.gold} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.targetTitle}>{myCard.displayName} (My Card)</Text>
              <Text style={styles.targetSub}>ID: {String(myCard.memberId)}</Text>
            </View>
          </TouchableOpacity>
          {members
            .filter((m) => m.memberId !== myCard.memberId)
            .map((m) => (
              <TouchableOpacity
                key={m.memberId}
                style={styles.targetRow}
                onPress={() => {
                  onClose();
                  onSelect(m);
                }}
              >
                <View style={styles.targetAvatar}>
                  <Ionicons name="person" size={18} color={PlatinumTheme.colors.cyan} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.targetTitle}>{m.displayName}</Text>
                  <Text style={styles.targetSub}>{m.role === 'leader' ? 'Group Leader' : 'Group Member'}</Text>
                </View>
              </TouchableOpacity>
            ))}
        </ScrollView>
      </Pressable>
    </Pressable>
  </Modal>
  );
};

export interface OfflineVaultDoc {
  id: string;
  title: string;
  filename: string;
  content: string;
}

export const SmallFileShareModal: React.FC<{
  visible: boolean;
  docs: OfflineVaultDoc[];
  onSelect: (doc: OfflineVaultDoc) => void;
  onClose: () => void;
}> = ({ visible, docs, onSelect, onClose }) => {
  const strings = t(useAppStore((s) => s.language));
  const [selectedId, setSelectedId] = useState<string | null>(docs[0]?.id ?? null);
  const chosen = docs.find((d) => d.id === selectedId) ?? docs[0] ?? null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>{strings.chatAttachPermit}</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeIcon}>
              <Ionicons name="close" size={22} color={PlatinumTheme.colors.textMuted} />
            </TouchableOpacity>
          </View>
          <ScrollView style={{ maxHeight: 320 }}>
            {docs.map((doc) => {
              const active = chosen?.id === doc.id;
              return (
                <TouchableOpacity
                  key={doc.id}
                  style={[styles.targetRow, active && styles.docRowActive]}
                  onPress={() => setSelectedId(doc.id)}
                >
                  <Ionicons name="document-text" size={22} color={active ? X.platinum : PlatinumTheme.colors.textMuted} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.targetTitle}>{doc.title}</Text>
                    <Text style={styles.targetSub} numberOfLines={2}>
                      {doc.filename} · {doc.content.length} bytes
                    </Text>
                  </View>
                  {active ? <Ionicons name="checkmark-circle" size={20} color={PlatinumTheme.colors.emerald} /> : null}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          {chosen ? (
            <TouchableOpacity
              style={styles.sendDocBtn}
              onPress={() => {
                onClose();
                onSelect(chosen);
              }}
            >
              <Ionicons name="send" size={16} color={PlatinumTheme.colors.inkOnGold} />
              <Text style={styles.sendDocTxt}>Send {chosen.filename}</Text>
            </TouchableOpacity>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
};

export const ThreadHeaderMenuModal: React.FC<{
  visible: boolean;
  disappearingSec: number;
  starredOnly: boolean;
  muted: boolean;
  meshConnectedCount: number;
  onChangeDisappearing: (sec: number) => void;
  onToggleStarredOnly: () => void;
  onToggleMute: () => void;
  onOpenSearch: () => void;
  onClose: () => void;
  /** 1.1.3 */
  onOpenMedia?: () => void;
  onWallpaper?: () => void;
  onExport?: () => void;
  blockLabel?: string;
  onBlock?: () => void;
  reportLabel?: string;
  onReport?: () => void;
  /** QA 2026-12-01: moved here from the crowded thread header. */
  addMembersLabel?: string;
  onAddMembers?: () => void;
}> = ({
  visible,
  disappearingSec,
  starredOnly,
  muted,
  meshConnectedCount,
  onChangeDisappearing,
  onToggleStarredOnly,
  onToggleMute,
  onOpenSearch,
  onClose,
  onOpenMedia,
  onWallpaper,
  onExport,
  blockLabel,
  onBlock,
  reportLabel,
  onReport,
  addMembersLabel,
  onAddMembers,
}) => {
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const c = chatT(language);
  const qp = qaPolish(language);
  const rtl = isRtlLanguage(language);
  const rowDir = rtl ? styles.menuRowRtl : null;
  const textAlign = { textAlign: rtl ? ('right' as const) : ('left' as const) };
  const extraRows = [
    onOpenMedia ? { key: 'media', icon: 'images-outline' as const, color: PlatinumTheme.colors.cyan, label: c.mediaLinksDocs, onPress: onOpenMedia } : null,
    onWallpaper ? { key: 'wp', icon: 'color-palette-outline' as const, color: PlatinumTheme.colors.gold, label: c.wallpaper, onPress: onWallpaper } : null,
    onExport ? { key: 'exp', icon: 'share-outline' as const, color: PlatinumTheme.colors.emerald, label: c.exportChat, onPress: onExport } : null,
    onBlock && blockLabel ? { key: 'block', icon: 'ban-outline' as const, color: X.dangerText, label: blockLabel, onPress: onBlock } : null,
    onReport && reportLabel ? { key: 'report', icon: 'flag-outline' as const, color: X.dangerText, label: reportLabel, onPress: onReport } : null,
  ].filter((x): x is NonNullable<typeof x> => x !== null);
  const timers = [
    { label: strings.chatDisappearingOff, sec: 0 },
    { label: strings.chatDisappearing24h, sec: 86400 },
    { label: strings.chatDisappearing7d, sec: 604800 },
  ];

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={[styles.statusBanner, rowDir]}>
            <View style={[styles.statusDot, { backgroundColor: meshConnectedCount > 0 ? PlatinumTheme.colors.emerald : X.platinum }]} />
            <Text style={[styles.statusTxt, textAlign]} allowFontScaling>
              {meshConnectedCount > 0 ? qp.meshMenuActive(meshConnectedCount) : qp.meshMenuOffline}
            </Text>
          </View>

          {onAddMembers && addMembersLabel ? (
            <TouchableOpacity
              testID="menuAddMembers"
              style={[styles.menuRow, rowDir]}
              accessibilityRole="button"
              onPress={() => {
                onClose();
                onAddMembers();
              }}
            >
              <Ionicons name="person-add-outline" size={20} color={PlatinumTheme.colors.emerald} />
              <Text style={[styles.menuLabel, textAlign]} allowFontScaling>{addMembersLabel}</Text>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            style={[styles.menuRow, rowDir]}
            accessibilityRole="button"
            onPress={() => {
              onClose();
              onOpenSearch();
            }}
          >
            <Ionicons name="search" size={20} color={PlatinumTheme.colors.cyan} />
            <Text style={[styles.menuLabel, textAlign]} allowFontScaling>{strings.chatSearchPlaceholder}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuRow, rowDir]}
            accessibilityRole="button"
            onPress={() => {
              onClose();
              onToggleStarredOnly();
            }}
          >
            <Ionicons name={starredOnly ? 'star' : 'star-outline'} size={20} color={PlatinumTheme.colors.gold} />
            <Text style={[styles.menuLabel, textAlign]} allowFontScaling>{starredOnly ? strings.chatShowAllMessages : strings.chatStarredFilter}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuRow, rowDir]}
            accessibilityRole="button"
            onPress={() => {
              onClose();
              onToggleMute();
            }}
          >
            <Ionicons name={muted ? 'notifications' : 'notifications-off-outline'} size={20} color={PlatinumTheme.colors.textMuted} />
            <Text style={[styles.menuLabel, textAlign]} allowFontScaling>{muted ? c.unmuteNotif : c.muteNotif}</Text>
          </TouchableOpacity>

          {extraRows.map((r) => (
            <TouchableOpacity
              key={r.key}
              style={[styles.menuRow, rowDir]}
              accessibilityRole="button"
              onPress={() => {
                onClose();
                r.onPress();
              }}
            >
              <Ionicons name={r.icon} size={20} color={r.color} />
              <Text style={[styles.menuLabel, textAlign]} allowFontScaling>{r.label}</Text>
            </TouchableOpacity>
          ))}

          <View style={styles.timerBox}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="timer-outline" size={20} color={PlatinumTheme.colors.emerald} />
              <Text style={[styles.menuLabel, textAlign]} allowFontScaling>{strings.chatDisappearingTitle}</Text>
            </View>
            <View style={styles.timerRow}>
              {timers.map((tm) => {
                const active = disappearingSec === tm.sec;
                return (
                  <TouchableOpacity
                    key={tm.sec}
                    style={[styles.timerPill, active && styles.timerPillActive]}
                    onPress={() => onChangeDisappearing(tm.sec)}
                  >
                    <Text style={[styles.timerPillTxt, active && styles.timerPillTxtActive]}>{tm.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {/* §99 step 3, A17 (U043): disappearing is best effort; say so where it is switched on. */}
            <Text style={[styles.disclaimer, textAlign]} allowFontScaling testID="disappearing-disclaimer">{step3Strings(language).disappearingDisclaimer}</Text>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

export const PhotoViewerModal: React.FC<{
  uri: string | null;
  onClose: () => void;
}> = ({ uri, onClose }) => (
  <Modal visible={!!uri} transparent animationType="fade" onRequestClose={onClose}>
    <SafeAreaView style={styles.viewerRoot}>
      <TouchableOpacity style={styles.viewerClose} onPress={onClose} accessibilityRole="button" accessibilityLabel={t(useAppStore.getState().language).i18nClosePhoto}>
        <Ionicons name="close" size={28} color={PlatinumTheme.colors.textPrimary} />
      </TouchableOpacity>
      {uri ? <Image source={{ uri }} style={styles.viewerImg} resizeMode="contain" /> : null}
    </SafeAreaView>
  </Modal>
);

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: X.scrim, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 16,
    paddingBottom: 30,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    gap: 12,
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { color: PlatinumTheme.colors.textPrimary, fontSize: 16, fontWeight: '700' },
  closeIcon: { padding: 4 },
  emptyTxt: { color: PlatinumTheme.colors.textMuted, fontSize: 14, paddingVertical: 16, textAlign: 'center' },
  targetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderBottomWidth: 1,
    borderBottomColor: X.borderSubtle,
  },
  docRowActive: { backgroundColor: X.platinumSoft },
  targetAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: X.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  targetAvatarGroup: { backgroundColor: X.platinumSoft },
  targetTitle: { color: PlatinumTheme.colors.textPrimary, fontSize: 15, fontWeight: '700' },
  targetSub: { color: PlatinumTheme.colors.textMuted, fontSize: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, paddingTop: 6 },
  gridRtl: { flexDirection: 'row-reverse' },
  gridItem: { width: '30%', alignItems: 'center', gap: 6 },
  gridIcon: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: PlatinumTheme.colors.bg,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridLabel: { color: PlatinumTheme.colors.textPrimary, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  sendDocBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: PlatinumTheme.colors.gold,
    paddingVertical: 13,
    borderRadius: 12,
  },
  sendDocTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 15, fontWeight: '700' },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: PlatinumTheme.colors.bg,
    padding: 10,
    borderRadius: 10,
  },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusTxt: { flexShrink: 1, color: PlatinumTheme.colors.textPrimary, fontSize: 12, fontWeight: '700' },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, minHeight: 48 },
  menuRowRtl: { flexDirection: 'row-reverse' },
  menuLabel: { flexShrink: 1, color: PlatinumTheme.colors.textPrimary, fontSize: 15, fontWeight: '700' },
  timerBox: { gap: 8, paddingTop: 6, borderTopWidth: 1, borderTopColor: PlatinumTheme.colors.border },
  timerRow: { flexDirection: 'row', gap: 8 },
  timerPill: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: PlatinumTheme.colors.bg,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    alignItems: 'center',
  },
  timerPillActive: { borderColor: PlatinumTheme.colors.emerald, backgroundColor: X.successSoft },
  timerPillTxt: { color: PlatinumTheme.colors.textMuted, fontSize: 13, fontWeight: '700' },
  timerPillTxtActive: { color: PlatinumTheme.colors.emerald },
  disclaimer: { color: PlatinumTheme.colors.textMuted, fontSize: 12, lineHeight: 17 },
  viewerRoot: { flex: 1, backgroundColor: '#000', justifyContent: 'center', alignItems: 'center' },
  viewerClose: { position: 'absolute', top: 54, right: 20, zIndex: 10, padding: 8 },
  viewerImg: { width: '100%', height: '82%' },
});
