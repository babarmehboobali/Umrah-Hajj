import { AccountStatusLabel } from '@/features/technicalReports/ReportProblem';
import { manualReportsEnabled } from '@/features/technicalReports/runtime';
import { AlertsSettings } from '@/settings/AlertsSettings';
import { UMESH_SETTINGS_VISIBLE } from '@/umesh/flags';
import { umeshStrings } from '@/umesh/strings';
import { VisibilityPicker } from '@/components/mesh/VisibilityPicker';
import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Switch,
  Linking,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { NetworkCenterCard } from '@/components/mesh/NetworkCenterCard';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { SettingsHub } from '@/settings/SettingsHub';
import { EmergencyNumbersCard } from '@/features/emergency/EmergencyNumbersCard';
import { parseSettingsSection } from '@/settings/settingsTree';
import { tree140 } from '@/i18n/settingsTree140';
import Constants from 'expo-constants';
import { v116T } from '@/i18n/v116';
import { ThemePicker } from '@/features/themes/ThemePicker';
import { openShareInternetSettings } from '@/features/bridge/shareInternet';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { usePlatinum } from '@/theme/usePlatinum';
import { SMARTPATH_ENGINE_ENABLED } from '@/config/featureFlags';
import { Ionicons } from '@/components/ui/Icon';
import { useAppStore } from '@/store/useAppStore';
import { recitationClaim, recitationRecordingsBundled } from '@/features/dua/recitationClaims';
import { audioVoiceEngine } from '@/engines/AudioVoiceEngine';
import { useVaultStore } from '@/store/useVaultStore';
import { t, isRtlLanguage } from '@/i18n/translations';
import { closeUtilityFlow, isPrivacyOptionsRequired, showPrivacyOptions } from '@/ads';
import { billing } from '@/engines/BillingEngine';
import { RemoveAdsCard } from '@/components/ads/RemoveAdsCard';
import { BannerAdSlot } from '@/components/ads/BannerAdSlot';
import { LEGAL_LINKS, SUPPORT_EMAIL } from '@/config/legal';
import { LanguagePicker } from '@/components/LanguagePicker';
import { LANGUAGE_ENGLISH_NAMES } from '@/i18n/languageNames';
import { VoiceTestRow } from '@/features/settings/VoiceTestRow';
import { WalkieSettingsBlock } from '@/components/WalkieSettingsBlock';
import { VoiceCaptionSettings } from '@/features/settings/VoiceCaptionSettings';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { RelayConsentSheet } from '@/components/mesh/RelayConsentSheet';
import type { ConsentToggleKey } from '@/i18n/connectivityStrings';
import { VolunteerRelayCard } from '@/components/mesh/VolunteerRelayCard';
import { RelayControlsSection } from '@/components/mesh/RelayControlsSection';
import { liveRelayControlStatus, relayUiOnline } from '@/features/connectivity/relayControlStatus';
import { b34pStrings } from '@/i18n/b34pStrings';
import { volunteerEnvironment } from '@/mesh/relayAccounting/volunteerLedger';
import { useVolunteerStopped } from '@/hooks/useVolunteerStopped';
import { meshInternetBridgePermitted } from '@/config/bridge';
import { notifPrivacyStrings } from '@/features/chat/notifPrivacy';
import { step3Strings } from '@/i18n/step3Strings';
import { openMemberProfile } from '@/features/profile/useMemberSheetStore';
import { openStoreListing } from '@/features/review/inAppReview';
import { filesStrings } from '@/features/files/filesStrings';

export default function SettingsModal() {
  usePlatinum();
  const styles = makeStyles();
  const app = useAppStore();
  const strings = t(app.language);
  const params = useLocalSearchParams<{ section?: string }>();
  const sec = parseSettingsSection(params.section);
  const tr = tree140(app.language);
  const [relayConsentOpen, setRelayConsentOpen] = useState(false);
  // B3.3: the switch the user tapped to turn on (proposed ON); the Review button passes none (saved choices only).
  const [consentRequest, setConsentRequest] = useState<ConsentToggleKey | undefined>(undefined);
  const openConsent = (request?: ConsentToggleKey) => {
    setConsentRequest(request);
    setRelayConsentOpen(true);
  };
  const [advancedOpen, setAdvancedOpen] = useState(true); // t615u design board: the Mesh & Connectivity toggles are shown directly
  const rtl = isRtlLanguage(app.language);
  // B3.4 RC: the internet bridge switch (own messages) and the community relay switch moved out of Advanced into the
  // one relay section (RelayControlsSection), with their statuses. The sub-options left in Advanced (charging station,
  // group mailbox) show the saved choice and the status of the control they belong to (Stop All included).
  const volunteerStopped = useVolunteerStopped();
  const bridgeStatusNow = useMeshLinkStore((st) => st.bridgeStats?.status ?? null);
  const relayEnv = { online: relayUiOnline(bridgeStatusNow, volunteerEnvironment().netClass), securityHold: !meshInternetBridgePermitted(), personalInternetOn: app.internetBridgeEnabled === true };
  const b34 = b34pStrings(app.language);
  const subOptionStatus = (parent: 'groupRelay' | 'communityRelay') => {
    void volunteerStopped; // re-render on Stop All / Resume
    const { status } = liveRelayControlStatus(parent, relayEnv);
    return `${b34.statusLabel}: ${b34.status[status]}`;
  };
  const entitlement = useVaultStore((v) => v.entitlement);
  const [privacyRequired, setPrivacyRequired] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const version = Constants.expoConfig?.version ?? '11.1.0';

  useEffect(() => {
    void isPrivacyOptionsRequired().then(setPrivacyRequired).catch(() => setPrivacyRequired(false));
  }, []);

  const close = () => {
    router.back();
    closeUtilityFlow();
  };

  const restore = async () => {
    setRestoring(true);
    const tier = await billing.restore();
    setRestoring(false);
    if (tier === null) {
      Alert.alert(strings.settingsRestore, strings.settingsRestoreOfflineError);
      return;
    }
    useVaultStore.getState().setEntitlement(tier);
    Alert.alert(
      strings.settingsRestore,
      tier === 'free' ? strings.settingsRestoreNoneFound : strings.settingsRestoreSuccess
    );
  };

  const linkMembers = useMeshLinkStore((st) => st.members);
  const Row = ({ label, onPress, right, testID }: { label: string; onPress?: () => void; right?: React.ReactNode; testID?: string }) => (
    <TouchableOpacity
      testID={testID}
      style={[styles.row, rtl && styles.rowReverse]}
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={label}
    >
      <Text style={[styles.rowTxt, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
        {label}
      </Text>
      {right}
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={[styles.head, rtl && styles.rowReverse]}>
          <View style={styles.headCopy}>
            <Text style={[styles.title, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling accessibilityRole="header">
              {sec ? tr.secTitle[sec] : strings.settingsTitle}
            </Text>
            {sec ? <Text style={[styles.description, { textAlign: rtl ? 'right' : 'left' }]}>{tr.secSub[sec]}</Text> : null}
          </View>
          <TouchableOpacity
            onPress={close}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel={strings.done}
            hitSlop={10}
          >
            <Text style={styles.close} allowFontScaling>
              {strings.done}
            </Text>
          </TouchableOpacity>
        </View>
        {!sec ? <SettingsHub bottomPad={24} embedded /> : null}

        {sec === 'profile' ? (
          <>
            {manualReportsEnabled && <AccountStatusLabel />}
            <View style={styles.card}>
          <Row
            label={strings.profileSheetMyTitle}
            onPress={() => openMemberProfile('self')}
            right={<Ionicons name="person-circle-outline" size={22} color={PlatinumTheme.colors.textSecondary} />}
          />
<Row label={tr.editProfile} onPress={() => router.push('/(modals)/profile-setup' as never)} right={<Ionicons name="create-outline" size={22} color={PlatinumTheme.colors.textSecondary} />} />
<Row label={tr.myQr} onPress={() => router.push({ pathname: '/(modals)/profile-setup', params: { showQr: '1' } } as never)} right={<Ionicons name="qr-code-outline" size={22} color={PlatinumTheme.colors.textSecondary} />} />
<Row label={tr.emergencyCard} onPress={() => router.push('/(modals)/sos-lost-card' as never)} right={<Ionicons name="alert-circle-outline" size={22} color={PlatinumTheme.colors.textSecondary} />} />
<Row label={tr.medicalCard} onPress={() => router.push('/(modals)/medical-card' as never)} right={<Ionicons name="medkit-outline" size={22} color={PlatinumTheme.colors.textSecondary} />} />
          <Row
            label={v116T(app.language).backupTitle}
            onPress={() => router.push('/(modals)/backup')}
            right={<Ionicons name="key-outline" size={22} color={PlatinumTheme.colors.textSecondary} />}
          />
</View>
          </>
        ) : null}

        {sec === 'privacy' ? (
          <>
                    <View style={styles.card}>
          <View style={{ padding: 12 }}>
            <VisibilityPicker />
          </View>
        </View>
            <View style={styles.card}>
          <Row
            label={strings.settingsPrivacyReadReceipts}
            right={
              <Switch
                value={app.privacyReadReceipts ?? true}
                onValueChange={app.setPrivacyReadReceipts}
                accessibilityLabel={strings.settingsPrivacyReadReceipts}
              />
            }
          />
          <Row
            label={strings.settingsPrivacyOnline}
            right={
              <Switch
                value={app.privacyOnlineStatus ?? true}
                onValueChange={app.setPrivacyOnlineStatus}
                accessibilityLabel={strings.settingsPrivacyOnline}
              />
            }
          />
<Row label={tr.blockedAndFriends} onPress={() => router.push('/(modals)/friends' as never)} right={<Ionicons name="people-outline" size={22} color={PlatinumTheme.colors.textSecondary} />} />
</View>
          </>
        ) : null}

        {sec === 'connections' ? (
          <>
            <Text style={[styles.section, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
              {strings.rangeSectionTitle}
            </Text>
            {/* B3.4 RC: one accessible section: own internet messages, then the four volunteer controls with statuses. */}
            <RelayControlsSection onReviewConsent={(request) => openConsent(request)} />
            <View style={styles.card}>
          <NetworkCenterCard compact />
<Row label={tr.connectionStatus} onPress={() => router.push('/(modals)/connection-status' as never)} right={<Ionicons name="wifi-outline" size={22} color={PlatinumTheme.colors.textSecondary} />} />
{UMESH_SETTINGS_VISIBLE ? <Row label={umeshStrings(app.language).title} onPress={() => router.push('/(modals)/network-participation' as never)} /> : null}
{UMESH_SETTINGS_VISIBLE ? <Row label={umeshStrings(app.language).diagTitle} onPress={() => router.push('/(modals)/mesh-diagnostics' as never)} /> : null}
<Row label={tr.radioDiagnostics} onPress={() => router.push('/(modals)/radio-diagnostics' as never)} right={<Ionicons name="pulse-outline" size={22} color={PlatinumTheme.colors.textSecondary} />} />
<Row label={tr.permissionsGuide} onPress={() => router.push('/(modals)/permissions-guide' as never)} right={<Ionicons name="battery-charging-outline" size={22} color={PlatinumTheme.colors.textSecondary} />} />
          <Row
            label={strings.linkedNetTitle}
            onPress={() => router.push('/(modals)/linked-networks')}
            right={<Ionicons name="git-network-outline" size={22} color={PlatinumTheme.colors.emerald} />}
          />
</View>
            {/* B3.2: actual volunteer data use, limits, Stop All, consent review and withdrawal. */}
            <VolunteerRelayCard onReviewConsent={(request) => openConsent(request)} />
            <TouchableOpacity testID="settings-advanced-toggle" onPress={() => setAdvancedOpen((v) => !v)} style={[styles.advToggle, rtl && styles.rowReverse]} accessibilityRole="button" accessibilityState={{ expanded: advancedOpen }} accessibilityLabel={tr.advanced}>
              <Text style={styles.advTxt} allowFontScaling>{tr.advanced}</Text>
              <Ionicons name={advancedOpen ? 'chevron-up' : 'chevron-down'} size={20} color={PlatinumTheme.colors.gold} />
            </TouchableOpacity>
            {advancedOpen ? (
              <>
                <Text style={[styles.emptyTrustedTxt, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>{tr.advancedHint}</Text>
                <View style={styles.card}>
          {/* B3.4 RC: the community relay switch is the Offline community relay control in the relay section (no duplicate). */}
          {/* §99 step 3, A10 (U054): powered relay station; needs relay + courier consent, confirmed before it turns on. */}
          <Row
            label={step3Strings(app.language).stationTitle}
            right={
              <Switch
                value={app.stationMode === true}
                disabled={app.stationMode !== true && !(app.communityRelayEnabled && app.friendCourierRelayEnabled)}
                onValueChange={(v) => {
                  const s3 = step3Strings(app.language);
                  if (!v) {
                    app.setStationMode(false);
                    p2pMeshController.refreshStationPolicy();
                    return;
                  }
                  Alert.alert(s3.stationTitle, s3.stationConfirm, [
                    { text: s3.cancel, style: 'cancel' },
                    { text: s3.stationConfirmYes, onPress: () => { useAppStore.getState().setStationMode(true); p2pMeshController.refreshStationPolicy(); } },
                  ]);
                }}
                accessibilityLabel={step3Strings(app.language).stationTitle}
              />
            }
          />
          <Text style={[styles.emptyTrustedTxt, { paddingBottom: 10, textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
            {app.communityRelayEnabled && app.friendCourierRelayEnabled ? step3Strings(app.language).stationDesc : `${step3Strings(app.language).stationDesc} ${step3Strings(app.language).stationNeedsRelay}`}
          </Text>
          {app.stationMode === true ? (
            <Text testID="settings-station-status" style={[styles.emptyTrustedTxt, { paddingBottom: 10, textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
              {subOptionStatus('communityRelay')}
            </Text>
          ) : null}
          {/* B3.4 RC: 'Internet for my own messages' (the internet bridge) and its mobile data choice are in the relay section. */}
          <Row
            label={v116T(app.language).mailboxTitle}
            right={
              <Switch
                value={app.groupMailbox === true}
                onValueChange={(v) => {
                  // B3.2: keeping other members' frames is volunteer carriage; switching it on needs the consent.
                  // B3.4: and Offline group relay (the screen proposes it with the mailbox).
                  if (v && (app.connectivityConsentAt === null || app.groupRelayEnabled !== true)) openConsent('mailbox');
                  else app.setGroupMailbox(v);
                }}
                accessibilityLabel={v116T(app.language).mailboxTitle}
              />
            }
          />
          <Text style={[styles.emptyTrustedTxt, { paddingBottom: 10, textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
            {v116T(app.language).mailboxSub}
          </Text>
          {app.groupMailbox === true ? (
            <Text testID="settings-mailbox-status" style={[styles.emptyTrustedTxt, { paddingBottom: 10, textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
              {subOptionStatus('groupRelay')}
            </Text>
          ) : null}
</View>
              </>
            ) : null}
          </>
        ) : null}

        {sec === 'notifications' ? (
          <>
                    <AlertsSettings />
            <View style={styles.card}>
          <Row
            label={notifPrivacyStrings(app.language).hideContent}
            right={
              <Switch
                value={app.notifPrivate === true}
                onValueChange={app.setNotifPrivate}
                accessibilityLabel={notifPrivacyStrings(app.language).hideContent}
              />
            }
          />
          <Text style={[styles.emptyTrustedTxt, { paddingBottom: 10, textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
            {notifPrivacyStrings(app.language).hideContentDesc}
          </Text>
          <Row
            label={strings.quietModeBadge}
            right={<Switch value={app.quietMode} onValueChange={app.toggleQuietMode} />}
          />
          <Text style={[styles.rowTxt, { paddingTop: 8, textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
            {strings.lostAlertTitle}
          </Text>
          <ChipRow
            rtl={rtl}
            value={app.lostAlertMode}
            options={[
              { v: 'auto', label: strings.lostAlertAuto },
              { v: 'on', label: strings.lostAlertOn },
              { v: 'off', label: strings.lostAlertOff },
            ]}
            onChange={(v) => app.setLostAlert({ lostAlertMode: v as 'auto' | 'on' | 'off' })}
          />
          {app.lostAlertMode !== 'off' ? (
            <>
              <Text style={[styles.emptyTrustedTxt, { paddingTop: 6, textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
                {strings.lostAlertDistance}
              </Text>
              <ChipRow
                rtl={rtl}
                value={String(app.lostAlertDistanceM)}
                options={[100, 300, 500, 1000].map((m) => ({ v: String(m), label: `${m} m` }))}
                onChange={(v) => app.setLostAlert({ lostAlertDistanceM: Number(v) })}
              />
              <Text style={[styles.emptyTrustedTxt, { paddingTop: 6, textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
                {strings.lostAlertSilentLabel}
              </Text>
              <ChipRow
                rtl={rtl}
                value={String(app.lostAlertSilentMin)}
                options={[5, 10, 20, 30].map((m) => ({ v: String(m), label: strings.lostAlertMinutes.replace('{n}', String(m)) }))}
                onChange={(v) => app.setLostAlert({ lostAlertSilentMin: Number(v) })}
              />
            </>
          ) : null}
          <Text style={[styles.emptyTrustedTxt, { paddingVertical: 8, textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
            {strings.lostAlertHint}
          </Text>
</View>
          </>
        ) : null}

        {sec === 'walkie' ? (
          <>
                    <Text style={[styles.section, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
          {strings.settingsVoiceSection}
        </Text>
        <VoiceTestRow strings={strings} rtl={rtl} />
                    <WalkieSettingsBlock />
                    <VoiceCaptionSettings />
            <View style={styles.card}>
          <Row
            label={strings.autoPlayRadio}
            right={<Switch value={app.autoPlayWalkieTalkie} onValueChange={app.toggleAutoPlayWalkieTalkie} />}
          />
          <Row
            label={strings.pocketCompLabel}
            right={
              <Switch
                value={(app.pocketOffsetDb ?? 0) > 0}
                onValueChange={(v) => app.setPocketOffsetDb(v ? 7.5 : 0)}
                accessibilityLabel={strings.pocketCompLabel}
              />
            }
          />
          <Text style={[styles.emptyTrustedTxt, { paddingBottom: 8, textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
            {strings.pocketCompHint}
          </Text>
</View>
          </>
        ) : null}

        {sec === 'appearance' ? (
          <>
                    <Text style={[styles.section, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
          {strings.themeTitle}
        </Text>
        <ThemePicker strings={strings} rtl={rtl} />
                    <Text style={[styles.section, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
          {strings.pilgrimageMode} / {strings.everydayMode}
        </Text>
            <View style={styles.card}>
          <Row
            label={strings.pilgrimageMode}
            right={
              <Switch
                value={app.appMode === 'pilgrimage'}
                onValueChange={(v) => app.setAppMode(v ? 'pilgrimage' : 'everyday')}
              />
            }
          />
          <Row
            label={strings.elderlyTitle}
            right={<Switch value={app.elderlyMode} onValueChange={app.setElderlyMode} />}
          />
          <Row
            label={strings.elderlyAutoPlayGroupLabel}
            right={<Switch value={app.elderlyAutoPlayGroup !== false} onValueChange={app.setElderlyAutoPlayGroup} />}
          />
          <Row
            label={strings.elderlyReadAloudLabel}
            right={<Switch value={app.elderlyReadAloud !== false} onValueChange={app.setElderlyReadAloud} />}
          />
          <Row
            label={strings.settingsElderlyAutoPlayTrusted}
            right={<Switch value={app.elderlyAutoPlayTrusted} onValueChange={app.setElderlyAutoPlayTrusted} />}
          />
          {app.elderlyAutoPlayTrusted ? (
            <View style={[styles.trustedWrap, rtl && styles.rowReverse]}>
              {Object.values(linkMembers).length === 0 ? (
                <Text
                  style={[styles.emptyTrustedTxt, { textAlign: rtl ? 'right' : 'left' }]}
                  allowFontScaling
                >
                  {strings.settingsNoGroupMembersHeard}
                </Text>
              ) : null}
              {Object.values(linkMembers).map((m) => {
                const on = app.trustedMemberIds.includes(m.memberId);
                return (
                  <TouchableOpacity
                    key={m.memberId}
                    onPress={() => app.toggleTrustedMember(m.memberId)}
                    style={[styles.trustedChip, on && styles.trustedChipOn]}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={m.name}
                  >
                    <Text style={[styles.trustedChipTxt, on && styles.trustedChipTxtOn]} allowFontScaling>
                      {on ? `${strings.settingsTrustedCheckmark} ` : ''}
                      {m.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}
</View>
          </>
        ) : null}

        {sec === 'language' ? (
          <>
                    <LanguagePicker value={app.language} onChange={app.setLanguage} />
          </>
        ) : null}

        {sec === 'battery' ? (
          <>
            <View style={styles.card}>
          <Row
            label={strings.shareInternetTitle}
            onPress={() => void openShareInternetSettings()}
            right={<Ionicons name="share-social-outline" size={22} color={PlatinumTheme.colors.textSecondary} />}
          />
          <Text style={[styles.emptyTrustedTxt, { paddingBottom: 10, textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
            {strings.shareInternetHint}
          </Text>
          <Row
            label={strings.batterySaverLabel}
            right={
              <Switch
                value={app.batterySaverEnabled !== false}
                onValueChange={(v) => {
                  app.setBatterySaverEnabled(v);
                  p2pMeshController.setBatterySaver(v);
                }}
                accessibilityLabel={strings.batterySaverLabel}
              />
            }
          />
          <Text style={[styles.emptyTrustedTxt, { paddingBottom: 10, textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
            {strings.batterySaverHint}
          </Text>
          {/* §99 step 3, A8 (U006): continuity mode pauses only the big-file stream; text, voice, photos and SOS never wait. */}
          <Row
            label={step3Strings(app.language).continuityTitle}
            right={
              <Switch
                value={app.continuityMode === true}
                onValueChange={app.setContinuityMode}
                accessibilityLabel={step3Strings(app.language).continuityTitle}
              />
            }
          />
          <Text style={[styles.emptyTrustedTxt, { paddingBottom: 10, textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
            {step3Strings(app.language).continuityDesc}
          </Text>
</View>
          </>
        ) : null}

        {sec === 'storage' ? (
          <>
            <View style={styles.card}>
          <Row
            label={v116T(app.language).backupTitle}
            onPress={() => router.push('/(modals)/backup')}
            right={<Ionicons name="key-outline" size={22} color={PlatinumTheme.colors.textSecondary} />}
          />
          {/* UI register item 4: transfers list, called "Files" in Hajj. */}
          <Row
            testID="settings-files"
            label={filesStrings(app.language).openEntry}
            onPress={() => router.push('/(modals)/files' as never)}
            right={<Ionicons name="folder-open-outline" size={22} color={PlatinumTheme.colors.textSecondary} />}
          />
</View>
            <Text style={[styles.emptyTrustedTxt, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>{tr.storageInfo}</Text>
          </>
        ) : null}

        {sec === 'ads' ? (
          <>
                    <RemoveAdsCard />
                    <View style={styles.card}>
          <Row
            label={strings.settingsTripPass}
            onPress={() => router.push('/(modals)/trip-pass')}
            right={
              <Text style={styles.val} allowFontScaling>
                {entitlement === 'free' ? strings.settingsAdsOn : strings.settingsNoAds}
              </Text>
            }
          />
          <Row
            label={strings.settingsRestore}
            onPress={() => void restore()}
            right={restoring ? <ActivityIndicator color={PlatinumTheme.colors.gold} /> : undefined}
          />
          {privacyRequired ? (
            <Row label={strings.settingsPrivacyOptions} onPress={() => void showPrivacyOptions()} />
          ) : null}
        </View>
          </>
        ) : null}

        {sec === 'help' ? (
          <>
            <EmergencyNumbersCard />
            <View style={styles.card}>
<Row label={tr.helpStart} onPress={() => router.push('/(modals)/permissions-guide' as never)} right={<Ionicons name="help-buoy-outline" size={22} color={PlatinumTheme.colors.textSecondary} />} />
          <Row
            label={strings.rateAppLabel}
            onPress={() => void openStoreListing()}
            right={<Ionicons name="star-outline" size={22} color={PlatinumTheme.colors.textSecondary} />}
          />
          <Row label={strings.settingsPrivacy} onPress={() => void Linking.openURL(LEGAL_LINKS.privacy)} />
          <Row label={strings.settingsTerms} onPress={() => void Linking.openURL(LEGAL_LINKS.terms)} />
          <Row label={strings.settingsDeleteData} onPress={() => void Linking.openURL(LEGAL_LINKS.deleteData)} />
          {manualReportsEnabled && <Row label="Report a problem" onPress={() => router.push('/(modals)/report-problem')} />}
          <Row label={strings.settingsSupportPage} onPress={() => void Linking.openURL(LEGAL_LINKS.support)} />
          <Row
            label={`${strings.settingsContact}: ${SUPPORT_EMAIL}`}
            onPress={() =>
              void Linking.openURL(
                `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
                  strings.settingsSupportEmailSubject.replace('{version}', version)
                )}`
              )
            }
          />
</View>
          </>
        ) : null}

        {sec === 'about' ? (
          <>
            <View style={styles.card}>
          <Row label={strings.imageCreditsTitle} onPress={() => router.push('/(modals)/image-credits')} />
          <Row label={`${strings.settingsVersion} ${version}`} />
          {SMARTPATH_ENGINE_ENABLED ? (
            <Row label="SmartPath engine self-test (QA)" onPress={() => router.push('/(modals)/smartpath-selftest' as never)} />
          ) : null}
</View>
                    <Text style={[styles.small, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
          {/* ISL fix r4 (CR-1): the everyayah credit only when the recordings are bundled. */}
          {recitationClaim('settingsLegalAttributionFooter', app.language, recitationRecordingsBundled((id) => audioVoiceEngine.hasDuaAudio(id)))}
        </Text>
          </>
        ) : null}

      </ScrollView>
      <RelayConsentSheet visible={relayConsentOpen} request={consentRequest} onClose={() => setRelayConsentOpen(false)} />
      <BannerAdSlot />
    </SafeAreaView>
  );
}

function ChipRow({ value, options, onChange, rtl }: { value: string; options: { v: string; label: string }[]; onChange: (v: string) => void; rtl: boolean }) {
  return (
    <View style={[chipStyles.row, rtl && { flexDirection: 'row-reverse' }]} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o.v === value;
        return (
          <TouchableOpacity
            key={o.v}
            onPress={() => onChange(o.v)}
            style={[chipStyles.chip, on && chipStyles.chipOn]}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
          >
            <Text style={[chipStyles.txt, on && chipStyles.txtOn]} allowFontScaling maxFontSizeMultiplier={1.6}>
              {o.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const chipStyles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingVertical: 6 },
  chip: {
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: 24,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
  },
  chipOn: { backgroundColor: PlatinumTheme.colors.gold, borderColor: PlatinumTheme.colors.gold },
  txt: { color: PlatinumTheme.colors.textSecondary, fontSize: 14, fontWeight: '500' },
  txtOn: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '600' },
});

const makeStyles = () => StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 18, gap: 16, paddingBottom: 30 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  rowReverse: { flexDirection: 'row-reverse' },
  headCopy: { flex: 1, minWidth: 160, gap: 5 },
  description: { color: PlatinumTheme.colors.textSecondary, fontSize: 14, lineHeight: 22 },
  title: { color: PlatinumTheme.colors.textPrimary, fontSize: 26, lineHeight: 34, fontWeight: '700' },
  closeBtn: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' },
  close: { color: PlatinumTheme.colors.gold, fontSize: 15, lineHeight: 20, fontWeight: '700', padding: 6 },
  section: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 17, fontWeight: '700', marginTop: 10, letterSpacing: 0.4 },
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    paddingHorizontal: 14,
  },
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: PlatinumTheme.colors.border,
  },
  rowTxt: { color: PlatinumTheme.colors.textPrimary, fontSize: 16, lineHeight: 24, fontWeight: '600', flex: 1 },
  val: { color: PlatinumTheme.colors.gold, fontSize: 13, lineHeight: 18, fontWeight: '700' },
  trustedWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingVertical: 8 },
  emptyTrustedTxt: { color: PlatinumTheme.colors.textMuted, fontSize: 12, lineHeight: 17 },
  trustedChip: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    backgroundColor: 'transparent',
    justifyContent: 'center',
  },
  trustedChipOn: {
    borderColor: PlatinumTheme.colors.emerald,
    backgroundColor: PlatinumTheme.colors.emerald,
  },
  trustedChipTxt: { color: PlatinumTheme.colors.textPrimary, fontSize: 13, lineHeight: 18, fontWeight: '700' },
  trustedChipTxtOn: { color: PlatinumTheme.colors.inkOnGold },
  advToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1, borderColor: PlatinumTheme.colors.border, backgroundColor: PlatinumTheme.colors.surface },
  advTxt: { color: PlatinumTheme.colors.gold, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  small: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, lineHeight: 21 },
  langRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  langRowRtl: { flexDirection: 'row-reverse' },
  langRowTxt: { flex: 1, color: PlatinumTheme.colors.textPrimary, fontSize: 16, fontWeight: '600', lineHeight: 22 },
});
