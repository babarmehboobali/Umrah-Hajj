import { bluetoothPeerCount } from '@/mesh/radioPeerCount';
import React, { useEffect, useState } from 'react';
import { View, Text, Switch, StyleSheet, TouchableOpacity } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { t, isRtlLanguage } from '@/i18n/translations';
import type { MeshLinks } from '@modules/umrah-p2p-bridge';
import { bridgeShownOn, meshInternetBridgePermitted } from '@/config/bridge';
import { useVolunteerStopped } from '@/hooks/useVolunteerStopped';
import { connectivityStrings } from '@/i18n/connectivityStrings';
import { b34pStrings } from '@/i18n/b34pStrings';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { volunteerEnvironment } from '@/mesh/relayAccounting/volunteerLedger';
import { liveRelayControlStatus, personalInternetStatus, relayUiOnline } from '@/features/connectivity/relayControlStatus';
import { radioCapText } from '@/features/connectivity/radioCapability';

/** Theme-aware, actual radio state only; no invented coverage, topology or delivery counts. */
export function NetworkCenterCard({ links, compact = false }: { links?: MeshLinks | null; compact?: boolean }) {
  const language = useAppStore(s => s.language);
  const community = useAppStore(s => s.communityRelayEnabled);
  const opted = useAppStore(s => s.friendCourierRelayEnabled === true);
  const bridgeOn = useAppStore(s => s.internetBridgeEnabled);
  const allowed = true; // Hajj & Umrah Offline Chat has no Kid mode / family profiles
  // B3.4 task D (device defect (d)): under Stop All community relay and the courier carry nothing: not shown 'on'.
  const volunteerStopped = useVolunteerStopped();
  const bridgeStatus = useMeshLinkStore((st) => st.bridgeStats?.status ?? null);
  const communityLive = community && !volunteerStopped;
  const r = t(language);
  const words = {
    title: r.courierTitle, desc: r.courierDesc, count: r.courierHeld, state: r.courierSwitch, on: r.courierOn, off: r.courierOff,
    blocked: r.courierNeedRelay, paused: r.courierPaused, denied: r.courierAdultOnly, links: r.courierLinks, note: r.courierNote,
    more: r.courierMore, lan: r.courierLocalWifi, external: r.courierExternalBle,
    rangeHeader: r.rangeStatusHeader, carrying: r.rangeCarrying,
    nearby: 'Nearby', ble: 'BLE GATT', wifi: 'Wi-Fi Aware',
  };
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const C = PlatinumTheme.colors;
  const [stats, setStats] = useState(() => p2pMeshController.getCourierStats());
  useEffect(() => {
    const read = () => setStats(p2pMeshController.getCourierStats());
    read();
    const timer = setInterval(read, 2500);
    return () => clearInterval(timer);
  }, []);
  const status = !allowed ? words.denied : !community ? words.blocked : opted && !stats.canForward ? words.paused : opted ? words.on : words.off;
  const toggle = (value: boolean) => {
    if (value && (!community || !allowed)) return;
    useAppStore.getState().setFriendCourierRelayEnabled(value);
    p2pMeshController.applyCourierConsent();
    setStats(p2pMeshController.getCourierStats());
  };
  // Round 2 review: 'on' only when the switch is on and this build may run the bridge (the flag-off release never).
  const bridgeEffective = bridgeShownOn(bridgeOn, meshInternetBridgePermitted());
  const courierEffective = opted && communityLive && allowed;
  const pausedWord = connectivityStrings(language).volPaused;
  // B3.4 RC (owner defect report: 'Internet bridge (global relay) Off' contradicted the saved Internet gateway choice):
  // own internet messages and the Internet gateway are two rows, each with its real status (the hold says Temporarily
  // unavailable), and community relay shows the Offline community relay control's status.
  const b34 = b34pStrings(language);
  const securityHold = !meshInternetBridgePermitted();
  const online = relayUiOnline(bridgeStatus, volunteerEnvironment().netClass);
  const personalSt = personalInternetStatus({ switchOn: bridgeOn === true, securityHold, online });
  const gatewaySt = liveRelayControlStatus('internetGateway', { online, securityHold, personalInternetOn: bridgeOn === true }).status;
  const communitySt = liveRelayControlStatus('communityRelay', { online, securityHold }).status;
  void bridgeEffective;
  void pausedWord;
  void communityLive;
  const features = [
    { label: b34.personalInternetTitle, on: personalSt === 'active', value: b34.status[personalSt] },
    { label: connectivityStrings(language).toggleLabel.helpGroups, on: gatewaySt === 'active', value: b34.status[gatewaySt] },
    { label: connectivityStrings(language).toggleLabel.community, on: communitySt === 'active', value: b34.status[communitySt] },
    { label: words.title, on: courierEffective, value: courierEffective ? (stats.canForward ? words.on : words.paused) : words.off },
  ];
  const awareHeard = p2pMeshController.phonesHeardOverWifiAware();
  const metrics = links ? [
    { label: words.nearby, value: String(links.nearby?.length ?? 0) },
    { label: words.ble, value: String(bluetoothPeerCount(links)) },
    // B3.4 UI4: phones heard over Wi-Fi Aware (verified), else 'switched on; no phone confirmed yet', else off.
    { label: words.wifi, value: awareHeard > 0 ? radioCapText('heard', awareHeard, strings) : links.wifiAwareActive === undefined ? '—' : links.wifiAwareActive ? radioCapText('on_unverified', 0, strings) : words.off },
    { label: words.lan, value: links.udpPeers === undefined ? '—' : String(links.udpPeers) },
    { label: words.external, value: links.foreignGattLinks === undefined ? '—' : String(links.foreignGattLinks) },
  ] : [];
  const align = rtl ? 'right' : 'left';
  return <View style={[styles.card, { backgroundColor: C.surface, borderColor: C.border }]}>
    <View style={[styles.row, rtl && styles.reverse]}>
      <View style={[styles.icon, { backgroundColor: C.surfaceElevated }]}><Ionicons name="git-network-outline" color={C.gold} size={24}/></View>
      <View style={styles.flex}>
        <Text accessibilityRole="header" style={[styles.title,{ color:C.textPrimary,textAlign:align }]}>{words.title}</Text>
        <Text style={[styles.sub,{ color:C.textSecondary,textAlign:align }]}>{status}</Text>
      </View>
      <Switch value={opted && communityLive && allowed} disabled={!communityLive || !allowed} onValueChange={toggle} accessibilityLabel={words.state} trackColor={{true:C.emerald,false:C.surfaceElevated}} />
    </View>
    <Text style={[styles.sub,{color:C.textSecondary,textAlign:align}]}>{words.desc}</Text>
    <View accessibilityRole="summary" style={[styles.status,{borderColor:C.border,backgroundColor:C.surfaceElevated}]}>
      <Text style={[styles.sub,{color:C.textPrimary,textAlign:align,fontWeight:'600'}]}>{words.rangeHeader}</Text>
      {features.map(f=><View key={f.label} style={[styles.row,styles.featureRow,rtl&&styles.reverse]}>
        <Text style={[styles.sub,styles.flex,{color:C.textSecondary,textAlign:align}]}>{f.label}</Text>
        <Text style={[styles.sub,{color:f.on?C.emerald:C.textMuted,fontWeight:'700',flexShrink:1,textAlign:rtl?'left':'right'}]}>{f.value}</Text>
      </View>)}
      <View style={[styles.row,styles.featureRow,rtl&&styles.reverse]}>
        <Text style={[styles.sub,styles.flex,{color:C.textSecondary,textAlign:align}]}>{words.carrying}</Text>
        <Text accessibilityLiveRegion="polite" style={[styles.number,{color:C.textPrimary}]}>{stats.foreignCarried}</Text>
      </View>
    </View>
    <View style={[styles.metric,{borderColor:C.border,backgroundColor:C.surfaceElevated},rtl&&styles.reverse]}>
      <Text style={[styles.sub,styles.flex,{color:C.textSecondary,textAlign:align}]}>{words.count}</Text>
      <Text style={[styles.number,{color:C.textPrimary}]}>{stats.carried}</Text>
    </View>
    {!compact && metrics.length > 0 && <>
      <Text style={[styles.sub,{color:C.textPrimary,textAlign:align,fontWeight:'600'}]}>{words.links}</Text>
      <View style={[styles.grid,rtl&&styles.reverse]}>{metrics.map(m=><View key={m.label} style={[styles.cell,{borderColor:C.border}]}><Text style={[styles.sub,{color:C.textSecondary,textAlign:align}]}>{m.label}</Text><Text style={[styles.value,{color:C.textPrimary,textAlign:align}]}>{m.value}</Text></View>)}</View>
      <Text style={[styles.sub,{color:C.textMuted,textAlign:align}]}>{words.note}</Text>
    </>}
    {compact && <TouchableOpacity accessibilityRole="button" accessibilityLabel={words.more} style={[styles.action,rtl&&styles.reverse]} onPress={()=>router.push('/(modals)/radio-diagnostics')}><Text style={[styles.flex,{color:C.gold,textAlign:align,fontWeight:'600'}]}>{words.more}</Text><Ionicons name={rtl?'chevron-back':'chevron-forward'} color={C.gold} size={18}/></TouchableOpacity>}
  </View>;
}
const styles=StyleSheet.create({card:{borderRadius:20,borderWidth:1,padding:16,gap:12},row:{flexDirection:'row',alignItems:'center',gap:12,minHeight:48},reverse:{flexDirection:'row-reverse'},icon:{width:44,height:44,borderRadius:14,alignItems:'center',justifyContent:'center'},flex:{flex:1,flexShrink:1},title:{fontSize:18,fontWeight:'700'},sub:{fontSize:13},metric:{flexDirection:'row',alignItems:'center',borderWidth:1,borderRadius:14,padding:12,gap:8},number:{fontSize:24,fontWeight:'700',fontVariant:['tabular-nums']},grid:{flexDirection:'row',flexWrap:'wrap',gap:8},cell:{borderRadius:12,borderWidth:1,padding:10,minWidth:100,flexGrow:1,flexBasis:'42%',gap:4},value:{fontSize:15,fontWeight:'600'},status:{borderWidth:1,borderRadius:14,padding:12,gap:6},featureRow:{minHeight:32},action:{flexDirection:'row',alignItems:'center',minHeight:48,gap:8}});
