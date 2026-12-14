import React from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Pressable,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import * as Haptics from '@/utils/haptics';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { t, isRtlLanguage } from '@/i18n/translations';
import { useAppStore } from '@/store/useAppStore';
import { PlatinumExtras as X } from '@/theme/platinumTokens';

export interface ActionItem {
  key: string;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  danger?: boolean;
  onPress: () => void;
}

export interface MessageActionsProps {
  visible: boolean;
  title?: string;
  items: ActionItem[];
  onClose: () => void;
  /** Optional quick-reaction bar shown at top of sheet */
  showReactions?: boolean;
  myReactions?: string[];
  onSelectReaction?: (emoji: string) => void;
  onOpenFullEmoji?: () => void;
}

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const;

/** v11.3 WhatsApp-grade long-press sheet: Quick Reactions bar + big touch-target actions. */
export const MessageActions: React.FC<MessageActionsProps> = ({
  visible,
  title,
  items,
  onClose,
  showReactions = false,
  myReactions = [],
  onSelectReaction,
  onOpenFullEmoji,
}) => {
  // QA 2026-12-01: also the Chats overflow / row menu (replacing a native Alert that Android cut to 3 buttons), so the
  // sheet follows the app language: translated Cancel and mirrored rows for ar/ur.
  const language = useAppStore((st) => st.language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const handleReaction = (emoji: string) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onClose();
    onSelectReaction?.(emoji);
  };

  const handleMoreEmoji = () => {
    void Haptics.selectionAsync();
    onClose();
    onOpenFullEmoji?.();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          {showReactions && onSelectReaction ? (
            <View style={styles.reactionBarWrap}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.reactionBar}
              >
                {QUICK_REACTIONS.map((emoji) => {
                  const selected = myReactions.includes(emoji);
                  return (
                    <TouchableOpacity
                      key={emoji}
                      style={[styles.reactionChip, selected && styles.reactionChipSelected]}
                      onPress={() => handleReaction(emoji)}
                      accessibilityRole="button"
                      accessibilityLabel={`React with ${emoji}`}
                      accessibilityState={{ selected }}
                    >
                      <Text style={styles.reactionEmoji}>{emoji}</Text>
                    </TouchableOpacity>
                  );
                })}
                {onOpenFullEmoji ? (
                  <TouchableOpacity
                    style={styles.moreEmojiBtn}
                    onPress={handleMoreEmoji}
                    accessibilityRole="button"
                    accessibilityLabel={strings.i18nMoreReactions}
                  >
                    <Ionicons name="add" size={22} color={PlatinumTheme.colors.gold} />
                  </TouchableOpacity>
                ) : null}
              </ScrollView>
            </View>
          ) : null}

          {title ? (
            <Text style={[styles.title, { textAlign: rtl ? 'right' : 'left' }]} numberOfLines={2} allowFontScaling>
              {title}
            </Text>
          ) : null}

          {items.map((it) => (
            <TouchableOpacity
              key={it.key}
              testID={`action-${it.key}`}
              style={[styles.row, rtl && styles.rowRtl]}
              onPress={() => {
                onClose();
                it.onPress();
              }}
              accessibilityRole="button"
              accessibilityLabel={it.label}
            >
              <Ionicons name={it.icon} size={22} color={it.danger ? X.dangerText : PlatinumTheme.colors.textPrimary} />
              <Text style={[styles.label, { textAlign: rtl ? 'right' : 'left' }, it.danger && { color: X.dangerText }]} allowFontScaling>
                {it.label}
              </Text>
            </TouchableOpacity>
          ))}

          <TouchableOpacity testID="action-cancel" style={[styles.row, styles.cancel]} onPress={onClose} accessibilityRole="button" accessibilityLabel={strings.cancel}>
            <Text style={styles.cancelTxt} allowFontScaling>
              {strings.cancel}
            </Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: X.scrim, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 14,
    paddingBottom: 28,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  reactionBarWrap: {
    marginBottom: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: PlatinumTheme.colors.border,
  },
  reactionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 4,
    flexGrow: 1,
  },
  reactionChip: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: PlatinumTheme.colors.bg,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reactionChipSelected: {
    borderColor: PlatinumTheme.colors.gold,
    backgroundColor: X.platinumSoft,
  },
  reactionEmoji: {
    fontSize: 22,
  },
  moreEmojiBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: PlatinumTheme.colors.bg,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: PlatinumTheme.colors.textMuted, fontSize: 12, paddingHorizontal: 8, paddingBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 10, minHeight: 52 },
  rowRtl: { flexDirection: 'row-reverse' },
  label: { flexShrink: 1, color: PlatinumTheme.colors.textPrimary, fontSize: 16, fontWeight: '700' },
  cancel: { justifyContent: 'center', marginTop: 4, borderTopWidth: 1, borderTopColor: PlatinumTheme.colors.border },
  cancelTxt: { color: PlatinumTheme.colors.gold, fontSize: 16, fontWeight: '700', textAlign: 'center', flex: 1 },
});
