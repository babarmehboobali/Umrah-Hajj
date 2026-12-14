/**
 * v11.3.0 full-screen call UI (incoming ring, calling, in call, ended). Mounted once at the root, so a call
 * rings on any screen. No ads here.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@/components/ui/Icon';
import * as Haptics from '@/utils/haptics';
import { useShallow } from 'zustand/react/shallow';
import { callEngine, useCallStore } from '@/engines/CallEngine';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useAppStore } from '@/store/useAppStore';
import { Avatar } from '@/components/chat/Avatar';
import { GeometricStar } from '@/features/intro/GeometricStar';
import { formatDuration } from '@/mesh/ChatModel';
import { linkSummary } from '@/features/walkie/walkieModel';
import { useNameResolver } from '@/features/profile/useNameResolver';
import { isRtlLanguage, t, type TranslationStrings } from '@/i18n/translations';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { enterSacredScreen } from '@/ads/adsGate';
import type { CallEndReason } from '@/mesh/CallProtocol';

const C = PlatinumTheme.colors;

function endText(s: TranslationStrings, r: CallEndReason | null): string {
  switch (r) {
    case 'declined':
    case 'rejected_local':
      return s.callLogDeclined;
    case 'busy':
      return s.callLogBusy;
    case 'no_answer':
    case 'cancelled':
      return s.callLogNoAnswer;
    case 'missed':
      return s.callMissedShort;
    case 'link_lost':
      return s.callLogLinkLost;
    default:
      return s.callLogEnded;
  }
}

export function CallOverlay() {
  const { call, muted, speaker, micLevel, hearing } = useCallStore(
    useShallow((st) => ({ call: st.call, muted: st.muted, speaker: st.speaker, micLevel: st.micLevel, hearing: st.hearing })),
  );
  const language = useAppStore((st) => st.language);
  const selfId = useAppStore((st) => st.profile.memberId);
  const members = useMeshLinkStore((st) => st.members);
  const nameOf = useNameResolver();
  const s = t(language);
  const rtl = isRtlLanguage(language);
  const [now, setNow] = useState(Date.now());
  const visible = call.phase !== 'idle';

  useEffect(() => {
    if (!visible) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [visible]);

  // Calls are like SOS/sacred screens: no ads or prompts while one rings or runs.
  useEffect(() => (visible ? enterSacredScreen() : undefined), [visible]);

  const link = useMemo(
    () => (call.peerId === null ? null : linkSummary(Object.values(members), selfId, now, call.peerId)),
    [members, selfId, now, call.peerId],
  );
  if (!visible || call.peerId === null) return null;

  const name = nameOf(call.peerId, call.peerName);
  const status =
    call.phase === 'ringing'
      ? s.callIncoming
      : call.phase === 'calling'
        ? s.callCalling
        : call.phase === 'active'
          ? formatDuration((now - call.connectedMs) / 1000)
          : endText(s, call.endReason);
  const linkText =
    !link || link.kind === 'none'
      ? s.walkieLinkNone
      : link.kind === 'direct'
        ? s.callLinkDirect
        : link.kind === 'mesh'
          ? s.walkieLinkMesh.replace('{hops}', String(link.hops))
          : s.walkieLinkBridge;
  const tap = () => void Haptics.selectionAsync().catch(() => {});

  return (
    <Modal visible animationType="fade" transparent={false} onRequestClose={() => undefined} statusBarTranslucent>
      <SafeAreaView style={styles.root}>
        <View style={styles.star} pointerEvents="none">
          <GeometricStar size={320} color={C.gold} opacity={0.06} strokeWidth={1.5} />
        </View>
        <View style={styles.top}>
          <Text style={styles.kicker} maxFontSizeMultiplier={1.4}>{s.callInAppKicker}</Text>
          <View style={[styles.avatarRing, call.phase === 'active' && hearing && styles.avatarRingLive]}>
            <Avatar memberId={call.peerId} name={name} size={112} />
          </View>
          <Text style={styles.name} numberOfLines={2} maxFontSizeMultiplier={1.4}>{name}</Text>
          <Text style={[styles.status, call.phase === 'ended' && styles.statusEnded]} accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.4}>
            {status}
          </Text>
          {call.phase === 'active' ? (
            <View style={[styles.linkRow, rtl && styles.rowRtl]}>
              <View style={[styles.linkDot, { backgroundColor: link && link.kind !== 'none' ? C.emerald : C.amber }]} />
              <Text style={styles.linkTxt} maxFontSizeMultiplier={1.4}>{linkText}</Text>
            </View>
          ) : null}
          {call.phase === 'active' ? <Text style={styles.note} maxFontSizeMultiplier={1.5}>{s.callDelayNote}</Text> : null}
        </View>

        {call.phase === 'active' ? (
          <View style={[styles.controls, rtl && styles.rowRtl]}>
            <RoundBtn
              icon={muted ? 'mic-off' : 'mic-outline'}
              label={muted ? s.callUnmute : s.callMute}
              on={muted}
              level={muted ? 0 : micLevel}
              onPress={() => {
                tap();
                callEngine.setMuted(!muted);
              }}
            />
            <RoundBtn
              icon={speaker ? 'volume-high' : 'ear-outline'}
              label={speaker ? s.walkieLoudspeakerOn : s.walkieEarpieceOn}
              on={speaker}
              onPress={() => {
                tap();
                void callEngine.setSpeaker(!speaker);
              }}
            />
          </View>
        ) : null}

        <View style={[styles.bottom, rtl && styles.rowRtl]}>
          {call.phase === 'ringing' ? (
            <>
              <BigBtn color={C.danger} icon="call" rotate label={s.callDecline} onPress={() => callEngine.decline()} />
              <BigBtn color={C.emerald} icon="call" label={s.callAccept} onPress={() => callEngine.answer()} />
            </>
          ) : call.phase === 'ended' ? null : (
            <BigBtn color={C.danger} icon="call" rotate label={s.callEnd} onPress={() => callEngine.hangup()} />
          )}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function RoundBtn({ icon, label, on, onPress, level = 0 }: { icon: keyof typeof Ionicons.glyphMap; label: string; on: boolean; onPress: () => void; level?: number }) {
  return (
    <View style={styles.roundWrap}>
      <Pressable
        onPress={onPress}
        style={[styles.round, on && styles.roundOn, level > 0.05 && { borderColor: C.emerald, borderWidth: 2 + Math.round(level * 4) }]}
        accessibilityRole="switch"
        accessibilityState={{ checked: on }}
        accessibilityLabel={label}
      >
        <Ionicons name={icon} size={26} color={on ? C.inkOnGold : C.textPrimary} />
      </Pressable>
      <Text style={styles.roundLbl} numberOfLines={1} maxFontSizeMultiplier={1.3}>{label}</Text>
    </View>
  );
}

function BigBtn({ color, icon, label, onPress, rotate }: { color: string; icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; rotate?: boolean }) {
  return (
    <View style={styles.roundWrap}>
      <Pressable
        onPress={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
          onPress();
        }}
        style={({ pressed }) => [styles.big, { backgroundColor: color }, pressed && { opacity: 0.8 }]}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <Ionicons name={icon} size={34} color="#FFFFFF" style={rotate ? { transform: [{ rotate: '135deg' }] } : undefined} />
      </Pressable>
      <Text style={styles.roundLbl} maxFontSizeMultiplier={1.3}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg, justifyContent: 'space-between', paddingVertical: 32 },
  rowRtl: { flexDirection: 'row-reverse' },
  star: { position: 'absolute', top: 40, left: 0, right: 0, alignItems: 'center' },
  top: { alignItems: 'center', paddingHorizontal: 24, gap: 10, marginTop: 24 },
  kicker: { color: C.textMuted, fontSize: 13, fontWeight: '500', letterSpacing: 0.3 },
  avatarRing: { padding: 6, borderRadius: 70, borderWidth: 2, borderColor: C.border, marginVertical: 8 },
  avatarRingLive: { borderColor: C.emerald },
  name: { color: C.textPrimary, fontSize: 28, lineHeight: 34, fontWeight: '700', textAlign: 'center' },
  status: { color: C.textSecondary, fontSize: 18, fontVariant: ['tabular-nums'] },
  statusEnded: { color: C.amber },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  linkDot: { width: 8, height: 8, borderRadius: 4 },
  linkTxt: { color: C.textMuted, fontSize: 14 },
  note: { color: C.textMuted, fontSize: 13, textAlign: 'center', maxWidth: 300 },
  controls: { flexDirection: 'row', justifyContent: 'center', gap: 40 },
  roundWrap: { alignItems: 'center', gap: 8, minWidth: 88 },
  round: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: C.surfaceElevated, borderWidth: PlatinumTheme.shape.cardBorder, borderColor: C.border },
  roundOn: { backgroundColor: C.gold, borderColor: C.gold },
  roundLbl: { color: C.textSecondary, fontSize: 13 },
  bottom: { flexDirection: 'row', justifyContent: 'space-evenly', paddingHorizontal: 24, minHeight: 110 },
  big: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center' },
});
