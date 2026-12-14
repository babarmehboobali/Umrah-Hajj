/**
 * 11.6.0: bridge attestation client (Android Play Integrity; iOS App Attest is a stub until the Apple account is ready).
 *
 * Fully inert unless the Worker's /v1/health reports attest = "observe" | "require". Old Workers (no `attest` field) and
 * ATTEST_MODE=off make every function here a no-op, so shipping this changes nothing until the server side is enabled.
 * The session token is kept in memory only.
 */
import { Platform } from 'react-native';
import { sha256 } from '@noble/hashes/sha256';
import { bridgeHostForUrl, type BridgeDeviceSigner } from './bridgeDeviceAuth/signer';

const SESSION_REFRESH_MS = 5 * 60 * 60 * 1000;
const HEALTH_RECHECK_MS = 60 * 60 * 1000;

let session: { token: string; at: number } | null = null;
let healthAt = 0;
let serverMode: 'off' | 'observe' | 'require' = 'off';
let inFlight: Promise<void> | null = null;

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Nonce the Worker expects: base64url(sha256("<install>|<ts>")). */
export function attestNonce(installId: string, ts: number | string): string {
  return b64url(sha256(new TextEncoder().encode(`${installId.toLowerCase()}|${ts}`)));
}

/** Headers to add to bridge requests; empty when there is no live session. */
export function attestHeaders(now: number = Date.now()): Record<string, string> {
  return session && now - session.at < SESSION_REFRESH_MS + 30 * 60 * 1000 ? { 'x-umb-session': session.token } : {};
}
/** Value for the `ses` query parameter of the WebSocket URL, or null. */
export function attestQueryValue(now: number = Date.now()): string | null {
  return attestHeaders(now)['x-umb-session'] ?? null;
}
export function resetAttestForTests(): void {
  session = null;
  healthAt = 0;
  serverMode = 'off';
  inFlight = null;
}

interface Deps {
  baseUrl: string;
  installId: string;
  appKey: string;
  fetchFn: typeof fetch;
  now?: () => number;
  platform?: string;
  getToken?: (nonce: string) => Promise<string | null>;
  /** signBridgeRequest from InternetBridge (injected to avoid a circular import). */
  sign: (appKey: string, method: string, path: string, params: Record<string, string | number | undefined>, tsMs: number, installId: string, body?: string) => string;
  /** dk1 device key (device-qa builds): signs the attestation call instead of the app key; installId must be its id. */
  deviceSigner?: BridgeDeviceSigner | null;
}

/** Best-effort; never throws, never blocks the bridge. Call before flushing/polling. */
export function ensureAttestSession(d: Deps): Promise<void> {
  // Stage 1 review: no device key and no app key (a device-qa phone whose dk1 key could not be loaded): nothing could
  // authenticate the call, and the legacy branch would sign with an HMAC under an empty key. Skip attestation.
  if (!d.deviceSigner && !d.appKey) return Promise.resolve();
  if (inFlight) return inFlight;
  const now = (d.now ?? Date.now)();
  if (session && now - session.at < SESSION_REFRESH_MS) return Promise.resolve();
  inFlight = (async () => {
    try {
      if (healthAt === 0 || now - healthAt > HEALTH_RECHECK_MS) {
        const h = await d.fetchFn(`${d.baseUrl}/v1/health`);
        const j = h.ok ? ((await h.json()) as { attest?: string }) : {};
        serverMode = j.attest === 'observe' || j.attest === 'require' ? j.attest : 'off';
        healthAt = now;
      }
      if (serverMode === 'off') return;
      const platform = d.platform ?? Platform.OS;
      if (platform !== 'android') return; // iOS App Attest: not implemented yet (needs the Apple developer account)
      const ts = now;
      const getToken =
        d.getToken ??
        ((n: string) => {
          // Lazy: keeps the native module out of unit tests and out of non-Android code paths.
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { UmrahP2PBridge } = require('../../modules/umrah-p2p-bridge') as typeof import('../../modules/umrah-p2p-bridge');
          return UmrahP2PBridge.requestIntegrityToken(n);
        });
      const token = await getToken(attestNonce(d.installId, ts));
      if (!token) return;
      const body = JSON.stringify({ token, ts: String(ts) });
      const path = '/v1/attest/android';
      const auth = d.deviceSigner
        ? d.deviceSigner.sign({ method: 'POST', host: bridgeHostForUrl(d.baseUrl), path, ts, body }).headers
        : { 'x-umb-install': d.installId, 'x-umb-ts': String(ts), 'x-umb-sig': d.sign(d.appKey, 'POST', path, {}, ts, d.installId, body) };
      const res = await d.fetchFn(`${d.baseUrl}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...auth },
        body,
      });
      if (!res.ok) return;
      const j = (await res.json()) as { session?: string };
      if (typeof j.session === 'string') session = { token: j.session, at: now };
    } catch {
      /* attestation is optional while the server is in observe mode */
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}
