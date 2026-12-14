/**
 * 1.1.3 WhatsApp-level bubbles and sheets: poll, sticker, view-once, live location, video/document, and the
 * poll composer / live-duration / wallpaper sheets. Platinum tokens only; every touch target ≥ 48 dp; RTL aware.
 */
import React, { useEffect, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as Sharing from 'expo-sharing';
import { Ionicons } from '@/components/ui/Icon';
import * as Haptics from '@/utils/haptics';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { PlatinumExtras as X } from '@/theme/platinumTokens';
import { useAppStore } from '@/store/useAppStore';
import { isRtlLanguage } from '@/i18n/translations';
import { chatT, fill } from '@/i18n/chat';
import { clockLabel } from '@/mesh/ChatModel';
import { LIVE_DURATIONS_MS, POLL_MAX_OPTION, POLL_MAX_OPTIONS, POLL_MAX_QUESTION, formatBytes, parsePollMeta, tallyPoll, type PollMeta } from '@/mesh/ChatRich';
import { stickerById } from '@/features/chat/stickers';
import { WALLPAPERS } from '@/features/chat/wallpapers';
import type { MeshMessage } from '@/types';
import { bulkProgressView, progressA11yValue } from '@/features/files/transfersModel';
import { filesStrings } from '@/features/files/filesStrings';
import { liveCardState, liveDurationLabel } from '@/features/chat/liveCardModel';
import { step3Strings } from '@/i18n/step3Strings';
import { agoText } from '@/mesh/friendPresenceText';
import { t } from '@/i18n/translations';

function useChatCopy() {
  const lang = useAppStore((s) => s.language);
  return { c: chatT(lang), rtl: isRtlLanguage(lang) };
}

// ------------------------------------------------------------------ poll
export const PollCard: React.FC<{ msg: MeshMessage; selfId: number; mine: boolean; onVote: (choices: number[]) => void }> = ({ msg, selfId, mine, onVote }) => {
  const { c, rtl } = useChatCopy();
  const poll = msg.poll!;
  const tally = tallyPoll(poll.o.length, poll.votes);
  const myBallot = poll.votes?.[selfId] ?? [];
  const ink = mine ? X.bubbleOutText : X.bubbleInText;
  const align = { textAlign: rtl ? ('right' as const) : ('left' as const) };
  const toggle = (i: number) => {
    void Haptics.selectionAsync();
    if (poll.multi) onVote(myBallot.includes(i) ? myBallot.filter((x) => x !== i) : [...myBallot, i]);
    else onVote(myBallot.includes(i) ? [] : [i]);
  };
  return (
    <View style={{ minWidth: 220 }}>
      <Text style={[styles.pollQ, align, { color: ink }]} allowFontScaling>📊 {poll.q}</Text>
      <Text style={[styles.pollHint, align]} allowFontScaling>{poll.multi ? c.pollSelectMany : c.pollSelectOne}</Text>
      {poll.o.map((opt, i) => {
        const count = tally.counts[i] ?? 0;
        const pct = tally.voters > 0 ? count / tally.voters : 0;
        const chosen = myBallot.includes(i);
        return (
          <TouchableOpacity
            key={`${i}-${opt}`}
            onPress={() => toggle(i)}
            style={styles.pollRow}
            accessibilityRole={poll.multi ? 'checkbox' : 'radio'}
            accessibilityState={{ checked: chosen }}
            accessibilityLabel={`${opt}, ${count === 1 ? c.pollVoteOne : fill(c.pollVotes, { n: count })}`}
          >
            <View style={[styles.pollTop, rtl && styles.rowReverse]}>
              <Ionicons
                name={chosen ? (poll.multi ? 'checkbox' : 'radio-button-on') : poll.multi ? 'square-outline' : 'radio-button-off'}
                size={20}
                color={chosen ? PlatinumTheme.colors.cyan : PlatinumTheme.colors.textMuted}
              />
              <Text style={[styles.pollOpt, align, { color: ink }]} allowFontScaling>{opt}</Text>
              <Text style={[styles.pollCount, { color: ink }]} allowFontScaling>{count}</Text>
            </View>
            <View style={styles.pollTrack}>
              <View style={[styles.pollFill, { width: `${Math.round(pct * 100)}%`, alignSelf: rtl ? 'flex-end' : 'flex-start' }]} />
            </View>
          </TouchableOpacity>
        );
      })}
      <Text style={[styles.pollHint, align]} allowFontScaling>
        {tally.voters === 1 ? c.pollVoteOne : fill(c.pollVotes, { n: tally.voters })}
      </Text>
    </View>
  );
};

// ------------------------------------------------------------------ sticker
export const StickerView: React.FC<{ id: string; fallback?: string }> = ({ id, fallback }) => {
  const { c } = useChatCopy();
  const s = stickerById(id);
  return (
    <View style={[styles.sticker, { borderColor: s?.tint ?? PlatinumTheme.colors.border }]} accessibilityRole="image" accessibilityLabel={`${c.sticker} ${s?.art ?? fallback ?? ''}`}>
      <Text style={styles.stickerArt} allowFontScaling={false}>{s?.art ?? fallback ?? '🙂'}</Text>
    </View>
  );
};

// ------------------------------------------------------------------ view once
export const ViewOnceBubble: React.FC<{ msg: MeshMessage; mine: boolean; onOpen: () => void }> = ({ msg, mine, onOpen }) => {
  const { c, rtl } = useChatCopy();
  const vo = msg.viewOnce!;
  const opened = mine ? (vo.openedBy?.length ?? 0) > 0 || !!vo.openedAtMs : !!vo.openedAtMs || !vo.uri;
  const ink = mine ? X.bubbleOutText : X.bubbleInText;
  const label = mine ? (opened ? c.viewOnceOpened : c.viewOnceSent) : opened ? c.viewOnceOpened : c.viewOnceTap;
  return (
    <TouchableOpacity
      disabled={mine || opened}
      onPress={onOpen}
      style={[styles.voRow, rtl && styles.rowReverse]}
      accessibilityRole="button"
      accessibilityLabel={`${c.viewOncePhoto}. ${label}`}
    >
      <View style={[styles.voIcon, opened && { opacity: 0.5 }]}>
        <Text style={styles.voOne}>1</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.voTitle, { color: ink }]} allowFontScaling>{c.viewOncePhoto}</Text>
        <Text style={styles.voSub} allowFontScaling>{label}</Text>
      </View>
    </TouchableOpacity>
  );
};

export const ViewOnceViewer: React.FC<{ msg: MeshMessage | null; onClose: (m: MeshMessage) => void }> = ({ msg, onClose }) => {
  const { c } = useChatCopy();
  if (!msg?.viewOnce?.uri) return null;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => onClose(msg)}>
      <Pressable style={styles.viewer} onPress={() => onClose(msg)} accessibilityRole="button" accessibilityLabel={c.close}>
        <Image source={{ uri: msg.viewOnce.uri }} style={styles.viewerImg} resizeMode="contain" accessibilityLabel={c.viewOncePhoto} />
        <Text style={styles.viewerNote} allowFontScaling>{c.viewOnceNote}</Text>
      </Pressable>
    </Modal>
  );
};

// ------------------------------------------------------------------ live location
export const LiveLocationCard: React.FC<{ msg: MeshMessage; mine: boolean; now: number; onOpenMap: () => void; onStop: () => void }> = ({ msg, mine, now, onOpenMap, onStop }) => {
  const { c, rtl } = useChatCopy();
  const lang = useAppStore((s) => s.language);
  const live = msg.live!;
  // §99 step 3, A4 (U013): no update for 2 × the interval greys the dot and says how old the position is.
  const card = liveCardState(live, now);
  const active = card.active;
  const lastUpdate = card.stale && card.agoMs !== null ? step3Strings(lang).liveLastUpdate.replace('{ago}', agoText(card.agoMs, t(lang))) : null;
  const ink = mine ? X.bubbleOutText : X.bubbleInText;
  const align = { textAlign: rtl ? ('right' as const) : ('left' as const) };
  return (
    <View style={{ minWidth: 220 }}>
      <TouchableOpacity onPress={onOpenMap} style={[styles.liveHead, rtl && styles.rowReverse]} accessibilityRole="button" accessibilityLabel={`${c.liveLocation}. ${c.openMap}`}>
        <View style={[styles.liveDot, { backgroundColor: active && !card.stale ? PlatinumTheme.colors.emerald : PlatinumTheme.colors.textMuted }]} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.voTitle, align, { color: ink }]} allowFontScaling>📍 {c.liveLocation}</Text>
          <Text style={[styles.voSub, align]} allowFontScaling>
            {active ? fill(c.liveUntil, { time: clockLabel(live.until) }) : c.liveEnded}
            {live.updatedMs ? ` · ${fill(c.liveUpdated, { time: clockLabel(live.updatedMs) })}` : ''}
          </Text>
          {lastUpdate ? (
            <Text style={[styles.voSub, align, { fontWeight: '700' as const }]} allowFontScaling accessibilityLiveRegion="polite">{lastUpdate}</Text>
          ) : null}
          {live.lat !== undefined && live.lng !== undefined ? (
            <Text style={[styles.voSub, align]} allowFontScaling>{live.lat.toFixed(5)}, {live.lng.toFixed(5)}</Text>
          ) : null}
        </View>
      </TouchableOpacity>
      {mine && active ? (
        <TouchableOpacity onPress={onStop} style={styles.stopBtn} accessibilityRole="button" accessibilityLabel={c.liveStop}>
          <Text style={styles.stopTxt} allowFontScaling>{c.liveStop}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

// ------------------------------------------------------------------ video / document
export const BulkMediaCard: React.FC<{ msg: MeshMessage; mine: boolean; onDownload: () => void }> = ({ msg, mine, onDownload }) => {
  const { c, rtl } = useChatCopy();
  const bulkLang = useAppStore((s) => s.language);
  const fs = filesStrings(bulkLang);
  const s3 = step3Strings(bulkLang);
  const b = msg.bulk!;
  const ink = mine ? X.bubbleOutText : X.bubbleInText;
  const ready = !!b.uri;
  // UI register item 4: one progress rule shared with the Files list (chunks verified / announced; no send progress exists).
  const view = bulkProgressView(b, mine);
  const pct = view.pct;
  const receiving = view.state === 'receiving';
  const a11yValue = progressA11yValue(view);
  const align = { textAlign: rtl ? ('right' as const) : ('left' as const) };
  // §99 step 3, A19 (U027): a file deferred for lack of storage says so; tapping asks again (checked again first).
  const status = ready ? c.bulkOpen : b.lowStorage ? s3.bulkNoStorage : b.failed ? c.bulkFailed : receiving ? fill(c.bulkReceiving, { pct }) : c.bulkDownload;
  const open = async () => {
    if (!b.uri) return;
    try {
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(b.uri, { mimeType: b.mime, dialogTitle: b.name });
    } catch {
      /* user closed the sheet */
    }
  };
  return (
    <TouchableOpacity
      onPress={() => (ready ? void open() : receiving ? undefined : onDownload())}
      style={[styles.bulkRow, rtl && styles.rowReverse]}
      accessibilityRole="button"
      accessibilityLabel={`${b.k === 'video' ? c.video : c.document}: ${b.name}, ${formatBytes(b.size)}. ${status}`}
      accessibilityValue={a11yValue}
      testID={`bulk-card-${msg.id}`}
    >
      <View style={styles.bulkIcon}>
        <Ionicons name={b.k === 'video' ? 'videocam' : 'document-text'} size={24} color={PlatinumTheme.colors.cyan} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.voTitle, align, { color: ink }]} numberOfLines={2} allowFontScaling>{b.name}</Text>
        <Text style={[styles.voSub, align]} allowFontScaling>
          {formatBytes(b.size)}{b.dur ? ` · ${Math.floor(b.dur / 60)}:${String(b.dur % 60).padStart(2, '0')}` : ''}
        </Text>
        <Text style={[styles.voSub, align, { color: b.failed || b.lowStorage ? X.dangerText : PlatinumTheme.colors.cyan, fontWeight: '700' }]} allowFontScaling accessibilityLiveRegion="polite">{status}</Text>
        {receiving ? (
          <>
            <View
              style={[styles.pollTrack, rtl && styles.trackRtl]}
              accessibilityRole="progressbar"
              accessibilityLabel={fs.progressLabel}
              accessibilityValue={a11yValue}
              testID={`bulk-progress-${msg.id}`}
            >
              <View style={[styles.pollFill, { width: `${pct}%` }]} />
            </View>
            <Text style={[styles.voSub, align]} allowFontScaling>{fill(fs.parts, { got: view.got, n: view.n })}</Text>
          </>
        ) : null}
      </View>
    </TouchableOpacity>
  );
};

// ------------------------------------------------------------------ sheets
export const PollComposerModal: React.FC<{ visible: boolean; onClose: () => void; onSend: (p: PollMeta) => void }> = ({ visible, onClose, onSend }) => {
  const { c, rtl } = useChatCopy();
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState<string[]>(['', '']);
  const [multi, setMulti] = useState(false);
  useEffect(() => {
    if (visible) {
      setQ('');
      setOpts(['', '']);
      setMulti(false);
    }
  }, [visible]);
  const parsed = parsePollMeta({ q, o: opts, multi });
  const align = { textAlign: rtl ? ('right' as const) : ('left' as const) };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <Text style={[styles.sheetTitle, align]} allowFontScaling>{c.pollTitle}</Text>
          <ScrollView style={{ maxHeight: 420 }} keyboardShouldPersistTaps="handled">
            <TextInput
              value={q}
              onChangeText={setQ}
              maxLength={POLL_MAX_QUESTION}
              placeholder={c.pollQuestion}
              placeholderTextColor={PlatinumTheme.colors.textMuted}
              style={[styles.input, align]}
              accessibilityLabel={c.pollQuestion}
              allowFontScaling
            />
            {opts.map((o, i) => (
              <TextInput
                key={i}
                value={o}
                onChangeText={(v) => setOpts((arr) => arr.map((x, j) => (j === i ? v : x)))}
                maxLength={POLL_MAX_OPTION}
                placeholder={fill(c.pollOption, { n: i + 1 })}
                placeholderTextColor={PlatinumTheme.colors.textMuted}
                style={[styles.input, align]}
                accessibilityLabel={fill(c.pollOption, { n: i + 1 })}
                allowFontScaling
              />
            ))}
            {opts.length < POLL_MAX_OPTIONS ? (
              <TouchableOpacity onPress={() => setOpts((a) => [...a, ''])} style={[styles.addOpt, rtl && styles.rowReverse]} accessibilityRole="button">
                <Ionicons name="add-circle-outline" size={20} color={PlatinumTheme.colors.cyan} />
                <Text style={styles.addOptTxt} allowFontScaling>{c.pollAddOption}</Text>
              </TouchableOpacity>
            ) : null}
            <View style={[styles.switchRow, rtl && styles.rowReverse]}>
              <Text style={[styles.menuLabel, align]} allowFontScaling>{c.pollMulti}</Text>
              <Switch value={multi} onValueChange={setMulti} accessibilityLabel={c.pollMulti} />
            </View>
          </ScrollView>
          {!parsed ? <Text style={[styles.voSub, align]} allowFontScaling>{c.pollNeedTwo}</Text> : null}
          <TouchableOpacity
            disabled={!parsed}
            onPress={() => parsed && onSend(parsed)}
            style={[styles.primaryBtn, !parsed && { opacity: 0.4 }]}
            accessibilityRole="button"
            accessibilityState={{ disabled: !parsed }}
          >
            <Text style={styles.primaryTxt} allowFontScaling>{c.pollSend}</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

export const LiveDurationModal: React.FC<{ visible: boolean; onClose: () => void; onPick: (ms: number) => void }> = ({ visible, onClose, onPick }) => {
  const { c, rtl } = useChatCopy();
  const lang = useAppStore((s) => s.language);
  const align = { textAlign: rtl ? ('right' as const) : ('left' as const) };
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <Text style={[styles.sheetTitle, align]} allowFontScaling>{c.liveShareFor}</Text>
          {LIVE_DURATIONS_MS.map((ms) => (
            <TouchableOpacity key={ms} onPress={() => onPick(ms)} style={[styles.menuRow, rtl && styles.rowReverse]} accessibilityRole="button">
              <Ionicons name="time-outline" size={20} color={PlatinumTheme.colors.emerald} />
              <Text style={[styles.menuLabel, align]} allowFontScaling>{liveDurationLabel(ms, lang)}</Text>
            </TouchableOpacity>
          ))}
          <Text style={[styles.voSub, align, { marginTop: 8 }]} allowFontScaling>{c.liveNote}</Text>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

export const WallpaperModal: React.FC<{ visible: boolean; current?: string; onClose: () => void; onPick: (id: string) => void }> = ({ visible, current, onClose, onPick }) => {
  const { c, rtl } = useChatCopy();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <Text style={[styles.sheetTitle, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>{c.wallpaper}</Text>
          <View style={[styles.wpGrid, rtl && styles.rowReverse]}>
            {WALLPAPERS.map((w) => {
              const v = X.isLight ? w.light : w.dark;
              const active = (current ?? 'none') === w.id;
              return (
                <TouchableOpacity
                  key={w.id}
                  onPress={() => onPick(w.id)}
                  style={[styles.wpCell, { backgroundColor: v.bg === 'transparent' ? PlatinumTheme.colors.bg : v.bg }, active && styles.wpActive]}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  accessibilityLabel={w.id === 'none' ? c.wallpaperDefault : `${c.wallpaper} ${w.id}`}
                >
                  {v.dot ? <View style={[styles.wpDot, { backgroundColor: v.dot }]} /> : null}
                  {w.id === 'none' ? <Text style={styles.voSub}>{c.wallpaperDefault}</Text> : null}
                </TouchableOpacity>
              );
            })}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  rowReverse: { flexDirection: 'row-reverse' },
  pollQ: { fontSize: 15, fontWeight: '700', marginBottom: 2 },
  pollHint: { fontSize: 11, color: PlatinumTheme.colors.textMuted, marginVertical: 4 },
  pollRow: { minHeight: 48, justifyContent: 'center', paddingVertical: 4 },
  pollTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pollOpt: { flex: 1, fontSize: 14 },
  pollCount: { fontSize: 12, fontWeight: '700' },
  pollTrack: { height: 6, borderRadius: 3, backgroundColor: PlatinumTheme.colors.border, marginTop: 6, overflow: 'hidden' },
  pollFill: { height: 6, borderRadius: 3, backgroundColor: PlatinumTheme.colors.cyan },
  /** RTL: the progress fill grows from the right. */
  trackRtl: { flexDirection: 'row-reverse' },
  sticker: { width: 128, height: 128, borderRadius: 28, borderWidth: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: PlatinumTheme.colors.surface },
  stickerArt: { fontSize: 52 },
  voRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, minWidth: 200 },
  voIcon: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: PlatinumTheme.colors.cyan, alignItems: 'center', justifyContent: 'center', borderStyle: 'dashed' },
  voOne: { color: PlatinumTheme.colors.cyan, fontWeight: '800', fontSize: 15 },
  voTitle: { fontSize: 14, fontWeight: '700' },
  voSub: { fontSize: 12, color: PlatinumTheme.colors.textMuted },
  viewer: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', padding: 16 },
  viewerImg: { width: '100%', height: '80%' },
  viewerNote: { color: '#CCC', fontSize: 12, textAlign: 'center', marginTop: 12 },
  liveHead: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
  liveDot: { width: 12, height: 12, borderRadius: 6 },
  stopBtn: { marginTop: 8, minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: X.dangerText, alignItems: 'center', justifyContent: 'center' },
  stopTxt: { color: X.dangerText, fontWeight: '700' },
  bulkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, minWidth: 220 },
  bulkIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: PlatinumTheme.colors.surface, borderWidth: 1, borderColor: PlatinumTheme.colors.border, alignItems: 'center', justifyContent: 'center' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: PlatinumTheme.colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 18, paddingBottom: 28, borderWidth: 1, borderColor: PlatinumTheme.colors.border },
  sheetTitle: { color: PlatinumTheme.colors.textPrimary, fontSize: 17, fontWeight: '700', marginBottom: 12 },
  input: { backgroundColor: PlatinumTheme.colors.bg, color: PlatinumTheme.colors.textPrimary, borderRadius: 14, paddingHorizontal: 12, minHeight: 48, marginBottom: 8, borderWidth: 1, borderColor: PlatinumTheme.colors.border },
  addOpt: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 },
  addOptTxt: { color: PlatinumTheme.colors.cyan, fontWeight: '700' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 },
  menuLabel: { color: PlatinumTheme.colors.textPrimary, fontSize: 15, flex: 1 },
  primaryBtn: { marginTop: 12, minHeight: 50, borderRadius: 14, backgroundColor: PlatinumTheme.colors.gold, alignItems: 'center', justifyContent: 'center' },
  primaryTxt: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '800', fontSize: 15 },
  wpGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  wpCell: { width: 72, height: 96, borderRadius: 14, borderWidth: 1, borderColor: PlatinumTheme.colors.border, alignItems: 'center', justifyContent: 'center' },
  wpActive: { borderWidth: 3, borderColor: PlatinumTheme.colors.cyan },
  wpDot: { width: 18, height: 18, borderRadius: 9 },
});
