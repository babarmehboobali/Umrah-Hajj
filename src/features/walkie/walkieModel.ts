/** v11.3.0 walkie-talkie screen — pure helpers (unit-tested without React Native). */
import type { MemberInfo } from '@/mesh/MeshProtocol';
import type { MeshMessage } from '@/types';

export type LinkKind = 'direct' | 'mesh' | 'bridge' | 'none';
export interface LinkSummary {
  kind: LinkKind;
  /** fresh members reachable (direct count for 'direct'). */
  count: number;
  /** smallest hop count seen over the mesh (2+ means relayed). */
  hops: number;
}

export const LINK_FRESH_MS = 90_000;

function kindOf(m: MemberInfo): LinkKind {
  if (m.transport === 'internet') return 'bridge';
  return (m.hops ?? 1) <= 1 ? 'direct' : 'mesh';
}

/** How a clip will travel right now: to one person (targetId) or to the whole group. */
export function linkSummary(members: MemberInfo[], selfId: number, now: number, targetId?: number): LinkSummary {
  const fresh = members.filter((m) => m.memberId !== selfId && now - m.lastHeardMs <= LINK_FRESH_MS);
  const pool = targetId === undefined ? fresh : fresh.filter((m) => m.memberId === targetId);
  if (pool.length === 0) return { kind: 'none', count: 0, hops: 0 };
  const direct = pool.filter((m) => kindOf(m) === 'direct');
  if (direct.length) return { kind: 'direct', count: direct.length, hops: 1 };
  const mesh = pool.filter((m) => kindOf(m) === 'mesh');
  if (mesh.length) return { kind: 'mesh', count: mesh.length, hops: Math.min(...mesh.map((m) => m.hops)) };
  return { kind: 'bridge', count: pool.length, hops: 0 };
}

/** Voice clips for the selected channel, newest first. Group = clips without a private recipient. */
export function voiceClipsFor(messages: MeshMessage[], selfId: number, targetId?: number, limit = 20): MeshMessage[] {
  const out: MeshMessage[] = [];
  for (const m of messages) {
    if (m.type !== 'voice') continue;
    const isPrivate = m.toId !== undefined && m.toId !== null;
    const match =
      targetId === undefined
        ? !isPrivate
        : isPrivate && ((m.senderId === targetId && m.toId === selfId) || (m.senderId === selfId && m.toId === targetId));
    if (match) out.push(m);
  }
  out.sort((a, b) => (b.timestampMs ?? 0) - (a.timestampMs ?? 0));
  return out.slice(0, limit);
}

/** Level meter smoothing: fast attack, slow release, clamped 0..1. */
export function smoothLevel(prev: number, peak: number): number {
  const p = Math.max(0, Math.min(1, Number.isFinite(peak) ? peak : 0));
  // Speech peaks sit low on phone mics; a gentle curve makes normal talking fill the ring.
  const shaped = Math.min(1, Math.sqrt(p) * 1.25);
  return shaped > prev ? prev + (shaped - prev) * 0.6 : prev + (shaped - prev) * 0.18;
}

/** Slide-up distance that locks the talk button (dp). */
export const LOCK_SLIDE_DP = 72;
export type PttGesture = 'idle' | 'holding' | 'locked';

/** Gesture state machine for hold / slide-to-lock / tap-to-send. Returns the next state and what to do. */
export function pttGestureStep(
  state: PttGesture,
  ev: { type: 'down' } | { type: 'move'; dy: number } | { type: 'up' } | { type: 'cancel' },
): { next: PttGesture; action: 'start' | 'stop' | 'lock' | 'cancel' | null } {
  switch (ev.type) {
    case 'down':
      if (state === 'idle') return { next: 'holding', action: 'start' };
      if (state === 'locked') return { next: 'idle', action: 'stop' };
      return { next: state, action: null };
    case 'move':
      if (state === 'holding' && ev.dy <= -LOCK_SLIDE_DP) return { next: 'locked', action: 'lock' };
      return { next: state, action: null };
    case 'up':
      if (state === 'holding') return { next: 'idle', action: 'stop' };
      return { next: state, action: null };
    case 'cancel':
      if (state === 'idle') return { next: 'idle', action: null };
      return { next: 'idle', action: 'cancel' };
  }
}
