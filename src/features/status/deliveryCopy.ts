import type { DeliveryState } from '@/mesh/MeshProtocol';

/**
 * Honest per-message status (v11.4.2 look pass):
 * pending / not sent → "Waiting for connection"
 * sent with no ack → "Sent to a relay"
 * real ack → "Delivered"
 */
export type SimpleDelivery = 'waiting' | 'relay' | 'delivered' | 'expired';

export function simpleDelivery(state: DeliveryState): SimpleDelivery {
  switch (state) {
    case 'not_sent':
      return 'waiting';
    case 'sent_waiting':
      return 'relay';
    case 'partial':
    case 'delivered':
      return 'delivered';
    case 'expired':
      return 'expired';
  }
}

/**
 * QA 2026-12-01: the label under an outgoing bubble must agree with its tick. The read tick (every recipient read
 * it) used to sit above "Delivered" because the label ignored read receipts; a read message now says "Read".
 */
export type BubbleStatus = SimpleDelivery | 'read';

export function bubbleStatus(delivery: SimpleDelivery, tick: 'clock' | 'sent' | 'delivered' | 'read' | 'failed'): BubbleStatus {
  if (tick === 'read') return 'read';
  return delivery;
}
