/**
 * Unified mesh configuration of this application. No secret lives here or anywhere else in the app: the hub
 * authenticates the device's own key, not something compiled into the APK.
 */
import type { HubEndpoint } from './core/bootstrap';
import { fromB64u } from './core/bytes';

/** Application namespace on the wire: 1 = RoamMesh, 2 = Hajj & Umrah Offline Chat. */
export const UMESH_APP_ID: number = 2;

/**
 * Public keys allowed to sign the bootstrap document (base64url, 32 bytes each; two entries allow a key change).
 * EMPTY until the owner generates a key with tools/sign-bootstrap.mjs — with no key pinned, no remote endpoint list
 * is ever accepted.
 */
export const UMESH_BOOTSTRAP_KEYS_B64U: readonly string[] = [];

/**
 * Hubs compiled into the build. EMPTY on purpose: no hub is deployed yet, and an endpoint that does not exist must
 * not be shipped. Filled in together with the first hub deployment.
 */
export const UMESH_DEFAULT_HUBS: readonly HubEndpoint[] = [];

export function bootstrapKeys(): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (const k of UMESH_BOOTSTRAP_KEYS_B64U) {
    try {
      const b = fromB64u(k);
      if (b.length === 32) out.push(b);
    } catch {
      // a malformed pin is ignored (it can only make verification stricter)
    }
  }
  return out;
}
