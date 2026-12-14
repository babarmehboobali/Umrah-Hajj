import { NetworkCenterCard } from '@/components/mesh/NetworkCenterCard';
import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Alert, Switch, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { UmrahP2PBridge, type MeshLinks, type PocketGuardHealth, type RadioCapabilities } from '@modules/umrah-p2p-bridge';
import { t, isRtlLanguage } from '@/i18n/translations';
import { formatNearbyDiagnosticDetail } from '@/mesh/nearbyRadioRetry';
import { closeUtilityFlow } from '@/ads';
import { bridgeStatusLabel } from '@/features/connectivity/bridgeStatusLabel';
import { radioCapState, radioCapText } from '@/features/connectivity/radioCapability';
import { meshInternetBridgePermitted } from '@/config/bridge';

export default function RadioDiagnosticsModal() {
  const { dutyCycleMode, setDutyCycleMode, language, maxRangeEnabled, setMaxRangeEnabled } = useAppStore();
  const [caps, setCaps] = useState<RadioCapabilities | null>(null);
  const [links, setLinks] = useState<MeshLinks | null>(null);
  const { peers } = useMeshStore();
  const foreignRelayedCount = useMeshLinkStore((s) => s.foreignRelayedCount);
  const bridgeStats = useMeshLinkStore((s) => s.bridgeStats);
  const [health, setHealth] = useState<PocketGuardHealth | null>(null);
  const [lastPingStatus, setLastPingStatus] = useState<string | null>(null);
  const peerList = Object.values(peers);
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  // B3.4 UI3: under the release security hold the line says why the bridge is off, in plain words.
  const bridgeStatusText = bridgeStatusLabel(bridgeStats?.status ?? null, meshInternetBridgePermitted(), strings);

  useEffect(() => {
    void UmrahP2PBridge.getPocketGuardHealth().then(setHealth);
    // v11.2 range: capabilities once, live link state every 3 s.
    void UmrahP2PBridge.getRadioCapabilities().then(setCaps);
    const refresh = () => void UmrahP2PBridge.getLinks().then(setLinks);
    refresh();
    const timer = setInterval(refresh, 3000);
    return () => clearInterval(timer);
  }, []);

  const toggleMaxRange = (enabled: boolean) => {
    setMaxRangeEnabled(enabled);
    p2pMeshController.setMaxRange(enabled);
  };

  // B3.4 UI4: supported or switched on is not 'working'; only phones heard over the radio are verified communication.
  // Long-range Bluetooth (Coded PHY) has no per-radio receive signal in this build, so it never claims phones heard.
  const capText = (supported: boolean | undefined, switchedOn: boolean | undefined, heardPhones?: number) =>
    radioCapText(radioCapState({ supported, switchedOn, heardPhones }), heardPhones ?? 0, strings);

  const handleTestChime = async () => {
    const sent = await p2pMeshController.broadcastTestGroupChime();
    setLastPingStatus(
      sent > 0
        ? strings.radioDiagChimeSentLinks.replace('{count}', String(sent))
        : strings.radioDiagChimeNoLinks,
    );
  };

  const toggleDutyCycle = async () => {
    const next = dutyCycleMode === 'eco_4s' ? 'high_alert_1s' : 'eco_4s';
    setDutyCycleMode(next);
    await UmrahP2PBridge.setDutyCycleMode(next);
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={[styles.row, rtl && styles.rowReverse]}>
          <Text style={[styles.title, rtl && styles.textRight]} allowFontScaling>{strings.radioDiagTitle}</Text>
          <TouchableOpacity
            onPress={() => { router.back(); closeUtilityFlow(); }}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={strings.radioDiagDone}
            style={styles.closeBtn}
          >
            <Text style={styles.close} allowFontScaling>{strings.radioDiagDone}</Text>
          </TouchableOpacity>
        </View>
        <Text style={[styles.sub, rtl && styles.textRight]} allowFontScaling>{strings.radioDiagSubtitle}</Text>
        <NetworkCenterCard links={links} />
        <TouchableOpacity
          style={[styles.chimeBtn, rtl && styles.rowReverse]}
          onPress={() => router.push('/(modals)/connection-status')}
          accessibilityRole="button"
          accessibilityLabel={strings.radioDiagConnStatusTitle}
        >
          <Ionicons name="git-network" size={26} color={PlatinumTheme.colors.inkOnGold} />
          <View style={styles.btnTextWrap}>
            <Text style={[styles.chimeTitle, rtl && styles.textRight]} allowFontScaling>{strings.radioDiagConnStatusTitle}</Text>
            <Text style={[styles.chimeSub, rtl && styles.textRight]} allowFontScaling>{strings.radioDiagConnStatusSub}</Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.chimeBtn, rtl && styles.rowReverse]}
          onPress={() => router.push('/(modals)/linked-networks')}
          accessibilityRole="button"
          accessibilityLabel={strings.linkedNetTitle}
        >
          <Ionicons name="link" size={26} color={PlatinumTheme.colors.inkOnGold} />
          <View style={styles.btnTextWrap}>
            <Text style={[styles.chimeTitle, rtl && styles.textRight]} allowFontScaling>{strings.linkedNetTitle}</Text>
            <Text style={[styles.chimeSub, rtl && styles.textRight]} allowFontScaling>{strings.linkedNetMasterSub}</Text>
          </View>
        </TouchableOpacity>

        {/* 1-Tap Pre-Crowd Test Group Chime */}
        <TouchableOpacity
          style={[styles.chimeBtn, rtl && styles.rowReverse]}
          onPress={() => void handleTestChime()}
          accessibilityRole="button"
          accessibilityLabel={strings.testGroupChime}
        >
          <Ionicons name="notifications-circle" size={26} color={PlatinumTheme.colors.inkOnGold} />
          <View style={styles.btnTextWrap}>
            <Text style={[styles.chimeTitle, rtl && styles.textRight]} allowFontScaling>{strings.testGroupChime}</Text>
            <Text style={[styles.chimeSub, rtl && styles.textRight]} allowFontScaling>{strings.radioDiagTestChimeSub}</Text>
          </View>
        </TouchableOpacity>
        {lastPingStatus && <Text style={[styles.pingLog, rtl && styles.textRight]} allowFontScaling>{lastPingStatus}</Text>}

        {/* Live Telemetry Cards */}
        <View style={styles.card}>
          <Text style={[styles.cardLabel, rtl && styles.textRight]} allowFontScaling>{strings.radioDiagBatteryUseLabel}</Text>
          <View style={[styles.row, rtl && styles.rowReverse]}>
            <Text style={[styles.cardVal, rtl && styles.textRight]} allowFontScaling>
              {dutyCycleMode === 'eco_4s' ? strings.radioDiagDutyEco : dutyCycleMode === 'max_range' ? strings.rangeMaxTitle : strings.radioDiagDutyCrowd}
            </Text>
            <TouchableOpacity
              style={styles.smallBtn}
              onPress={() => void toggleDutyCycle()}
              accessibilityRole="button"
              accessibilityLabel={strings.radioDiagSwitchBtn}
            >
              <Text style={styles.smallTxt} allowFontScaling>{strings.radioDiagSwitchBtn}</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* v11.2 range */}
        <View style={styles.card}>
          <Text style={[styles.cardLabel, rtl && styles.textRight]} allowFontScaling>{strings.rangeCardTitle}</Text>
          <View style={[styles.row, rtl && styles.rowReverse]}>
            <Text style={[styles.cardVal, rtl && styles.textRight]} allowFontScaling>{strings.rangeMaxTitle}</Text>
            <Switch
              value={maxRangeEnabled}
              onValueChange={toggleMaxRange}
              accessibilityLabel={strings.rangeMaxTitle}
              trackColor={{ true: PlatinumTheme.colors.emerald, false: PlatinumTheme.colors.surfaceElevated }}
            />
          </View>
          <Text style={[styles.peerMeta, rtl && styles.textRight]} allowFontScaling>{strings.rangeMaxDesc}</Text>
          {maxRangeEnabled && dutyCycleMode !== 'max_range' && (
            <Text style={[styles.pingLog, rtl && styles.textRight]} allowFontScaling>{strings.rangeMaxSteppedDown}</Text>
          )}
          <Text style={[styles.cardLabel, rtl && styles.textRight]} allowFontScaling>{strings.rangeCapsTitle}</Text>
          <Text style={[styles.peerMeta, rtl && styles.textRight]} allowFontScaling>
            {`${strings.rangeCapCoded}: ${capText(caps?.bleCodedPhy, links?.bleCodedActive)}`}
          </Text>
          <Text style={[styles.peerMeta, rtl && styles.textRight]} allowFontScaling>
            {`${strings.rangeCapAware}: ${capText(caps?.wifiAware, links?.wifiAwareActive, p2pMeshController.phonesHeardOverWifiAware())}`}
          </Text>
          <Text style={[styles.peerMeta, rtl && styles.textRight]} allowFontScaling>
            {`${strings.rangeCapHotspot}: ${capText(caps?.localOnlyHotspot, links?.hotspotActive)}`}
          </Text>
          <Text style={[styles.peerMeta, rtl && styles.textRight]} allowFontScaling>
            {strings.radioDiagCommunityRelayed.replace('{count}', String(foreignRelayedCount))}
          </Text>
          {typeof links?.foreignGattLinks === 'number' && (
            <Text style={[styles.peerMeta, rtl && styles.textRight]} allowFontScaling>
              {strings.radioDiagForeignGattLinks.replace('{count}', String(links.foreignGattLinks))}
            </Text>
          )}
          <Text style={[styles.peerMeta, rtl && styles.textRight]} allowFontScaling>
            {strings.radioDiagBridgeStatus.replace('{status}', bridgeStatusText)}
          </Text>
          <Text style={[styles.peerMeta, rtl && styles.textRight]} allowFontScaling>
            {strings.radioDiagBridgeCounts
              .replace('{up}', String(bridgeStats?.uploaded ?? 0))
              .replace('{down}', String(bridgeStats?.downloaded ?? 0))
              .replace('{inj}', String(bridgeStats?.injected ?? 0))}
          </Text>
          <Text style={[styles.peerMeta, rtl && styles.textRight]} allowFontScaling>
            {`WebSocket: ${bridgeStats?.wsConnected ? 'ON' : 'OFF'}`}
          </Text>
          {Platform.OS === 'ios' && <Text style={[styles.peerMeta, rtl && styles.textRight]} allowFontScaling>{strings.rangeIosNote}</Text>}
        </View>

        <TouchableOpacity
          style={[styles.chimeBtn, rtl && styles.rowReverse]}
          onPress={() => router.push('/(modals)/group-wifi')}
          accessibilityRole="button"
          accessibilityLabel={strings.groupWifiBtn}
        >
          <Ionicons name="wifi" size={26} color={PlatinumTheme.colors.inkOnGold} />
          <View style={styles.btnTextWrap}>
            <Text style={[styles.chimeTitle, rtl && styles.textRight]} allowFontScaling>{strings.groupWifiBtn}</Text>
            <Text style={[styles.chimeSub, rtl && styles.textRight]} allowFontScaling>{strings.groupWifiBtnSub}</Text>
          </View>
        </TouchableOpacity>

        <View style={styles.card}>
          <Text style={[styles.cardLabel, rtl && styles.textRight]} allowFontScaling>
            {strings.radioDiagBgRunningLabel.replace('{device}', health?.manufacturer ?? strings.radioDiagThisPhone)}
          </Text>
          <Text style={[styles.cardVal, rtl && styles.textRight]} allowFontScaling>
            {strings.radioDiagBgStatusSummary
              .replace('{batteryState}', health?.batteryOptimizationIgnored ? strings.radioDiagBatteryLimitsOff : strings.radioDiagBatteryLimitsOn)
              .replace('{radarState}', health?.foregroundServiceActive ? strings.radioDiagRadarRunning : strings.radioDiagRadarNotRunning)}
          </Text>
          <View style={[styles.fixBtnRow, rtl && styles.rowReverse]}>
            <TouchableOpacity
              style={styles.fixBtn}
              onPress={() => void UmrahP2PBridge.openBatteryOptimizationSettings()}
              accessibilityRole="button"
              accessibilityLabel={strings.radioDiagAllowInBgBtn}
            >
              <Text style={styles.fixTxt} allowFontScaling>{strings.radioDiagAllowInBgBtn}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.fixBtn}
              accessibilityRole="button"
              accessibilityLabel={strings.radioDiagOemAutoStartBtn}
              onPress={async () => {
                const ok = await UmrahP2PBridge.openOemAutoStartSettings();
                if (!ok) {
                  Alert.alert(
                    strings.radioDiagAutoStartAlertTitle,
                    strings.radioDiagAutoStartAlertBody,
                    [{ text: strings.radioDiagAlertOk }],
                  );
                }
              }}
            >
              <Text style={styles.fixTxt} allowFontScaling>{strings.radioDiagOemAutoStartBtn}</Text>
            </TouchableOpacity>
          </View>
        </View>

        <Text style={[styles.section, rtl && styles.textRight]} allowFontScaling>
          {strings.radioDiagConnectedPhonesHeader.replace('{count}', String(peerList.length))}
        </Text>
        {peerList.map((p) => {
          const transportText = (p.transport ?? 'ble') === 'ble' ? strings.radioDiagTransportBle : strings.radioDiagTransportWifi;
          const hopText = p.hopCount === 0
            ? strings.radioDiagHopDirect
            : strings.radioDiagHopRelay.replace('{hops}', String(p.hopCount));
          const signalStrengthText = p.filteredRssi > -65
            ? strings.radioDiagSignalStrong
            : p.filteredRssi > -80
              ? strings.radioDiagSignalOk
              : strings.radioDiagSignalWeak;
          const zoneText = p.proximityZone === 'with_you'
            ? strings.radioDiagZoneWithYou
            : p.proximityZone === 'nearby'
              ? strings.radioDiagZoneNearby
              : p.proximityZone === 'drifting'
                ? strings.radioDiagZoneDrifting
                : strings.radioDiagZoneLost;
          return (
            <View key={p.memberId} style={[styles.peerRow, rtl && styles.rowReverse]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.peerName, rtl && styles.textRight]} allowFontScaling>{p.displayName}</Text>
                <Text style={[styles.peerMeta, rtl && styles.textRight]} allowFontScaling>
                  {strings.radioDiagPeerMeta
                    .replace('{transport}', transportText)
                    .replace('{hop}', hopText)}
                </Text>
              </View>
              <View style={{ alignItems: rtl ? 'flex-start' : 'flex-end' }}>
                <Text style={[styles.rssi, rtl && styles.textRight]} allowFontScaling>
                  {strings.radioDiagSignalLabel.replace('{strength}', signalStrengthText)}
                </Text>
                <Text style={[styles.peerMeta, rtl && styles.textRight]} allowFontScaling>{zoneText}</Text>
              </View>
            </View>
          );
        })}
        {links?.errors && Object.keys(links.errors).length > 0 ? (
          <>
            <Text style={[styles.section, rtl && styles.textRight]} allowFontScaling>
              {strings.connStatusProblemsHeader}
            </Text>
            {Object.entries(links.errors).map(([k, v]) => (
              <Text key={k} style={[styles.diagErr, rtl && styles.textRight]} allowFontScaling>
                {k}: {k === 'nearby' ? formatNearbyDiagnosticDetail(String(v)) : String(v)}
              </Text>
            ))}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 16, gap: 16, paddingBottom: 32 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  rowReverse: { flexDirection: 'row-reverse' },
  textRight: { textAlign: 'right' },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 18, fontWeight: '700', lineHeight: 26 },
  closeBtn: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'center' },
  close: { color: PlatinumTheme.colors.gold, fontSize: 15, fontWeight: '700', lineHeight: 22 },
  sub: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 18 },
  chimeBtn: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: PlatinumTheme.colors.emerald, borderRadius: 20, padding: 15, minHeight: 56 },
  btnTextWrap: { flex: 1 },
  chimeTitle: { color: PlatinumTheme.colors.inkOnGold, fontSize: 16, fontWeight: '700', lineHeight: 22 },
  chimeSub: { color: PlatinumTheme.colors.inkOnGold, fontSize: 11, fontWeight: '700', lineHeight: 16 },
  pingLog: { color: PlatinumTheme.colors.cyan, fontSize: 12, fontWeight: '700', lineHeight: 18 },
  card: { backgroundColor: PlatinumTheme.colors.surface, borderRadius: 20, padding: 14, borderWidth: PlatinumTheme.shape.cardBorder, borderColor: PlatinumTheme.colors.border, gap: 6 },
  cardLabel: { color: PlatinumTheme.colors.gold, fontSize: 11, fontWeight: '700', lineHeight: 15 },
  cardVal: { color: PlatinumTheme.colors.textStrong, fontSize: 13, fontWeight: '700', flex: 1, lineHeight: 19 },
  smallBtn: { backgroundColor: PlatinumTheme.colors.surfaceElevated, paddingHorizontal: 12, minHeight: 48, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  smallTxt: { color: PlatinumTheme.colors.cyan, fontSize: 11, fontWeight: '700', lineHeight: 16 },
  fixBtnRow: { flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap' },
  fixBtn: { flex: 1, backgroundColor: PlatinumTheme.colors.gold, borderRadius: 8, minHeight: 48, paddingHorizontal: 10, paddingVertical: 9, alignItems: 'center', justifyContent: 'center' },
  fixTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 12, fontWeight: '700', lineHeight: 18, textAlign: 'center' },
  section: { color: PlatinumTheme.colors.gold, fontSize: 13, fontWeight: '700', marginTop: 4, lineHeight: 20 },
  peerRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: PlatinumTheme.colors.surface, borderRadius: 20, padding: 12, borderWidth: PlatinumTheme.shape.cardBorder, borderColor: PlatinumTheme.colors.border, gap: 8 },
  peerName: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700', lineHeight: 20 },
  peerMeta: { color: PlatinumTheme.colors.textSecondary, fontSize: 11, lineHeight: 17 },
  rssi: { color: PlatinumTheme.colors.emerald, fontSize: 15, fontWeight: '700', lineHeight: 21 },
  diagErr: { color: PlatinumTheme.colors.danger, fontSize: 12, lineHeight: 18 },
});
