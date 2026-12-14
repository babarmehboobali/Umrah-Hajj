/**
 * rm-ie-v1 group text sidecar policy (SmartPath SDK documentation/SECURE_TRANSPORT_ADAPTER.md). PURE.
 *
 * Hajj is at stage H1 (section 12): receive-only. It opens `_ie` and advertises `ief`, and it never attaches `_ie`:
 * SMARTPATH_ENGINE_SEND_MODE (src/config/featureFlags.ts) is 'off' in every Hajj build, whatever the environment says,
 * and the 'smartpath-engine-send:off' bundle mark is enforced by scripts/check-smartpath-off.sh and
 * scripts/check-smartpath-receive-only.sh. Sending arrives only with H2, together with RoamMesh's 'gated' stage.
 *
 * P2PMeshBridge must not import values from here (only types): the flag-off bundle should not load the kit. The bridge
 * uses the literal '_ie', which a test checks against IE_BODY_KEY.
 */
export { IE_ADVERT_KEY, IE_BODY_KEY } from '@modules/smartpath-infoengine/src/group/constants';
export type { EngineFrameCaps } from '@modules/smartpath-infoengine/src/group/caps';

/**
 * GROUP_PROFILE_V1 (fixed codec profile via applyPeerCapabilities) was approved by the SDK owner on 2026-12-01 for
 * QA send builds only (section 18, decision record D1). It stays false here because Hajj has no send path (H1,
 * receive-only): the profile is applied only by a sender, and Hajj never seals `_ie`. Hajj's receivers need no profile
 * to decode RoamMesh QA frames sent with it (a configurePractical session accepts every practical codec it has).
 * Turn it on only together with H2 sending.
 */
export const IE_GROUP_PROFILE_V1_APPROVED = false as const;
