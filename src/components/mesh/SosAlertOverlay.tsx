import { ld } from '@/theme/lightAware';
import React, { useEffect, useMemo, useRef } from 'react';
import { Linking, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Vibration } from '@/utils/haptics';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { useAppStore } from '@/store/useAppStore';
import { useMeshLinkStore, type IncomingSos } from '@/store/useMeshLinkStore';
import { useMeshStore } from '@/store/useMeshStore';
import { audioVoiceEngine } from '@/engines/AudioVoiceEngine';
import { setEmergencyActive } from '@/ads/adsGate';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { accessibleLineHeight, minTap } from '@/theme/scale';
import { isRtlLanguage, t } from '@/i18n/translations';
import { Avatar } from '@/components/chat/Avatar';

const VIBRATE_PATTERN = [0, 700, 300, 700, 300, 1200];

function formatTemplate(template: string, params: Record<string, string | number>): string {
  return Object.entries(params).reduce(
    (acc, [key, value]) => acc.replace(new RegExp(`\\{${key}\\}`, 'g'), String(value)),
    template
  );
}

function formatAgo(
  ms: number,
  strings: {
    sosOverlaySecondsAgo: string;
    sosOverlayMinutesAgo: string;
    sosOverlayHoursAgo: string;
  }
): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return formatTemplate(strings.sosOverlaySecondsAgo, { count: s });
  const m = Math.round(s / 60);
  return m < 60
    ? formatTemplate(strings.sosOverlayMinutesAgo, { count: m })
    : formatTemplate(strings.sosOverlayHoursAgo, { count: Math.round(m / 60) });
}

/**
 * v10.1: urgent full-screen alert on every receiving phone. Sound + vibration even in quiet mode (an SOS is
 * the one thing that must never be silent). Stays until the user taps "I'm going to help" / "Close".
 */
export function SosAlertOverlay() {
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);

  const incoming = useMeshLinkStore((s) => s.incomingSos);
  const dismiss = useMeshLinkStore((s) => s.dismissIncomingSos);
  const active: IncomingSos | undefined = useMemo(
    // B3.4 task D: newest by the sender's time (a replayed old alert does not jump ahead of a live one).
    () => Object.values(incoming).filter((a) => !a.dismissed).sort((a, b) => (b.updatedMs ?? b.receivedMs) - (a.updatedMs ?? a.receivedMs))[0],
    [incoming]
  );
  const sirenTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const activeId = active?.id;

  useEffect(() => {
    const anyLive = Object.keys(incoming).length > 0;
    const mesh = useMeshStore.getState();
    setEmergencyActive(anyLive || mesh.isSosActive || Object.values(mesh.peers).some((p) => p.isSos));
  }, [incoming]);

  useEffect(() => {
    if (!activeId) return;
    Vibration.vibrateSos(VIBRATE_PATTERN, true); // own SOS switch; stops by itself after 60 s
    void audioVoiceEngine.playSosSiren();
    let plays = 1;
    sirenTimer.current = setInterval(() => {
      if (plays++ >= 12) {
        if (sirenTimer.current) clearInterval(sirenTimer.current);
        return;
      }
      void audioVoiceEngine.playSosSiren();
    }, 4000);
    return () => {
      Vibration.cancel();
      if (sirenTimer.current) clearInterval(sirenTimer.current);
      sirenTimer.current = null;
    };
  }, [activeId]);

  if (!active) return null;
  const hasCoord = typeof active.lat === 'number' && typeof active.lng === 'number';
  const openMap = () => {
    if (!hasCoord) return;
    void Linking.openURL(
      `geo:${active.lat},${active.lng}?q=${active.lat},${active.lng}(${encodeURIComponent(active.name)})`
    ).catch(() => Linking.openURL(`https://maps.google.com/?q=${active.lat},${active.lng}`));
  };
  const close = () => {
    Vibration.cancel();
    audioVoiceEngine.stopPlayback();
    dismiss(active.id);
  };

  const startedAgo = formatAgo(Date.now() - active.startedMs, strings);
  // B3.4 task D: the sender's time of the newest repeat, never the receive time ('last update 0s ago' on a replay).
  const updatedAgo = formatAgo(Date.now() - (active.updatedMs ?? active.receivedMs), strings);
  const coordText = hasCoord
    ? active.accuracyM
      ? formatTemplate(strings.sosOverlayCoordWithAccuracy, {
          lat: active.lat!.toFixed(5),
          lng: active.lng!.toFixed(5),
          accuracy: active.accuracyM,
        })
      : formatTemplate(strings.sosOverlayCoordOnly, {
          lat: active.lat!.toFixed(5),
          lng: active.lng!.toFixed(5),
        })
    : strings.sosOverlayNoGpsFix;

  return (
    <Modal visible animationType="fade" presentationStyle="fullScreen" onRequestClose={close} statusBarTranslucent>
      <View style={styles.root}>
        <ScrollView contentContainerStyle={styles.body}>
          <Avatar memberId={active.memberId} name={active.name} size={96} />
          <Text allowFontScaling style={styles.big}>
            {strings.sosOverlayBadge}
          </Text>
          <Text allowFontScaling style={styles.name}>
            {formatTemplate(strings.sosOverlayPersonLost, { name: active.name })}
          </Text>
          <Text allowFontScaling style={styles.sub}>
            {formatTemplate(strings.sosOverlayTimingSummary, {
              started: startedAgo,
              updated: updatedAgo,
            })}
          </Text>
          <View style={styles.card}>
            {active.landmark ? (
              <Row
                icon="location"
                text={formatTemplate(strings.sosOverlayNearLandmark, { landmark: active.landmark })}
                rtl={rtl}
              />
            ) : null}
            {active.gateId ? (
              <Row
                icon="enter"
                text={formatTemplate(strings.sosOverlayGateLabel, { gate: active.gateId })}
                rtl={rtl}
              />
            ) : null}
            {active.floor ? <Row icon="layers" text={active.floor} rtl={rtl} /> : null}
            <Row icon="navigate" text={coordText} rtl={rtl} />
            <Row
              icon="battery-half"
              text={formatTemplate(strings.sosOverlayBatteryStatus, { battery: active.battery })}
              rtl={rtl}
            />
            {active.note ? <Row icon="medkit" text={active.note} rtl={rtl} /> : null}
            <Row
              icon="git-network"
              text={
                active.hops <= 1
                  ? strings.sosOverlayDirectHop
                  : formatTemplate(strings.sosOverlayRelayedHops, { hops: active.hops - 1 })
              }
              rtl={rtl}
            />
          </View>
          {hasCoord ? (
            <TouchableOpacity
              style={styles.mapBtn}
              onPress={openMap}
              accessibilityRole="button"
              accessibilityLabel={strings.sosOverlayOpenMapsButton}
            >
              <Text allowFontScaling style={styles.mapTxt}>
                {strings.sosOverlayOpenMapsButton}
              </Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={styles.helpBtn}
            onPress={() => {
              close();
              router.push('/(tabs)/radar');
            }}
            accessibilityRole="button"
            accessibilityLabel={strings.sosOverlayHelpRadarButton}
          >
            <Text allowFontScaling style={styles.helpTxt}>
              {strings.sosOverlayHelpRadarButton}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.closeBtn}
            onPress={close}
            accessibilityRole="button"
            accessibilityLabel={strings.sosOverlayCloseButton}
          >
            <Text allowFontScaling style={styles.closeTxt}>
              {strings.sosOverlayCloseButton}
            </Text>
          </TouchableOpacity>
          <Text allowFontScaling style={styles.note}>
            {formatTemplate(strings.sosOverlayPersistentNote, { name: active.name })}
          </Text>
        </ScrollView>
      </View>
    </Modal>
  );
}

function Row({ icon, text, rtl }: { icon: string; text: string; rtl: boolean }) {
  return (
    <View style={[styles.row, rtl && styles.rtlRow]}>
      <Ionicons name={icon as never} size={18} color="#7F1D1D" />
      <Text allowFontScaling style={[styles.rowTxt, rtl ? styles.rtlText : styles.ltrText]}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#B91C1C' },
  body: { padding: 24, paddingTop: 56, alignItems: 'center', gap: 12 },
  big: {
    color: '#FFF',
    fontSize: 56,
    lineHeight: accessibleLineHeight(56, 1.15),
    fontWeight: '700',
    letterSpacing: 4,
    textAlign: 'center',
  },
  name: {
    color: '#FFF',
    fontSize: 26,
    lineHeight: accessibleLineHeight(26),
    fontWeight: '700',
    textAlign: 'center',
    flexWrap: 'wrap',
  },
  sub: {
    color: '#FECACA',
    fontSize: 13,
    lineHeight: accessibleLineHeight(13),
    textAlign: 'center',
    flexWrap: 'wrap',
  },
  card: {
    alignSelf: 'stretch',
    backgroundColor: '#FFF',
    borderRadius: 16,
    padding: 16,
    gap: 10,
    marginTop: 6,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: minTap(48) },
  rtlRow: { flexDirection: 'row-reverse' },
  rtlText: { textAlign: 'right' },
  ltrText: { textAlign: 'left' },
  rowTxt: {
    color: ld(PlatinumTheme.colors.surface, '#0B1920'),
    fontSize: 16,
    lineHeight: accessibleLineHeight(16),
    fontWeight: '700',
    flex: 1,
    flexWrap: 'wrap',
  },
  mapBtn: {
    alignSelf: 'stretch',
    backgroundColor: '#FFF',
    borderRadius: 14,
    minHeight: minTap(52, true),
    paddingHorizontal: 16,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapTxt: {
    color: '#B91C1C',
    fontWeight: '700',
    fontSize: 16,
    lineHeight: accessibleLineHeight(16),
    textAlign: 'center',
    flexWrap: 'wrap',
  },
  helpBtn: {
    alignSelf: 'stretch',
    backgroundColor: PlatinumTheme.colors.elderlyYellow,
    borderRadius: 14,
    minHeight: minTap(56, true),
    paddingHorizontal: 16,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  helpTxt: {
    color: '#000',
    fontWeight: '700',
    fontSize: 17,
    lineHeight: accessibleLineHeight(17),
    textAlign: 'center',
    flexWrap: 'wrap',
  },
  closeBtn: {
    alignSelf: 'stretch',
    borderRadius: 14,
    minHeight: minTap(48, true),
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFF',
  },
  closeTxt: {
    color: '#FFF',
    fontWeight: '700',
    fontSize: 15,
    lineHeight: accessibleLineHeight(15),
    textAlign: 'center',
    flexWrap: 'wrap',
  },
  note: {
    color: '#FECACA',
    fontSize: 12,
    lineHeight: accessibleLineHeight(12),
    textAlign: 'center',
    marginTop: 4,
    flexWrap: 'wrap',
  },
});
