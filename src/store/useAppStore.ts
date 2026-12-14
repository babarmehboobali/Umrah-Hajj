import { create } from 'zustand';
import { normalizeVisibility, type Visibility } from '@/features/privacy/visibility';
import { clampMinuteOfDay } from '@/settings/alertPrefs';
import { clampPocketOffsetDb } from '@/engines/kalmanRadar';
import * as Crypto from 'expo-crypto';
import { bytesToHex } from '@noble/hashes/utils';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from './persistStorage';
import * as secureKv from './secureKv';
import { registerIdentityEvidence, registerProfileRecordSource } from '@/engines/ProfileIdentity';
import type { AppMode, CrowdDensityProfile, HaramFloor, Madhhab, PilgrimProfile, SupportedLanguage } from '@/types';
import { resolveAppLanguage } from '@/i18n/resolveLanguage';
import type { DutyCycleMode } from '@modules/umrah-p2p-bridge';
import { mergeRadioDefaults, RADIO_DEFAULT_VERSION } from '@/engines/relayDefaults';
import { CONNECTIVITY_CONSENT_VERSION } from '@/features/connectivity/consentVersion';

const INSTALL_ID_RE = /^[0-9a-f]{32}$/;

export interface RelayKeepPending {
  community: boolean;
  courier: boolean;
}

type RelayFields = Pick<AppState, 'communityRelayEnabled' | 'friendCourierRelayEnabled' | 'relayConsentAt' | 'relayKeepPending'>;

/**
 * §99 step 3 (B3.1) persistence rule for the relay switches, exported for tests.
 * - A store written after this change (it has the relayConsentAt key): values as saved, but without consent nothing
 *   foreign is carried (fail-closed).
 * - An older store: an explicit OFF is kept. A saved ON (or a missing courier key, whose default was ON) was the
 *   silent default, not consent: it is switched off and parked for the one-time keep question. Courier only ran with
 *   community relay on, so it is parked only together with it.
 */
export function mergeRelayConsent(p: Record<string, unknown>): RelayFields {
  if ('relayConsentAt' in p) {
    const at = typeof p.relayConsentAt === 'number' && Number.isFinite(p.relayConsentAt) ? p.relayConsentAt : null;
    const k = p.relayKeepPending as Partial<RelayKeepPending> | null | undefined;
    const pending = k && typeof k === 'object' && (k.community === true || k.courier === true) ? { community: k.community === true, courier: k.courier === true } : null;
    return {
      relayConsentAt: at,
      relayKeepPending: at === null ? pending : null,
      communityRelayEnabled: at !== null && p.communityRelayEnabled === true,
      friendCourierRelayEnabled: at !== null && p.friendCourierRelayEnabled === true,
    };
  }
  const community = p.communityRelayEnabled === true;
  const courier = community && p.friendCourierRelayEnabled !== false;
  return {
    relayConsentAt: null,
    relayKeepPending: community ? { community, courier } : null,
    communityRelayEnabled: false,
    friendCourierRelayEnabled: false,
  };
}

/**
 * B3.2 (owner clarification 2026-12-02): the connectivity and relay toggles the first-time consent screen proposes ON
 * (app-store side; the BitChat and Nostr toggles live in useInteropStore). ownBridge and mobileData are the user's own
 * messaging; the others carry other people's frames (volunteer forwarding) and need the consent.
 * B3.4 (owner decision 2026-12-03, CORRECTED): the four independent controls are groupRelay ('Offline group relay',
 * new), community ('Offline community relay', the community relay switch), helpGroups ('Internet gateway', the B3.2
 * 'Help my groups' switch, same key so its saved choice carries over) and emergency ('Emergency relay', new). courier,
 * mailbox and station are sub-options of their control (community, groupRelay, community + courier).
 */
export const APP_CONNECTIVITY_TOGGLES = ['ownBridge', 'mobileData', 'groupRelay', 'community', 'helpGroups', 'emergency', 'courier', 'mailbox', 'station'] as const;
export type AppConnectivityToggle = (typeof APP_CONNECTIVITY_TOGGLES)[number];
export type ConnectivityChoices = Record<AppConnectivityToggle, boolean>;
/** pending: never chose (the screen is shown); agreed: consent recorded; declined: refused or closed (not asked again). */
export type ConnectivityPrompt = 'pending' | 'agreed' | 'declined';

/**
 * What the consent screen proposes: the user's saved explicit choice where one exists (an explicit OFF), ON where the
 * user never chose. B3.3: Agree records every switch, and the Settings switches record theirs (withChoice); decline and
 * withdraw switch features off without touching these choices.
 */
export function connectivityPreset(s: Pick<AppState, 'connectivityExplicitOff'>): ConnectivityChoices {
  const off = new Set(Array.isArray(s.connectivityExplicitOff) ? s.connectivityExplicitOff : []);
  const out = {} as ConnectivityChoices;
  for (const k of APP_CONNECTIVITY_TOGGLES) out[k] = !off.has(k);
  return out;
}

type ConnectivityFields = Pick<AppState, 'connectivityPrompt' | 'connectivityConsentAt' | 'connectivityExplicitOff' | 'helpMyGroupsEnabled' | 'groupRelayEnabled' | 'emergencyRelayEnabled'> & {
  connectivityConsentVersion?: string | null;
};

/** B3.3: records a user's explicit choice of one switch (OFF is remembered; ON clears an earlier OFF). */
export function withChoice(off: readonly AppConnectivityToggle[] | undefined, k: AppConnectivityToggle, on: boolean): AppConnectivityToggle[] {
  const rest = (Array.isArray(off) ? off : []).filter((x) => x !== k);
  return on ? rest : [...rest, k];
}

/**
 * B3.3: an agreement to an earlier disclosure is asked again once. Nothing volunteer runs meanwhile (no consent);
 * the saved switches are kept as the user's choices for the screen.
 */
function reaskConsent(off: Iterable<AppConnectivityToggle>): ConnectivityFields & Partial<RelayFields> {
  return {
    connectivityPrompt: 'pending',
    connectivityConsentAt: null,
    connectivityConsentVersion: null,
    connectivityExplicitOff: [...new Set(off)],
    helpMyGroupsEnabled: false,
    groupRelayEnabled: false,
    emergencyRelayEnabled: false,
    relayConsentAt: null,
    relayKeepPending: null,
    communityRelayEnabled: false,
    friendCourierRelayEnabled: false,
  };
}

/**
 * B3.2 persistence rule, exported for tests. `p` is the saved blob, `relay` the step-3 rule's result for it.
 * - A B3.2 store (has connectivityPrompt): kept, but 'agreed' needs a recorded consent time and volunteer switches need
 *   consent (fail closed; an inconsistent blob is asked again). B3.3: 'agreed' also needs the current disclosure
 *   version; an agreement to an earlier version is asked again once, and every switch it saved under that consent is
 *   kept as the user's choice.
 * - Older stores: B3.3: a step-3 agreement (relayConsentAt) predates the B3.2 disclosure and is asked again once (its
 *   saved switches are the user's choices); a step-3 refusal (relayAdviceDismissed) is kept as declined; everything
 *   else never chose and sees the screen, with any explicit OFF kept as its proposal.
 */
export function mergeConnectivityConsent(
  p: Record<string, unknown>,
  relay: RelayFields,
  currentVersion: string = CONNECTIVITY_CONSENT_VERSION,
): ConnectivityFields & Partial<RelayFields> & { groupMailbox?: boolean } {
  const explicitOff: AppConnectivityToggle[] = [];
  if (p.internetBridgeUserOff === true) explicitOff.push('ownBridge');
  if (p.bridgeAllowCellular === false) explicitOff.push('mobileData');
  if (p.groupMailbox === false) explicitOff.push('mailbox');
  if ('connectivityPrompt' in p) {
    const savedOff = Array.isArray(p.connectivityExplicitOff)
      ? (p.connectivityExplicitOff as unknown[]).filter((k): k is AppConnectivityToggle => (APP_CONNECTIVITY_TOGGLES as readonly string[]).includes(k as string))
      : explicitOff;
    const at = typeof p.connectivityConsentAt === 'number' && Number.isFinite(p.connectivityConsentAt) ? p.connectivityConsentAt : null;
    const consented = at !== null && relay.relayConsentAt !== null;
    let prompt: ConnectivityPrompt = p.connectivityPrompt === 'declined' ? 'declined' : p.connectivityPrompt === 'agreed' && consented ? 'agreed' : 'pending';
    if (prompt === 'declined' && consented) prompt = 'agreed';
    const version = typeof p.connectivityConsentVersion === 'string' ? p.connectivityConsentVersion : null;
    if (prompt === 'agreed' && version !== currentVersion) {
      // Under that agreement every switch was set by the user (the screen, then Settings): its OFFs are choices.
      const off = new Set<AppConnectivityToggle>(savedOff);
      if (p.helpMyGroupsEnabled !== true) off.add('helpGroups');
      if (p.communityRelayEnabled !== true) off.add('community');
      if (p.friendCourierRelayEnabled !== true) off.add('courier');
      if (p.groupMailbox === false) off.add('mailbox');
      if (p.stationMode !== true) off.add('station');
      // B3.4: Offline group relay and Emergency relay are choices only in a blob written by a build that had them; an
      // older agreement never saw them, so they are proposed ON (not assumed agreed: nothing runs until Agree).
      if ('groupRelayEnabled' in p && p.groupRelayEnabled !== true) off.add('groupRelay');
      if ('emergencyRelayEnabled' in p && p.emergencyRelayEnabled !== true) off.add('emergency');
      return reaskConsent(off);
    }
    return {
      connectivityPrompt: prompt,
      connectivityConsentAt: consented ? at : null,
      connectivityConsentVersion: prompt === 'agreed' ? version : null,
      connectivityExplicitOff: savedOff,
      helpMyGroupsEnabled: consented && p.helpMyGroupsEnabled === true,
      groupRelayEnabled: consented && p.groupRelayEnabled === true,
      emergencyRelayEnabled: consented && p.emergencyRelayEnabled === true,
      ...(consented ? {} : { communityRelayEnabled: false, friendCourierRelayEnabled: false }),
    };
  }
  if (relay.relayConsentAt !== null) {
    // B3.3: the step-3 sheet did not disclose the B3.2/B3.3 terms: shown once. Its relay switches are the user's choices
    // (help my groups did not exist then: never chose, proposed ON).
    const off = new Set<AppConnectivityToggle>(explicitOff);
    if (p.communityRelayEnabled === false) off.add('community');
    if (p.friendCourierRelayEnabled === false) off.add('courier');
    return reaskConsent(off);
  }
  if ('relayConsentAt' in p && relay.relayKeepPending === null && p.relayAdviceDismissed === true) {
    // A refusal also covers the group mailbox (carrying other members' frames), so the switch shows what runs.
    return { connectivityPrompt: 'declined', connectivityConsentAt: null, connectivityExplicitOff: explicitOff, helpMyGroupsEnabled: false, groupRelayEnabled: false, emergencyRelayEnabled: false, groupMailbox: false };
  }
  // Never chose. An older version's explicit relay OFF (saved false without the step-3 marker; the old default was ON).
  if (!('relayConsentAt' in p) && p.communityRelayEnabled === false) explicitOff.push('community', 'courier');
  return { connectivityPrompt: 'pending', connectivityConsentAt: null, connectivityExplicitOff: explicitOff, helpMyGroupsEnabled: false, groupRelayEnabled: false, emergencyRelayEnabled: false };
}

export function ensureBridgeInstallId(existing: string): string {
  const normalized = existing.trim().toLowerCase();
  if (INSTALL_ID_RE.test(normalized)) return normalized;
  return bytesToHex(Crypto.getRandomBytes(16));
}

interface AppState {
  appMode: AppMode;
  crowdProfile: CrowdDensityProfile;
  dutyCycleMode: DutyCycleMode;
  /** v11.2: user chose "Maximum range" (OFF by default; steps down below 15 % battery unless SOS). */
  maxRangeEnabled: boolean;
  /**
   * Community relay: help carry other app phones' encrypted messages. §99 step 3 (B3.1, addendum §76, U061/U068): OFF
   * until the user agrees on the consent sheet (relayConsentAt); the store refuses ON without that consent.
   */
  communityRelayEnabled: boolean;
  /** Smart Courier: carry other people's sealed friend frames. OFF until consent (B3.1); needs community relay. */
  friendCourierRelayEnabled: boolean;
  /** B3.1: when the user agreed to carry other people's encrypted messages (null = never; nothing foreign is carried). */
  relayConsentAt: number | null;
  /**
   * B3.1: an older version had switched relay/courier on silently (the old default). Those values are parked here, off,
   * for the one-time "keep helping?" question (RelayKeepPrompt). null = nothing to ask.
   */
  relayKeepPending: RelayKeepPending | null;
  consentToRelay: (o: { courier: boolean }, now?: number) => void;
  /** B3.2: answer of the first-time connectivity consent screen (see ConnectivityPrompt). */
  connectivityPrompt: ConnectivityPrompt;
  /** B3.2: when the user agreed on the consent screen (null = no valid consent; nothing volunteer runs). */
  connectivityConsentAt: number | null;
  /**
   * B3.2: toggles the user explicitly switched off; the consent screen proposes them OFF. B3.3: kept up to date by
   * Agree and by the Settings switches (withChoice), never by decline or withdraw.
   */
  connectivityExplicitOff: AppConnectivityToggle[];
  /** B3.3: disclosure version the user agreed to (null = none); an older version is asked again. */
  connectivityConsentVersion: string | null;
  /** B3.2: 'help my groups': gateway forwarding of own-group members' frames to and from the internet (volunteer). */
  helpMyGroupsEnabled: boolean;
  setHelpMyGroupsEnabled: (v: boolean) => void;
  /**
   * B3.4 'Offline group relay': pass other members' frames of the user's own groups on over Bluetooth, Nearby or LAN
   * (re-broadcast, multi-hop flood, DTN carry, mailbox, history serving). Volunteer: OFF until the user agrees.
   */
  groupRelayEnabled: boolean;
  setGroupRelayEnabled: (v: boolean) => void;
  /** B3.4 'Emergency relay': forward other people's SOS, SOS cancel and emergency location. OFF until the user agrees. */
  emergencyRelayEnabled: boolean;
  setEmergencyRelayEnabled: (v: boolean) => void;
  /**
   * B3.3: 'Treat Wi-Fi as metered' (hotspots and pocket MiFi that Android reports as unmetered). The volunteer ledger
   * then counts every Wi-Fi against the daily metered allowance. Off by default; persisted.
   */
  treatWifiAsMetered: boolean;
  setTreatWifiAsMetered: (v: boolean) => void;
  /** B3.2: 'Agree & Continue' with the toggles as the user left them. */
  agreeConnectivity: (choices: ConnectivityChoices, now?: number, version?: string) => void;
  /** B3.2: 'Not now' or closing the screen: nothing volunteer; own messaging unchanged; not asked again. */
  declineConnectivity: () => void;
  /** B3.2: Settings, withdraw consent: every volunteer feature off until the user agrees again. */
  withdrawConnectivity: () => void;
  /** §99 step 3, A8 (U006): continuity mode, pause outgoing big files (videos, documents). Text, voice, photos and SOS are never affected. */
  continuityMode: boolean;
  setContinuityMode: (v: boolean) => void;
  /** §99 step 3, A10 (U054): powered relay station (max radio duty only while charging with relay + courier consent). */
  stationMode: boolean;
  setStationMode: (v: boolean) => void;
  resolveRelayKeep: (keep: boolean, now?: number) => void;
  /**
   * Round 2 (review, B3.1): the user said no to relaying (consent 'Not now', keep question 'Keep it off', switched relay
   * off) or closed the advisor's relay tip. The advisor never suggests relay again. Persisted.
   */
  relayAdviceDismissed: boolean;
  setRelayAdviceDismissed: (v: boolean) => void;
  /** 1.4.0 / 11.9.0: the one-time "range features are on" notice was shown and dismissed. */
  rangeNoticeSeen: boolean;
  setRangeNoticeSeen: (v: boolean) => void;
  /** Internet bridge (global relay): ON by default, free. */
  internetBridgeEnabled: boolean;
  /** t610u: true only when the USER switched the internet bridge off. Anything else (old blobs, family guard) is not a choice. */
  internetBridgeUserOff: boolean;
  /** Allow internet bridge to use cellular mobile data when Wi-Fi is unavailable. */
  bridgeAllowCellular: boolean;
  /** Random 32-hex installation identifier generated once on device. */
  bridgeInstallId: string;
  elderlyMode: boolean;
  quietMode: boolean;
  /** v11.5.0: vibration / haptics for the whole app (default ON). Off = no vibration anywhere except SOS (own toggle). */
  vibrationEnabled: boolean;
  /** v11.5.0 Settings → Alerts (see src/settings/alertPrefs.ts). SOS is never switchable. */
  soundEnabled: boolean;
  presenceAlertsEnabled: boolean;
  messageNotificationsEnabled: boolean;
  quietHoursEnabled: boolean;
  quietHoursStartMin: number;
  quietHoursEndMin: number;
  volumeButtonPtt: boolean;
  autoPlayWalkieTalkie: boolean;
  /** v10.2 caregiver option (OFF by default): in elderly mode, auto-play voice from trusted family only. */
  elderlyAutoPlayTrusted: boolean;
  /** v11.2.0: elderly mode plays own-group voice messages by themselves (default ON). */
  elderlyAutoPlayGroup: boolean;
  /** v11.2.0: elderly mode reads incoming group text aloud (default ON). */
  elderlyReadAloud: boolean;
  /** v11.2.0 — BLE pocket/body attenuation compensation in dB (0 = off, else 6–9). */
  pocketOffsetDb: number;
  /** v11.3.0: slower beacons under 20 % battery or while the phone is still (default ON). */
  batterySaverEnabled: boolean;
  /**
   * B3.4 LB: the user explicitly resumed their own communication below 15 % battery (one tap). Remembered until the
   * battery is back at 15 % or charging, or the user turns it off. Never affects volunteer forwarding. Default off.
   */
  personalLowBatteryResume: boolean;
  setPersonalLowBatteryResume: (v: boolean) => void;
  /**
   * B3.4 DF-3 (owner decision OD-9): voice-note captions made on this phone. Off by default for new and existing users;
   * when on, each caption is shown for review (send, edit or skip) before it is sent.
   */
  voiceCaptionsEnabled: boolean;
  setVoiceCaptionsEnabled: (v: boolean) => void;
  /** B3.4 DF-3: separate explicit opt-in: send captions without review (labelled automatic). Off by default. */
  voiceCaptionsAutoSend: boolean;
  setVoiceCaptionsAutoSend: (v: boolean) => void;
  /** 11.6.0 Group mailbox: while plugged in, keep encrypted group frames for up to 12 h for members out of range. Default off. */
  groupMailbox: boolean;
  setGroupMailbox: (v: boolean) => void;
  /** v11.3.0 lost-member alert: 'auto' = on for group leaders only. */
  lostAlertMode: 'auto' | 'on' | 'off';
  lostAlertDistanceM: number;
  lostAlertSilentMin: number;
  trustedMemberIds: number[];
  /** v10.2 elderly listening: slow 0.75× and "hold phone to ear" (earpiece). */
  voiceSlow: boolean;
  voiceEarpiece: boolean;
  onboardingComplete: boolean;
  disclaimerAcceptedAt: number | null;
  radarArmed: boolean;
  /** v11.4.2: the user pressed Stop on the radio — never auto-start it again until they press Start. */
  radioUserStopped: boolean;
  /** v11.4.2: version of the radio default this state was migrated to (0 = upgrade pending, see relayDefaults). */
  radioDefaultVersion: number;
  language: SupportedLanguage;
  madhhab: Madhhab;
  currentFloor: HaramFloor;
  localPressureHpa: number;
  localBatteryPct: number;
  profile: PilgrimProfile;
  setAppMode: (mode: AppMode) => void;
  setCrowdProfile: (p: CrowdDensityProfile) => void;
  setPocketOffsetDb: (db: number) => void;
  setBatterySaverEnabled: (v: boolean) => void;
  setLostAlert: (p: Partial<Pick<AppState, 'lostAlertMode' | 'lostAlertDistanceM' | 'lostAlertSilentMin'>>) => void;
  setDutyCycleMode: (m: DutyCycleMode) => void;
  setMaxRangeEnabled: (v: boolean) => void;
  setCommunityRelayEnabled: (v: boolean) => void;
  setFriendCourierRelayEnabled: (v: boolean) => void;
  setInternetBridgeEnabled: (v: boolean) => void;
  /** Policy writes (family guard) that are NOT the user's choice: they never mark an explicit opt-out. */
  setInternetBridgePolicy: (v: boolean) => void;
  setBridgeAllowCellular: (v: boolean) => void;
  getOrCreateBridgeInstallId: () => string;
  toggleElderlyMode: () => void;
  setElderlyMode: (val: boolean) => void;
  toggleQuietMode: () => void;
  setVibrationEnabled: (v: boolean) => void;
  setAlertPrefs: (p: Partial<Pick<AppState, 'vibrationEnabled' | 'soundEnabled' | 'presenceAlertsEnabled' | 'messageNotificationsEnabled' | 'quietHoursEnabled' | 'quietHoursStartMin' | 'quietHoursEndMin'>>) => void;
  toggleVolumeButtonPtt: () => void;
  toggleAutoPlayWalkieTalkie: () => void;
  setElderlyAutoPlayTrusted: (v: boolean) => void;
  setElderlyAutoPlayGroup: (v: boolean) => void;
  setElderlyReadAloud: (v: boolean) => void;
  toggleTrustedMember: (id: number) => void;
  setVoiceSlow: (v: boolean) => void;
  setVoiceEarpiece: (v: boolean) => void;
  /** Send read receipts over the mesh (ON by default). */
  privacyReadReceipts: boolean;
  /** §99 step 3, A21 (U047): hide sender and preview in every message / voice / photo / call notification (OFF by default). SOS is never hidden. */
  notifPrivate: boolean;
  setNotifPrivate: (v: boolean) => void;
  /** Share online / last-seen presence on hello frames (ON by default). */
  privacyOnlineStatus: boolean;
  /** 1.4.0 / 11.9.0 "Visible to others": everyone (default) | friends | hidden. SOS ignores it. */
  visibility: Visibility;
  setPrivacyReadReceipts: (v: boolean) => void;
  setVisibility: (v: Visibility) => void;
  setPrivacyOnlineStatus: (v: boolean) => void;
  setOnboardingComplete: (val: boolean) => void;
  acceptDisclaimer: () => void;
  setRadarArmed: (val: boolean) => void;
  setRadioUserStopped: (val: boolean) => void;
  setRadioDefaults: (s: { radarArmed: boolean; radioUserStopped: boolean; radioDefaultVersion: number }) => void;
  setLanguage: (lang: SupportedLanguage) => void;
  setMadhhab: (m: Madhhab) => void;
  setCurrentFloor: (f: HaramFloor) => void;
  setTelemetry: (pressureHpa: number, batteryPct: number) => void;
  updateProfile: (patch: Partial<PilgrimProfile>) => void;
  /** ISO 3166-1 alpha-2 or 'auto' (SIM then locale; Saudi Arabia if unknown). */
  emergencyCountry: 'auto' | string;
  setEmergencyCountry: (v: 'auto' | string) => void;
}


export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      appMode: 'pilgrimage',
      crowdProfile: 'normal_haram',
      dutyCycleMode: 'high_alert_1s',
      maxRangeEnabled: false,
      // §99 step 3 (B3.1): nothing foreign is carried until the user agrees (RelayConsentSheet).
      communityRelayEnabled: false,
      friendCourierRelayEnabled: false,
      relayConsentAt: null,
      relayKeepPending: null,
      relayAdviceDismissed: false,
      connectivityPrompt: 'pending',
      connectivityConsentAt: null,
      connectivityExplicitOff: [],
      connectivityConsentVersion: null,
      helpMyGroupsEnabled: false,
      groupRelayEnabled: false,
      emergencyRelayEnabled: false,
      treatWifiAsMetered: false,
      continuityMode: false,
      stationMode: false,
      rangeNoticeSeen: false,
      internetBridgeEnabled: true,
      internetBridgeUserOff: false,
      bridgeAllowCellular: true,
      bridgeInstallId: ensureBridgeInstallId(''),
      elderlyMode: false,
      quietMode: false,
      vibrationEnabled: true,
      soundEnabled: true,
      presenceAlertsEnabled: true,
      messageNotificationsEnabled: true,
      quietHoursEnabled: false,
      quietHoursStartMin: 22 * 60,
      quietHoursEndMin: 6 * 60,
      volumeButtonPtt: true,
      autoPlayWalkieTalkie: false,
      elderlyAutoPlayTrusted: false,
      elderlyAutoPlayGroup: true,
      elderlyReadAloud: true,
      pocketOffsetDb: 0,
      voiceCaptionsEnabled: false,
      voiceCaptionsAutoSend: false,
      batterySaverEnabled: true,
      personalLowBatteryResume: false,
      groupMailbox: true,
      lostAlertMode: 'auto',
      lostAlertDistanceM: 300,
      lostAlertSilentMin: 10,
      trustedMemberIds: [],
      voiceSlow: false,
      voiceEarpiece: false,
      privacyReadReceipts: true,
      notifPrivate: false,
      privacyOnlineStatus: true,
      visibility: 'everyone',
      onboardingComplete: false,
      disclaimerAcceptedAt: null,
      // v11.4.2 (t296u): new installs help extend the mesh by default; the user's Stop is kept (radioUserStopped).
      radarArmed: true,
      radioUserStopped: false,
      radioDefaultVersion: RADIO_DEFAULT_VERSION,
      language: 'en',
      emergencyCountry: 'auto',
      madhhab: 'hanafi',
      currentFloor: 'G',
      localPressureHpa: 1008.5,
      localBatteryPct: 92,
      profile: {
        // v9: random per-install id (v8 gave every phone 101, which collided in the mesh).
        memberId: 1000 + Math.floor(Math.random() * 60000),
        displayName: '',
        age: 0,
        role: 'member',
        bloodType: '',
        medicalNotes: '',
        emergencyPhone: '',
        ed25519PublicKeyHex: '',
      },
      setAppMode: (appMode) => set({ appMode }),
      setCrowdProfile: (crowdProfile) => set({ crowdProfile }),
      setDutyCycleMode: (dutyCycleMode) => set({ dutyCycleMode }),
      setMaxRangeEnabled: (maxRangeEnabled) => set({ maxRangeEnabled }),
      // B3.1: switching ON needs the recorded consent (the consent sheet calls consentToRelay first); OFF always works.
      // B3.3: every user-facing connectivity setter also records the user's explicit choice (withChoice).
      setCommunityRelayEnabled: (communityRelayEnabled) => {
        if (communityRelayEnabled && get().relayConsentAt === null) return;
        set((s) => ({ communityRelayEnabled, connectivityExplicitOff: withChoice(s.connectivityExplicitOff, 'community', communityRelayEnabled) }));
      },
      setFriendCourierRelayEnabled: (friendCourierRelayEnabled) => {
        if (friendCourierRelayEnabled && get().relayConsentAt === null) return;
        set((s) => ({ friendCourierRelayEnabled, connectivityExplicitOff: withChoice(s.connectivityExplicitOff, 'courier', friendCourierRelayEnabled) }));
      },
      setHelpMyGroupsEnabled: (v) => {
        if (v && (get().relayConsentAt === null || get().connectivityConsentAt === null)) return;
        set((s) => ({ helpMyGroupsEnabled: v === true, connectivityExplicitOff: withChoice(s.connectivityExplicitOff, 'helpGroups', v === true) }));
      },
      // B3.4: the two new controls follow the same rule (ON needs the recorded consent; every change is a choice).
      setGroupRelayEnabled: (v) => {
        if (v && (get().relayConsentAt === null || get().connectivityConsentAt === null)) return;
        set((s) => ({ groupRelayEnabled: v === true, connectivityExplicitOff: withChoice(s.connectivityExplicitOff, 'groupRelay', v === true) }));
      },
      setEmergencyRelayEnabled: (v) => {
        if (v && (get().relayConsentAt === null || get().connectivityConsentAt === null)) return;
        set((s) => ({ emergencyRelayEnabled: v === true, connectivityExplicitOff: withChoice(s.connectivityExplicitOff, 'emergency', v === true) }));
      },
      setTreatWifiAsMetered: (v) => set({ treatWifiAsMetered: v === true }),
      agreeConnectivity: (c, now = Date.now(), version = CONNECTIVITY_CONSENT_VERSION) =>
        set({
          connectivityPrompt: 'agreed',
          rangeNoticeSeen: true,
          connectivityConsentAt: now,
          connectivityConsentVersion: version,
          // B3.3: every switch on the screen is the user's choice.
          connectivityExplicitOff: APP_CONNECTIVITY_TOGGLES.filter((k) => c[k] !== true),
          relayConsentAt: now,
          relayKeepPending: null,
          internetBridgeEnabled: c.ownBridge === true,
          internetBridgeUserOff: c.ownBridge !== true,
          bridgeAllowCellular: c.mobileData === true,
          helpMyGroupsEnabled: c.helpGroups === true,
          groupRelayEnabled: c.groupRelay === true,
          emergencyRelayEnabled: c.emergency === true,
          communityRelayEnabled: c.community === true,
          friendCourierRelayEnabled: c.courier === true,
          groupMailbox: c.mailbox === true,
          stationMode: c.station === true,
          relayAdviceDismissed: c.community !== true,
        }),
      declineConnectivity: () =>
        set({
          connectivityPrompt: 'declined',
          connectivityConsentAt: null,
          connectivityConsentVersion: null,
          relayConsentAt: null,
          relayKeepPending: null,
          helpMyGroupsEnabled: false,
          groupRelayEnabled: false,
          emergencyRelayEnabled: false,
          communityRelayEnabled: false,
          friendCourierRelayEnabled: false,
          stationMode: false,
          groupMailbox: false,
          relayAdviceDismissed: true,
        }),
      withdrawConnectivity: () =>
        set({
          connectivityPrompt: 'declined',
          connectivityConsentAt: null,
          connectivityConsentVersion: null,
          relayConsentAt: null,
          relayKeepPending: null,
          helpMyGroupsEnabled: false,
          groupRelayEnabled: false,
          emergencyRelayEnabled: false,
          communityRelayEnabled: false,
          friendCourierRelayEnabled: false,
          stationMode: false,
          groupMailbox: false,
          relayAdviceDismissed: true,
        }),
      setContinuityMode: (continuityMode) => set({ continuityMode: continuityMode === true }),
      setStationMode: (stationMode) => set((s) => ({ stationMode: stationMode === true, connectivityExplicitOff: withChoice(s.connectivityExplicitOff, 'station', stationMode === true) })),
      consentToRelay: ({ courier }, now = Date.now()) =>
        set({ relayConsentAt: now, relayKeepPending: null, communityRelayEnabled: true, friendCourierRelayEnabled: courier }),
      resolveRelayKeep: (keep, now = Date.now()) =>
        set((s) => {
          const parked = s.relayKeepPending;
          if (keep && parked?.community) {
            return { relayConsentAt: now, relayKeepPending: null, communityRelayEnabled: true, friendCourierRelayEnabled: parked.courier };
          }
          return { relayKeepPending: null, relayAdviceDismissed: keep ? s.relayAdviceDismissed === true : true, ...(s.relayConsentAt === null ? { communityRelayEnabled: false, friendCourierRelayEnabled: false } : {}) };
        }),
      setRelayAdviceDismissed: (relayAdviceDismissed) => set({ relayAdviceDismissed: relayAdviceDismissed === true }),
      setRangeNoticeSeen: (rangeNoticeSeen) => set({ rangeNoticeSeen }),
      setInternetBridgeEnabled: (internetBridgeEnabled) =>
        set((s) => ({ internetBridgeEnabled, internetBridgeUserOff: !internetBridgeEnabled, connectivityExplicitOff: withChoice(s.connectivityExplicitOff, 'ownBridge', internetBridgeEnabled) })),
      setInternetBridgePolicy: (internetBridgeEnabled) => set({ internetBridgeEnabled }),
      setBridgeAllowCellular: (bridgeAllowCellular) => set((s) => ({ bridgeAllowCellular, connectivityExplicitOff: withChoice(s.connectivityExplicitOff, 'mobileData', bridgeAllowCellular) })),
      getOrCreateBridgeInstallId: () => {
        const current = get().bridgeInstallId;
        const valid = ensureBridgeInstallId(current);
        if (valid !== current) set({ bridgeInstallId: valid });
        return valid;
      },
      toggleElderlyMode: () => set((s) => ({ elderlyMode: !s.elderlyMode })),
      setElderlyMode: (val) => set({ elderlyMode: val }),
      toggleQuietMode: () => set((s) => ({ quietMode: !s.quietMode })),
      setVibrationEnabled: (vibrationEnabled) => set({ vibrationEnabled }),
      setAlertPrefs: (p) =>
        set({
          ...p,
          ...(p.quietHoursStartMin !== undefined ? { quietHoursStartMin: clampMinuteOfDay(p.quietHoursStartMin, 22 * 60) } : {}),
          ...(p.quietHoursEndMin !== undefined ? { quietHoursEndMin: clampMinuteOfDay(p.quietHoursEndMin, 6 * 60) } : {}),
        }),
      toggleVolumeButtonPtt: () => set((s) => ({ volumeButtonPtt: !s.volumeButtonPtt })),
      toggleAutoPlayWalkieTalkie: () => set((s) => ({ autoPlayWalkieTalkie: !s.autoPlayWalkieTalkie })),
      setElderlyAutoPlayTrusted: (elderlyAutoPlayTrusted) => set({ elderlyAutoPlayTrusted }),
      setElderlyAutoPlayGroup: (elderlyAutoPlayGroup) => set({ elderlyAutoPlayGroup }),
      setElderlyReadAloud: (elderlyReadAloud) => set({ elderlyReadAloud }),
      setPocketOffsetDb: (db) => set({ pocketOffsetDb: clampPocketOffsetDb(db) }),
      // B3.4 DF-3: turning captions off also clears the auto opt-in; the opt-in needs captions on.
      setVoiceCaptionsEnabled: (v) => set(v === true ? { voiceCaptionsEnabled: true } : { voiceCaptionsEnabled: false, voiceCaptionsAutoSend: false }),
      setVoiceCaptionsAutoSend: (v) => set((s) => ({ voiceCaptionsAutoSend: v === true && s.voiceCaptionsEnabled === true })),
      setBatterySaverEnabled: (batterySaverEnabled) => set({ batterySaverEnabled }),
      setPersonalLowBatteryResume: (v) => set({ personalLowBatteryResume: v === true }),
      setGroupMailbox: (groupMailbox) => set((s) => ({ groupMailbox, connectivityExplicitOff: withChoice(s.connectivityExplicitOff, 'mailbox', groupMailbox) })),
      setLostAlert: (p) =>
        set((s) => ({
          lostAlertMode: p.lostAlertMode ?? s.lostAlertMode,
          lostAlertDistanceM: Math.max(50, Math.min(2000, Math.round(p.lostAlertDistanceM ?? s.lostAlertDistanceM))),
          lostAlertSilentMin: Math.max(2, Math.min(60, Math.round(p.lostAlertSilentMin ?? s.lostAlertSilentMin))),
        })),
      toggleTrustedMember: (id) => set((s) => ({ trustedMemberIds: s.trustedMemberIds.includes(id) ? s.trustedMemberIds.filter((x) => x !== id) : s.trustedMemberIds.concat(id) })),
      setVoiceSlow: (voiceSlow) => set({ voiceSlow }),
      setVoiceEarpiece: (voiceEarpiece) => set({ voiceEarpiece }),
      setPrivacyReadReceipts: (privacyReadReceipts) => set({ privacyReadReceipts }),
      setNotifPrivate: (notifPrivate) => set({ notifPrivate: notifPrivate === true }),
      setPrivacyOnlineStatus: (privacyOnlineStatus) => set({ privacyOnlineStatus }),
      setVisibility: (v) => set({ visibility: normalizeVisibility(v) }),
      setOnboardingComplete: (onboardingComplete) => set({ onboardingComplete }),
      acceptDisclaimer: () => set({ disclaimerAcceptedAt: Date.now() }),
      setRadarArmed: (radarArmed) => set({ radarArmed }),
      setRadioUserStopped: (radioUserStopped) => set({ radioUserStopped }),
      setRadioDefaults: ({ radarArmed, radioUserStopped, radioDefaultVersion }) => set({ radarArmed, radioUserStopped, radioDefaultVersion }),
      setLanguage: (language) => set({ language: resolveAppLanguage(language) }),
      setMadhhab: (madhhab) => set({ madhhab }),
      setCurrentFloor: (currentFloor) => set({ currentFloor }),
      setTelemetry: (localPressureHpa, localBatteryPct) => set({ localPressureHpa, localBatteryPct }),
      updateProfile: (patch) => set((s) => ({ profile: { ...s.profile, ...patch } })),
      setEmergencyCountry: (emergencyCountry) => set({ emergencyCountry: emergencyCountry === 'auto' ? 'auto' : emergencyCountry.toUpperCase() }),
    }),
    {
      name: 'umrah-app-store-v9',
      storage: createJSONStorage(() => persistStateStorage),
      partialize: (s) => ({
        appMode: s.appMode,
        crowdProfile: s.crowdProfile,
        maxRangeEnabled: s.maxRangeEnabled,
        communityRelayEnabled: s.communityRelayEnabled === true,
        friendCourierRelayEnabled: s.friendCourierRelayEnabled === true,
        relayConsentAt: s.relayConsentAt ?? null,
        relayKeepPending: s.relayKeepPending ?? null,
        relayAdviceDismissed: s.relayAdviceDismissed === true,
        connectivityPrompt: s.connectivityPrompt,
        connectivityConsentAt: s.connectivityConsentAt ?? null,
        connectivityExplicitOff: s.connectivityExplicitOff ?? [],
        connectivityConsentVersion: s.connectivityConsentVersion ?? null,
        helpMyGroupsEnabled: s.helpMyGroupsEnabled === true,
        groupRelayEnabled: s.groupRelayEnabled === true,
        emergencyRelayEnabled: s.emergencyRelayEnabled === true,
        treatWifiAsMetered: s.treatWifiAsMetered === true,
        continuityMode: s.continuityMode === true,
        stationMode: s.stationMode === true,
        rangeNoticeSeen: s.rangeNoticeSeen === true,
        internetBridgeEnabled: s.internetBridgeEnabled,
        internetBridgeUserOff: s.internetBridgeUserOff === true,
        bridgeAllowCellular: s.bridgeAllowCellular,
        bridgeInstallId: s.bridgeInstallId,
        elderlyMode: s.elderlyMode,
        quietMode: s.quietMode,
        vibrationEnabled: s.vibrationEnabled,
        soundEnabled: s.soundEnabled,
        presenceAlertsEnabled: s.presenceAlertsEnabled,
        messageNotificationsEnabled: s.messageNotificationsEnabled,
        quietHoursEnabled: s.quietHoursEnabled,
        quietHoursStartMin: s.quietHoursStartMin,
        quietHoursEndMin: s.quietHoursEndMin,
        volumeButtonPtt: s.volumeButtonPtt,
        elderlyAutoPlayTrusted: s.elderlyAutoPlayTrusted,
        elderlyAutoPlayGroup: s.elderlyAutoPlayGroup,
        elderlyReadAloud: s.elderlyReadAloud,
        pocketOffsetDb: s.pocketOffsetDb,
        voiceCaptionsEnabled: s.voiceCaptionsEnabled === true,
        voiceCaptionsAutoSend: s.voiceCaptionsEnabled === true && s.voiceCaptionsAutoSend === true,
        batterySaverEnabled: s.batterySaverEnabled,
        personalLowBatteryResume: s.personalLowBatteryResume,
        groupMailbox: s.groupMailbox,
        lostAlertMode: s.lostAlertMode,
        lostAlertDistanceM: s.lostAlertDistanceM,
        lostAlertSilentMin: s.lostAlertSilentMin,
        trustedMemberIds: s.trustedMemberIds,
        voiceSlow: s.voiceSlow,
        voiceEarpiece: s.voiceEarpiece,
        privacyReadReceipts: s.privacyReadReceipts,
        notifPrivate: s.notifPrivate === true,
        privacyOnlineStatus: s.privacyOnlineStatus,
        visibility: normalizeVisibility(s.visibility),
        onboardingComplete: s.onboardingComplete,
        disclaimerAcceptedAt: s.disclaimerAcceptedAt,
        radarArmed: s.radarArmed,
        radioUserStopped: s.radioUserStopped,
        radioDefaultVersion: s.radioDefaultVersion,
        language: s.language,
        emergencyCountry: s.emergencyCountry ?? 'auto',
        madhhab: s.madhhab,
        currentFloor: s.currentFloor,
        profile: s.profile,
      }),
      // v11.4.2: a store saved by 11.4.1 or older keeps every value; only the radio-default marker is set to "pending"
      // (0) so MeshSession.applyRadioDefaultMigration can decide once, with the groups loaded (relayDefaults.ts).
      merge: (persisted, current) => {
        const p = (persisted ?? undefined) as Partial<AppState> | undefined;
        if (!p) return current;
        // 11.9.0 (t610u): the internet bridge is ON unless the user explicitly turned it off. A saved `false` without the
        // explicit-choice marker (written by an older version) is not a choice.
        const bridgeOn = p.internetBridgeEnabled === true || p.internetBridgeUserOff === true ? {} : { internetBridgeEnabled: true };
        const relay = mergeRelayConsent(p as Record<string, unknown>);
        const merged = { ...current, ...p, ...bridgeOn, ...mergeRadioDefaults(p, current), ...relay, ...mergeConnectivityConsent(p as Record<string, unknown>, relay) };
        merged.language = resolveAppLanguage(merged.language);
        return merged;
      },
    }
  )
);

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useAppStore);

/**
 * P0-A / A4 (2026-12-07): the hydrated encrypted profile is the primary evidence that an identity existed before, so a
 * lost profile seed is never silently replaced (ProfileIdentity.ensure). Waits up to 5 s for hydration to finish or the
 * protected store to report locked. A4 r3 (owner decision 2026-12-07): a locked store is always "profile not loaded",
 * even on a proven first install, so no identity is created or advertised until encrypted storage works.
 */
const IDENTITY_EVIDENCE_WAIT_MS = 5000;
function storageMode(): string {
  try {
    return typeof secureKv.secureStorageStatus === 'function' ? secureKv.secureStorageStatus().mode : 'pending';
  } catch {
    return 'pending';
  }
}
registerIdentityEvidence(async () => {
  const deadline = Date.now() + IDENTITY_EVIDENCE_WAIT_MS;
  while (!useAppStore.persist.hasHydrated() && storageMode() !== 'locked' && Date.now() < deadline) {
    // A5 r6 correction: a marked identity now waits for this evidence when the profile record is not hydrated yet
    // (ProfileIdentity markedSeedBinding), so the wait ends as soon as hydration finishes, not only on the next 25 ms poll.
    await new Promise<void>((resolve) => {
      let unsubscribe: (() => void) | null = null;
      const timer = setTimeout(() => finish(), 25);
      const finish = () => {
        clearTimeout(timer);
        unsubscribe?.();
        resolve();
      };
      unsubscribe = useAppStore.persist.onFinishHydration(() => finish());
    });
  }
  if (useAppStore.persist.hasHydrated()) {
    const state = useAppStore.getState();
    const profile = state.profile;
    // A4 fix r2: phones onboarded before 9a4708a never recorded the identity in the profile; onboarding, or a protected
    // store established by a pre-A4 build, still shows the phone was used before. A check that cannot run throws
    // (ProfileIdentity then reports "cannot tell right now").
    const priorUse =
      state.onboardingComplete === true ||
      (typeof secureKv.secureStoreEstablishedBeforeFirstInstallNote === 'function' &&
        (await secureKv.secureStoreEstablishedBeforeFirstInstallNote()));
    return {
      hydrated: true,
      profileKeyHex: typeof profile?.ed25519PublicKeyHex === 'string' ? profile.ed25519PublicKeyHex : '',
      userId: typeof profile?.userId === 'string' ? profile.userId : '',
      priorUse,
    };
  }
  return { hydrated: false, profileKeyHex: '', userId: '' };
});
// A5 fix r2: the profile's recorded signing key and user id, read synchronously (ProfileIdentity start-up check).
registerProfileRecordSource(() => {
  if (!useAppStore.persist.hasHydrated()) return { hydrated: false, profileKeyHex: '', userId: '' };
  const profile = useAppStore.getState().profile;
  return {
    hydrated: true,
    profileKeyHex: typeof profile?.ed25519PublicKeyHex === 'string' ? profile.ed25519PublicKeyHex : '',
    userId: typeof profile?.userId === 'string' ? profile.userId : '',
  };
});
