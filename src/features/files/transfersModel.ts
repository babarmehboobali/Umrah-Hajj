/**
 * "Files" transfer list and bulk-card progress (UI_FEATURE_REGISTER item 4, Hajj). Adapted from RoamMesh 5.1
 * `features/meshdrop/transfersModel.ts`, but derived from Hajj's own data: video/document messages (`msg.bulk`) in the
 * mesh store, whose receiver progress is the count of verified chunks the BulkAssembler reports (src/mesh/bulkMedia.ts
 * BulkProgress, written into `bulk.got` by RichChatEngine). Nothing is estimated: progress is chunks received / chunks
 * announced.
 *
 * Send progress: Hajj records no per-chunk send progress (the sender's local copy is complete and the chunks are
 * streamed fire-and-forget on the fast link), so outgoing items are shown as "Sent" without a bar. Showing a sending
 * percentage would be invented.
 */
import type { MeshMessage } from '@/types';

export type FileTransferState = 'sent' | 'receiving' | 'received' | 'available' | 'failed';

type Bulk = NonNullable<MeshMessage['bulk']>;

export interface BulkProgressView {
  state: FileTransferState;
  /** Whole percent 0..99 while receiving (never 100 before the file is assembled and verified), else 0 or 100. */
  pct: number;
  got: number;
  n: number;
}

/** One rule for the chat bubble and the Files list. */
export function bulkProgressView(b: Pick<Bulk, 'n' | 'got' | 'uri' | 'failed'>, mine: boolean): BulkProgressView {
  const n = Number.isFinite(b.n) && b.n > 0 ? Math.floor(b.n) : 0;
  const got = Math.max(0, Math.min(n, Number.isFinite(b.got) ? Math.floor(b.got as number) : 0));
  if (mine) return { state: b.uri ? 'sent' : 'failed', pct: b.uri ? 100 : 0, got: n, n };
  if (b.uri) return { state: 'received', pct: 100, got: n, n };
  if (b.failed) return { state: 'failed', pct: 0, got, n };
  if (got > 0 && n > 0) return { state: 'receiving', pct: Math.min(99, Math.round((got / n) * 100)), got, n };
  return { state: 'available', pct: 0, got: 0, n };
}

/** Screen-reader progress value (accessibilityValue) — only while a transfer is actually running. */
export function progressA11yValue(v: BulkProgressView): { min: number; max: number; now: number } | undefined {
  return v.state === 'receiving' ? { min: 0, max: 100, now: v.pct } : undefined;
}

export interface FileTransferRow {
  key: string;
  id: string;
  thread: string;
  groupId?: string;
  mine: boolean;
  kind: 'video' | 'doc';
  name: string;
  size: number;
  peerName: string;
  ts: number;
  view: BulkProgressView;
}

export function isActiveTransfer(s: FileTransferState): boolean {
  return s === 'receiving';
}

/** Newest first; running transfers before the rest. Bounded so a long history never slows the screen. */
export function buildFileTransfers(messages: readonly MeshMessage[], selfId: number, limit = 50): FileTransferRow[] {
  const rows: FileTransferRow[] = [];
  for (const m of messages) {
    const b = m?.bulk;
    if (!b || m.deletedForAll || m.deletedAtMs) continue;
    const mine = m.senderId === selfId;
    rows.push({
      key: `${m.thread ?? ''}:${m.id}`,
      id: m.id,
      thread: m.thread ?? 'group',
      groupId: m.groupId,
      mine,
      kind: b.k === 'video' ? 'video' : 'doc',
      name: b.name || (b.k === 'video' ? 'Video' : 'Document'),
      size: Number.isFinite(b.size) && b.size > 0 ? b.size : 0,
      peerName: m.senderName ?? '',
      ts: m.timestampMs ?? 0,
      view: bulkProgressView(b, mine),
    });
  }
  rows.sort((a, b) => Number(isActiveTransfer(b.view.state)) - Number(isActiveTransfer(a.view.state)) || b.ts - a.ts);
  return rows.slice(0, Math.max(0, limit));
}
