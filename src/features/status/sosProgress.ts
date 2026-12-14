/**
 * v11.4.2 look pass: SOS progress states, only when the underlying data exists.
 * Waiting = radio is on / SOS is active but no neighbour has taken the frame.
 * Forwarded = at least one nearby phone was given the frame (lastLinks or similar).
 * Acknowledged = at least one group member acked.
 */
export type SosProgressKind = 'waiting' | 'forwarded' | 'acknowledged';

export interface SosProgress {
  kind: SosProgressKind;
  count?: number;
  names?: string[];
}

export function sosProgress(input: {
  active: boolean;
  lastLinks?: number | null;
  ackedNames?: string[];
}): SosProgress | null {
  if (!input.active) return null;
  const names = (input.ackedNames ?? []).filter(Boolean);
  if (names.length > 0) return { kind: 'acknowledged', count: names.length, names };
  const links = input.lastLinks ?? 0;
  if (links > 0) return { kind: 'forwarded', count: links };
  return { kind: 'waiting' };
}

export function formatSosProgress(
  p: SosProgress,
  copy: { waiting: string; forwarded: string; ack: string },
): string {
  if (p.kind === 'waiting') return copy.waiting;
  if (p.kind === 'forwarded') return copy.forwarded.replace('{count}', String(p.count ?? 0));
  const name = p.names?.join(', ') ?? '';
  return copy.ack.replace('{name}', name).replace('{count}', String(p.count ?? 0));
}
