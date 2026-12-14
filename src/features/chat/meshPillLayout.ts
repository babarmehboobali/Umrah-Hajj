/**
 * QA 2026-12-01 (Chats mesh pill): the status text and the advisor title shared one row with the advice limited to a
 * single line, so it was cut to "Permissions nee…" at normal size and both parts were cut at font scale 2.0.
 * At normal sizes the advice may now wrap to two lines; from a 1.3x system font scale the two parts stack, each with
 * the full pill width.
 */
export const MESH_PILL_STACK_FONT_SCALE = 1.3;

export interface MeshPillLayout {
  stacked: boolean;
  statusLines: number;
  adviceLines: number;
}

export function meshPillLayout(fontScale: number): MeshPillLayout {
  const fs = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1;
  if (fs >= MESH_PILL_STACK_FONT_SCALE) return { stacked: true, statusLines: 3, adviceLines: 2 };
  return { stacked: false, statusLines: 2, adviceLines: 2 };
}
