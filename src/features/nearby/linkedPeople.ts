/**
 * 1.1.2 / 11.6.0 (t476u/t477u): people from LINKED networks in People nearby (BitChat-protocol apps such as
 * BitChat / Zemzeme / airhop and BitChat relay boxes over our clean-room BitChat adapter; Nostr public notes over the
 * internet links). Pure logic, memory only.
 *  - Always labelled "via <network>"; never auto-friended, never added to any group or public room automatically.
 *  - `canRequest` is false for every linked network today: our adapters handle PUBLIC traffic only (no BitChat
 *    Noise DMs, no NIP-17), so the UI offers view / mention only — no friend request.
 */
import { sanitizeNick } from './nearbyPolicy';

export type LinkedVia = 'radio' | 'tunnel' | 'internet';
export interface LinkedPerson {
  /** network + ':' + sender id (BitChat peer id hex / Nostr pubkey) */
  key: string;
  network: string;
  senderId: string;
  nick: string;
  via: LinkedVia;
  lastSeen: number;
  canRequest: boolean;
}

/** Radio/tunnel peers announce every ~30 s; internet authors are only "seen" when they post. */
export const LINKED_RADIO_EXPIRE_MS = 3 * 60_000;
export const LINKED_INTERNET_EXPIRE_MS = 30 * 60_000;
export const LINKED_MAX = 200;

/** Networks where a friend request / DM would be possible (none yet: public-only adapters). */
export const DM_CAPABLE_NETWORKS: readonly string[] = [];

export function linkedExpireMs(via: LinkedVia): number {
  return via === 'internet' ? LINKED_INTERNET_EXPIRE_MS : LINKED_RADIO_EXPIRE_MS;
}

export function makeLinkedPerson(network: string, senderId: string, nick: string, via: LinkedVia, now: number): LinkedPerson | null {
  const id = String(senderId || '').replace(/[^0-9a-zA-Z]/g, '').slice(0, 64);
  if (!id || !network) return null;
  return {
    key: `${network}:${id}`,
    network,
    senderId: id,
    nick: sanitizeNick(nick || '') || `${network}-${id.slice(0, 4)}`,
    via,
    lastSeen: now,
    canRequest: DM_CAPABLE_NETWORKS.includes(network),
  };
}

export function noteLinkedPerson(list: Record<string, LinkedPerson>, p: LinkedPerson, now: number): Record<string, LinkedPerson> {
  const next: Record<string, LinkedPerson> = {};
  for (const [k, v] of Object.entries(list)) if (now - v.lastSeen <= linkedExpireMs(v.via) && v.lastSeen <= now + 1000) next[k] = v;
  const prev = next[p.key];
  // A radio sighting beats a tunnel/internet one for the label; keep the best nickname we have.
  const via: LinkedVia = prev && prev.via === 'radio' && p.via !== 'radio' && now - prev.lastSeen < 60_000 ? 'radio' : p.via;
  next[p.key] = { ...p, via, nick: p.nick || prev?.nick || p.nick };
  const keys = Object.keys(next);
  if (keys.length > LINKED_MAX) {
    keys.sort((a, b) => next[a]!.lastSeen - next[b]!.lastSeen);
    for (const k of keys.slice(0, keys.length - LINKED_MAX)) delete next[k];
  }
  return next;
}

export function visibleLinkedPeople(list: Record<string, LinkedPerson>, blocked: readonly string[], now: number): LinkedPerson[] {
  const b = new Set(blocked);
  return Object.values(list)
    .filter((p) => !b.has(p.key) && now - p.lastSeen <= linkedExpireMs(p.via))
    .sort((a, c) => c.lastSeen - a.lastSeen);
}

/** "via BitChat / Zemzeme" style label from the shared network labels. */
export function linkedNetworkName(network: string, labels: Readonly<Record<string, string>>): string {
  return labels[network] ?? network;
}
