/**
 * B3.4 policy fixes, RC (owner defect report RELAY_CONTROLS_DEFECT_REPORT_2026-12-03 and INTERNET_BRIDGE_ENABLEMENT):
 * ONE accessible section at the top of Settings > Connections & mesh.
 *
 * - "Your own messages": the switch for this phone's OWN internet communication (the internet bridge: own messages,
 *   receipts and SOS online), with its status. It does not depend on any volunteer control. Under the release security
 *   hold (INTERNET_BRIDGE_SECURITY_HOLD) it stays visible and its choice can be saved; the status says Temporarily
 *   unavailable and why, in plain words. The hold itself is never lifted or bypassed here.
 * - "Helping others": the four independent volunteer controls (Offline group relay, Offline community relay, Internet
 *   gateway, Emergency relay). Each switch shows the user's SAVED preference; next to it is the operational status
 *   (exactly one of Active, Disabled, Awaiting consent, No internet, Battery paused, Data limit reached, Stop All,
 *   Temporarily unavailable; relayControlStatus.ts). Switching one ON without a valid agreement opens the consent screen.
 *   The Internet gateway is never hidden; under the hold it explains why it cannot operate.
 * Moved out of Advanced; the Advanced duplicates (community relay, internet bridge) were removed.
 */
import React, { useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { isRtlLanguage, t } from '@/i18n/translations';
import { connectivityStrings, type ConsentToggleKey } from '@/i18n/connectivityStrings';
import { b34pStrings } from '@/i18n/b34pStrings';
import { meshInternetBridgePermitted } from '@/config/bridge';
import { subscribeVolunteer, volunteerEnvironment } from '@/mesh/relayAccounting/volunteerLedger';
import type { RelayControl } from '@/mesh/relayControls';
import { applyVolunteerSettingsToEngine, setCommunityRelayFromSettings } from '@/engines/MeshSession';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { liveRelayControlStatus, personalInternetStatus, relayStatusDetailText, relayUiOnline, type RelayControlStatus } from '@/features/connectivity/relayControlStatus';

const CONTROL_KEYS: ReadonlyArray<{ c: RelayControl; k: 'groupRelay' | 'community' | 'helpGroups' | 'emergency' }> = [
  { c: 'groupRelay', k: 'groupRelay' },
  { c: 'communityRelay', k: 'community' },
  { c: 'internetGateway', k: 'helpGroups' },
  { c: 'emergencyRelay', k: 'emergency' },
];

function statusColor(st: RelayControlStatus): string {
  const C = PlatinumTheme.colors;
  if (st === 'active') return C.emerald;
  if (st === 'disabled') return C.textMuted;
  if (st === 'stop_all') return C.danger;
  return C.amber;
}

export function RelayControlsSection({ onReviewConsent }: { onReviewConsent: (request?: ConsentToggleKey) => void }) {
  const language = useAppStore((s) => s.language);
  const app = useAppStore();
  const bridgeStatus = useMeshLinkStore((s) => s.bridgeStats?.status ?? null);
  const [, force] = useState(0);
  useEffect(() => {
    const unsub = subscribeVolunteer(() => force((n) => n + 1));
    const timer = setInterval(() => force((n) => n + 1), 5_000);
    return () => {
      unsub();
      clearInterval(timer);
    };
  }, []);
  const s = b34pStrings(language);
  const cs = connectivityStrings(language);
  const rtl = isRtlLanguage(language);
  const align = rtl ? 'right' : 'left';
  const C = PlatinumTheme.colors;
  const securityHold = !meshInternetBridgePermitted();
  const online = relayUiOnline(bridgeStatus, volunteerEnvironment().netClass);
  const personalOn = app.internetBridgeEnabled === true;
  const personal = personalInternetStatus({ switchOn: personalOn, securityHold, online });

  const setControl = (c: RelayControl, k: ConsentToggleKey, v: boolean) => {
    if (v && app.connectivityConsentAt === null) return onReviewConsent(k);
    const st = useAppStore.getState();
    if (c === 'communityRelay') {
      if (v && st.relayConsentAt === null) return onReviewConsent(k);
      void setCommunityRelayFromSettings(v);
      return;
    }
    if (c === 'groupRelay') st.setGroupRelayEnabled(v);
    else if (c === 'internetGateway') st.setHelpMyGroupsEnabled(v);
    else st.setEmergencyRelayEnabled(v);
    applyVolunteerSettingsToEngine();
  };

  const chip = (st: RelayControlStatus, testID: string) => (
    <View testID={testID} accessibilityLabel={`${s.statusLabel}: ${s.status[st]}`} style={[styles.chip, { borderColor: statusColor(st) }]}>
      <View style={[styles.dot, { backgroundColor: statusColor(st) }]} />
      <Text style={[styles.chipTxt, { color: statusColor(st) }]} allowFontScaling>{s.status[st]}</Text>
    </View>
  );

  return (
    <View testID="relayControlsSection" style={[styles.card, { backgroundColor: C.surface, borderColor: C.border }]}>
      <Text accessibilityRole="header" style={[styles.section, { color: C.gold, textAlign: align }]} allowFontScaling>{s.ownSectionTitle}</Text>
      <View style={[styles.row, rtl && styles.reverse]}>
        <View style={styles.flex}>
          <Text style={[styles.label, { color: C.textPrimary, textAlign: align }]} allowFontScaling>{s.personalInternetTitle}</Text>
          <View style={[styles.chipRow, rtl && styles.reverse]}>{chip(personal, 'relay-status-personalInternet')}</View>
          <Text style={[styles.small, { color: C.textSecondary, textAlign: align }]} allowFontScaling>{s.personalInternetDesc}</Text>
          {personalOn && securityHold ? (
            <Text testID="relay-hold-personalInternet" style={[styles.small, { color: C.textMuted, textAlign: align }]} allowFontScaling>{s.personalInternetHold}</Text>
          ) : null}
        </View>
        <Switch
          testID="relay-switch-personalInternet"
          value={personalOn}
          onValueChange={(v) => {
            // RC: the preference is saved also under the hold (the bridge stays unconfigured there; nothing runs).
            useAppStore.getState().setInternetBridgeEnabled(v);
            p2pMeshController.setInternetBridge(v);
          }}
          accessibilityLabel={s.personalInternetTitle}
        />
      </View>

      {personalOn ? (
        <View style={[styles.row, rtl && styles.reverse]}>
          <Text style={[styles.small, styles.flex, { color: C.textSecondary, textAlign: align }]} allowFontScaling>{t(language).settingsBridgeCellular}</Text>
          <Switch
            testID="relay-switch-personalMobileData"
            value={app.bridgeAllowCellular}
            onValueChange={(v) => {
              useAppStore.getState().setBridgeAllowCellular(v);
              p2pMeshController.setBridgeAllowCellular(v);
            }}
            accessibilityLabel={t(language).settingsBridgeCellular}
          />
        </View>
      ) : null}

      <Text accessibilityRole="header" style={[styles.section, { color: C.gold, textAlign: align }]} allowFontScaling>{s.helpSectionTitle}</Text>
      {CONTROL_KEYS.map(({ c, k }) => {
        const { status, detail } = liveRelayControlStatus(c, { online, securityHold, personalInternetOn: personalOn });
        const detailText = relayStatusDetailText(s, detail);
        const saved = c === 'groupRelay' ? app.groupRelayEnabled === true : c === 'communityRelay' ? app.communityRelayEnabled === true : c === 'internetGateway' ? app.helpMyGroupsEnabled === true : app.emergencyRelayEnabled === true;
        return (
          <View key={c} style={[styles.row, rtl && styles.reverse]}>
            <View style={styles.flex}>
              <Text style={[styles.label, { color: C.textPrimary, textAlign: align }]} allowFontScaling>{cs.toggleLabel[k]}</Text>
              <View style={[styles.chipRow, rtl && styles.reverse]}>{chip(status, `relay-status-${c}`)}</View>
              <Text style={[styles.small, { color: C.textSecondary, textAlign: align }]} allowFontScaling>{cs.toggleDesc[k]}</Text>
              {detailText ? (
                <Text testID={`relay-detail-${c}`} style={[styles.small, { color: C.textMuted, textAlign: align }]} allowFontScaling>{detailText}</Text>
              ) : null}
            </View>
            <Switch testID={`relay-switch-${c}`} value={saved} onValueChange={(v) => setControl(c, k, v)} accessibilityLabel={cs.toggleLabel[k]} />
          </View>
        );
      })}
      <View style={[styles.note, rtl && styles.reverse]}>
        <Ionicons name="lock-closed-outline" size={14} color={C.textMuted} />
        <Text style={[styles.small, styles.flex, { color: C.textMuted, textAlign: align }]} allowFontScaling>{cs.volPersonalNote}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 10, marginBottom: 12 },
  section: { fontSize: 13, fontWeight: '700', marginTop: 4, letterSpacing: 0.3 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  reverse: { flexDirection: 'row-reverse' },
  flex: { flex: 1, gap: 4 },
  label: { fontSize: 15, fontWeight: '600' },
  small: { fontSize: 12 },
  chipRow: { flexDirection: 'row' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 12, paddingHorizontal: 8, minHeight: 24 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  chipTxt: { fontSize: 12, fontWeight: '700' },
  note: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
