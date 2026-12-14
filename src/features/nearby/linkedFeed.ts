/**
 * t476u/t477u: feeds People nearby from the linked-network services (BitChat adapter, internet links).
 * Labels only — nothing here friends, joins or posts anything.
 */
import { usePeopleNearbyStore as useStore } from './usePeopleNearbyStore';
import { makeLinkedPerson, type LinkedVia } from './linkedPeople';

export function noteLinkedPeer(network: string, senderId: string, nick: string, via: LinkedVia, now: number = Date.now()): void {
  const p = makeLinkedPerson(network, senderId, nick, via, now);
  if (p) useStore.getState().noteLinked(p);
}

export function noteLinkedPeers(list: readonly { network: string; senderId: string; nick: string; via: LinkedVia }[] | undefined, now: number = Date.now()): void {
  for (const x of list ?? []) noteLinkedPeer(x.network, x.senderId, x.nick, x.via, now);
}

export function clearLinkedPeople(): void {
  useStore.getState().clearLinked();
}
