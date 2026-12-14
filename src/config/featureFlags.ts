/**
 * Build-time feature flags. Metro inlines EXPO_PUBLIC_* values when the bundle is built, so a flag cannot be
 * toggled by users and needs no stored setting or migration. Release builds never set these.
 */

/**
 * SmartPath Information Delivery Engine (EXPERIMENTAL, default off). When off, nothing imports the engine module
 * and the app behaves exactly as before. When on (QA builds only: EXPO_PUBLIC_SMARTPATH_ENGINE=1), a local
 * self-test screen becomes reachable from Settings > About, and the rm-ie-v1 group sidecar is received (stage H1).
 * The wire format, storage layout of existing data and permissions are unchanged either way.
 */
export const SMARTPATH_ENGINE_ENABLED: boolean = process.env.EXPO_PUBLIC_SMARTPATH_ENGINE === '1';

/**
 * Which way the flag was inlined into this bundle. Written directly on process.env so the minifier folds it to a
 * single string; build scripts look for it to prove the JS bundle matches the build they meant to make.
 */
export const SMARTPATH_ENGINE_BUILD_MARK: string =
  process.env.EXPO_PUBLIC_SMARTPATH_ENGINE === '1' ? 'smartpath-engine-build:on' : 'smartpath-engine-build:off';

/**
 * rm-ie-v1 group text sidecar (documentation/SECURE_TRANSPORT_ADAPTER.md in the SDK, sections 8.3, 12 and 14).
 * The type is shared with RoamMesh. Hajj is at stage H1 (receive-only): it has no send path at all, so the mode is
 * always 'off' here, whatever EXPO_PUBLIC_SMARTPATH_ENGINE_SEND says. Receiving (opening `_ie`) needs only
 * SMARTPATH_ENGINE_ENABLED.
 */
export type SmartPathEngineSendMode = 'off' | 'gated' | 'force';

export const SMARTPATH_ENGINE_SEND_MODE: SmartPathEngineSendMode = 'off';

/**
 * Which send variable was inlined into this bundle, read directly from process.env as in RoamMesh (so a send variable
 * set on any Hajj build still shows up and fails the release, receive-only and QA checks, which require exactly
 * 'smartpath-engine-send:off'). It never turns sending on: SMARTPATH_ENGINE_SEND_MODE above is fixed.
 */
export const SMARTPATH_ENGINE_SEND_BUILD_MARK: string =
  process.env.EXPO_PUBLIC_SMARTPATH_ENGINE_SEND === 'gated'
    ? 'smartpath-engine-send:gated'
    : process.env.EXPO_PUBLIC_SMARTPATH_ENGINE_SEND === 'force'
      ? 'smartpath-engine-send:force'
      : 'smartpath-engine-send:off';
