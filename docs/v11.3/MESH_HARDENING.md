# Mesh hardening — v11.3.0

Prompt: `MESH_REVIEW_PROMPT.md`. Model replies: `mesh-review/` (none yet — see its README; collect via browser).
Evidence base so far: the new crowd stress simulator (`src/mesh/sim/crowdSim.ts`, `__tests__/crowdStress.test.ts`),
which runs the real relay code (decideIncoming + SeenCache, computeCrowdRelayPlan, RelayBudget, CrowdPeerTracker)
over 500–1,000 simulated phones with bounded links (6–8 per phone).

## Stress results (before → after the v11.3 changes)

| Scenario (1,000 phones, 120 m plaza, 25 m range, 8 links) | Before | After |
|---|---|---|
| SOS coverage of phones reachable within TTL 6 | 100 % (3 seeds) | 100 % |
| Chat coverage within TTL 4, own group | 86–92 % | 92–96 % |
| Chat transmissions per delivered phone (naive flood ≈ 1.0) | ~0.5 | ~0.55 |
| Double sends by one phone (dedup) | 0 | 0 |
| 100 concurrent senders: max SeenCache size | ≤ 8,000 (cap) | same |
| CrowdPeerTracker.count() × 100,000 at 1,000 peers | 1,369 ms | < 300 ms (throttled prune) |
| Sparse 500-phone corridor coverage | 92–100 % | same |

No runaway floods, no unbounded growth, TTL never exceeded (max hops = TTL + 1).

## Attribution table

Sources: **SIM** = found by the crowd simulator; **SR** = engineering self-review against the prompt; model columns stay "—" until replies arrive.

| # | Suggestion | Source | Claude | Gemini | DeepSeek | ChatGPT | Perplexity | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | Own-group copy-suppression threshold 3 → 4 on bounded links (foreign stays 3) | SIM | — | — | — | — | — | **Done 11.3.0**, tested |
| 2 | Throttle CrowdPeerTracker prune to 1/s (was O(1,000) per relay decision) | SIM | — | — | — | — | — | **Done 11.3.0**, tested |
| 3 | Outbox retry backoff after 3 tries: 15 s → 30 s → 60 s cap, 0–20 % per-message jitter; new link still forces resend; SOS unchanged | SR | — | — | — | — | — | **Done 11.3.0**, tested |
| 4 | Battery saver: 4 s beacons < 20 % or when still (never during SOS/alarms) | SR (batch item) | — | — | — | — | — | **Done 11.3.0**, tested |
| 5 | Crowd stress harness in CI (500/1,000 phones, dedup, TTL, caps, CPU) | SR (batch item) | — | — | — | — | — | **Done 11.3.0** |
| 6 | "TTL upgrade": if a duplicate arrives with a higher TTL than the copy we relayed, relay once more (fixes the remaining TTL-edge misses) | SIM | — | — | — | — | — | Deferred — changes dedup semantics; needs on-device airtime numbers |
| 7 | Adaptive TTL (3 in > 50-neighbour crowds, 5 when sparse) | SR | — | — | — | — | — | Deferred — sim shows storms already bounded; risk of shrinking reach |
| 8 | Bloom-filter dedup to raise SeenCache capacity at fixed memory | SR | — | — | — | — | — | Deferred — 8,000-entry Map is fine up to 100 concurrent floods |
| 9 | Spray-and-wait for foreign DTN carry (limit copies per frame) | SR | — | — | — | — | — | Deferred — needs copy counter in the wire frame (wire change) |
| 10 | SMS fallback for SOS/location (composer intent, user taps send) | Survey | — | — | — | — | — | Planned (survey doc) |
| 11 | Meshtastic/LoRa companion bridge behind a flag | Survey | — | — | — | — | — | Next version |

## Deferred, and why
Everything that changes the wire format, dedup semantics or reach (6–9) waits for device airtime measurements
and the model replies; the simulator is in place to A/B each one before it ships.
