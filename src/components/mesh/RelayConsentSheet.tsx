/**
 * B3.2 (owner clarification 2026-12-02), evolved from the step-3 (B3.1) RelayConsentSheet and RelayKeepPrompt (no
 * duplicate): the first-time connectivity consent screen.
 * - Every connectivity and relay toggle the user never chose is shown ON as a proposed preference; a saved explicit
 *   choice is shown as saved (B3.3); the user can switch any off before 'Agree & Continue'.
 * - It discloses community forwarding, battery use, storage use and possible mobile-data charges, and the volunteer
 *   limits. Nothing volunteer runs before 'Agree & Continue'.
 * - 'Not now' or closing the first-time screen means no volunteer forwarding and no public network; the user's own
 *   messaging keeps working, and it is not asked again (Settings can open it any time).
 * - It never turns Bluetooth or Wi-Fi on and asks for no permission.
 * - B3.4 (owner decision 2026-12-03, relay consent CORRECTED): the helping section shows the four independent controls
 *   (Offline group relay, Offline community relay, Internet gateway, Emergency relay), each proposed ON until the user
 *   chose, none forwarded before Agree. Sub-options (group mailbox, Smart Courier, charging station, BitChat for others)
 *   sit under their control and can be switched only while it is on. The screen never says any of them is compulsory.
 * RelayKeepPrompt (mounted once above the tabs) shows it to new installs right after onboarding and once to existing
 * installs that never chose. RelayConsentSheet opens it from Settings and the range notice.
 */
import React, { useEffect, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { isRtlLanguage } from '@/i18n/translations';
import { connectivityStrings, type ConsentToggleKey } from '@/i18n/connectivityStrings';
import { agreeConnectivityConsent, consentSheetSeed, declineConnectivityConsent, type AllConsentChoices } from '@/features/connectivity/connectivityConsent';
import { normalizeChoices } from '@/features/connectivity/consentChoices';
import { meshInternetBridgePermitted } from '@/config/bridge';
import { b34pStrings } from '@/i18n/b34pStrings';

const SECTIONS: { title: 'consentSectionOwn' | 'consentSectionHelp' | 'consentSectionPublic'; keys: ConsentToggleKey[] }[] = [
  { title: 'consentSectionOwn', keys: ['ownBridge', 'mobileData'] },
  { title: 'consentSectionHelp', keys: ['groupRelay', 'mailbox', 'community', 'courier', 'station', 'helpGroups', 'bitchatTunnel', 'emergency'] },
  { title: 'consentSectionPublic', keys: ['bitchat', 'nostr'] },
];

/** B3.4: a sub-option is indented under its control and can be switched only while the control (and its needs) is on. */
const SUB_OPTION_PARENT: Partial<Record<ConsentToggleKey, (c: AllConsentChoices) => boolean>> = {
  mailbox: (c) => c.groupRelay,
  courier: (c) => c.community,
  station: (c) => c.community && c.courier,
  bitchatTunnel: (c) => c.bitchat && c.helpGroups,
};

const DISCLOSURE_ICONS = ['git-network-outline', 'battery-half-outline', 'folder-outline', 'cellular-outline', 'person-outline', 'bluetooth-outline', 'lock-closed-outline'] as const;


export function ConnectivityConsentSheet({ visible, mode, request, onClose }: {
  visible: boolean;
  /** 'first': the one-time screen (closing = Not now = declined). 'settings': opened by the user (closing changes nothing). */
  mode: 'first' | 'settings';
  /** B3.3: the switch the user tapped to turn on (proposed ON); otherwise every switch shows the saved choice. */
  request?: ConsentToggleKey;
  onClose: (agreed: boolean) => void;
}) {
  const language = useAppStore((s) => s.language);
  const s = connectivityStrings(language);
  const rtl = isRtlLanguage(language);
  const align = rtl ? 'right' : 'left';
  const C = PlatinumTheme.colors;
  const bridgeHeld = !meshInternetBridgePermitted();
  // B3.3 (device F1): the first-time screen and the Review sheet seed the same way (consentSheetSeed).
  const [choices, setChoices] = useState<AllConsentChoices>(() => consentSheetSeed(request));
  useEffect(() => {
    if (visible) setChoices(consentSheetSeed(request));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const agree = () => {
    agreeConnectivityConsent(normalizeChoices(choices));
    onClose(true);
  };
  const notNow = () => {
    if (mode === 'first') declineConnectivityConsent();
    else useAppStore.getState().setRelayAdviceDismissed(true); // step-3 rule: 'Not now' is an answer for the relay tip
    onClose(false);
  };
  const set = (k: ConsentToggleKey, v: boolean) => setChoices((c) => normalizeChoices({ ...c, [k]: v }));

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={notNow} statusBarTranslucent>
      <View style={styles.scrim}>
        <View testID="connectivityConsent" accessibilityViewIsModal style={[styles.card, { backgroundColor: C.surface, borderColor: C.border }]}>
          <ScrollView contentContainerStyle={styles.body}>
            <View style={[styles.icon, { backgroundColor: C.surfaceElevated }, rtl && styles.selfEnd]}>
              <Ionicons name="git-network-outline" size={26} color={C.gold} />
            </View>
            <Text accessibilityRole="header" style={[styles.title, { color: C.textPrimary, textAlign: align }]} allowFontScaling>{s.consentTitle}</Text>
            <Text style={[styles.text, { color: C.textSecondary, textAlign: align }]} allowFontScaling>{s.consentIntro}</Text>
            {s.consentDisclosures.map((p, i) => (
              <View key={p} style={[styles.point, rtl && styles.reverse]}>
                <Ionicons name={DISCLOSURE_ICONS[i] ?? 'information-circle-outline'} size={18} color={C.emerald} />
                <Text style={[styles.text, styles.flex, { color: C.textPrimary, textAlign: align }]} allowFontScaling>{p}</Text>
              </View>
            ))}
            {SECTIONS.map((sec) => (
              <View key={sec.title} style={[styles.section, { borderColor: C.border }]}>
                <Text style={[styles.sectionTitle, { color: C.gold, textAlign: align }]} allowFontScaling>{s[sec.title]}</Text>
                {sec.keys.map((k) => (
                  <View key={k} style={[styles.toggleRow, rtl && styles.reverse, SUB_OPTION_PARENT[k] ? (rtl ? styles.subRowRtl : styles.subRow) : null]}>
                    <View style={styles.flex}>
                      <Text style={[styles.toggleLabel, { color: C.textPrimary, textAlign: align }]} allowFontScaling>{s.toggleLabel[k]}</Text>
                      <Text style={[styles.toggleDesc, { color: C.textSecondary, textAlign: align }]} allowFontScaling>{s.toggleDesc[k]}</Text>
                      {/* B3.4 GW / RC: under the release security hold the choice is saved but internet relaying cannot run in
                          this version; the screen says so instead of implying it is running. */}
                      {bridgeHeld && (k === 'ownBridge' || k === 'helpGroups') ? (
                        <Text testID={`consent-hold-${k}`} style={[styles.toggleDesc, { color: C.textMuted, textAlign: align }]} allowFontScaling>{b34pStrings(language).holdExplain}</Text>
                      ) : null}
                    </View>
                    <Switch
                      testID={`consent-toggle-${k}`}
                      value={choices[k]}
                      disabled={SUB_OPTION_PARENT[k] ? !SUB_OPTION_PARENT[k]!(choices) : false}
                      onValueChange={(v) => set(k, v)}
                      accessibilityLabel={s.toggleLabel[k]}
                    />
                  </View>
                ))}
              </View>
            ))}
          </ScrollView>
          <View style={styles.actions}>
            <TouchableOpacity testID="connectivityConsent-agree" accessibilityRole="button" accessibilityLabel={s.consentAgree} onPress={agree} style={[styles.btn, { backgroundColor: C.gold, borderColor: C.gold }]}>
              <Text style={[styles.btnTxt, { color: C.bg }]} allowFontScaling>{s.consentAgree}</Text>
            </TouchableOpacity>
            <TouchableOpacity testID="connectivityConsent-notNow" accessibilityRole="button" accessibilityLabel={s.consentNotNow} onPress={notNow} style={[styles.btn, { borderColor: C.border }]}>
              <Text style={[styles.btnTxt, { color: C.textPrimary }]} allowFontScaling>{s.consentNotNow}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/**
 * Opened by the user (Settings Review, a Settings switch, the range notice). B3.3: seeded from the saved choices; only
 * `request`, the switch the user tapped to turn on, is proposed ON.
 */
export function RelayConsentSheet({ visible, request, onClose }: { visible: boolean; request?: ConsentToggleKey; onClose: (agreed: boolean) => void }) {
  return <ConnectivityConsentSheet visible={visible} mode="settings" request={request} onClose={onClose} />;
}

/**
 * One-time screen, mounted once above the tabs: new installs right after onboarding, and existing installs that never
 * chose (including those step 3 parked for its keep question) after the update.
 */
export function RelayKeepPrompt() {
  const pending = useAppStore((st) => st.connectivityPrompt === 'pending');
  const onboarded = useAppStore((st) => st.onboardingComplete);
  const hydrated = useAppStore.persist?.hasHydrated?.() ?? true;
  return <ConnectivityConsentSheet visible={pending && onboarded && hydrated} mode="first" onClose={() => undefined} />;
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 16 },
  card: { borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, maxHeight: '92%', overflow: 'hidden' },
  body: { padding: 22, gap: 12 },
  icon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  selfEnd: { alignSelf: 'flex-end' },
  title: { fontSize: 20, fontWeight: '700' },
  text: { fontSize: 14 },
  point: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  reverse: { flexDirection: 'row-reverse' },
  flex: { flex: 1 },
  section: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, gap: 10 },
  sectionTitle: { fontSize: 13, fontWeight: '700', letterSpacing: 0.3 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  subRow: { paddingLeft: 16 },
  subRowRtl: { paddingRight: 16 },
  toggleLabel: { fontSize: 15, fontWeight: '600' },
  toggleDesc: { fontSize: 12, marginTop: 2 },
  actions: { paddingHorizontal: 22, paddingBottom: 18, paddingTop: 8, gap: 10 },
  btn: { minHeight: 48, borderWidth: 1, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  btnTxt: { fontSize: 15, fontWeight: '700', textAlign: 'center' },
});
