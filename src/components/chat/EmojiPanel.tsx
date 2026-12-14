import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { useChatPrefsStore } from '@/store/useChatPrefsStore';
import { chatT } from '@/i18n/chat';
import { EMOJI_CATEGORIES, categoryEmoji, type EmojiCategory } from '@/features/chat/emojiCatalog';
import { STICKERS, type Sticker } from '@/features/chat/stickers';

type Tab = EmojiCategory | 'stickers';

/** 1.1.3 offline emoji picker: recents + 7 categories, plus the built-in sticker pack (when `onSticker` is given). */
export const EmojiPanel: React.FC<{ onPick: (e: string) => void; onSticker?: (s: Sticker) => void }> = ({ onPick, onSticker }) => {
  const c = chatT(useAppStore((s) => s.language));
  const recent = useChatPrefsStore((s) => s.recentEmoji);
  const push = useChatPrefsStore((s) => s.pushRecentEmoji);
  const [tab, setTab] = useState<Tab>(recent.length > 0 ? 'recent' : 'smileys');
  const label: Record<EmojiCategory, string> = {
    recent: c.catRecent, smileys: c.catSmileys, people: c.catPeople, nature: c.catNature,
    food: c.catFood, travel: c.catTravel, objects: c.catObjects, symbols: c.catSymbols,
  };
  const tabs: Array<{ key: Tab; icon: string; a11y: string }> = [
    { key: 'recent', icon: '🕘', a11y: c.catRecent },
    ...EMOJI_CATEGORIES.map((cat) => ({ key: cat.key as Tab, icon: cat.icon, a11y: label[cat.key] })),
    ...(onSticker ? [{ key: 'stickers' as Tab, icon: '🖼️', a11y: c.stickers }] : []),
  ];
  return (
    <View style={styles.panel}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs} keyboardShouldPersistTaps="always">
        {tabs.map((t) => (
          <TouchableOpacity
            key={t.key}
            onPress={() => setTab(t.key)}
            style={[styles.tab, tab === t.key && styles.tabOn]}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t.key }}
            accessibilityLabel={t.a11y}
          >
            <Text style={styles.tabIcon}>{t.icon}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
      <ScrollView style={{ maxHeight: 200 }} contentContainerStyle={styles.grid} keyboardShouldPersistTaps="always">
        {tab === 'stickers' && onSticker
          ? STICKERS.map((s) => (
              <TouchableOpacity key={s.id} style={[styles.stickerCell, { borderColor: s.tint }]} onPress={() => onSticker(s)} accessibilityRole="button" accessibilityLabel={`${c.sticker} ${s.art}`}>
                <Text style={styles.stickerArt}>{s.art}</Text>
              </TouchableOpacity>
            ))
          : categoryEmoji(tab as EmojiCategory, recent).map((e) => (
              <TouchableOpacity
                key={e}
                style={styles.cell}
                onPress={() => {
                  push(e);
                  onPick(e);
                }}
                accessibilityRole="button"
                accessibilityLabel={e}
              >
                <Text style={styles.emoji}>{e}</Text>
              </TouchableOpacity>
            ))}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  panel: { backgroundColor: PlatinumTheme.colors.surface, borderTopWidth: 1, borderTopColor: PlatinumTheme.colors.border },
  tabs: { paddingHorizontal: 6, gap: 2 },
  tab: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: PlatinumTheme.colors.cyan },
  tabIcon: { fontSize: 20 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', padding: 6 },
  cell: { width: '12.5%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center', minHeight: 48 },
  emoji: { fontSize: 26 },
  stickerCell: { width: '23%', margin: '1%', aspectRatio: 1, borderRadius: 18, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  stickerArt: { fontSize: 30 },
});
