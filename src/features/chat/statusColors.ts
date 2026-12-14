import { STATUS_BACKGROUNDS } from '@/mesh/ChatRich';

/** 1.1.3 text-status backgrounds (index travels on the wire as `bg`). White text passes WCAG AA on each. */
export const STATUS_COLORS: readonly string[] = ['#0F766E', '#1D4ED8', '#7C3AED', '#BE185D', '#B45309', '#15803D', '#334155', '#9F1239'];

export function statusColor(bg: number): string {
  const i = Number.isInteger(bg) && bg >= 0 && bg < STATUS_BACKGROUNDS ? bg : 0;
  return STATUS_COLORS[i] ?? '#0F766E';
}

export function statusAgeLabel(at: number, now: number, mins: string, hours: string): string {
  const m = Math.max(0, Math.floor((now - at) / 60_000));
  if (m < 60) return mins.replace('{n}', String(m));
  return hours.replace('{n}', String(Math.floor(m / 60)));
}
