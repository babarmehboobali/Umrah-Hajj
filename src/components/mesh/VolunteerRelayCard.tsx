/**
 * B3.2 (owner clarification 2026-12-02) Settings > Connections: volunteer relaying.
 * - Actual volunteer data use from the ledger: today's metered and unmetered use, remaining allowance, the emergency
 *   reserve and the reason when paused.
 * - 'Help my groups' and 'Carry BitChat for others' switches, effective immediately and persisted.
 * - B3.4 (owner decision 2026-12-03, relay consent CORRECTED): the status line names the four controls that are on.
 *   B3.4 RC: the four switches themselves, with their saved choices and operational statuses, moved to the one relay
 *   section (RelayControlsSection) at the top of Connections & mesh.
 * - Adjustable limits (defaults: 100 MB/day metered, unlimited unmetered, 40 % battery, 5 MB/day emergency reserve),
 *   persisted in the ledger and applied at once.
 * - An immediate 'Stop All Volunteer Relaying' (and Resume), 'Review connectivity choices' and 'Withdraw consent'.
 * Personal messages and calls are never counted here.
 */
import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { useInteropStore } from '@/interop/useInteropStore';
import { bitchatActive } from '@/interop/flags';
import { isRtlLanguage } from '@/i18n/translations';
import { connectivityStrings, controlsOnLine, type ConsentToggleKey } from '@/i18n/connectivityStrings';
import { step3Strings } from '@/i18n/step3Strings';
import { meshInternetBridgePermitted } from '@/config/bridge';
import { MB, type RelayLimits, type RelayState } from '@/mesh/relayAccounting/relayAccounting';
import { appVolunteerPause, lastVolunteerRefusal, setVolunteerLimits, subscribeVolunteer, volunteerLedger, volunteerState } from '@/mesh/relayAccounting/volunteerLedger';
import { applyVolunteerSettingsToEngine } from '@/engines/MeshSession';
import { resumeVolunteerRelaying, stopAllVolunteerRelaying, withdrawConnectivityConsent } from '@/features/connectivity/connectivityConsent';
import { BATTERY_CHOICES_PCT, SOS_CHOICES_MB, meteredChoicesForBuild, UNMETERED_CHOICES_MB, formatBytes, volunteerLines } from '@/features/connectivity/volunteerDisplay';

function useVolunteerState(): RelayState | null {
  const [st, setSt] = useState<RelayState | null>(() => volunteerState());
  useEffect(() => {
    const refresh = () => setSt(volunteerState());
    const unsub = subscribeVolunteer(refresh);
    // Usage grows without a pause change, so refresh while the card is on screen.
    const timer = setInterval(refresh, 5_000);
    refresh();
    return () => {
      unsub();
      clearInterval(timer);
    };
  }, []);
  return st;
}

export function VolunteerRelayCard({ onReviewConsent }: { onReviewConsent: (request?: ConsentToggleKey) => void }) {
  const language = useAppStore((s) => s.language);
  const helpGroups = useAppStore((s) => s.helpMyGroupsEnabled === true);
  const consentAt = useAppStore((s) => s.connectivityConsentAt);
  const groupRelay = useAppStore((s) => s.groupRelayEnabled === true);
  const emergency = useAppStore((s) => s.emergencyRelayEnabled === true);
  const treatWifiMetered = useAppStore((s) => s.treatWifiAsMetered === true);
  const flags = useInteropStore((s) => s.flags);
  // B3.4 task A (device D3): the status line knows whether any helping switch is on.
  const community = useAppStore((s) => s.communityRelayEnabled === true);
  const courier = useAppStore((s) => s.friendCourierRelayEnabled === true);
  const mailbox = useAppStore((s) => s.groupMailbox === true);
  // B3.4: a sub-option helps only while its control is on (mailbox: Offline group relay; courier: community relay;
  // BitChat for others: Internet gateway).
  const anyHelperOn = groupRelay || community || helpGroups || emergency || (community && courier) || (groupRelay && mailbox) || (helpGroups && bitchatActive(flags) && flags.bitchat.tunnel === true);
  const s = connectivityStrings(language);
  const s3 = step3Strings(language);
  const rtl = isRtlLanguage(language);
  const align = rtl ? 'right' : 'left';
  const C = PlatinumTheme.colors;
  const st = useVolunteerState();
  const [, force] = useState(0);
  // B3.4 task A (device D3): truthful status: no helping switch on, or the last refusal / too little left, is not 'helping'.
  // B3.4 review finding: the radio controls never use data, so a data-only pause names only internet helping.
  const radioHelperOn = groupRelay || community || emergency;
  const lines = volunteerLines(st, s, { anyHelperOn, radioHelperOn, internetHelperOn: helpGroups, refusal: lastVolunteerRefusal(), now: Date.now(), appPause: appVolunteerPause() });
  const lim = st?.limits;
  const setLimit = (patch: Partial<RelayLimits>) => {
    if (!volunteerLedger()) return;
    try {
      // B3.4 DF-6: through the app floor (a minimum below 40 % is never applied).
      setVolunteerLimits(patch);
    } catch {
      return;
    }
    applyVolunteerSettingsToEngine();
    force((n) => n + 1);
  };

  const confirmStopAll = () =>
    Alert.alert(s.volStopAll, s.volStopAllConfirm, [
      { text: s3.cancel, style: 'cancel' },
      { text: s.volStopAll, style: 'destructive', onPress: () => { stopAllVolunteerRelaying(); force((n) => n + 1); } },
    ]);
  const confirmWithdraw = () =>
    Alert.alert(s.volWithdraw, s.volWithdrawConfirm, [
      { text: s3.cancel, style: 'cancel' },
      { text: s.volWithdraw, style: 'destructive', onPress: () => { withdrawConnectivityConsent(); force((n) => n + 1); } },
    ]);

  const chips = <T extends number | null>(value: T | undefined, options: readonly T[], label: (v: T) => string, onPick: (v: T) => void, testID: string) => (
    <View style={[styles.chips, rtl && styles.reverse]}>
      {options.map((o) => {
        const on = value === o;
        return (
          <TouchableOpacity key={String(o)} testID={`${testID}-${String(o)}`} onPress={() => onPick(o)} accessibilityRole="button" accessibilityState={{ selected: on }}
            style={[styles.chip, { borderColor: on ? C.gold : C.border, backgroundColor: on ? C.surfaceElevated : 'transparent' }]}>
            <Text style={[styles.chipTxt, { color: on ? C.gold : C.textSecondary }]} allowFontScaling>{label(o)}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  const usageRow = (title: string, value: string, sub?: string) => (
    <View style={styles.usageRow}>
      <Text style={[styles.label, { color: C.textSecondary, textAlign: align }]} allowFontScaling>{title}</Text>
      <Text style={[styles.value, { color: C.textPrimary, textAlign: align }]} allowFontScaling>{value}</Text>
      {sub ? <Text style={[styles.small, { color: C.textMuted, textAlign: align }]} allowFontScaling>{sub}</Text> : null}
    </View>
  );

  return (
    <View testID="volunteerRelayCard" style={[styles.card, { backgroundColor: C.surface, borderColor: C.border }]}>
      <View style={[styles.header, rtl && styles.reverse]}>
        <Ionicons name="git-network-outline" size={22} color={C.gold} />
        <Text accessibilityRole="header" style={[styles.title, { color: C.textPrimary, textAlign: align }]} allowFontScaling>{s.volTitle}</Text>
      </View>
      <View style={[styles.statusRow, rtl && styles.reverse]}>
        <View style={[styles.dot, { backgroundColor: lines.active ? C.emerald : C.textMuted }]} />
        <Text style={[styles.small, styles.flex, { color: C.textSecondary, textAlign: align }]} allowFontScaling>{lines.status}</Text>
      </View>
      <Text testID="volunteer-controlsOn" style={[styles.small, { color: C.textMuted, textAlign: align }]} allowFontScaling>
        {controlsOnLine(s, { groupRelay, community, helpGroups, emergency }, { gatewayHeld: !meshInternetBridgePermitted() })}
      </Text>

      {!lines.consented || consentAt === null ? (
        <>
          <Text style={[styles.small, { color: C.textSecondary, textAlign: align }]} allowFontScaling>{s.volNoConsent}</Text>
          <TouchableOpacity testID="volunteer-review" onPress={() => onReviewConsent()} accessibilityRole="button" style={[styles.btn, { backgroundColor: C.gold, borderColor: C.gold }]}>
            <Text style={[styles.btnTxt, { color: C.bg }]} allowFontScaling>{s.volGiveConsent}</Text>
          </TouchableOpacity>
        </>
      ) : null}

      <Text style={[styles.section, { color: C.gold, textAlign: align }]} allowFontScaling>{s.volToday}</Text>
      {usageRow(s.volMetered, lines.metered, lines.meteredRemaining)}
      {usageRow(s.volUnmetered, lines.unmetered)}
      {usageRow(s.volSos, lines.sos)}
      <Text style={[styles.small, { color: C.textMuted, textAlign: align }]} allowFontScaling>{s.volPersonalNote}</Text>

      {/* B3.4 RC: the four controls, with their saved choices and statuses, are in the relay section above (one place,
          no duplicate switches); this card keeps usage, limits, the BitChat carry, Stop All, review and withdrawal. */}
      {bitchatActive(flags) ? (
        <View style={[styles.toggleRow, rtl && styles.reverse]}>
          <View style={styles.flex}>
            <Text style={[styles.value, { color: C.textPrimary, textAlign: align }]} allowFontScaling>{s.volTunnel}</Text>
            <Text style={[styles.small, { color: C.textSecondary, textAlign: align }]} allowFontScaling>{s.volTunnelDesc}</Text>
          </View>
          <Switch
            testID="volunteer-tunnel"
            value={flags.bitchat.tunnel === true}
            onValueChange={(v) => {
              if (v && consentAt === null) return onReviewConsent('bitchatTunnel');
              useInteropStore.getState().setBitchatTunnel(v);
            }}
            accessibilityLabel={s.volTunnel}
          />
        </View>
      ) : null}

      {/* B3.3 item 10: hotspots / MiFi that Android reports as unmetered count against the daily limit when switched on. */}
      <View style={[styles.toggleRow, rtl && styles.reverse]}>
        <View style={styles.flex}>
          <Text style={[styles.value, { color: C.textPrimary, textAlign: align }]} allowFontScaling>{s.volTreatWifiMetered}</Text>
          <Text style={[styles.small, { color: C.textSecondary, textAlign: align }]} allowFontScaling>{s.volTreatWifiMeteredDesc}</Text>
        </View>
        <Switch
          testID="volunteer-treatWifiMetered"
          value={treatWifiMetered}
          onValueChange={(v) => useAppStore.getState().setTreatWifiAsMetered(v)}
          accessibilityLabel={s.volTreatWifiMetered}
        />
      </View>

      <Text style={[styles.section, { color: C.gold, textAlign: align }]} allowFontScaling>{s.volLimits}</Text>
      <Text style={[styles.label, { color: C.textSecondary, textAlign: align }]} allowFontScaling>{s.volLimitMetered}</Text>
      {chips(lim ? Math.round(lim.meteredDailyBytes / MB) : undefined, meteredChoicesForBuild(), (v) => `${v} MB`, (v) => setLimit({ meteredDailyBytes: v * MB }), 'limit-metered')}
      <Text style={[styles.label, { color: C.textSecondary, textAlign: align }]} allowFontScaling>{s.volLimitUnmetered}</Text>
      {chips(lim ? (lim.unmeteredDailyBytes === null ? null : Math.round(lim.unmeteredDailyBytes / MB)) : undefined, UNMETERED_CHOICES_MB, (v) => (v === null ? s.volUnlimited : formatBytes(v * MB)), (v) => setLimit({ unmeteredDailyBytes: v === null ? null : v * MB }), 'limit-unmetered')}
      <Text style={[styles.label, { color: C.textSecondary, textAlign: align }]} allowFontScaling>{s.volLimitBattery}</Text>
      {chips(lim?.minBatteryPct, BATTERY_CHOICES_PCT, (v) => `${v} %`, (v) => setLimit({ minBatteryPct: v }), 'limit-battery')}
      <Text style={[styles.label, { color: C.textSecondary, textAlign: align }]} allowFontScaling>{s.volLimitSos}</Text>
      {chips(lim ? Math.round(lim.sosMeteredDailyBytes / MB) : undefined, SOS_CHOICES_MB, (v) => `${v} MB`, (v) => setLimit({ sosMeteredDailyBytes: v * MB }), 'limit-sos')}
      <TouchableOpacity testID="volunteer-resetLimits" onPress={() => { volunteerLedger()?.resetLimits(); applyVolunteerSettingsToEngine(); force((n) => n + 1); }} accessibilityRole="button" style={styles.link}>
        <Text style={[styles.linkTxt, { color: C.textSecondary, textAlign: align }]} allowFontScaling>{s.volReset}</Text>
      </TouchableOpacity>

      {lines.stopped ? (
        <>
          <Text style={[styles.small, { color: C.textSecondary, textAlign: align }]} allowFontScaling>{s.volStopped}</Text>
          <TouchableOpacity testID="volunteer-resume" onPress={() => { resumeVolunteerRelaying(); force((n) => n + 1); }} accessibilityRole="button" style={[styles.btn, { borderColor: C.emerald }]}>
            <Text style={[styles.btnTxt, { color: C.emerald }]} allowFontScaling>{s.volResume}</Text>
          </TouchableOpacity>
        </>
      ) : (
        <TouchableOpacity testID="volunteer-stopAll" onPress={confirmStopAll} accessibilityRole="button" accessibilityLabel={s.volStopAll} style={[styles.btn, { borderColor: C.danger, backgroundColor: C.danger }]}>
          <Text style={[styles.btnTxt, { color: '#FFFFFF' }]} allowFontScaling>{s.volStopAll}</Text>
        </TouchableOpacity>
      )}
      <TouchableOpacity testID="volunteer-reviewChoices" onPress={() => onReviewConsent()} accessibilityRole="button" style={styles.link}>
        <Text style={[styles.linkTxt, { color: C.gold, textAlign: align }]} allowFontScaling>{s.volReview}</Text>
      </TouchableOpacity>
      {consentAt !== null ? (
        <TouchableOpacity testID="volunteer-withdraw" onPress={confirmWithdraw} accessibilityRole="button" style={styles.link}>
          <Text style={[styles.linkTxt, { color: C.danger, textAlign: align }]} allowFontScaling>{s.volWithdraw}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 10, marginBottom: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  reverse: { flexDirection: 'row-reverse' },
  title: { fontSize: 17, fontWeight: '700', flex: 1 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  flex: { flex: 1 },
  section: { fontSize: 13, fontWeight: '700', marginTop: 6, letterSpacing: 0.3 },
  usageRow: { gap: 2 },
  label: { fontSize: 13 },
  value: { fontSize: 15, fontWeight: '600' },
  small: { fontSize: 12 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  chipTxt: { fontSize: 13, fontWeight: '600' },
  btn: { minHeight: 48, borderWidth: 1, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, marginTop: 4 },
  btnTxt: { fontSize: 15, fontWeight: '700', textAlign: 'center' },
  link: { minHeight: 40, justifyContent: 'center' },
  linkTxt: { fontSize: 14, fontWeight: '600' },
});
