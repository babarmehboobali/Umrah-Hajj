import React from 'react';
import { VisibilityPicker } from '@/components/mesh/VisibilityPicker';
import { ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { t, isRtlLanguage } from '@/i18n/translations';
import { applyVolunteerSettingsToEngine, setCommunityRelayFromSettings } from '@/engines/MeshSession';
import { RelayConsentSheet } from '@/components/mesh/RelayConsentSheet';
import { step3Strings } from '@/i18n/step3Strings';
import { anyRelayControlOn, connectivityStrings, rangeNoticeIntroFor, type ConsentToggleKey } from '@/i18n/connectivityStrings';
import { bridgeShownOn, meshInternetBridgePermitted } from '@/config/bridge';
import { helpGroupsDisplay } from '@/features/connectivity/volunteerDisplay';
import { useVolunteerStopped } from '@/hooks/useVolunteerStopped';

/**
 * One-time notice (1.4.0 / 11.9.0). §99 step 3 (B3.1): community relay and Smart Courier are OFF until consent, so the
 * notice no longer says they are on; switching relay on here opens the consent sheet first (courier needs relay).
 * Plain words, a one-tap switch for each feature, "Turn all off" and "OK". It is an inline strip above the tabs (never a modal, never an overlay), so SOS and
 * every other control stay reachable while it is showing, even at 200% font (the strip scrolls, the buttons stay put).
 * B3.4 (owner decision 2026-12-03, relay consent CORRECTED): carrying for others is judged by all four relay controls
 * (Offline group relay, Offline community relay, Internet gateway, Emergency relay), each has its own switch here, and
 * "Turn all off" switches off all four.
 */
export function RangeNoticeBanner() {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const language = useAppStore((s) => s.language);
  const onboardingComplete = useAppStore((s) => s.onboardingComplete);
  const seen = useAppStore((s) => s.rangeNoticeSeen === true);
  const bridgeOn = useAppStore((s) => s.internetBridgeEnabled);
  const communityOn = useAppStore((s) => s.communityRelayEnabled);
  const courierOn = useAppStore((s) => s.friendCourierRelayEnabled === true);
  const consented = useAppStore((s) => s.relayConsentAt !== null);
  const groupRelayOn = useAppStore((s) => s.groupRelayEnabled === true);
  const helpGroupsOn = useAppStore((s) => s.helpMyGroupsEnabled === true);
  const emergencyOn = useAppStore((s) => s.emergencyRelayEnabled === true);
  const consentAt = useAppStore((s) => s.connectivityConsentAt);
  // B3.2: the first-time connectivity consent screen comes first; the notice waits until it was answered.
  const consentPending = useAppStore((s) => s.connectivityPrompt === 'pending');
  // B3.4: the control whose switch was tapped on without consent (the consent screen proposes it ON).
  const [askConsent, setAskConsent] = React.useState<ConsentToggleKey | null>(null);
  // B3.4 task D (device defect (d)): under Stop All the relay switches read OFF and disabled, like the volunteer card.
  const volunteerStopped = useVolunteerStopped();
  const courierAllowed = true; // no Kid mode / family profiles in this app
  // Round 2 review: the bridge is shown on only when the switch is on AND this build may run it (flag-off: never).
  const bridgeAllowed = meshInternetBridgePermitted();
  const bridgeLive = bridgeShownOn(bridgeOn, bridgeAllowed);
  if (!onboardingComplete || seen || consentPending) return null;
  const r = t(language);
  const s3 = step3Strings(language);
  const cs = connectivityStrings(language);
  const strings = t(language);
  const relayOn = anyRelayControlOn({ groupRelay: groupRelayOn, community: communityOn, helpGroups: helpGroupsOn, emergency: emergencyOn });
  const rtl = isRtlLanguage(language);
  const C = PlatinumTheme.colors;
  const align = rtl ? 'right' : 'left';
  const app = () => useAppStore.getState();
  const shown = (on: boolean) => helpGroupsDisplay(on, volunteerStopped, cs);
  const setBridge = (v: boolean) => {
    app().setInternetBridgeEnabled(v);
    p2pMeshController.setInternetBridge(v);
  };
  const setRelay = (v: boolean) => {
    if (v && !consented) return setAskConsent('community');
    void setCommunityRelayFromSettings(v);
    p2pMeshController.applyCourierConsent();
  };
  // B3.4: Offline group relay, Internet gateway and Emergency relay, like their switches in Settings.
  const setControl = (k: 'groupRelay' | 'helpGroups' | 'emergency', v: boolean) => {
    if (v && consentAt === null) return setAskConsent(k);
    if (k === 'groupRelay') app().setGroupRelayEnabled(v);
    else if (k === 'helpGroups') app().setHelpMyGroupsEnabled(v);
    else app().setEmergencyRelayEnabled(v);
    applyVolunteerSettingsToEngine();
  };
  const setCourier = (v: boolean) => {
    if (v && (!communityOn || !courierAllowed)) return;
    app().setFriendCourierRelayEnabled(v);
    p2pMeshController.applyCourierConsent();
  };
  const turnAllOff = () => {
    setCourier(false);
    setBridge(false);
    setRelay(false);
    app().setGroupRelayEnabled(false);
    app().setHelpMyGroupsEnabled(false);
    app().setEmergencyRelayEnabled(false);
    applyVolunteerSettingsToEngine();
    app().setRangeNoticeSeen(true);
  };
  const dismiss = () => app().setRangeNoticeSeen(true);
  const rows = [
    { key: 'bridge', title: strings.settingsInternetBridge, desc: strings.settingsInternetBridgeDesc, value: bridgeLive, disabled: !bridgeAllowed, set: setBridge },
    { key: 'groupRelay', title: cs.toggleLabel.groupRelay, desc: cs.toggleDesc.groupRelay, value: shown(groupRelayOn).value, disabled: shown(groupRelayOn).disabled, set: (v: boolean) => setControl('groupRelay', v) },
    // B3.4 task D: the consent screen's name and text (the old text said 30 % / 15 %, against the 40 % minimum).
    { key: 'relay', title: cs.toggleLabel.community, desc: cs.toggleDesc.community, value: shown(communityOn).value, disabled: shown(communityOn).disabled, set: setRelay },
    { key: 'courier', title: r.courierTitle, desc: courierAllowed ? r.courierDesc : r.courierAdultOnly, value: !volunteerStopped && courierOn && communityOn && courierAllowed, disabled: volunteerStopped || !communityOn || !courierAllowed, set: setCourier },
    { key: 'helpGroups', title: cs.toggleLabel.helpGroups, desc: cs.toggleDesc.helpGroups, value: shown(helpGroupsOn).value, disabled: shown(helpGroupsOn).disabled, set: (v: boolean) => setControl('helpGroups', v) },
    { key: 'emergency', title: cs.toggleLabel.emergency, desc: cs.toggleDesc.emergency, value: shown(emergencyOn).value, disabled: shown(emergencyOn).disabled, set: (v: boolean) => setControl('emergency', v) },
  ];
  return (
    <View accessibilityViewIsModal={false} style={[styles.wrap, { backgroundColor: C.surface, borderColor: C.border, paddingTop: Math.max(insets.top, 8) }]}>
      <ScrollView style={{ maxHeight: Math.max(160, Math.round((height - insets.top) * 0.5)) }} contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={[styles.title, { color: C.textPrimary, textAlign: align }]}>{s3.rangeNoticeTitle}</Text>
        {/* Round 2 review: the intro follows the real bridge and relay state (the step-3 text only when it is true). */}
        <Text style={[styles.body, { color: C.textSecondary, textAlign: align }]}>{bridgeLive && !relayOn ? s3.rangeNoticeIntro : rangeNoticeIntroFor(cs, bridgeLive, relayOn)}</Text>
        {rows.map((row) => (
          <View key={row.key} style={[styles.row, rtl && styles.reverse]}>
            <View style={styles.flex}>
              <Text style={[styles.rowTitle, { color: C.textPrimary, textAlign: align }]}>{row.title}</Text>
              <Text style={[styles.body, { color: C.textSecondary, textAlign: align }]}>{row.desc}</Text>
            </View>
            <Switch value={row.value} disabled={row.disabled} onValueChange={row.set} accessibilityLabel={row.title} trackColor={{ true: C.emerald, false: C.surfaceElevated }} />
          </View>
        ))}
        <VisibilityPicker compact />
        <Text style={[styles.body, { color: C.textPrimary, textAlign: align, fontWeight: '600' }]}>{r.rangeNoticeSos}</Text>
        <Text style={[styles.body, { color: C.textMuted, textAlign: align }]}>{r.rangeNoticeWhere}</Text>
      </ScrollView>
      <View style={[styles.buttons, rtl && styles.reverse]}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={r.rangeNoticeOff} style={[styles.btn, { borderColor: C.border }]} onPress={turnAllOff}>
          <Text style={[styles.btnTxt, { color: C.textPrimary }]}>{r.rangeNoticeOff}</Text>
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={r.rangeNoticeOk} style={[styles.btn, { borderColor: C.gold, backgroundColor: C.gold }]} onPress={dismiss}>
          <Text style={[styles.btnTxt, { color: C.bg }]}>{r.rangeNoticeOk}</Text>
        </TouchableOpacity>
      </View>
      <RelayConsentSheet visible={askConsent !== null} request={askConsent ?? undefined} onClose={() => setAskConsent(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderBottomWidth: 1, paddingTop: 8 },
  content: { paddingHorizontal: 16, paddingBottom: 8, gap: 10 },
  title: { fontSize: 17, fontWeight: '700' },
  body: { fontSize: 13 },
  rowTitle: { fontSize: 15, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  reverse: { flexDirection: 'row-reverse' },
  flex: { flex: 1, flexShrink: 1, gap: 2 },
  buttons: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingBottom: 10 },
  btn: { flex: 1, minHeight: 48, borderWidth: 1, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  btnTxt: { fontSize: 14, fontWeight: '700', textAlign: 'center' },
});
