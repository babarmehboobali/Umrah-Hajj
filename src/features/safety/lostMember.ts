/** v11.3.0 lost-member alert for leaders — PURE (unit-tested). */
export interface LostCheckPeer {
  memberId: number;
  name: string;
  distanceMeters?: number;
  lastHeardMs: number;
}

export interface LostAlertConfig {
  distanceM: number;
  silentMin: number;
}

export type LostReason = 'distance' | 'silent';
export interface LostHit {
  memberId: number;
  name: string;
  reason: LostReason;
  value: number;
}

/** Re-alert about the same member at most this often. */
export const LOST_ALERT_COOLDOWN_MS = 10 * 60_000;
/** Don't call anyone "silent" in the first minutes after the group session started. */
export const LOST_WARMUP_MS = 3 * 60_000;

export function lostAlertEnabled(mode: 'auto' | 'on' | 'off', isLeader: boolean): boolean {
  return mode === 'on' || (mode === 'auto' && isLeader);
}

export function findLostMembers(
  peers: LostCheckPeer[],
  cfg: LostAlertConfig,
  now: number,
  lastAlerted: Map<number, number>,
  sessionStartMs: number,
  selfId: number,
): LostHit[] {
  const out: LostHit[] = [];
  const silentMs = cfg.silentMin * 60_000;
  for (const p of peers) {
    if (p.memberId === selfId) continue;
    const last = lastAlerted.get(p.memberId) ?? 0;
    if (now - last < LOST_ALERT_COOLDOWN_MS) continue;
    const quietFor = now - p.lastHeardMs;
    if (quietFor >= silentMs && now - sessionStartMs >= Math.max(LOST_WARMUP_MS, silentMs)) {
      out.push({ memberId: p.memberId, name: p.name, reason: 'silent', value: Math.floor(quietFor / 60_000) });
    } else if (quietFor < silentMs && typeof p.distanceMeters === 'number' && Number.isFinite(p.distanceMeters) && p.distanceMeters > cfg.distanceM) {
      out.push({ memberId: p.memberId, name: p.name, reason: 'distance', value: Math.round(p.distanceMeters) });
    }
  }
  for (const h of out) lastAlerted.set(h.memberId, now);
  return out;
}
