/**
 * Directive §6C personal worship checklist. The user's own private items, stored only on this phone (encrypted
 * store). No religious text is supplied by the app. Accessible: checkbox role and state, 48 dp targets, font scaling,
 * RTL for ar/ur/fa/ps/sd.
 * Fix r1, owner policy (c): removing an item or the completed items shows an Undo bar (a labelled 48 dp button,
 * announced to screen readers). It stays until the next removal or until the user closes it: no timeout, so a slower
 * user or a screen-reader user can still reach it.
 */
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { KeyboardSafeView } from '@/components/ui';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { useWorshipToolsStore } from '@/store/useWorshipToolsStore';
import { t, isRtlLanguage } from '@/i18n/translations';
import { fill, pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';
import {
  checklistA11yState,
  checklistAnnouncement,
  checklistItemA11y,
  checklistProgress,
  type ChecklistA11yState,
  checklistUndoBlockedMessage,
  checklistUndoMessage,
  MAX_ITEM_LENGTH,
  undoFitsLimit,
} from '@/features/worship/checklistModel';

export default function WorshipChecklistScreen() {
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const s = pilgrimToolsStrings(language);
  const rtl = isRtlLanguage(language);
  const align = { textAlign: rtl ? ('right' as const) : ('left' as const), writingDirection: rtl ? ('rtl' as const) : ('ltr' as const) };
  const row = rtl ? styles.rowReverse : undefined;
  const {
    checklist,
    checklistUndo,
    checklistRemovalSeq,
    checklistLastRemoved,
    addChecklist,
    toggleChecklist,
    removeChecklist,
    clearCompletedChecklist,
    undoChecklistRemoval,
    dismissChecklistUndo,
  } = useWorshipToolsStore();
  const [draft, setDraft] = useState('');
  const progress = checklistProgress(checklist);
  const undoMessage = checklistUndo ? checklistUndoMessage(checklistUndo, language) : null;
  // ISL fix r2 (R2-7): Undo is disabled, with the reason shown and announced, when it would exceed the item limit.
  const undoBlocked = checklistUndo ? !undoFitsLimit(checklist, checklistUndo) : false;
  // ISL fix r4 (function D2): the explanation states how many items to remove; shown, used as the hint and announced.
  const blockedMessage = checklistUndo && undoBlocked ? checklistUndoBlockedMessage(checklist, checklistUndo, language) : null;

  // ISL fix r5 (function F-R5-F1): announcements are keyed on the removal counter and the Undo state, not on the text,
  // so every removal is announced (also one made while Undo is blocked) and so is Undo becoming available again.
  const a11y = useRef<ChecklistA11yState | null>(null);
  useEffect(() => {
    const next = checklistA11yState(checklist, checklistUndo, checklistRemovalSeq ?? 0, language);
    const message = checklistAnnouncement(a11y.current, next, checklistLastRemoved ?? null, language);
    a11y.current = next;
    if (message) AccessibilityInfo.announceForAccessibility(message);
  }, [checklist, checklistUndo, checklistRemovalSeq, checklistLastRemoved, language]);
  // Leaving the screen ends the chance to undo; the removal itself is already saved.
  useEffect(() => () => dismissChecklistUndo(), [dismissChecklistUndo]);

  const add = () => {
    if (!draft.trim()) return;
    addChecklist(draft);
    setDraft('');
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardSafeView bottomInsetApplied>
        <View style={[styles.header, row]}>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel={strings.commonBack}
          >
            <Ionicons name={rtl ? 'chevron-forward' : 'chevron-back'} size={24} color={PlatinumTheme.colors.textStrong} />
          </TouchableOpacity>
          <Text style={[styles.title, align]} allowFontScaling accessibilityRole="header">
            {s.checklistTitle}
          </Text>
        </View>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Text style={[styles.sub, align]} allowFontScaling>
            {s.checklistSubtitle}
          </Text>
          <View style={[styles.addRow, row]}>
            <TextInput
              style={[styles.input, align]}
              value={draft}
              onChangeText={setDraft}
              onSubmitEditing={add}
              placeholder={s.checklistAddPlaceholder}
              placeholderTextColor={PlatinumTheme.colors.textMuted}
              accessibilityLabel={s.checklistAddPlaceholder}
              maxLength={MAX_ITEM_LENGTH}
              returnKeyType="done"
              allowFontScaling
            />
            <TouchableOpacity
              style={[styles.addBtn, !draft.trim() && styles.disabled]}
              onPress={add}
              disabled={!draft.trim()}
              accessibilityRole="button"
              accessibilityLabel={s.checklistAddBtn}
              accessibilityState={{ disabled: !draft.trim() }}
            >
              <Text style={styles.addTxt} allowFontScaling>
                {s.checklistAddBtn}
              </Text>
            </TouchableOpacity>
          </View>
          {undoMessage ? (
            <View style={[styles.undoBar, row]}>
              <Text style={[styles.undoTxt, align]} allowFontScaling>
                {undoMessage}
                {blockedMessage ? `\n${blockedMessage}` : ''}
              </Text>
              <TouchableOpacity
                style={styles.undoBtn}
                onPress={undoChecklistRemoval}
                accessibilityRole="button"
                accessibilityLabel={s.checklistUndoA11y}
                disabled={undoBlocked}
                accessibilityState={{ disabled: undoBlocked }}
                accessibilityHint={blockedMessage ?? undefined}
              >
                <Text style={[styles.undoBtnTxt, undoBlocked && styles.disabled]} allowFontScaling>
                  {s.checklistUndo}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.iconBtn}
                onPress={dismissChecklistUndo}
                accessibilityRole="button"
                accessibilityLabel={strings.close}
              >
                <Ionicons name="close" size={20} color={PlatinumTheme.colors.textMuted} />
              </TouchableOpacity>
            </View>
          ) : null}
          {checklist.length === 0 ? (
            <Text style={[styles.sub, align]} allowFontScaling>
              {s.checklistEmpty}
            </Text>
          ) : (
            <Text style={[styles.progress, align]} allowFontScaling accessibilityLiveRegion="polite">
              {fill(s.checklistProgress, progress)}
            </Text>
          )}
          {checklist.map((item) => (
            <View key={item.id} style={[styles.itemRow, row]}>
              <TouchableOpacity
                style={[styles.check, row]}
                onPress={() => toggleChecklist(item.id)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: item.done }}
                accessibilityLabel={checklistItemA11y(item, language)}
              >
                <Ionicons
                  name={item.done ? 'checkbox' : 'square-outline'}
                  size={26}
                  color={item.done ? PlatinumTheme.colors.emerald : PlatinumTheme.colors.textSecondary}
                />
                <Text style={[styles.itemTxt, align, item.done && styles.itemDone]} allowFontScaling>
                  {item.text}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.iconBtn}
                onPress={() => removeChecklist(item.id)}
                accessibilityRole="button"
                accessibilityLabel={fill(s.checklistRemove, { item: item.text })}
              >
                <Ionicons name="trash-outline" size={20} color={PlatinumTheme.colors.textMuted} />
              </TouchableOpacity>
            </View>
          ))}
          {progress.done > 0 ? (
            <TouchableOpacity
              style={styles.clearBtn}
              onPress={clearCompletedChecklist}
              accessibilityRole="button"
              accessibilityLabel={s.checklistClearDone}
            >
              <Text style={styles.clearTxt} allowFontScaling>
                {s.checklistClearDone}
              </Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      </KeyboardSafeView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 4 },
  rowReverse: { flexDirection: 'row-reverse' },
  title: { flex: 1, color: PlatinumTheme.colors.textStrong, fontSize: 18, fontWeight: '700', lineHeight: 26 },
  body: { padding: 16, gap: 12 },
  sub: { color: PlatinumTheme.colors.textSecondary, fontSize: 14, lineHeight: 21 },
  progress: { color: PlatinumTheme.colors.textPrimary, fontSize: 14, fontWeight: '700', lineHeight: 21 },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    color: PlatinumTheme.colors.textStrong,
    backgroundColor: PlatinumTheme.colors.surface,
    fontSize: 16,
  },
  addBtn: { minHeight: 48, minWidth: 64, borderRadius: 12, backgroundColor: PlatinumTheme.colors.gold, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  disabled: { opacity: 0.5 },
  addTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 16, fontWeight: '700' },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: PlatinumTheme.colors.surface, borderRadius: 12, paddingHorizontal: 8 },
  check: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  itemTxt: { flex: 1, color: PlatinumTheme.colors.textStrong, fontSize: 16, lineHeight: 23 },
  itemDone: { textDecorationLine: 'line-through', color: PlatinumTheme.colors.textSecondary },
  iconBtn: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' },
  clearBtn: { minHeight: 48, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: PlatinumTheme.colors.border },
  clearTxt: { color: PlatinumTheme.colors.textPrimary, fontSize: 14, fontWeight: '600' },
  undoBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    borderRadius: 12,
    paddingStart: 12,
    backgroundColor: PlatinumTheme.colors.surface,
  },
  undoTxt: { flex: 1, color: PlatinumTheme.colors.textPrimary, fontSize: 14, lineHeight: 21, paddingVertical: 8 },
  undoBtn: { minHeight: 48, minWidth: 64, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  undoBtnTxt: { color: PlatinumTheme.colors.gold, fontSize: 16, fontWeight: '700' },
});
