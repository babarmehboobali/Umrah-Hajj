import React, { useContext } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { hexA } from '@/theme/themes';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { t, isRtlLanguage } from '@/i18n/translations';
import { router } from 'expo-router';
import { useHasRadioLink, useLivePhoneCount } from '@/hooks/useLivePhones';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { userStartRadio } from '@/engines/MeshSession';
import { nearbyChatState } from '@/features/status/nearbyChatStatus';
import { withBridgeState } from '@/features/status/bridgeChipStatus';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { readableInk } from '@/theme/contrast';
import { FloatingBackContext, statusBannerSidePadding } from '@/components/statusBannerLayout';

const C = PlatinumTheme.colors;
// QA 2026-12-01: palette slots instead of fixed hex, so the chip text and the amber "Turn on" button stay readable on
// Daylight (the old fixed light green / white-on-light-amber failed contrast there).
const AMBER = C.amber;
const EMERALD = C.emerald;
const TURN_ON_INK = readableInk(AMBER, [C.inkOnGold, C.bg, C.surface, C.textStrong]);

/**
 * v11.4.2 look pass: three honest states for the connection chip, 48 dp / 16 sp,
 * plus a 48 dp large-text toggle. Tapping "Turn on" starts the radio; the rest of
 * the chip still opens the connection-status screen.
 */
export const StatusBanner: React.FC = () => {
  const { dutyCycleMode, quietMode, language, toggleElderlyMode, elderlyMode } = useAppStore();
  const { meshActive, peers } = useMeshStore();
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const reserveBack = useContext(FloatingBackContext);

  const peerCount = useLivePhoneCount();
  const hasRadioLink = useHasRadioLink();
  const bridgeStatus = useMeshLinkStore((s) => s.bridgeStats?.status ?? null);
  const radioOn = meshActive || p2pMeshController.isRunning();
  const state = nearbyChatState(radioOn, peerCount);
  const hasAlert = Object.values(peers).some(
    (p) => p.alarmState === 'separated' || p.alarmState === 'floor_mismatch' || p.alarmState === 'signal_lost' || p.isSos || p.isStillnessAlert,
  );

  let label: string;
  if (state === 'off') label = strings.nearbyChatOff;
  else if (state === 'on_none') label = hasRadioLink ? strings.connBadgeConnected : strings.nearbyChatOnNone;
  else label = strings.nearbyChatOnCount.replace('{count}', String(peerCount));
  // Stage 1: say what the internet bridge is doing (it may carry the messages while no phone is in range).
  if (state !== 'off') label = withBridgeState(label, bridgeStatus, language);
  if (dutyCycleMode === 'eco_4s') label = `${label} · ${strings.statusBannerBatterySaver}`;
  if (quietMode) label = `${label} · ${strings.quietModeBadge}`;

  const dotColor = hasAlert ? C.danger : state === 'off' ? AMBER : EMERALD;
  const labelColor = state === 'off' ? AMBER : EMERALD;

  return (
    <View style={[styles.bar, statusBannerSidePadding(reserveBack, rtl), rtl && styles.rowReverse]}>
      <TouchableOpacity
        style={[styles.chip, rtl && styles.rowReverse, hasAlert && styles.chipAlert]}
        onPress={() => router.push('/(modals)/connection-status')}
        accessibilityRole="button"
        accessibilityLabel={`${strings.statusBannerConnA11y}. ${label}`}
      >
        <View style={[styles.dot, { backgroundColor: dotColor }]} />
        <Text
          style={[styles.chipTxt, { color: labelColor, textAlign: rtl ? 'right' : 'left' }]}
          numberOfLines={2}
          allowFontScaling
        >
          {label}
        </Text>
        <Ionicons name={rtl ? 'chevron-back' : 'chevron-forward'} size={16} color={C.textMuted} />
      </TouchableOpacity>

      {state === 'off' ? (
        <TouchableOpacity
          style={styles.turnOn}
          onPress={() => void userStartRadio()}
          accessibilityRole="button"
          accessibilityLabel={strings.nearbyChatTurnOn}
        >
          <Text style={styles.turnOnTxt} allowFontScaling>{strings.nearbyChatTurnOn}</Text>
        </TouchableOpacity>
      ) : null}

      <TouchableOpacity
        style={[styles.textToggle, elderlyMode && styles.textToggleOn]}
        onPress={toggleElderlyMode}
        accessibilityRole="switch"
        accessibilityState={{ checked: !!elderlyMode }}
        accessibilityLabel={strings.statusBannerLargeTextA11y}
        hitSlop={6}
      >
        <Text style={[styles.textToggleTxt, elderlyMode && styles.textToggleTxtOn]} allowFontScaling maxFontSizeMultiplier={1.3}>Aa</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 4,
    paddingBottom: 2,
  },
  rowReverse: { flexDirection: 'row-reverse' },
  chip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: C.surface,
  },
  chipAlert: { backgroundColor: hexA(C.danger, 0.16) },
  dot: { width: 8, height: 8, borderRadius: 4 },
  chipTxt: { flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '500' },
  turnOn: {
    minHeight: 48,
    minWidth: 48,
    paddingHorizontal: 12,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AMBER,
  },
  turnOnTxt: { color: TURN_ON_INK, fontSize: 16, fontWeight: '700' },
  textToggle: {
    width: 48,
    height: 48,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.surface,
  },
  textToggleOn: { backgroundColor: C.gold },
  textToggleTxt: { color: C.textSecondary, fontSize: 15, fontWeight: '700' },
  textToggleTxtOn: { color: C.inkOnGold },
});
