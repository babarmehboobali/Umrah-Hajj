import type { DeliveryRecord } from '@/mesh/MeshProtocol';

export type ConfirmationPhase = 'pending' | 'notSent' | 'waiting' | 'partial' | 'confirmed' | 'read' | 'expired';
export interface ConfirmationPresentation { phase: ConfirmationPhase; confirmed: number; total: number; expired: boolean; }

/** Presentation only: deduplicate known-recipient proofs; never infer a route or a failure cause. */
export function confirmationPresentation(record: DeliveryRecord, readBy: readonly number[] = [], queued = false): ConfirmationPresentation {
  const valid = (id: number) => Number.isInteger(id) && id > 0 && id <= 65535;
  const recipients = [...new Set(record.recipients.filter(valid))];
  const read = new Set(readBy.filter(valid));
  const confirmed = new Set([...record.ackedBy, ...readBy].filter(valid));
  const count = recipients.filter((id) => confirmed.has(id)).length;
  const total = recipients.length;
  let phase: ConfirmationPhase;
  if (total > 0 && recipients.every((id) => read.has(id))) phase = 'read';
  else if (total > 0 && count === total) phase = 'confirmed';
  else if (count > 0) phase = 'partial';
  else if (record.expired) phase = 'expired';
  else if (record.attempts > 0 && record.lastLinks > 0) phase = 'waiting';
  else phase = queued ? 'pending' : 'notSent';
  return { phase, confirmed: count, total, expired: record.expired };
}
