import {isQrEntry,wakeQr} from '@/features/qrConnect/inbox';
import { watchTechnicalReports } from '@/features/technicalReports/runtime';
import { startPeopleNearby } from '@/features/nearby/peopleNearbyService';
import React, { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { notificationEngine } from '@/engines/NotificationEngine';
import { useChatStore } from '@/store/useChatStore';
import { I18nManager } from 'react-native';
import { applyDirection } from '@/i18n/rtlSync';
import { resolveAppLanguage } from '@/i18n/resolveLanguage';
import { t } from '@/i18n/translations';
import { isMessageLink, openMessageLink } from '@/features/share/messageLink';
import { confirmJoinLink, openInitialLinkThenResume } from '@/features/share/joinLinkConfirm';
import { Alert } from 'react-native';
import { router, Stack } from 'expo-router';
import { openThread } from '@/navigation/openThread';
import { StatusBar } from 'expo-status-bar';
import { ACTIVE_THEME_IS_LIGHT } from '@/theme/themeBootstrap';
import * as Linking from 'expo-linking';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ElderlyModeOverlay } from '@/components/ElderlyModeOverlay';
import { MemberProfileSheet } from '@/features/profile/MemberProfileSheet';
import { SosAlertOverlay } from '@/components/mesh/SosAlertOverlay';
import { SplashGate } from '@/features/splash/SplashGate';
import { maybeSeedDemo } from '@/dev/demoSeed';
import { CallOverlay } from '@/features/call/CallOverlay';
import { LostMemberWatcher } from '@/features/safety/LostMemberWatcher';
import { HydrationGate } from '@/components/HydrationGate';
import { SecureBootstrapGate } from '@/components/SecureBootstrapGate';
import { IdentityRecoveryGate } from '@/components/IdentityRecoveryGate';
import { AdsBootstrap } from '@/components/ads/AdsBootstrap';
import { fiqhEngine } from '@/engines/FiqhEngine';
import { zeroTrustSecurity } from '@/engines/ZeroTrustSecurity';
import { inviteCarriesReservedKey } from '@/mesh/reservedGroupKey';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { startInteropServices, stopInteropServices } from '@/interop/bitchatService';
import { internetLinks, startInternetLinks, stopInternetLinks } from '@/interop/internetLinks';
import { ekfRadarEngine } from '@/engines/kalmanRadar';
import { resumeMeshIfArmed, startMeshSession, withJoinMethod } from '@/engines/MeshSession';
import { useBillingSync } from '@/billing/useBillingSync';
import { useAppStore } from '@/store/useAppStore';
import { noteAppLaunch } from '@/features/review/inAppReview';
import '@/features/umrahTimer/useUmrahTimerStore';
import { useMeshStore } from '@/store/useMeshStore';
import { ImperativeRouterGuard } from '@/navigation/ImperativeRouterGuard';
import { startVolunteerLedger } from '@/features/connectivity/volunteerBootstrap';
import { subscribeVolunteer } from '@/mesh/relayAccounting/volunteerLedger';
import { bitchatRelayAllowed } from '@/mesh/relayControls';

/**
 * v9: no auto-created group. v11.4.2: after onboarding the radio runs by default (relay-only when there is no
 * group) so the phone extends the mesh; it stays off once the user pressed Stop (radioUserStopped).
 */
function AppRuntime() {
  useEffect(watchTechnicalReports, []);
  const profile = useAppStore((s) => s.profile);
  const crowdProfile = useAppStore((s) => s.crowdProfile);
  const pocketOffsetDb = useAppStore((s) => s.pocketOffsetDb);
  const group = useMeshStore((s) => s.group);
  useBillingSync();

  useEffect(() => {
    void fiqhEngine.initialize();
    void notificationEngine.init();
    void noteAppLaunch();
    // B3.2: the volunteer relay ledger (consent, limits, Stop All, data accounting) before anything relays.
    const stopVolunteer = startVolunteerLedger();
    // v11.3.1-interop: inert unless Linked networks → BitChat is switched on AND this native build supports it.
    // Relay audit H2: off until consent; the BitChat tunnel (volunteer) also needs the ledger's radio gate.
    // B3.4 (owner decision 2026-12-03): BitChat relaying is under the Internet gateway control too (and keeps its own
    // linked-network consent); a change of that switch re-applies the tunnel at once.
    startInteropServices(p2pMeshController, () => useAppStore.getState().profile.memberId, bitchatRelayAllowed, (reapply) => {
      const offLedger = subscribeVolunteer(() => reapply());
      const offStore = useAppStore.subscribe((st, prev) => {
        if (st.helpMyGroupsEnabled !== prev.helpMyGroupsEnabled) reapply();
      });
      return () => {
        offLedger();
        offStore();
      };
    });
    // 11.6.0 (t470u): People nearby across SmartPath apps (anonymous presence, friend requests, private friend chat).
    const stopPeopleNearby = startPeopleNearby();
    // v10.2: know whether the app is on screen (no notification for the chat you are reading).
    useChatStore.getState().setAppActive(AppState.currentState === 'active');
    // v11.5.0: public internet links (Nostr relays + our own Worker). Only explicit public posts ever leave the phone.
    startInternetLinks();
    internetLinks()?.setForeground(AppState.currentState === 'active');
    const appSub = AppState.addEventListener('change', (st) => {
      if (st === 'active') void p2pMeshController.refreshDeniedPermissions();
      useChatStore.getState().setAppActive(st === 'active');
      internetLinks()?.setForeground(st === 'active');
    });

    // R3-HJ2: join confirmations shown by this root; when it unmounts (Activity recreated) their callbacks are gone.
    const life = new AbortController();
    const handleDeepLink = async (url: string | null) => {
      if (!url) return;
      if (isQrEntry(url)) {
        wakeQr(url.includes('://expo-sharing') ? null : url);
        router.navigate('/(modals)/qr-connect');
        return;
      }
      const tr = t(useAppStore.getState().language);
      if (isMessageLink(url)) {
        // v11.3.0: a group message shared outside the mesh (Quick Share / SMS / WhatsApp).
        const res = await openMessageLink(url, useMeshStore.getState().groups);
        if (!res.ok) {
          Alert.alert(tr.shareMsgOpenFailTitle, res.reason === 'not_member' ? tr.shareMsgNotMember : res.reason === 'expired' ? tr.shareMsgExpired : tr.shareMsgInvalid);
          return;
        }
        useMeshStore.getState().addMessage(res.message);
        if (useAppStore.getState().onboardingComplete) {
          // Round 4: a warm link can arrive over any modal; it must not throw that modal away.
          openThread({ pathname: '/(modals)/thread', params: { id: `g:${res.groupId}`, groupId: res.groupId } }, { origin: 'global' });
        }
        return;
      }
      if (!url.includes('join')) return;
      const decoded = await zeroTrustSecurity.decodeDeepLinkInvite(url);
      if (!decoded) {
        if (inviteCarriesReservedKey(url)) {
          Alert.alert(tr.joinLinkReservedRejected);
        }
        return;
      }
      if (!useAppStore.getState().onboardingComplete) {
        useMeshStore.getState().setGroup(withJoinMethod(decoded, 'invite'));
        Alert.alert(tr.inviteSavedTitle, tr.inviteSavedBody.replace('{groupName}', decoded.groupName));
        return;
      }
      // Stage 1 round 2 (H4 cold start): wait for the answer. Returning early let the cold-start path resume the mesh
      // under the open dialog, and its "Turn on Bluetooth" Alert replaced "Join this group?" (one Alert at a time).
      const joined = await confirmJoinLink({
        title: tr.joinLinkConfirmTitle,
        body: tr.joinLinkConfirmBody.replace('{groupName}', decoded.groupName),
        cancel: tr.cancel,
        join: tr.joinLinkConfirmJoin,
      }, life.signal);
      if (!joined) return;
      await startMeshSession(withJoinMethod(decoded, 'invite'));
      Alert.alert(
        tr.joinedOfflineGroupTitle,
        tr.joinedOfflineGroupRadarBody.replace('{groupName}', decoded.groupName),
      );
    };

    void (async () => {
      const initialUrl = await Linking.getInitialURL();
      // v11.4.2: always resume afterwards (no-op if a join link already started the radio) so the one-time radio
      // default migration runs and the phone keeps extending the mesh even when the link was invalid. Stage 1 round 2:
      // only after the join confirmation was answered (joined, cancelled or dismissed); round 3 (R3-HJ2): or after at
      // most 180 s, with the dialog still answerable and no radio prompt over it.
      await openInitialLinkThenResume(
        initialUrl,
        (u) => isQrEntry(u) || u.includes('join') || isMessageLink(u),
        handleDeepLink,
        resumeMeshIfArmed,
      );
    })().catch(() => {});
    const linkSub = Linking.addEventListener('url', ({ url }) => {
      void handleDeepLink(url);
    });
    return () => {
      life.abort();
      linkSub.remove();
      appSub.remove();
      stopInteropServices();
      stopVolunteer();
      stopPeopleNearby();
      stopInternetLinks();
      p2pMeshController.stop();
    };
  }, []);

  useEffect(() => {
    p2pMeshController.syncContext(group, profile, crowdProfile);
  }, [group, profile, crowdProfile]);

  useEffect(() => {
    ekfRadarEngine.setPocketOffsetDb(pocketOffsetDb ?? 0);
  }, [pocketOffsetDb]);

  // v11.5.0 / v1.1.0: layout direction follows the SAVED language (see src/i18n/rtlSync.ts). Wait for the store to
  // hydrate (the default 'en' used to flip the direction every cold start), then restart once on a mismatch.
  const rawLanguage = useAppStore((s) => s.language);
  const language = resolveAppLanguage(rawLanguage);
  const setLanguage = useAppStore((s) => s.setLanguage);
  const [langHydrated, setLangHydrated] = useState(() => useAppStore.persist?.hasHydrated?.() === true);
  useEffect(() => {
    if (langHydrated) return;
    const unsub = useAppStore.persist?.onFinishHydration?.(() => setLangHydrated(true));
    if (useAppStore.persist?.hasHydrated?.()) setLangHydrated(true);
    return () => unsub?.();
  }, [langHydrated]);
  useEffect(() => {
    if (!langHydrated) return;
    if (rawLanguage !== language) setLanguage(language);
    applyDirection(I18nManager, language);
  }, [langHydrated, language, rawLanguage, setLanguage]);

  // v11.4.1: screenshots-only demo seed; a no-op unless built with EXPO_PUBLIC_UMRAH_DEMO=1.
  useEffect(() => {
    maybeSeedDemo();
  }, []);

  return (
    <>
      <Stack screenOptions={{ headerShown: false, contentStyle: { direction: 'ltr', backgroundColor: PlatinumTheme.colors.bg } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="onboarding" options={{ gestureEnabled: false }} />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="(modals)/qr-pairing" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/sos-lost-card" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="(modals)/permit-vault" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/sign-ocr" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/pack-manager" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/profile-setup" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/image-credits" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/walkie" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="(modals)/group-roster" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/trip-pass" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/settings" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/report-problem" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/permissions-guide" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/hajj-companion" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/radio-diagnostics" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/connection-status" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/new-chat" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/person-profile" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/linked-networks" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/requests" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/foreign-thread" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="(modals)/group-wifi" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/thread" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="(modals)/duas" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="(modals)/chat-search" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="(modals)/status" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/group-create" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/group-edit" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/friends" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/friend-chat" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/people-nearby" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/profile-qr-scan" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/take-me-back" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/heat-medical" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/heat-first-aid" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="(modals)/medical-card" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/phrase-cards" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/show-to-police" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="(modals)/hajj-guides" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/lost-and-found" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/safety-taxis" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/money-tools" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/timings" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/checklist" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="(modals)/backup" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/files" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/family-live" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/journal" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/agency-dashboard" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/hotel-template" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/phrasebook" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/wayfinder" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/fiqh-guide" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/toolkit" options={{ presentation: 'modal' }} />
        <Stack.Screen name="(modals)/smartpath-selftest" options={{ presentation: 'modal' }} />
      </Stack>
      <ElderlyModeOverlay />
      <MemberProfileSheet />
      <CallOverlay />
      <LostMemberWatcher />
      <SplashGate />
      <SosAlertOverlay />
    </>
  );
}

export default function RootLayout() {
  return (
    <ErrorBoundary>
      {/* Rebinds the global router after Android recreates the activity (font/display size change). */}
      <ImperativeRouterGuard />
      <GestureHandlerRootView style={{ flex: 1, direction: 'ltr', backgroundColor: PlatinumTheme.colors.bg }}>
        <SafeAreaProvider>
          <StatusBar style={ACTIVE_THEME_IS_LIGHT ? 'dark' : 'light'} />
          <SecureBootstrapGate>
            <HydrationGate>
              <IdentityRecoveryGate>
              <AdsBootstrap>
                <AppRuntime />
              </AdsBootstrap>
              </IdentityRecoveryGate>
            </HydrationGate>
          </SecureBootstrapGate>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </ErrorBoundary>
  );
}
