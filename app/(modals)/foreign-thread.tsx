/**
 * v11.4.1 (t255u/t258u): the 1:1 chat with an ACCEPTED foreign contact (from BitChat or another linked network).
 * WhatsApp-style: long-press a message for Details / Reply / Delete. Header has Block and Delete-chat.
 * Relay audit H3: a BitChat reply is a PUBLIC broadcast (BitChat has no private DM), sent only after the user confirms
 * it is public and shown as sent only when it really went out. Other networks have no reply path in this build: the
 * composer is replaced by an honest note and nothing is ever shown as sent (src/interop/contacts/foreignReply.ts).
 */
import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, FlatList, TextInput, TouchableOpacity, StyleSheet, Alert, Modal, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@/components/ui/Icon';
import { router, useLocalSearchParams, useFocusEffect } from 'expo-router';
import * as Haptics from '@/utils/haptics';
import { KeyboardSafeView } from '@/components/ui';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { t, isRtlLanguage } from '@/i18n/translations';
import { hexA } from '@/theme/themes';
import { NETWORK_LABEL } from '@/interop/flags';
import { bitchatService } from '@/interop/bitchatService';
import {
  useForeignContactsStore,
  type ForeignChatMessage,
  type ForeignContact,
} from '@/interop/contacts/foreignContacts';
import { appLocale } from '@/i18n/appLocale';
import { connectivityStrings } from '@/i18n/connectivityStrings';
import { foreignReplyMode, sendForeignReply } from '@/interop/contacts/foreignReply';

function clock(ms: number): string {
  try { return new Date(ms).toLocaleTimeString(appLocale(), { hour: '2-digit', minute: '2-digit' }); } catch { return ''; }
}

export default function ForeignThreadModal() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const contactKeyStr = String(key ?? '');
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const cs = connectivityStrings(language);
  const rtl = isRtlLanguage(language);

  const contact = useForeignContactsStore((s) => s.contacts[contactKeyStr]) as ForeignContact | undefined;
  const messages = useForeignContactsStore((s) => s.messages[contactKeyStr]) ?? [];
  const markRead = useForeignContactsStore((s) => s.markRead);
  const sendOutgoing = useForeignContactsStore((s) => s.sendOutgoing);
  const block = useForeignContactsStore((s) => s.block);
  const deleteMessage = useForeignContactsStore((s) => s.deleteMessage);
  const deleteThread = useForeignContactsStore((s) => s.deleteThread);

  const [draft, setDraft] = useState('');
  const [menuFor, setMenuFor] = useState<ForeignChatMessage | null>(null);
  const [sending, setSending] = useState(false);

  useFocusEffect(useCallback(() => { if (contactKeyStr) markRead(contactKeyStr); }, [contactKeyStr, markRead]));

  const netLabel = contact ? NETWORK_LABEL[contact.network] : '';
  const data = useMemo(() => [...messages].sort((a, b) => a.timestampMs - b.timestampMs), [messages]);

  const replyMode = contact ? foreignReplyMode(contact.network) : 'unavailable';
  const onSend = async () => {
    const text = draft.trim();
    if (!text || !contact || sending) return;
    setSending(true);
    try {
      const result = await sendForeignReply(contact.network, text, {
        confirmPublic: () => new Promise<boolean>((resolve) => {
          Alert.alert(cs.foreignPublicConfirmTitle, cs.foreignPublicConfirmBody, [
            { text: strings.cancel, style: 'cancel', onPress: () => resolve(false) },
            { text: cs.foreignPublicConfirmYes, onPress: () => resolve(true) },
          ], { cancelable: true, onDismiss: () => resolve(false) });
        }),
        postBitchat: async (body) => (await bitchatService()?.postPublic(body)) === true,
        appendSent: (body) => sendOutgoing(contactKeyStr, body, cs.foreignPostedPublic),
      });
      if (result === 'sent_public') setDraft('');
      else if (result === 'not_sent') Alert.alert(cs.foreignNotSent);
    } finally {
      setSending(false);
    }
  };

  const confirmBlock = () => {
    Alert.alert(strings.foreignBlockTitle, strings.foreignBlockBody, [
      { text: strings.cancel, style: 'cancel' },
      { text: strings.reqBlock, style: 'destructive', onPress: () => { block(contactKeyStr); router.back(); } },
    ]);
  };
  const confirmDeleteThread = () => {
    Alert.alert(strings.foreignDeleteChatTitle, strings.foreignDeleteChatBody, [
      { text: strings.cancel, style: 'cancel' },
      { text: strings.foreignDeleteChat, style: 'destructive', onPress: () => { deleteThread(contactKeyStr); router.back(); } },
    ]);
  };

  const openMenu = (m: ForeignChatMessage) => { void Haptics.selectionAsync(); setMenuFor(m); };

  if (!contact) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.header}><HeaderBack strings={strings} rtl={rtl} /></View>
        <View style={styles.empty}><Text style={styles.emptyTxt}>{strings.foreignThreadGone}</Text></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={[styles.header, rtl && styles.rowRev]}>
        <HeaderBack strings={strings} rtl={rtl} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, rtl && styles.textRight]} numberOfLines={1} maxFontSizeMultiplier={1.4}>{contact.displayName}</Text>
          <Text style={[styles.sub, rtl && styles.textRight]} numberOfLines={1} maxFontSizeMultiplier={1.4}>
            {netLabel} · {strings.reqIdShort.replace('{fp}', contact.fingerprint)}{contact.verified ? ' ✓' : ''}
          </Text>
        </View>
        <TouchableOpacity onPress={confirmDeleteThread} accessibilityRole="button" accessibilityLabel={strings.foreignDeleteChat} hitSlop={8} style={styles.hbtn}>
          <Ionicons name="trash-outline" size={20} color={PlatinumTheme.colors.textSecondary} />
        </TouchableOpacity>
        <TouchableOpacity onPress={confirmBlock} accessibilityRole="button" accessibilityLabel={strings.reqBlock} hitSlop={8} style={styles.hbtn}>
          <Ionicons name="ban-outline" size={20} color={PlatinumTheme.colors.danger} />
        </TouchableOpacity>
      </View>

      <KeyboardSafeView style={{ flex: 1 }}>
        <FlatList
          data={data}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ padding: 14, gap: 8, flexGrow: 1 }}
          ListEmptyComponent={<View style={styles.empty}><Text style={styles.emptyTxt}>{strings.foreignThreadEmpty}</Text></View>}
          renderItem={({ item }) => (
            <Pressable
              onLongPress={() => openMenu(item)}
              delayLongPress={280}
              style={[styles.bubbleRow, item.mine ? styles.mineRow : styles.theirsRow]}
              accessibilityRole="button"
              accessibilityHint={strings.foreignLongPressHint}
            >
              <View style={[styles.bubble, item.mine ? styles.mine : styles.theirs]}>
                <Text style={styles.msgTxt} maxFontSizeMultiplier={1.6}>{item.text}</Text>
                <Text style={styles.meta}>{clock(item.timestampMs)} · {item.via}</Text>
              </View>
            </Pressable>
          )}
        />

        {replyMode === 'unavailable' ? (
          <View style={[styles.publicNote, styles.unavailable]}><Text style={styles.publicNoteTxt} maxFontSizeMultiplier={1.4}>{cs.foreignReplyUnavailable}</Text></View>
        ) : (<>
        <View style={styles.publicNote}><Text style={[styles.publicNoteTxt, styles.publicWarn]} maxFontSizeMultiplier={1.4}>{cs.foreignPublicBanner}</Text></View>
        <View style={[styles.inputRow, rtl && styles.rowRev]}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={strings.foreignReplyPlaceholder.replace('{network}', netLabel)}
            placeholderTextColor={PlatinumTheme.colors.textMuted}
            style={[styles.input, rtl && styles.textRight]}
            multiline
            maxLength={280}
          />
          <TouchableOpacity onPress={onSend} disabled={!draft.trim() || sending} style={[styles.sendBtn, (!draft.trim() || sending) && styles.sendOff]} accessibilityRole="button" accessibilityLabel={strings.foreignSend}>
            <Ionicons name="send" size={18} color={PlatinumTheme.colors.inkOnGold} />
          </TouchableOpacity>
        </View>
        </>)}
      </KeyboardSafeView>

      <Modal visible={!!menuFor} transparent animationType="fade" onRequestClose={() => setMenuFor(null)}>
        <Pressable style={styles.backdrop} onPress={() => setMenuFor(null)}>
          <View style={styles.sheet}>
            <MenuItem icon="information-circle-outline" label={strings.foreignMsgDetails} onPress={() => {
              const m = menuFor; setMenuFor(null);
              if (m) Alert.alert(strings.foreignMsgDetails, `${m.via}\n${new Date(m.timestampMs).toLocaleString(appLocale())}\n${m.verified ? strings.foreignVerified : strings.foreignUnverified}`);
            }} />
            {replyMode === 'public_broadcast' && <MenuItem icon="arrow-undo-outline" label={strings.foreignReply} onPress={() => { const m = menuFor; setMenuFor(null); if (m) setDraft((d) => (d ? d : `"${m.text.slice(0, 40)}" `)); }} />}
            <MenuItem icon="trash-outline" danger label={strings.foreignMsgDelete} onPress={() => { const m = menuFor; setMenuFor(null); if (m) deleteMessage(contactKeyStr, m.id); }} />
            <MenuItem icon="close" label={strings.cancel} onPress={() => setMenuFor(null)} />
          </View>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

function HeaderBack({ strings, rtl }: { strings: { done: string }; rtl: boolean }) {
  return (
    <TouchableOpacity onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={strings.done} hitSlop={8} style={styles.hbtn}>
      <Ionicons name={rtl ? 'chevron-forward' : 'chevron-back'} size={24} color={PlatinumTheme.colors.textPrimary} />
    </TouchableOpacity>
  );
}
function MenuItem({ icon, label, onPress, danger }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; danger?: boolean }) {
  return (
    <TouchableOpacity style={styles.menuItem} onPress={onPress} accessibilityRole="button">
      <Ionicons name={icon} size={20} color={danger ? PlatinumTheme.colors.danger : PlatinumTheme.colors.textSecondary} />
      <Text style={[styles.menuTxt, danger && { color: PlatinumTheme.colors.danger }]} maxFontSizeMultiplier={1.6}>{label}</Text>
    </TouchableOpacity>
  );
}

const C = PlatinumTheme.colors;
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
  rowRev: { flexDirection: 'row-reverse' },
  hbtn: { padding: 6 },
  title: { color: C.textPrimary, fontSize: 17, fontWeight: '700' },
  sub: { color: C.textMuted, fontSize: 12, marginTop: 1 },
  textRight: { textAlign: 'right' },
  bubbleRow: { flexDirection: 'row' },
  mineRow: { justifyContent: 'flex-end' },
  theirsRow: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '82%', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  mine: { backgroundColor: hexA(C.emerald, 0.22), borderTopRightRadius: 4 },
  theirs: { backgroundColor: C.surfaceElevated, borderTopLeftRadius: 4 },
  msgTxt: { color: C.textPrimary, fontSize: 15, lineHeight: 20 },
  meta: { color: C.textMuted, fontSize: 10, marginTop: 4 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30 },
  emptyTxt: { color: C.textMuted, fontSize: 14, textAlign: 'center' },
  publicNote: { paddingHorizontal: 14, paddingBottom: 4 },
  publicNoteTxt: { color: C.textMuted, fontSize: 11, textAlign: 'center' },
  publicWarn: { color: C.gold, fontWeight: '600' },
  unavailable: { paddingVertical: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border },
  input: { flex: 1, minHeight: 48, maxHeight: 120, backgroundColor: C.surface, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10, color: C.textPrimary, fontSize: 15 },
  sendBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center' },
  sendOff: { opacity: 0.4 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingVertical: 8, paddingBottom: 28 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 22, paddingVertical: 15 },
  menuTxt: { color: C.textPrimary, fontSize: 16 },
});
