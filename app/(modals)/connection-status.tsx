import { bluetoothPeerCount } from '@/mesh/radioPeerCount';
import { ld } from '@/theme/lightAware';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { openThread } from '@/navigation/openThread';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { UmrahP2PBridge, type MeshLinks, type RadioState } from '@modules/umrah-p2p-bridge';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { startMeshSession } from '@/engines/MeshSession';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useMeshStore } from '@/store/useMeshStore';
import { useAppStore } from '@/store/useAppStore';
import { pendingRecipients } from '@/mesh/MeshProtocol';
import { heardByRadio } from '@/mesh/livePresence';
import { step3Strings } from '@/i18n/step3Strings';
import { closeUtilityFlow } from '@/ads';
import { Avatar } from '@/components/chat/Avatar';
import { dmThread } from '@/mesh/ChatModel';
import { t, isRtlLanguage, type TranslationStrings } from '@/i18n/translations';
import { formatNearbyProblemDetail } from '@/mesh/nearbyRadioRetry';
import * as Battery from 'expo-battery';
import { useLiveSignals } from '@/hooks/useLivePhones';
import { useFriendsStore } from '@/store/useFriendsStore';
import { useFriendChatStore } from '@/features/nearby/useFriendChatStore';
import { buildNetwork, type LinkKind } from '@/mesh/networkModel';
import { pickHint, hintText } from '@/mesh/smartHints';
import { agoText } from '@/mesh/friendPresenceText';
import { ui140 } from '@/i18n/ui140';
import { AdvisorCard } from '@/components/mesh/AdvisorCard';
import { LowBatteryPersonalCard } from '@/components/mesh/LowBatteryPersonalCard';
import { useCommAdvice } from '@/features/comms/useCommAdvice';
import { SMARTPATH_ENGINE_ENABLED } from '@/config/featureFlags';
import { engineMemoryStatusLine, engineReceiveStatusLine, type EngineMemoryTotals } from '@/features/smartpath/engineStatus';
import { qaPolish } from '@/i18n/qaPolish1201';
import { friendlyPermissionList, friendlyProblemDetail } from '@/features/status/permissionCopy';
import { readableInk } from '@/theme/contrast';
import { PlatinumExtras as X } from '@/theme/platinumTokens';

function linkLabel(kind: LinkKind | null, strings: TranslationStrings): string {
  switch (kind) {
    case 'bluetooth':
      return strings.connStatusTransportBle;
    case 'nearby':
      return strings.connStatusTransportNearby;
    case 'wifi':
      return strings.connStatusTransportLanUdp;
    case 'relay':
      return strings.netViaRelay;
    default:
      return '';
  }
}

function formatTransportLabel(transport: string, strings: TranslationStrings): string {
  switch (transport) {
    case 'ble':
      return strings.connStatusTransportBle;
    case 'nearby':
      return strings.connStatusTransportNearby;
    case 'lan_udp':
      return strings.connStatusTransportLanUdp;
    case 'multipeer':
      return strings.connStatusTransportMultipeer;
    case 'internet':
      return strings.connStatusTransportInternet;
    default:
      return transport;
  }
}

function formatErrorLabel(key: string, strings: TranslationStrings): string {
  switch (key) {
    case 'ble':
      return strings.connStatusErrBle;
    case 'ble_scan':
      return strings.connStatusErrBleScan;
    case 'ble_advertise':
      return strings.connStatusErrBleAdvertise;
    case 'ble_gatt':
      return strings.connStatusErrBleGatt;
    case 'nearby':
      return strings.connStatusErrNearby;
    case 'udp':
      return strings.connStatusErrUdp;
    case 'service':
      return strings.connStatusErrService;
    case 'app':
      return strings.connStatusErrApp;
    default:
      return key;
  }
}

function ago(ms: number, strings: TranslationStrings): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return strings.connStatusSecondsAgo.replace('{s}', String(s));
  const m = Math.round(s / 60);
  if (m < 60) return strings.connStatusMinutesAgo.replace('{m}', String(m));
  return strings.connStatusHoursAgo.replace('{h}', String(Math.round(m / 60)));
}

/** v10.1: honest live view of the mesh — members, who is in range, over which radio — plus "Test my group". */
export default function ConnectionStatusModal() {
  const members = useMeshLinkStore((s) => s.members);
  const outbox = useMeshLinkStore((s) => s.outbox);
  const radioErrors = useMeshLinkStore((s) => s.radioErrors);
  const lastPing = useMeshLinkStore((s) => s.lastPing);
  const group = useMeshStore((s) => s.group);
  const radarPeers = useMeshStore((s) => s.peers);
  const selfId = useAppStore((s) => s.profile.memberId);
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const [links, setLinks] = useState<MeshLinks | null>(null);
  const [radio, setRadio] = useState<RadioState | null>(null);
  const [now, setNow] = useState(Date.now());
  const [pinging, setPinging] = useState(false);
  const signals = useLiveSignals();
  const friends = useFriendsStore((s) => s.friends);
  const friendOutbox = useFriendChatStore((s) => s.outbox);
  const [batterySaver, setBatterySaver] = useState(false);
  const advice = useCommAdvice();
  useEffect(() => {
    let alive = true;
    const check = () => { void Battery.isLowPowerModeEnabledAsync().then((v) => { if (alive) setBatterySaver(Boolean(v)); }).catch(() => undefined); };
    check();
    const id = setInterval(check, 30_000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  const refresh = useCallback(async () => {
    setNow(Date.now());
    setLinks(await UmrahP2PBridge.getLinks());
    setRadio(await UmrahP2PBridge.getRadioState());
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 3000);
    return () => clearInterval(timer);
  }, [refresh]);

  const list = useMemo(
    () => Object.values(members).filter((m) => m.memberId !== selfId).sort((a, b) => b.lastHeardMs - a.lastHeardMs),
    [members, selfId],
  );
  // Step 3 (R5): "in range" means heard over a radio; a member the internet bridge reaches is not counted.
  const inRange = list.filter((m) => heardByRadio(m, now));
  // 1.4.0 / 11.9.0: "known" also counts group members seen on the radar (beacons) that sent no hello yet, so the number
  // reflects the phones that really are around instead of staying at 0.
  const knownTotal = list.length + Object.values(radarPeers).filter((p) => p.memberId !== selfId && !members[p.memberId]).length;
  const waiting = outbox.filter((i) => i.ch !== 'ping' && (i.ch === 'sos' || pendingRecipients(i).length > 0 || i.recipients.length === 0));
  const errors = { ...(links?.errors ?? {}), ...radioErrors };
  const denied = p2pMeshController.lastDeniedPermissions;
  const running = p2pMeshController.isRunning();
  const nearbyCount = links?.nearby.length ?? 0;
  const gattCount = bluetoothPeerCount(links);

  const network = useMemo(
    () => buildNetwork(signals, friends.map((f) => ({ userId: f.userId, memberId: f.memberId, lastSeenMs: f.lastSeenMs, name: f.displayName }))),
    [signals, friends],
  );
  const hint = pickHint({
    bluetoothOn: radio?.bluetoothOn,
    locationOn: radio?.locationOn,
    deniedPermissions: denied,
    batterySaver,
    waitingFriend: network.friends.find((f) => !f.live.online || f.live.reach === 'relay') && friends.find((f) => Object.values(friendOutbox).some((o) => o.userId === f.userId))?.displayName,
    silentFriend: network.friends.find((f) => !f.live.online && f.live.lastMs === 0)?.name,
  });

  const testGroup = async () => {
    setPinging(true);
    await p2pMeshController.pingGroup();
    setTimeout(() => setPinging(false), 20_000);
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={[styles.row, rtl && styles.rowReverse]}>
          <Text style={[styles.title, rtl && styles.textRight]} allowFontScaling>{strings.netTitle}</Text>
          <TouchableOpacity
            onPress={() => { router.back(); closeUtilityFlow(); }}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={strings.connStatusDone}
            style={styles.closeBtn}
          >
            <Text style={styles.close} allowFontScaling>{strings.connStatusDone}</Text>
          </TouchableOpacity>
        </View>
        <Text style={[styles.sub, rtl && styles.textRight]} allowFontScaling>
          {group ? strings.connStatusGroupSubtitle.replace('{groupName}', group.groupName) : strings.connStatusNoGroupSubtitle}
        </Text>

        <View style={styles.card} accessibilityRole="summary">
          <Text style={[styles.memberName, rtl && styles.textRight]} allowFontScaling>
            {network.total > 0 ? strings.netConnectedTo.replace('{n}', String(network.total)) : network.hasRadioLink ? strings.connBadgeConnected : strings.netConnectedNone}
          </Text>
          {hint ? <Text style={[styles.small, rtl && styles.textRight]} allowFontScaling>{hintText(hint, strings)}</Text> : null}
        </View>

        {/* B3.4 LB: own communication below 15 % battery (what still works, and the one-tap resume). */}
        <LowBatteryPersonalCard />

        {/* UI register item 5: Communication Advisor (why delivery is blocked or delayed, and the one fix). */}
        <AdvisorCard advice={advice} language={language} onDismiss={(id) => { if (id === 'relay_off') useAppStore.getState().setRelayAdviceDismissed(true); }} />

        <Text style={[styles.section, rtl && styles.textRight]} allowFontScaling>
          {strings.netFriendsHeader.replace('{inRange}', String(network.friendsInRange)).replace('{total}', String(network.friends.length))}
        </Text>
        {network.friends.length === 0 ? <Text style={[styles.small, rtl && styles.textRight]} allowFontScaling>{strings.netFriendsEmpty}</Text> : null}
        {network.friends.map((f) => (
          <View key={f.userId} style={[styles.member, rtl && styles.rowReverse]}>
            <Avatar memberId={0} name={f.name} size={40} online={f.live.online} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.memberName, rtl && styles.textRight]} allowFontScaling>{f.name}</Text>
              <Text style={[styles.memberSub, rtl && styles.textRight]} allowFontScaling>
                {f.live.online
                  ? `${f.live.reach === 'direct' ? strings.friendNearbyNow : strings.friendViaRelay}${linkLabel(f.kind, strings) ? ` · ${linkLabel(f.kind, strings)}` : ''}`
                  : f.live.lastMs > 0
                    ? ((f.live.radioLastMs ?? 0) >= f.live.lastMs - 30_000 ? strings.friendLastSeenNearby : step3Strings(language).friendLastSeen).replace('{ago}', agoText(now - f.live.lastMs, strings))
                    : ''}
              </Text>
            </View>
          </View>
        ))}

        <Text style={[styles.section, rtl && styles.textRight]} allowFontScaling>{strings.netGroupsHeader}</Text>
        {group ? null : <Text style={[styles.small, rtl && styles.textRight]} allowFontScaling>{strings.connStatusNoGroupSubtitle}</Text>}

        <Text style={[styles.section, rtl && styles.textRight]} allowFontScaling>{strings.netOthersHeader}</Text>
        {!network.hasRadioLink ? <Text style={[styles.small, rtl && styles.textRight]} allowFontScaling>{strings.netOthersEmpty}</Text> : null}
        {/* 1.4.0 / 11.9.0 (t601u): phones in range can be added as friends right here, no group needed. */}
        <TouchableOpacity
          testID="netAddFriends"
          style={[styles.primary, rtl && styles.rowReverse]}
          onPress={() => router.push('/(modals)/new-chat' as never)}
          accessibilityRole="button"
          accessibilityLabel={ui140(language).nearbyPeople}
        >
          <Ionicons name="person-add-outline" size={18} color={PlatinumTheme.colors.inkOnGold} />
          <Text style={styles.primaryTxt} allowFontScaling>{ui140(language).nearbyPeople}</Text>
        </TouchableOpacity>

        {!running && group ? (
          <TouchableOpacity
            style={[styles.primary, rtl && styles.rowReverse]}
            onPress={() => void startMeshSession(group).then(refresh)}
            accessibilityRole="button"
            accessibilityLabel={strings.connStatusStartRadio}
          >
            <Text style={styles.primaryTxt} allowFontScaling>{strings.connStatusStartRadio}</Text>
          </TouchableOpacity>
        ) : null}

        {/* Radios that must be ON */}
        {radio && !radio.bluetoothOn ? (
          <Warn
            icon="bluetooth"
            text={strings.connStatusWarnBluetooth}
            action={strings.connStatusTurnOn}
            onPress={() => void UmrahP2PBridge.openBluetoothSettings()}
            rtl={rtl}
          />
        ) : null}
        {radio && !radio.locationOn ? (
          <Warn
            icon="location"
            text={strings.connStatusWarnLocation}
            action={strings.connStatusTurnOn}
            onPress={() => void UmrahP2PBridge.openLocationSettings()}
            rtl={rtl}
          />
        ) : null}
        {radio && !radio.wifiOn ? (
          <Warn
            icon="wifi"
            text={strings.connStatusWarnWifi}
            action={strings.connStatusWifiAction}
            onPress={() => void UmrahP2PBridge.openWifiSettings()}
            rtl={rtl}
          />
        ) : null}
        {denied.length > 0 ? (
          <Warn
            testID="permissionSettings"
            icon="key"
            text={qaPolish(language).permissionsOff(friendlyPermissionList(denied, language))}
            action={strings.connStatusSettingsAction}
            onPress={() => void Linking.openSettings()}
            rtl={rtl}
          />
        ) : null}

        <TouchableOpacity
          style={[styles.primary, pinging && styles.primaryBusy, rtl && styles.rowReverse]}
          onPress={() => void testGroup()}
          disabled={pinging || !group}
          accessibilityRole="button"
          accessibilityLabel={strings.connStatusTestGroupA11y}
        >
          {pinging ? <ActivityIndicator color={PlatinumTheme.colors.inkOnGold} /> : <Ionicons name="pulse" size={20} color={PlatinumTheme.colors.inkOnGold} />}
          <Text style={styles.primaryTxt} allowFontScaling>
            {pinging ? strings.connStatusTestingWait : strings.connStatusTestMyGroup}
          </Text>
        </TouchableOpacity>
        {lastPing ? (
          <Text style={[styles.small, rtl && styles.textRight]} allowFontScaling>
            {strings.connStatusLastTestSummary
              .replace('{ago}', ago(now - lastPing.sentMs, strings))
              .replace('{count}', String(Object.keys(lastPing.acks).length))}
            {lastPing.links === 0 ? strings.connStatusLastTestNoLinks : ''}
          </Text>
        ) : null}

        <Text style={[styles.section, rtl && styles.textRight]} allowFontScaling>
          {strings.connStatusMembersHeader
            .replace('{inRange}', String(inRange.length))
            .replace('{total}', String(knownTotal))}
        </Text>
        {list.length === 0 ? (
          <Text style={[styles.small, rtl && styles.textRight]} allowFontScaling>{knownTotal === 0 ? strings.connStatusNoMembersHelp : strings.connStatusNoMembersYet}</Text>
        ) : null}
        {list.map((m) => {
          const near = heardByRadio(m, now);
          const rtt = lastPing?.acks[m.memberId];
          const rangeText = near ? strings.connStatusInRange : strings.connStatusOutOfRange;
          const heardText = strings.connStatusHeardAgo.replace('{ago}', ago(now - m.lastHeardMs, strings));
          const hopsText = m.hops <= 1
            ? strings.connStatusDirect
            : strings.connStatusViaHops.replace('{hops}', String(m.hops - 1));
          const transportPart = m.transport
            ? strings.connStatusBulletItem.replace('{item}', formatTransportLabel(m.transport, strings))
            : '';
          const batteryPart = typeof m.batteryPct === 'number'
            ? strings.connStatusBatteryPct.replace('{pct}', String(m.batteryPct))
            : '';
          return (
            <View key={m.memberId} style={[styles.member, rtl && styles.rowReverse]}>
              <Avatar memberId={m.memberId} name={m.name} size={40} online={near} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.memberName, rtl && styles.textRight]} allowFontScaling>{m.name}</Text>
                <Text style={[styles.memberSub, rtl && styles.textRight]} allowFontScaling>
                  {strings.connStatusMemberMeta
                    .replace('{range}', rangeText)
                    .replace('{heard}', heardText)
                    .replace('{hops}', hopsText)}
                  {transportPart}
                  {batteryPart}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => openThread({ pathname: '/(modals)/thread', params: { id: dmThread(m.memberId) } })}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={strings.connStatusDmA11y.replace('{name}', m.name)}
                style={styles.dmBtn}
              >
                <Ionicons name="chatbubble-ellipses" size={22} color={PlatinumTheme.colors.cyan} />
              </TouchableOpacity>
              {lastPing ? (
                <Text
                  style={[styles.pingTag, { color: rtt !== undefined ? PlatinumTheme.colors.emerald : PlatinumTheme.colors.amber }]}
                  allowFontScaling
                >
                  {rtt !== undefined
                    ? strings.connStatusPingSuccess.replace('{sec}', (rtt / 1000).toFixed(1))
                    : now - lastPing.sentMs > 20_000
                      ? strings.connStatusPingNoAnswer
                      : strings.connStatusPingPending}
                </Text>
              ) : null}
            </View>
          );
        })}

        <Text style={[styles.section, rtl && styles.textRight]} allowFontScaling>{strings.connStatusRadiosHeader}</Text>
        <View style={styles.card}>
          <Line
            ok={Boolean(links?.bleAdvertising)}
            label={strings.connStatusRadioBleBeacon}
            detail={links?.bleAdvertising ? strings.connStatusRadioBleBeaconOn : strings.connStatusRadioBleBeaconOff}
            rtl={rtl}
          />
          <Line
            ok={Boolean(links?.bleScanning)}
            label={strings.connStatusRadioBleScan}
            detail={links?.bleScanning ? strings.connStatusRadioBleScanOn : strings.connStatusRadioBleScanOff}
            rtl={rtl}
          />
          <Line
            ok={gattCount > 0}
            label={strings.connStatusRadioBleLinks}
            detail={strings.connStatusRadioBleLinksDetail.replace('{count}', String(gattCount))}
            rtl={rtl}
          />
          <Line
            ok={nearbyCount > 0}
            label={strings.connStatusRadioNearbyLinks}
            detail={`${strings.connStatusRadioNearbyConnected.replace('{count}', String(nearbyCount))}${links?.nearbyDiscovered ? strings.connStatusRadioNearbyFound.replace('{count}', String(links.nearbyDiscovered)) : ''}${links?.nearbyPending ? strings.connStatusRadioNearbyConnecting.replace('{count}', String(links.nearbyPending)) : ''}${links?.nearbyWaitingForRadios ? step3Strings(language).nearbyWaitingRadios : ''}`}
            rtl={rtl}
          />
          <Line
            ok={Boolean(links?.udpListening)}
            label={strings.connStatusRadioWifiHotspot}
            detail={links?.udpListening ? strings.connStatusRadioWifiListening : strings.connStatusRadioWifiOff}
            rtl={rtl}
          />
          <Line
            ok={Boolean(links?.foregroundService)}
            label={strings.connStatusRadioBgService}
            detail={links?.foregroundService ? strings.connStatusRadioBgServiceOn : strings.connStatusRadioBgServiceOff}
            rtl={rtl}
          />
        </View>
        {links?.nearby.length ? (
          <Text style={[styles.small, rtl && styles.textRight]} allowFontScaling>
            {strings.connStatusNearbyList.replace('{list}', links.nearby.map((n) => n.split('#')[0]).join(', '))}
          </Text>
        ) : null}

        {Object.keys(errors).length > 0 ? (
          <>
            <Text style={[styles.section, rtl && styles.textRight]} allowFontScaling>{strings.connStatusProblemsHeader}</Text>
            {Object.entries(errors).map(([k, v]) => (
              <Text key={k} style={[styles.err, rtl && styles.textRight]} allowFontScaling>
                {strings.connStatusProblemItem
                  .replace('{label}', formatErrorLabel(k, strings))
                  .replace('{detail}', friendlyProblemDetail(k === 'nearby' ? formatNearbyProblemDetail(String(v), strings) : String(v), language))}
              </Text>
            ))}
          </>
        ) : null}

        <Text style={[styles.section, rtl && styles.textRight]} allowFontScaling>{strings.connStatusWaitingHeader}</Text>
        <Text style={[styles.small, rtl && styles.textRight]} allowFontScaling>
          {waiting.length === 0
            ? strings.connStatusNothingWaiting
            : strings.connStatusWaitingCount.replace('{count}', String(waiting.length))}
        </Text>
        <Text style={[styles.small, rtl && styles.textRight]} allowFontScaling>{strings.connStatusMeshHopNote}</Text>
        <Text style={[styles.small, rtl && styles.textRight]} allowFontScaling>{strings.honestRangeNote}</Text>
        {/* UI register item 7 (Hajj): read-only SmartPath receive status, QA builds only (flag off: never rendered). */}
        {SMARTPATH_ENGINE_ENABLED ? (
          <Text testID="engine-receive-status" style={[styles.small, rtl && styles.textRight]} allowFontScaling accessibilityRole="text">
            {engineReceiveStatusLine(p2pMeshController.engineCounters(), language)}
          </Text>
        ) : null}
        {SMARTPATH_ENGINE_ENABLED ? (
          <Text testID="engine-memory-status" style={[styles.small, rtl && styles.textRight]} allowFontScaling accessibilityRole="text">
            {engineMemoryStatusLine(liveEngineMemory(), language)}
          </Text>
        ) : null}
      </ScrollView>
      <View style={styles.walkieDock}>
        </View>
    </SafeAreaView>
  );
}

/**
 * QA builds only (called behind SMARTPATH_ENGINE_ENABLED): the engine's own memory totals, read-only, via the wrapper's
 * optional engineMemory(). null when the module is not linked or the library or bridge predates the accounting.
 */
function liveEngineMemory(): EngineMemoryTotals | null {
  try {
    const { getInfoEngine } = require('@modules/smartpath-infoengine') as typeof import('@modules/smartpath-infoengine');
    const engine = getInfoEngine();
    return engine.isAvailable() ? engine.engineMemory?.() ?? null : null;
  } catch {
    return null;
  }
}

function Warn({ icon, text, action, onPress, rtl, testID }: { testID?: string; icon: string; text: string; action: string; onPress: () => void; rtl: boolean }) {
  return (
    <View style={[styles.warn, rtl && styles.rowReverse]}>
      <Ionicons name={icon as never} size={18} color={PlatinumTheme.colors.amber} />
      <Text style={[styles.warnTxt, rtl && styles.textRight]} allowFontScaling>{text}</Text>
      <TouchableOpacity testID={testID} style={styles.warnBtn} onPress={onPress} accessibilityRole="button" accessibilityLabel={action}>
        <Text style={styles.warnBtnTxt} allowFontScaling>{action}</Text>
      </TouchableOpacity>
    </View>
  );
}

function Line({ ok, label, detail, rtl }: { ok: boolean; label: string; detail: string; rtl: boolean }) {
  return (
    <View style={[styles.line, rtl && styles.rowReverse]}>
      <Ionicons name={ok ? 'checkmark-circle' : 'ellipse-outline'} size={16} color={ok ? PlatinumTheme.colors.emerald : PlatinumTheme.colors.textMuted} />
      <Text style={[styles.lineLabel, rtl && styles.textRight]} allowFontScaling>{label}</Text>
      <Text style={[styles.lineDetail, rtl && styles.textRight]} allowFontScaling>{detail}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  scroll: { flex: 1 },
  body: { padding: 18, gap: 16, paddingBottom: 24 },
  walkieDock: { paddingHorizontal: 18, paddingTop: 8, paddingBottom: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' },
  rowReverse: { flexDirection: 'row-reverse' },
  textRight: { textAlign: 'right' },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 20, fontWeight: '700', lineHeight: 28 },
  closeBtn: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'center' },
  close: { color: PlatinumTheme.colors.gold, fontSize: 15, fontWeight: '700', padding: 6, lineHeight: 22 },
  sub: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 18 },
  section: { color: PlatinumTheme.colors.gold, fontSize: 13, fontWeight: '700', marginTop: 8, lineHeight: 20 },
  small: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 18 },
  primary: { flexDirection: 'row', gap: 8, backgroundColor: PlatinumTheme.colors.gold, borderRadius: 14, minHeight: 50, paddingHorizontal: 14, paddingVertical: 10, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' },
  primaryBusy: { opacity: 0.8 },
  primaryTxt: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '700', fontSize: 15, lineHeight: 22 },
  warn: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: X.warningSoft, borderRadius: 14, padding: 10, borderWidth: 1, borderColor: PlatinumTheme.colors.amber, flexWrap: 'wrap' },
  warnTxt: { color: ld('#FDE68A', '#6E5902'), fontSize: 12, flex: 1, lineHeight: 18 },
  warnBtn: { backgroundColor: PlatinumTheme.colors.amber, borderRadius: 8, paddingHorizontal: 12, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  // QA 2026-12-01: black on Daylight's deep amber failed contrast; pick the palette ink that reads best on amber.
  warnBtnTxt: { color: readableInk(PlatinumTheme.colors.amber, [PlatinumTheme.colors.inkOnGold, PlatinumTheme.colors.bg, PlatinumTheme.colors.surface, PlatinumTheme.colors.textStrong]), fontWeight: '700', fontSize: 12, lineHeight: 18 },
  member: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: PlatinumTheme.colors.surface, borderRadius: 20, padding: 10, borderWidth: PlatinumTheme.shape.cardBorder, borderColor: PlatinumTheme.colors.border },
  dot: { width: 10, height: 10, borderRadius: 5 },
  memberName: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700', lineHeight: 20 },
  memberSub: { color: PlatinumTheme.colors.textSecondary, fontSize: 11, lineHeight: 17 },
  dmBtn: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'center', padding: 6 },
  pingTag: { fontSize: 12, fontWeight: '700', lineHeight: 18 },
  card: { backgroundColor: PlatinumTheme.colors.surface, borderRadius: 20, padding: 12, gap: 8, borderWidth: PlatinumTheme.shape.cardBorder, borderColor: PlatinumTheme.colors.border },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  lineLabel: { color: PlatinumTheme.colors.textStrong, fontSize: 12, fontWeight: '700', width: 120, lineHeight: 18 },
  lineDetail: { color: PlatinumTheme.colors.textSecondary, fontSize: 11, flex: 1, lineHeight: 17 },
  err: { color: ld('#FCA5A5', '#800404'), fontSize: 12, lineHeight: 18 },
});
