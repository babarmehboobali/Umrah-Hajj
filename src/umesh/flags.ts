/**
 * Unified mesh feature flags. EVERYTHING IS OFF in this build.
 *
 * Turning a flag on is a release decision: it needs the owner's approval, the independent security review of the
 * unified mesh (docs/06_security_and_quota_control/SECURITY_REPORT.md) and, for the hub flags, a deployed hub with a
 * signed bootstrap document. With all flags false no code of src/umesh runs, no key is created, no network request
 * is made, and both applications behave exactly as before.
 */

/** Master switch: device identity, sealed device-to-device packets over the existing radio links. */
export const UMESH_ENABLED = false;
/** Hub client: enrolment, inbox, internet bridging. Needs UMESH_ENABLED and a signed bootstrap (config.ts). */
export const UMESH_HUB_ENABLED = false;
/** Direct internet sessions (WebRTC). Needs UMESH_HUB_ENABLED and the react-native-webrtc dependency. */
export const UMESH_DIRECT_ENABLED = false;
/** Shows "Network participation" and "Mesh diagnostics" in Settings. */
export const UMESH_SETTINGS_VISIBLE = false;

export function umeshActive(): boolean {
  return UMESH_ENABLED;
}
