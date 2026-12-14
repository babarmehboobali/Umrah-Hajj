/**
 * B3.2 (owner clarification 2026-12-02): the one place that turns a consent answer or a Settings action into store,
 * ledger and engine state, so the consent screen, the step-3 entry points (relay switch, range banner) and Settings
 * cannot drift apart. Every change takes effect immediately (applyVolunteerSettingsToEngine) and persists (store +
 * ledger blob).
 */
import { useAppStore, connectivityPreset } from '@/store/useAppStore';
import { useInteropStore, interopPreset, type InteropConsentChoices } from '@/interop/useInteropStore';
import { applyVolunteerSettingsToEngine, setCommunityRelayFromSettings } from '@/engines/MeshSession';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { CONNECTIVITY_CONSENT_VERSION, onVolunteerLedgerReady, volunteerLedger } from '@/mesh/relayAccounting/volunteerLedger';

import { normalizeChoices, type AllConsentChoices } from './consentChoices';
import type { ConsentToggleKey } from '@/i18n/connectivityStrings';
export type { AllConsentChoices } from './consentChoices';

/** The screen's proposal: the user's saved explicit choice where one exists, ON where the user never chose. */
export function currentConsentPreset(): AllConsentChoices {
  return { ...connectivityPreset(useAppStore.getState()), ...interopPreset(useInteropStore.getState()) };
}

/**
 * B3.3 (device F1): how the consent screen is seeded, the same for the first-time screen and the Review sheet: the
 * saved choices (currentConsentPreset). Only the switch the user tapped to turn on (`request`) is proposed ON, with
 * what it needs (courier needs community relay, the tunnel needs BitChat).
 */
export function consentSheetSeed(request?: ConsentToggleKey): AllConsentChoices {
  const seed: AllConsentChoices = { ...currentConsentPreset() };
  if (request) {
    seed[request] = true;
    if (request === 'courier' || request === 'station') seed.community = true;
    if (request === 'station') seed.courier = true;
    // B3.4: the group mailbox is a sub-option of Offline group relay; carrying BitChat for others needs Internet gateway.
    if (request === 'mailbox') seed.groupRelay = true;
    if (request === 'bitchatTunnel') {
      seed.bitchat = true;
      seed.helpGroups = true;
    }
  }
  return normalizeChoices(seed);
}

const NO_INTEROP: InteropConsentChoices = { bitchat: false, bitchatTunnel: false, nostr: false };

function applyRadioAndBridge(): void {
  const app = useAppStore.getState();
  p2pMeshController.setInternetBridge(app.internetBridgeEnabled);
  p2pMeshController.setBridgeAllowCellular(app.bridgeAllowCellular);
  applyVolunteerSettingsToEngine();
}

/** 'Agree & Continue' with the toggles as the user left them. */
export function agreeConnectivityConsent(c: AllConsentChoices, now: number = Date.now()): void {
  useAppStore.getState().agreeConnectivity(c, now, CONNECTIVITY_CONSENT_VERSION);
  useInteropStore.getState().applyConsentChoices({ bitchat: c.bitchat, bitchatTunnel: c.bitchatTunnel, nostr: c.nostr });
  useInteropStore.getState().recordConsentChoices({ bitchat: c.bitchat, bitchatTunnel: c.bitchatTunnel, nostr: c.nostr });
  onVolunteerLedgerReady((l) => {
    if (useAppStore.getState().connectivityPrompt === 'agreed') l.giveConsent(CONNECTIVITY_CONSENT_VERSION);
  });
  applyRadioAndBridge();
  // Starts a relay-only radio when community relay is on and no group exists (the store value is already set).
  void setCommunityRelayFromSettings(c.community === true);
}

/** 'Not now' or closing: nothing volunteer, nothing public; the user's own messaging is unchanged. */
export function declineConnectivityConsent(): void {
  useAppStore.getState().declineConnectivity();
  useInteropStore.getState().applyConsentChoices(NO_INTEROP);
  applyRadioAndBridge();
}

/**
 * Settings: withdraw consent. The ledger records the withdrawal; every helping feature switches off at once.
 * Rule (B3.3, the same in both apps): the group mailbox keeps other members' frames for them, so it is volunteer
 * carriage and Withdraw switches it OFF like every helping switch. Withdraw does not overwrite the user's saved choices:
 * the next consent screen proposes them again.
 */
export function withdrawConnectivityConsent(): void {
  volunteerLedger()?.withdrawConsent();
  useAppStore.getState().withdrawConnectivity();
  useInteropStore.getState().stopBitchatTunnel();
  applyRadioAndBridge();
}

/** Settings: immediate Stop All Volunteer Relaying (persists across restarts and days until the user resumes). */
export function stopAllVolunteerRelaying(): void {
  volunteerLedger()?.stopAll();
  applyVolunteerSettingsToEngine();
}

/** Settings: the user's explicit resume after Stop All. Consent and the limits still apply. */
export function resumeVolunteerRelaying(): void {
  volunteerLedger()?.resume();
  applyVolunteerSettingsToEngine();
}

/**
 * Review finding (useInteropStore choice record): an interop blob without the choice-record marker (written by B3.2 or
 * B3.3) is decided by the version the user last agreed to, which the ledger keeps after a withdrawal. A ledger that was
 * unreadable (recovered from corruption) does not know it: the question stays open and the screen keeps proposing the
 * saved OFF switches OFF (privacy first) until the user's next Agree records every switch.
 */
export function resolveInteropChoiceRecordFromLedger(): void {
  const l = volunteerLedger();
  if (!l) return;
  const st = l.state();
  if (st.storageStatus === 'recovered_from_corrupt') return;
  useInteropStore.getState().resolveChoiceRecord(st.consent.version);
}

/**
 * Start-up reconciliation once both the store and the ledger are loaded:
 * - a consent the store carried over from step 3 (or recorded before the ledger existed) is written to a fresh ledger;
 * - a ledger that recorded a withdrawal, or recovered from unreadable storage, wins: the store is set back to declined
 *   or pending (fail closed; the user is asked again only when storage was unreadable).
 */
export function reconcileConnectivityConsent(): void {
  const l = volunteerLedger();
  if (!l) return;
  const app = useAppStore.getState();
  const st = l.state();
  // Review finding: an interop blob without the choice-record marker is decided before anything below can change the
  // ledger's consent.
  resolveInteropChoiceRecordFromLedger();
  const agreed = app.connectivityPrompt === 'agreed' && app.connectivityConsentAt !== null;
  const currentVersion = app.connectivityConsentVersion === CONNECTIVITY_CONSENT_VERSION;
  if (agreed && !currentVersion) {
    // B3.3: an agreement to an earlier disclosure is never written to the ledger as consent to this one: ask again.
    useAppStore.setState({ connectivityPrompt: 'pending', connectivityConsentAt: null, connectivityConsentVersion: null, relayConsentAt: null, helpMyGroupsEnabled: false, groupRelayEnabled: false, emergencyRelayEnabled: false, communityRelayEnabled: false, friendCourierRelayEnabled: false });
    if (st.consent.given && st.consent.version === CONNECTIVITY_CONSENT_VERSION) l.withdrawConsent();
  } else if (agreed) {
    if (st.storageStatus === 'recovered_from_corrupt' && !st.consent.given) {
      useAppStore.getState().withdrawConnectivity();
      useAppStore.setState({ connectivityPrompt: 'pending' });
    } else if (!st.consent.given && st.consent.withdrawnAt !== null) {
      useAppStore.getState().withdrawConnectivity();
    } else if (!st.consent.given) {
      l.giveConsent(CONNECTIVITY_CONSENT_VERSION);
    } else if (st.consent.version !== CONNECTIVITY_CONSENT_VERSION) {
      // The disclosure changed since the user agreed: ask again (the ledger reports consent_outdated meanwhile).
      useAppStore.setState({ connectivityPrompt: 'pending' });
    }
  } else if (st.consent.given && !(app.connectivityPrompt === 'pending' && st.consent.version !== CONNECTIVITY_CONSENT_VERSION)) {
    // A consent to an earlier disclosure while the screen is pending stays as it is (the ledger reports
    // consent_outdated: 'Please review the updated terms', not a withdrawal the user never made).
    l.withdrawConsent();
  }
  applyVolunteerSettingsToEngine();
}
