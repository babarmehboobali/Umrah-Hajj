import { ld } from '@/theme/lightAware';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardSafeView } from '@/components/ui';
import React, { useMemo, useState } from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { useSacredScreen } from '@/hooks/useSacredScreen';
import { useAppStore } from '@/store/useAppStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useMeshStore } from '@/store/useMeshStore';
import {
  buildPlatformSmsUrl,
  buildSosDispatchPlan,
  createQueuedSmsIntent,
  type QueuedSmsIntent,
  type SosGroupSummary,
} from '@/engines/SosFallbackEngine';
import { accessibleLineHeight, minTap } from '@/theme/scale';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { isRtlLanguage, t } from '@/i18n/translations';
import { step3Strings } from '@/i18n/step3Strings';
import { EmergencyNumbersCard } from '@/features/emergency/EmergencyNumbersCard';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { pendingRecipients } from '@/mesh/MeshProtocol';
import { useReachableMembers } from '@/hooks/useReachableMembers';
import { formatSosProgress, sosProgress } from '@/features/status/sosProgress';
import { PlatinumExtras as X } from '@/theme/platinumTokens';

function formatTemplate(template: string, params: Record<string, string | number>): string {
  return Object.entries(params).reduce(
    (acc, [key, value]) => acc.replace(new RegExp(`\\{${key}\\}`, 'g'), String(value)),
    template
  );
}

export default function SosLostCardScreen(): React.JSX.Element {
  useSacredScreen();

  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const s3 = step3Strings(language);
  const rtl = isRtlLanguage(language);

  const profile = useAppStore((s) => s.profile);
  const hotel = useMeshStore((s) => s.group?.hotel);
  const trustedMemberIds = useAppStore((s) => s.trustedMemberIds ?? []);
  const activeGroupName = useMeshStore((s) => s.group?.groupName || strings.sosDefaultActiveGroup);
  const activeGroupId = useMeshStore((s) => s.group?.groupId || 'active_group');
  const sosActive = useMeshStore((s) => s.isSosActive);
  const setSosActive = useMeshStore((s) => s.setSosActive);
  const mySos = useMeshLinkStore((s) => s.mySos);
  const sosItem = useMeshLinkStore((s) =>
    s.mySos ? s.outbox.find((i) => i.msgId === s.mySos!.id) : undefined
  );
  const meshMembers = useMeshLinkStore((s) => s.members);
  const nameOf = (id: number) =>
    meshMembers[id]?.name ?? formatTemplate(strings.sosMemberFallback, { id });
  const delivered = sosItem ? sosItem.ackedBy.map(nameOf) : [];
  const sosViaInternet = useMeshLinkStore((s) => (s.mySos ? (s.routesByMsg[s.mySos.id] ?? []).includes('internet') : false));
  const waiting = sosItem ? pendingRecipients(sosItem).map(nameOf) : [];
  const reachCount = useReachableMembers().length;
  const progress = sosProgress({
    active: sosActive,
    lastLinks: sosItem?.lastLinks ?? 0,
    ackedNames: delivered,
  });
  const progressLine = progress
    ? formatSosProgress(progress, {
        waiting: strings.sosProgressWaiting,
        forwarded: strings.sosProgressForwarded,
        ack: strings.sosProgressAck,
      })
    : null;

  const selfLocation = useAppStore((s) => s.profile.place?.coord);

  const availableGroups: SosGroupSummary[] = useMemo(() => {
    const rawGroups = useMeshStore.getState().groups;
    if (Array.isArray(rawGroups) && rawGroups.length > 0) {
      return rawGroups.map((g) => ({
        id: g.groupId,
        name: g.groupName,
        isActive: g.groupId === activeGroupId,
      }));
    }
    return [{ id: activeGroupId, name: activeGroupName, isActive: true }];
  }, [activeGroupId, activeGroupName]);

  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>(() =>
    availableGroups.map((g) => g.id)
  );
  const [emergencyPhone, setEmergencyPhone] = useState<string>(
    profile.emergencyPhone ?? ''
  );
  const [smsConfirmedFirstTime, setSmsConfirmedFirstTime] = useState<boolean>(false);
  const [queuedSms, setQueuedSms] = useState<QueuedSmsIntent | null>(null);

  const dispatchPlan = useMemo(
    () =>
      buildSosDispatchPlan(availableGroups, {
        selectedGroupIds,
        // A2: close family are not a separate target until they are routed.
        includeCloseFamily: false,
        trustedMemberIds: trustedMemberIds.map(String),
      }),
    [availableGroups, selectedGroupIds, trustedMemberIds]
  );

  const toggleGroupTarget = (id: string) => {
    setSelectedGroupIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleToggleSos = async () => {
    const next = !sosActive;
    setSosActive(next);
    await p2pMeshController.setSos(next);
  };

  const handlePrepareOrSendSms = async () => {
    if (!emergencyPhone.trim()) return;
    const intent = createQueuedSmsIntent({
      emergencyPhone,
      payload: {
        pilgrimName: profile.displayName || strings.sosDefaultPilgrimName,
        hotelName: hotel?.name,
        hotelAddress: hotel?.addressArabic,
        latitude: selfLocation?.lat ?? null,
        longitude: selfLocation?.lng ?? null,
        shareLocationEnabled: Boolean(profile.place?.shareWithGroup ?? true),
      },
      userConfirmedFirstTime: smsConfirmedFirstTime,
      hasNetworkSignal: true,
    });
    setQueuedSms(intent);
    if (intent.userConfirmedFirstTime && intent.status === 'ready_to_launch') {
      const url = buildPlatformSmsUrl(intent.emergencyPhone, intent.body);
      try {
        await Linking.openURL(url);
        setQueuedSms({ ...intent, status: 'launched' });
      } catch {
        setQueuedSms({ ...intent, status: 'queued_offline' });
      }
    }
  };

  const rtlTextStyle = rtl ? styles.rtlText : styles.ltrText;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <KeyboardSafeView bottomInsetApplied>
        <ScrollView keyboardShouldPersistTaps="handled"
      style={styles.container}
      contentContainerStyle={styles.content}
      accessibilityRole="none"
    >
      <View style={[styles.headerRow, rtl && styles.rtlRow]}>
        <Pressable
          onPress={() => router.back()}
          style={styles.closeBtn}
          accessibilityRole="button"
          accessibilityLabel={strings.closeLabel}
        >
          <Ionicons name="close" size={26} color={PlatinumTheme.colors.textPrimary} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text allowFontScaling style={[styles.title, rtlTextStyle]}>
            {strings.sosTitle}
          </Text>
          <Text allowFontScaling style={[styles.subtitle, rtlTextStyle]}>
            {strings.sosSubtitle}
          </Text>
        </View>
      </View>

      <Text allowFontScaling style={[styles.reachLine, rtlTextStyle]}>
        {reachCount > 0
          ? strings.sosReachCount.replace('{count}', String(reachCount))
          : strings.sosReachNone}
      </Text>

      <Pressable
        onPress={handleToggleSos}
        style={[styles.sosButton, rtl && styles.rtlRow, sosActive && styles.sosButtonActive]}
        accessibilityRole="button"
        accessibilityState={{ selected: sosActive }}
        accessibilityLabel={sosActive ? strings.sosStopButton : strings.sosStartButton}
      >
        <Ionicons
          name={sosActive ? 'radio' : 'warning'}
          size={30}
          color={PlatinumTheme.colors.inkOnDanger}
        />
        <Text allowFontScaling style={styles.sosButtonText}>
          {sosActive ? strings.sosStopButton : strings.sosStartButton}
        </Text>
      </Pressable>
      <Text allowFontScaling style={[styles.disclaimer, rtlTextStyle]}>
        {strings.sosDisclaimer}
      </Text>

      {sosActive ? (
        <View style={styles.delivery} accessibilityLiveRegion="polite">
          <Text allowFontScaling style={[styles.deliveryTitle, rtlTextStyle]}>
            {progressLine ?? strings.sosDeliveryNoGroupInRange}
          </Text>
          {progress?.kind === 'forwarded' ? (
            <Text allowFontScaling style={[styles.deliveryWait, rtlTextStyle]} testID="sos-nobody-yet">{strings.sosNobodyConfirmed}</Text>
          ) : null}
          {sosViaInternet ? (
            <Text allowFontScaling style={[styles.deliveryWait, rtlTextStyle]} testID="sos-via-internet">{strings.sosViaInternet}</Text>
          ) : null}
          {delivered.length > 0 ? (
            <Text allowFontScaling style={[styles.deliveryOk, rtlTextStyle]}>
              ✓ {delivered.join('   ✓ ')}
            </Text>
          ) : null}
          {waiting.length > 0 ? (
            <Text allowFontScaling style={[styles.deliveryWait, rtlTextStyle]}>
              {formatTemplate(strings.sosDeliveryWaitingList, {
                names: waiting.join(', '),
              })}
            </Text>
          ) : null}
          {mySos ? (
            <Text allowFontScaling style={[styles.deliveryMeta, rtlTextStyle]}>
              {formatTemplate(strings.sosDeliveryMeta, {
                attempts: sosItem?.attempts ?? 0,
              })}
            </Text>
          ) : null}
        </View>
      ) : null}

      {/* Target Selection: Groups & Close Family */}
      <View style={styles.card}>
        <Text allowFontScaling style={[styles.sectionTitle, rtlTextStyle]}>
          {strings.sosTargetsTitle}
        </Text>

        {availableGroups.map((g) => {
          const checked = selectedGroupIds.includes(g.id);
          return (
            <Pressable
              key={g.id}
              onPress={() => toggleGroupTarget(g.id)}
              style={[styles.targetRow, rtl && styles.rtlRow]}
              accessibilityRole="checkbox"
              accessibilityState={{ checked }}
              accessibilityLabel={g.name}
            >
              <Ionicons
                name={checked ? 'checkbox' : 'square-outline'}
                size={24}
                color={PlatinumTheme.colors.accent}
              />
              <Text allowFontScaling style={[styles.targetLabel, rtlTextStyle]}>
                {g.name} {g.isActive ? `(${strings.activeGroupTag})` : ''}
              </Text>
            </Pressable>
          );
        })}

        {trustedMemberIds.length > 0 ? (
          // §99 step 3, A2 (U019): close family are not routed separately yet, so no switch pretends they are.
          <View style={[styles.targetRow, rtl && styles.rtlRow]} testID="sos-close-family-note">
            <Ionicons name="people-outline" size={24} color={PlatinumTheme.colors.textMuted} />
            <Text allowFontScaling style={[styles.targetLabel, styles.targetDisabled, rtlTextStyle]}>
              {s3.sosCloseFamilyNote.replace('{count}', String(trustedMemberIds.length))}
            </Text>
          </View>
        ) : null}

        <Text allowFontScaling style={[styles.honestNotice, rtlTextStyle]}>
          {dispatchPlan.queuedSecondaryGroups.length > 0
            ? formatTemplate(strings.sosRadioActiveOnlyNotice, {
                group: dispatchPlan.activeGroupName,
              })
            : formatTemplate(strings.sosRadioSingleGroupNotice, {
                group: dispatchPlan.activeGroupName,
              })}
        </Text>
      </View>

      <EmergencyNumbersCard />

      {/* Queued SMS Fallback (Explicit user confirmation required first) */}
      {sosActive && (
        <View style={styles.card}>
          <Text allowFontScaling style={[styles.sectionTitle, rtlTextStyle]}>
            {strings.sosSmsFallbackTitle}
          </Text>
          <Text allowFontScaling style={[styles.bodyText, rtlTextStyle]}>
            {strings.sosSmsFallbackDesc}
          </Text>

          <TextInput
            value={emergencyPhone}
            onChangeText={setEmergencyPhone}
            placeholder={strings.emergencyPhonePlaceholder}
            placeholderTextColor={PlatinumTheme.colors.textMuted}
            keyboardType="phone-pad"
            allowFontScaling
            style={[styles.input, rtlTextStyle]}
            accessibilityLabel={strings.sosEmergencyPhoneA11yLabel}
          />

          <View style={[styles.confirmRow, rtl && styles.rtlRow]}>
            <Switch
              value={smsConfirmedFirstTime}
              onValueChange={setSmsConfirmedFirstTime}
              accessibilityLabel={strings.sosSmsConfirmA11yLabel}
            />
            <Text allowFontScaling style={[styles.confirmLabel, rtlTextStyle]}>
              {strings.sosSmsConfirmToggle}
            </Text>
          </View>

          <Pressable
            onPress={handlePrepareOrSendSms}
            disabled={!smsConfirmedFirstTime || !emergencyPhone.trim()}
            style={[
              styles.secondaryBtn,
              rtl && styles.rtlRow,
              (!smsConfirmedFirstTime || !emergencyPhone.trim()) && styles.btnDisabled,
            ]}
            accessibilityRole="button"
            accessibilityState={{
              disabled: !smsConfirmedFirstTime || !emergencyPhone.trim(),
            }}
            accessibilityLabel={strings.sosSendSmsButton}
          >
            <Ionicons name="chatbox-ellipses-outline" size={22} color="#FFFFFF" />
            <Text allowFontScaling style={styles.secondaryBtnText}>
              {strings.sosSendSmsButton}
            </Text>
          </Pressable>

          {queuedSms && (
            <Text allowFontScaling style={[styles.queueStatusText, rtlTextStyle]}>
              {queuedSms.status === 'launched'
                ? strings.sosSmsLaunchedNotice
                : strings.sosSmsQueuedNotice}
            </Text>
          )}
        </View>
      )}

      <Pressable
        onPress={() => router.push('/(modals)/show-to-police')}
        style={[styles.detailsCta, rtl && styles.rtlRow]}
        accessibilityRole="button"
        accessibilityLabel={strings.sosShowDetailsCta}
      >
        <Ionicons name="id-card-outline" size={22} color={PlatinumTheme.colors.gold} />
        <Text allowFontScaling style={[styles.detailsCtaTxt, rtlTextStyle]}>
          {strings.sosShowDetailsCta}
        </Text>
        <Ionicons name={rtl ? 'chevron-back' : 'chevron-forward'} size={18} color={PlatinumTheme.colors.textMuted} />
      </Pressable>
        </ScrollView>
      </KeyboardSafeView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: PlatinumTheme.colors.background,
  },
  content: {
    padding: 16,
    paddingBottom: 40,
    gap: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rtlRow: {
    flexDirection: 'row-reverse',
  },
  rtlText: {
    textAlign: 'right',
  },
  ltrText: {
    textAlign: 'left',
  },
  closeBtn: {
    minWidth: minTap(48),
    minHeight: minTap(48),
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1, borderColor: PlatinumTheme.colors.border,
  },
  title: {
    flex: 1,
    flexWrap: 'wrap',
    fontSize: 20,
    lineHeight: accessibleLineHeight(20),
    fontWeight: '700',
    color: PlatinumTheme.colors.textPrimary,
  },
  sosButton: {
    minHeight: minTap(64, true),
    borderRadius: 20,
    backgroundColor: PlatinumTheme.colors.danger,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    gap: 10,
  },
  sosButtonActive: {
    backgroundColor: PlatinumTheme.colors.danger,
    borderWidth: 2,
    borderColor: X.dangerText,
  },
  sosButtonText: {
    fontSize: 18,
    lineHeight: accessibleLineHeight(18),
    fontWeight: '700',
    color: PlatinumTheme.colors.inkOnDanger, // 11.7.0: white on the danger fill in every theme (AA)
    flexShrink: 1,
    flexWrap: 'wrap',
  },
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 20,
    padding: 16,
    gap: 12,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  sectionTitle: {
    fontSize: 17,
    lineHeight: accessibleLineHeight(17),
    fontWeight: '700',
    color: PlatinumTheme.colors.textPrimary,
    flexWrap: 'wrap',
  },
  targetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: minTap(48),
    gap: 10,
  },
  targetLabel: {
    flex: 1,
    flexWrap: 'wrap',
    fontSize: 16,
    lineHeight: accessibleLineHeight(16),
    color: PlatinumTheme.colors.textPrimary,
  },
  honestNotice: {
    fontSize: 14,
    lineHeight: accessibleLineHeight(14),
    color: PlatinumTheme.colors.textSecondary,
    backgroundColor: PlatinumTheme.colors.background,
    padding: 12,
    borderRadius: 14,
    flexWrap: 'wrap',
  },
  bodyText: {
    fontSize: 18,
    lineHeight: accessibleLineHeight(18),
    color: PlatinumTheme.colors.textPrimary,
    flexWrap: 'wrap',
  },
  input: {
    minHeight: minTap(52),
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#8FB8B0',
    backgroundColor: PlatinumTheme.colors.background,
    color: PlatinumTheme.colors.textPrimary,
    paddingHorizontal: 14,
    fontSize: 16,
  },
  confirmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: minTap(48),
  },
  confirmLabel: {
    flex: 1,
    flexWrap: 'wrap',
    fontSize: 14,
    lineHeight: accessibleLineHeight(14),
    color: PlatinumTheme.colors.textSecondary,
  },
  secondaryBtn: {
    minHeight: minTap(54, true),
    borderRadius: 14,
    backgroundColor: PlatinumTheme.colors.accent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 8,
  },
  btnDisabled: {
    opacity: 0.45,
  },
  secondaryBtnText: {
    fontSize: 16,
    lineHeight: accessibleLineHeight(16),
    fontWeight: '700',
    color: '#FFFFFF',
    flexShrink: 1,
    flexWrap: 'wrap',
  },
  queueStatusText: {
    fontSize: 14,
    lineHeight: accessibleLineHeight(14),
    color: PlatinumTheme.colors.accent,
    fontWeight: '600',
    flexWrap: 'wrap',
  },
  arabicBanner: {
    fontSize: 19,
    lineHeight: accessibleLineHeight(19, 1.5),
    fontWeight: '700',
    color: PlatinumTheme.colors.textPrimary,
    textAlign: 'right',
    padding: 12,
    borderRadius: 14,
    backgroundColor: PlatinumTheme.colors.background,
    flexWrap: 'wrap',
  },
  translatedBanner: {
    fontSize: 15,
    lineHeight: accessibleLineHeight(15, 1.45),
    fontWeight: '600',
    color: PlatinumTheme.colors.textSecondary,
    paddingHorizontal: 4,
    flexWrap: 'wrap',
  },
  delivery: {
    marginHorizontal: 0,
    marginBottom: 4,
    padding: 14,
    borderRadius: 14,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.danger,
  },
  deliveryTitle: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
    lineHeight: accessibleLineHeight(15),
    flexWrap: 'wrap',
  },
  deliveryOk: {
    color: PlatinumTheme.colors.emerald,
    marginTop: 8,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: accessibleLineHeight(15),
    flexWrap: 'wrap',
  },
  deliveryWait: {
    color: PlatinumTheme.colors.textSecondary,
    marginTop: 6,
    fontSize: 14,
    lineHeight: accessibleLineHeight(14),
    flexWrap: 'wrap',
  },
  deliveryMeta: {
    color: PlatinumTheme.colors.textSecondary,
    marginTop: 8,
    fontSize: 13,
    lineHeight: accessibleLineHeight(13),
    flexWrap: 'wrap',
  },
  subtitle: {
    fontSize: 16,
    lineHeight: accessibleLineHeight(16),
    color: PlatinumTheme.colors.textSecondary,
    marginTop: 2,
  },
  reachLine: {
    fontSize: 16,
    lineHeight: accessibleLineHeight(16),
    color: PlatinumTheme.colors.textPrimary,
    fontWeight: '600',
  },
  disclaimer: {
    fontSize: 14,
    lineHeight: accessibleLineHeight(14),
    color: PlatinumTheme.colors.textSecondary,
  },
  targetDisabled: {
    color: PlatinumTheme.colors.textMuted,
  },
  detailsCta: {
    minHeight: 56,
    borderRadius: 16,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 10,
  },
  detailsCtaTxt: {
    flex: 1,
    fontSize: 16,
    lineHeight: accessibleLineHeight(16),
    fontWeight: '700',
    color: PlatinumTheme.colors.textPrimary,
  },
});
