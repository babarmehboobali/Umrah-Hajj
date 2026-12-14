/**
 * B3.4 (owner decision 2026-12-03, relay consent policy CORRECTED; SDK documentation/directives/
 * RELAY_CONSENT_CLARIFICATION.md): the four independent volunteer controls and the one gate every volunteer path asks.
 *
 * - groupRelay ('Offline group relay'): re-broadcast, multi-hop flood, DTN carry, mailbox and history serving of OTHER
 *   members' frames of the user's own group over Bluetooth, Nearby or LAN. Radio only: never counted against the data
 *   allowance.
 * - communityRelay ('Offline community relay'): the same for other groups and strangers (community relay, Smart
 *   Courier, carrier). Radio only: never counted.
 * - internetGateway ('Internet gateway', the B3.2 'Help my groups' switch): uploading or downloading other people's
 *   frames over the internet, own-group members included, and BitChat relaying (BitChat and Nostr keep their own
 *   linked-network consent too). Counted against the 100 MB metered allowance by the internet bridge.
 * - emergencyRelay ('Emergency relay'): forwarding OTHER people's SOS, SOS cancel and emergency location on every
 *   transport, first in line; over the internet it may use the separate 5 MB/day emergency reserve after the 100 MB.
 *
 * Each control is the user's saved, agreed switch AND the vendored ledger's gate (volunteerRadioAllowed: valid consent
 * to the current disclosure, no Stop All, battery at or above the minimum also while charging, readable and writable
 * storage). Nothing here bypasses the ledger; this phone's own messages, receipts and SOS never come here.
 */
import { useAppStore } from '@/store/useAppStore';
import { bridgeVolunteerGate, volunteerConsentActive, volunteerConsentValid, volunteerRadioAllowed } from '@/mesh/relayAccounting/volunteerLedger';
import type { VolunteerGate } from '@/mesh/InternetBridge';
import type { MeshChannel } from '@/mesh/MeshProtocol';

export type RelayControl = 'groupRelay' | 'communityRelay' | 'internetGateway' | 'emergencyRelay';
export const RELAY_CONTROLS: readonly RelayControl[] = ['groupRelay', 'communityRelay', 'internetGateway', 'emergencyRelay'];

/** The user's switch for a control (false until the consent screen's Agree or a Settings switch with consent). */
export function relayControlOn(c: RelayControl): boolean {
  const s = useAppStore.getState();
  switch (c) {
    case 'groupRelay':
      return s.groupRelayEnabled === true;
    case 'communityRelay':
      return s.communityRelayEnabled === true;
    case 'internetGateway':
      return s.helpMyGroupsEnabled === true;
    case 'emergencyRelay':
      return s.emergencyRelayEnabled === true;
  }
}

/**
 * The control is switched on and the ledger's gate is open (consent, Stop All, battery minimum also while charging,
 * storage). Asked live before every volunteer carriage, so a change takes effect at once and 80 % resumes without a
 * restart.
 */
export function relayControlAllowed(c: RelayControl): boolean {
  return relayControlOn(c) && volunteerRadioAllowed();
}

/**
 * The control is switched on with valid consent and no Stop All: forwarding is switched on (it may still be paused by
 * the battery minimum). Decides what runs (native links to other groups, foreign polling), never what is deleted:
 * B3.4 DF-2 custody uses relayControlKept.
 */
export function relayControlConsented(c: RelayControl): boolean {
  return relayControlOn(c) && volunteerConsentActive();
}

/**
 * B3.4 policy fixes (DF-1, DF-2; owner decision 2 'Stop All keeps, battery keeps'): may already-accepted encrypted
 * frames held for others under this control be KEPT? Only the user's switch and valid consent decide. Stop All, the
 * battery minimum, Power Saver and the data allowances stop forwarding and new admissions but never delete what is
 * held; it is forwarded when allowed again. Withdrawn consent or the control switched off deletes it.
 */
export function relayControlKept(c: RelayControl): boolean {
  return relayControlOn(c) && volunteerConsentValid();
}

/** Which controls may carry right now (Settings status line, tests). */
export function relayControlsState(): Record<RelayControl, boolean> {
  const out = {} as Record<RelayControl, boolean>;
  for (const c of RELAY_CONTROLS) out[c] = relayControlAllowed(c);
  return out;
}

export function isSosChannel(ch: MeshChannel | string): boolean {
  return ch === 'sos' || ch === 'sos_cancel';
}

/**
 * B3.4: the channel a carriage of an own-group frame is gated as. `emergency` is decided by the engine from the
 * decrypted body: a beacon_relay frame wrapping a member's SOS or stillness beacon (emergency location), or (task D,
 * device defect (c)) an ack of a member's SOS. Both are gated as an SOS (Emergency relay). No other channel ever is:
 * Emergency relay never carries chat or ordinary acks.
 */
export function emergencyGateChannel(ch: MeshChannel, emergency: boolean | undefined): MeshChannel {
  return emergency === true && (ch === 'beacon_relay' || ch === 'ack') ? 'sos' : ch;
}

/**
 * B3.4 task D: an ack belongs to the emergency path only when every id it acknowledges is an SOS this phone has seen
 * from the group (`isSosId`). An ack that also covers an ordinary message stays ordinary (Offline group relay).
 */
export function ackCoversOnlySos(body: unknown, isSosId: (id: string) => boolean): boolean {
  if (!body || typeof body !== 'object') return false;
  const ids = (body as { for?: unknown }).for;
  return Array.isArray(ids) && ids.length > 0 && ids.every((id) => typeof id === 'string' && isSosId(id));
}

/**
 * The controls a carriage of someone else's frame needs (every one must allow it).
 * - own: a frame of one of the user's groups from another member (authenticated by the group key);
 *   foreign: another group's or a stranger's frame (opaque; its SOS label is not authenticated).
 * - sosAdmitted (foreign only): the label passed the foreign SOS limiter (size and rate). Beyond it the frame is also
 *   ordinary traffic and needs the ordinary control too; Emergency relay is still required for an SOS label.
 * - path: 'radio' (Bluetooth / Nearby / LAN, no data) or 'internet' (upload or download).
 */
export function controlsFor(o: { source: 'own' | 'foreign'; ch: MeshChannel | string; sosAdmitted?: boolean; path: 'radio' | 'internet' }): RelayControl[] {
  const sos = isSosChannel(o.ch);
  if (o.source === 'own') {
    if (sos) return ['emergencyRelay'];
    return [o.path === 'radio' ? 'groupRelay' : 'internetGateway'];
  }
  const ordinary: RelayControl[] = o.path === 'radio' ? ['communityRelay'] : ['communityRelay', 'internetGateway'];
  if (sos) return o.sosAdmitted === true ? ['emergencyRelay'] : ['emergencyRelay', ...ordinary];
  return ordinary;
}

/** May this phone carry someone else's frame on this path now? (controlsFor + the ledger gate.) */
export function carryAllowed(o: Parameters<typeof controlsFor>[0]): boolean {
  return controlsFor(o).every(relayControlAllowed);
}

/** The same, without the battery pause (for purging what is already carried). */
export function carryConsented(o: Parameters<typeof controlsFor>[0]): boolean {
  return controlsFor(o).every(relayControlConsented);
}

/** B3.4 DF-1 / DF-2: may a frame already held for someone else be kept (switch and consent only; see relayControlKept)? */
export function carryKept(o: Parameters<typeof controlsFor>[0]): boolean {
  return controlsFor(o).every(relayControlKept);
}

/**
 * Own-group frames downloaded by this phone's own poll (personal) and re-broadcast over the radio for other members
 * (no data). A member's SOS needs Emergency relay; anything else needs Internet gateway (the gateway's downlink) and
 * Offline group relay (the radio re-broadcast).
 */
export function downlinkRebroadcastAllowed(ch: MeshChannel | string): boolean {
  if (isSosChannel(ch)) return relayControlAllowed('emergencyRelay');
  return relayControlAllowed('internetGateway') && relayControlAllowed('groupRelay');
}

/**
 * BitChat relaying for strangers (the tunnel, relaying on the BitChat radio, writing a far gateway's tunnel): the
 * Internet gateway control and the ledger gate (the BitChat switches keep their own linked-network consent as well).
 */
export function bitchatRelayAllowed(): boolean {
  return relayControlAllowed('internetGateway');
}

/**
 * The internet bridge's gate (InternetBridge VolunteerGate): the ledger's allow / record / reserve / settle / release
 * (consent, Stop All, battery, the 100 MB allowance and the 5 MB emergency reserve, fairness), plus the relay control
 * each upload or download for someone else needs (controls) and the downlink re-broadcast rule (relayDownlink).
 */
export function relayBridgeGate(): VolunteerGate {
  const g = bridgeVolunteerGate(() => relayControlAllowed('internetGateway'));
  return {
    ...g,
    relayDownlink: (ch?: MeshChannel) => downlinkRebroadcastAllowed(ch ?? 'chat'),
    controls: (o: { source: 'own' | 'foreign'; ch: MeshChannel; sosAdmitted: boolean }) =>
      carryAllowed({ source: o.source, ch: o.ch, sosAdmitted: o.sosAdmitted, path: 'internet' }),
    keep: (o?: { source: 'own' | 'foreign'; ch: MeshChannel; sosAdmitted: boolean }) =>
      o ? carryKept({ source: o.source, ch: o.ch, sosAdmitted: o.sosAdmitted, path: 'internet' }) : volunteerConsentValid(),
  };
}
