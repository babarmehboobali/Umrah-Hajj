/** v11.2.0 dua player — PURE view-state derivation from the audio engine's playback events (unit-tested). */
export type PlaybackLike = { id: string | null; playing: boolean; positionSec: number; durationSec: number };
export type DuaStatus = 'idle' | 'loading' | 'playing' | 'paused';
export interface DuaUiState {
  status: DuaStatus;
  /** 0..1 */
  progress: number;
  positionSec: number;
  durationSec: number;
}

export const duaId = (id: string): string => `dua:${id}`;
const IDLE: DuaUiState = { status: 'idle', progress: 0, positionSec: 0, durationSec: 0 };

/**
 * Only ONE dua can be active: any dua other than pb.id is idle. `pendingId` = tapped but the player has not
 * reported yet (shows a spinner instead of a fake "playing").
 */
export function duaUiState(pb: PlaybackLike, id: string, pendingId: string | null = null): DuaUiState {
  if (pb.id !== duaId(id)) return pendingId === id ? { ...IDLE, status: 'loading' } : IDLE;
  const durationSec = pb.durationSec > 0 ? pb.durationSec : 0;
  const positionSec = Math.max(0, Math.min(pb.positionSec, durationSec || pb.positionSec));
  const progress = durationSec > 0 ? Math.min(1, positionSec / durationSec) : 0;
  return { status: pb.playing ? 'playing' : 'paused', progress, positionSec, durationSec };
}

/** The main button label/action for the current state. */
export function primaryAction(status: DuaStatus): 'play' | 'pause' | 'resume' {
  return status === 'playing' ? 'pause' : status === 'paused' ? 'resume' : 'play';
}

export function formatSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
