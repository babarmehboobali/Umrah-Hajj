import { radioPermissionDenials } from '@/mesh/radioPermissions';

/**
 * Communication engine (port of RoamMesh 5.1 `src/features/comms/commEngine.ts`): pure, deterministic decisions about
 * HOW a message can travel, from what the phone actually knows. No I/O; nothing here promises delivery.
 *
 * Hajj scope (UI_FEATURE_REGISTER item 5): only the Communication Advisor and the honest reach / route / survival
 * helpers are ported and wired (connection-status and the Chats mesh pill). RoamMesh's voice-bitrate and photo-size
 * plans are NOT ported: Hajj's media encoders do not take a plan, so showing one would be dishonest.
 *
 * Hajj differences from RoamMesh (deliberate):
 *  - RoamMesh's "continuity" (pause bulk media) does not exist in Hajj. The battery advice points to the mesh battery
 *    saver in Settings > Battery instead, and is not shown when that saver is already on.
 *  - §99 step 3 (A12, port of RoamMesh 2e5a670): the internet bridge is an advisor input ('bridge_unavailable'). The
 *    bridge counts as on only where this build may run it (release builds keep the security hold) and the user did not
 *    pause it on purpose (commContext.bridgeAdvisorState). Its action opens Settings > Connections, where the bridge
 *    and mobile-data switches are (the card itself sits on the Connection status screen).
 */

export type Reach = 'direct' | 'relay' | 'internet' | 'offline';
export type Route = 'direct' | 'mesh' | 'bridge' | 'queue';

/** Live-presence result (mesh/livePresence FriendLive) → engine reach. */
export function reachFromLive(live: { online: boolean; reach: 'direct' | 'relay' | null; transport?: string }): Reach {
  if (!live.online || !live.reach) return 'offline';
  if (live.reach === 'direct') return 'direct';
  return live.transport === 'internet' ? 'internet' : 'relay';
}

/** Critical battery: below this (and not charging) the phone is in survival territory. */
export const SURVIVAL_BATTERY_PCT = 15;
/** With the OS power saver on, survival starts a little earlier. */
export const SURVIVAL_BATTERY_PCT_SAVER = 20;

export function survivalMode(c: { batteryPct: number | null; powerSaver: boolean; charging: boolean }): boolean {
  if (c.charging) return false;
  const pct = c.batteryPct;
  if (pct === null || !Number.isFinite(pct) || pct < 0) return false; // unknown battery never raises an alarm
  return pct < (c.powerSaver ? SURVIVAL_BATTERY_PCT_SAVER : SURVIVAL_BATTERY_PCT);
}

/** The path the existing send code will take (for honest UI), most direct first. */
export function routeFor(c: { reach: Reach; bridgeUsable: boolean }): Route {
  if (c.reach === 'direct') return 'direct';
  if (c.reach === 'relay') return 'mesh';
  if (c.reach === 'internet' || c.bridgeUsable) return 'bridge';
  return 'queue';
}

/** Best live reach among group members from their last-heard hop counts (members heard in the live window only). */
export function groupReach(members: ReadonlyArray<{ memberId: number; lastHeardMs: number; hops: number; transport?: string }>, selfId: number, now: number, windowMs = 45_000): Reach {
  let best: Reach = 'offline';
  for (const m of members) {
    if (m.memberId === selfId || !Number.isFinite(m.lastHeardMs) || now - m.lastHeardMs > windowMs || now < m.lastHeardMs) continue;
    if (m.transport === 'internet') {
      if (best === 'offline') best = 'internet';
      continue;
    }
    if (m.hops <= 1) return 'direct';
    best = 'relay';
  }
  return best;
}

// ------------------------------------------------------------------------------------------------ advisor

export interface AdvisorInput {
  bluetoothOn: boolean | null;
  bluetoothPresent: boolean | null;
  locationOn: boolean | null;
  deniedPermissions: readonly string[];
  /** Phones heard right now (any transport). */
  livePhones: number;
  relayEnabled: boolean;
  /** Round 2: the user declined relay or dismissed the relay tip: never suggest it again. */
  relayAdviceDismissed?: boolean;
  /** Messages still waiting in the group and friend outboxes. */
  queued: number;
  survival: boolean;
  /** Hajj's mesh battery saver (Settings > Battery) is already on. */
  batterySaver: boolean;
  /** A12: the internet bridge is switched on and allowed to run in this build (not paused on purpose). */
  bridgeEnabled: boolean;
  /** A12: the internet bridge is connected to its server. */
  bridgeOnline: boolean;
}

export type AdviceId =
  | 'permissions'
  | 'bluetooth_off'
  | 'location_off'
  | 'survival'
  | 'nobody_in_range_queued'
  | 'nobody_in_range'
  | 'bridge_unavailable'
  | 'relay_off'
  | 'all_good';

export type AdviceAction = 'app_settings' | 'bluetooth_settings' | 'location_settings' | 'battery_settings' | 'relay_settings' | 'bridge_settings' | 'none';

export interface Advice {
  id: AdviceId;
  severity: 'blocker' | 'warning' | 'info' | 'ok';
  action: AdviceAction;
  /** Interpolation value for the UI string. */
  count?: number;
  /** Round 2: the user may close this item for good (the relay tip). */
  dismissible?: boolean;
}

/**
 * Ordered by what actually stops delivery first: missing permissions and radios block everything; battery limits how
 * long the mesh runs; nobody in range only delays (messages are queued and retried automatically).
 */
export function advise(i: AdvisorInput): Advice[] {
  const out: Advice[] = [];
  const radioDenied = radioPermissionDenials(i.deniedPermissions);
  if (radioDenied.length > 0) out.push({ id: 'permissions', severity: 'blocker', action: 'app_settings', count: radioDenied.length });
  if (i.bluetoothPresent !== false && i.bluetoothOn === false) out.push({ id: 'bluetooth_off', severity: 'blocker', action: 'bluetooth_settings' });
  // A12: the internet bridge is switched on but not connected while messages wait (server unreachable, captive network).
  // Round 2 (device): right after the radio blockers. With Bluetooth off the bridge is the only way out, so this line
  // must be visible then (it was 4th and the card shows 2). Same order as RoamMesh.
  if (i.bridgeEnabled && !i.bridgeOnline && i.queued > 0) out.push({ id: 'bridge_unavailable', severity: 'warning', action: 'bridge_settings', count: i.queued });
  if (i.locationOn === false) out.push({ id: 'location_off', severity: 'warning', action: 'location_settings' });
  if (i.survival && !i.batterySaver) out.push({ id: 'survival', severity: 'warning', action: 'battery_settings' });
  if (i.livePhones <= 0 && i.queued > 0) out.push({ id: 'nobody_in_range_queued', severity: 'info', action: 'none', count: i.queued });
  else if (i.livePhones <= 0) out.push({ id: 'nobody_in_range', severity: 'info', action: 'none' });
  if (out.length === 0) out.push({ id: 'all_good', severity: 'ok', action: 'none' });
  // Round 2 (review, B3.1 opt-in): the relay tip is a dismissible info AFTER everything else; it never hides 'all_good'
  // and is never shown again once the user declined relay or closed the tip (same rule as RoamMesh).
  if (!i.relayEnabled && i.relayAdviceDismissed !== true) out.push({ id: 'relay_off', severity: 'info', action: 'relay_settings', dismissible: true });
  return out;
}

/**
 * The items the advisor card shows (it has room for `max`). In order, except that 'bridge_unavailable' is never cut
 * off: when it would fall outside, it takes the last visible slot (device run A12: hidden behind Bluetooth/permissions).
 */
export function visibleAdvice(advice: readonly Advice[], max: number): Advice[] {
  const n = Math.max(1, Math.floor(max));
  const shown = advice.slice(0, n);
  const bridge = advice.find((a) => a.id === 'bridge_unavailable');
  if (bridge && !shown.includes(bridge)) shown[n - 1] = bridge;
  return shown;
}

/** The one advice the Chats mesh pill surfaces: the first blocker or warning, else none (the pill keeps its text). */
export function pillAdvice(advice: readonly Advice[]): Advice | null {
  const top = advice[0];
  return top && (top.severity === 'blocker' || top.severity === 'warning') ? top : null;
}

/**
 * Where each action goes in Hajj. Settings actions open the app's own Settings sections (Settings > Connections holds
 * the relay switch, Settings > Battery the mesh battery saver); system screens go through the radio bridge.
 * Nothing is changed without the user.
 */
export type AdviceTarget =
  | { kind: 'system'; screen: 'app' | 'bluetooth' | 'location' }
  | { kind: 'route'; pathname: '/(modals)/settings'; params: { section: 'battery' | 'connections' } }
  | { kind: 'none' };

export function adviceTarget(a: AdviceAction): AdviceTarget {
  switch (a) {
    case 'app_settings':
      return { kind: 'system', screen: 'app' };
    case 'bluetooth_settings':
      return { kind: 'system', screen: 'bluetooth' };
    case 'location_settings':
      return { kind: 'system', screen: 'location' };
    case 'battery_settings':
      return { kind: 'route', pathname: '/(modals)/settings', params: { section: 'battery' } };
    case 'relay_settings':
    case 'bridge_settings':
      return { kind: 'route', pathname: '/(modals)/settings', params: { section: 'connections' } };
    default:
      return { kind: 'none' };
  }
}
