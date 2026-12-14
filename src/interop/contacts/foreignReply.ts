/**
 * Relay audit H3 (RELAY_TECHNOLOGY_STATUS_REPORT.md section 6): honest replies in a foreign-contact thread.
 *
 * - BitChat has no private DM in this build: a reply is a PUBLIC broadcast to everyone nearby. It is sent only after the
 *   user confirms that it is public, and it is shown as sent only when the broadcast really went out.
 * - Nostr, Telegram, Matrix, Delta Chat and Briar replies have no transmit path in this build, so the composer is
 *   replaced by an honest note. Nothing is appended to the thread as "sent".
 * Pure: the screen injects the confirmation and the BitChat post.
 */
import type { LinkedNetwork } from '../flags';

export type ForeignReplyMode = 'public_broadcast' | 'unavailable';

export function foreignReplyMode(network: LinkedNetwork): ForeignReplyMode {
  return network === 'bitchat' ? 'public_broadcast' : 'unavailable';
}

export type ForeignReplyResult = 'sent_public' | 'not_sent' | 'unavailable' | 'cancelled' | 'empty';

export interface ForeignReplyDeps {
  /** Asks the user to confirm a public post; resolves true only on an explicit yes. */
  confirmPublic: () => Promise<boolean>;
  /** Broadcasts publicly on BitChat; true only when it really went out. */
  postBitchat: (text: string) => Promise<boolean>;
  /** Records the sent message in the thread (called only after a successful post). */
  appendSent: (text: string) => void;
}

export async function sendForeignReply(network: LinkedNetwork, rawText: string, deps: ForeignReplyDeps): Promise<ForeignReplyResult> {
  const text = rawText.trim();
  if (!text) return 'empty';
  if (foreignReplyMode(network) !== 'public_broadcast') return 'unavailable';
  if (!(await deps.confirmPublic())) return 'cancelled';
  let ok = false;
  try {
    ok = (await deps.postBitchat(text)) === true;
  } catch {
    ok = false;
  }
  if (!ok) return 'not_sent';
  deps.appendSent(text);
  return 'sent_public';
}
