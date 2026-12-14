/**
 * Public linked-network settings for THIS app (each app has its own Worker, hashtag and nick prefix).
 * Nothing here is secret: the Nostr relays are public and the Worker is reached with the same HMAC signing as the
 * internet bridge (src/config/bridge.ts).
 */
export const LINKS_CONFIG = Object.freeze({
  /** Public Nostr hashtag channel. Standard kind-1 notes tagged ["t", hashtag]. */
  nostrHashtag: 'hajjumrahoffline',
  /** Public, free, no-account relays (wss only). Relay audit L2: listed after an informal check on 2026-11-25 (relay.damus.io refused that test connection, so it is not listed); no round-trip log is stored, so treat them as UNVERIFIED until a logged LIVE_NOSTR=1 run exists. */
  nostrRelays: Object.freeze(['wss://nos.lol', 'wss://relay.primal.net', 'wss://nostr.mom']),
  /** Anonymous public nick prefix (never the user's profile name). */
  nickPrefix: 'umrah',
  /** Shown as the ["client", …] tag on Nostr notes. */
  clientName: 'Hajj & Umrah Offline Chat',
});
