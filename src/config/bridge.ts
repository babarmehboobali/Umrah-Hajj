import Constants from 'expo-constants';
import type { BridgeTier } from '../mesh/InternetBridge';

export const DEFAULT_MESH_BRIDGE_URL = 'https://umrah-mesh-bridge.smartpathapps.workers.dev';

export interface MeshBridgeConfig {
  baseUrl: string;
  appKey: string;
  tier: BridgeTier;
  isConfigured: boolean;
}

/**
 * SECURITY HOLD (same as RoamMesh 5.1; audit finding S4). The legacy bridge authenticates every phone with ONE HMAC key
 * compiled into the app; anyone who unpacks an APK can extract it. While this is true the mesh bridge runs ONLY in a QA
 * device build (see deviceQaBridgeUrl: per-device dk1 keys, no shared key in the APK); every release build sets neither
 * QA variable and keeps the bridge off, also when a key was injected at build time. meshInternetBridgePermitted() reads
 * it. Setting it to false lifts the hold for release builds, which needs the owner's approval of the reviewed Worker
 * change and its deployment (SDK relay/BRIDGE_DEVICE_AUTH.md).
 */
export const INTERNET_BRIDGE_SECURITY_HOLD: boolean = true;

// B3.3: the QA URL rule and check live in ./bridgeQa (no expo-constants import, so pure modules can use them).
import { QA_BRIDGE_URL_RE, deviceQaBridgeUrl } from './bridgeQa';
export { QA_BRIDGE_URL_RE, deviceQaBridgeUrl };

/**
 * Which bridge mode was inlined into this bundle. Folded by the minifier to one string, like the
 * smartpath-engine-build marks; scripts/check-smartpath-off.sh requires 'smartpath-bridge:off' in release builds.
 */
export const SMARTPATH_BRIDGE_BUILD_MARK: string =
  process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE === 'device-qa' ? 'smartpath-bridge:device-qa' : 'smartpath-bridge:off';

/**
 * May the mesh internet bridge run in this build? While the security hold is on (INTERNET_BRIDGE_SECURITY_HOLD, today
 * in every build): only in a device-qa build with an explicit origin-only bridge URL (both variables). With the hold
 * lifted (an owner decision): always, with the configured bridge.
 */
export function bridgePermittedBy(hold: boolean, qaBridgeUrl: string | null): boolean {
  return hold ? qaBridgeUrl !== null : true;
}
export function meshInternetBridgePermitted(): boolean {
  return bridgePermittedBy(INTERNET_BRIDGE_SECURITY_HOLD, deviceQaBridgeUrl());
}

/**
 * Step 3 round 2 review (RangeNoticeBanner.tsx:70): what a status line may call 'on'. The user's switch alone is a
 * preference; the bridge really runs only when this build may run it too (the flag-off release never does).
 */
export function bridgeShownOn(userSwitchOn: boolean, permitted: boolean): boolean {
  return userSwitchOn === true && permitted === true;
}

export type MeshBridgeAuth = 'hmac' | 'device';

export interface MeshInternetBridgeConfig extends MeshBridgeConfig {
  /** 'device': dk1 per-device signatures (no app key); 'hmac': the legacy shared key. */
  auth: MeshBridgeAuth;
}

/**
 * Configuration of the mesh internet bridge (frames, WebSocket, attestation). In a device-qa build: the QA URL and
 * device auth, configured without an app key. Otherwise exactly getMeshBridgeConfig() (which the separate opt-in
 * linked-networks service keeps using unchanged).
 */
export function getMeshInternetBridgeConfig(): MeshInternetBridgeConfig {
  const qaUrl = deviceQaBridgeUrl();
  if (qaUrl !== null) {
    return { baseUrl: qaUrl, appKey: '', tier: 'free', isConfigured: qaUrl.length > 0, auth: 'device' };
  }
  return { ...getMeshBridgeConfig(), auth: 'hmac' };
}

export function getMeshBridgeConfig(): MeshBridgeConfig {
  const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, unknown>;

  const rawUrl = typeof extra.meshBridgeUrl === 'string' ? extra.meshBridgeUrl.trim() : '';
  const baseUrl = (rawUrl.length > 0 ? rawUrl : DEFAULT_MESH_BRIDGE_URL).replace(/\/+$/, '');

  const appKey = typeof extra.meshBridgeKey === 'string' ? extra.meshBridgeKey.trim() : '';

  const rawTier = typeof extra.meshBridgeTier === 'string' ? extra.meshBridgeTier.trim().toLowerCase() : '';
  const tier: BridgeTier = rawTier === 'paid' ? 'paid' : 'free';

  return {
    baseUrl,
    appKey,
    tier,
    isConfigured: baseUrl.length > 0 && appKey.length > 0,
  };
}

/**
 * Relay audit H1: configuration of the linked-networks Worker client (/v1/links: Telegram, Matrix, Delta Chat, Briar).
 * That endpoint only speaks the legacy shared APP HMAC key, which INTERNET_BRIDGE_SECURITY_HOLD exists to retire, and it
 * has no dk1 device mode. So while the hold is on it is unconfigured in every build (no key, no request), also when a
 * key was injected at build time. With the hold lifted (owner decision) it is exactly getMeshBridgeConfig().
 */
export function linksBridgeConfigFor(hold: boolean): MeshBridgeConfig {
  if (hold) {
    const base = getMeshBridgeConfig();
    return { baseUrl: base.baseUrl, appKey: '', tier: base.tier, isConfigured: false };
  }
  return getMeshBridgeConfig();
}
export function getLinksBridgeConfig(): MeshBridgeConfig {
  return linksBridgeConfigFor(INTERNET_BRIDGE_SECURITY_HOLD);
}
