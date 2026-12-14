/**
 * §99 step 3 (A8 / A10): port of RoamMesh `src/features/hypermesh/continuity.ts` (U006 continuity mode, U054 powered
 * relay station). PURE, unit-tested (continuityStation.test.ts, from RoamMesh hypermesh300).
 */

/** Bulk-media scheduling only. Never use this decision to suppress emergency or text delivery. */
export function bulkAllowed(input: { continuity: boolean; sos: boolean; batteryPct: number; saver: boolean }): boolean {
  return !input.continuity && !input.sos && !(input.saver && Number.isFinite(input.batteryPct) && input.batteryPct >= 0 && input.batteryPct < 15);
}

/**
 * Local radio handoff only proves a link exists, not delivery to the intended friend. Use the existing consent-aware
 * pair bridge when the destination is not recently heard, or on bounded periodic attempts.
 */
export function mediaBridgeAttempt(links: number, attempt: number): number {
  return links <= 0 || attempt % 3 === 0 ? 1 : 0;
}

/** Opt-in fixed station only increases the existing duty cycle while power and consent are present. */
export function stationActive(i: { enabled: boolean; charging: boolean; adult: boolean; communityRelay: boolean; courier: boolean }): boolean {
  return i.enabled && i.charging && i.adult && i.communityRelay && i.courier;
}
