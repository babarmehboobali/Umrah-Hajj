/**
 * Interop feature flags. EVERYTHING DEFAULTS OFF (master switch, every network and the BitChat tunnel). Relay audit H2:
 * BitChat BLE, the BitChat tunnel and Nostr start only after the B3.2 connectivity consent (or the user's explicit
 * switch on the Linked networks screen); see useInteropStore for the upgrade path. Turning a radio link on in a
 * shipped build additionally requires the native foreign-BLE profile (INTEROP_DESIGN.md §7); bridge links require the
 * Worker changes in docs/interop/worker/ to be deployed and the accounts in INTEROP_DESIGN.md §9 to exist.
 */
export type LinkedNetwork = 'bitchat' | 'nipbe' | 'meshtastic' | 'meshcore' | 'telegram' | 'nostr' | 'matrix' | 'deltachat' | 'briar' | 'reticulum' | 'berty' | 'serval';

/**
 * t238u: ranked by Google Play installs of the main app on each network, top to least (checked Nov 2026):
 * Telegram 1B+, BitChat 1M+ (incl. Zemzeme/OpenChat forks, same protocol), Briar 1M+, Element/Matrix 1M+,
 * Delta Chat 1M+, Meshtastic 500K+, Nostr (Amethyst 100K+), MeshCore 100K+, NIP-BE (Samiz, sideload).
 * Our own mesh is always ahead of all of these (FALLBACK_ORDER in router/LinkRouter.ts).
 */
/*
 * v11.5.0 (t347u): Reticulum/Sideband (LXMF over RNS), Berty (Wesh/libp2p) and Serval Mesh are listed so users can see
 * the plan, but this build has NO implementation for them (no RNS/LXMF stack, no Wesh/IPFS node, Serval is unmaintained),
 * so the Linked networks screen always shows them as "Not available yet" and the router never gets a transport for them.
 */
export const LINKED_NETWORKS: readonly LinkedNetwork[] = ['telegram', 'bitchat', 'briar', 'matrix', 'deltachat', 'meshtastic', 'nostr', 'meshcore', 'nipbe', 'reticulum', 'berty', 'serval'];

/**
 * t383u/t386u: the owner ships phone-only — no LoRa radios or other hardware. Meshtastic / MeshCore need a radio,
 * so they are hidden from the Linked networks screen and can never be switched on (code kept for a later version).
 */
export const HARDWARE_NETWORKS: readonly LinkedNetwork[] = ['meshtastic', 'meshcore'];
export const VISIBLE_LINKED_NETWORKS: readonly LinkedNetwork[] = LINKED_NETWORKS.filter((n) => !HARDWARE_NETWORKS.includes(n));

/** Human labels for linked networks, shared by the Linked-networks panel and the Requests/foreign-thread screens. */
export const NETWORK_LABEL: Readonly<Record<LinkedNetwork, string>> = {
  bitchat: 'BitChat / Zemzeme',
  nipbe: 'Nostr (Bluetooth, NIP-BE)',
  meshtastic: 'Meshtastic',
  meshcore: 'MeshCore',
  telegram: 'Telegram',
  nostr: 'Nostr (relays)',
  matrix: 'Element / Matrix',
  deltachat: 'Delta Chat / e-mail',
  briar: 'Briar (gateway)',
  reticulum: 'Reticulum / Sideband',
  berty: 'Berty',
  serval: 'Serval Mesh',
};

/** Approximate Play installs shown next to each name (plain text, no logos). */
export const NETWORK_INSTALLS: Readonly<Record<LinkedNetwork, string>> = {
  telegram: '1B+',
  bitchat: '1M+',
  briar: '1M+',
  matrix: '1M+',
  deltachat: '1M+',
  meshtastic: '500K+',
  nostr: '100K+',
  meshcore: '100K+',
  nipbe: '',
  reticulum: '',
  berty: '',
  serval: '',
};

export type LinkKind = 'ble_mesh' | 'lora_radio' | 'internet_bridge';

export const LINK_KIND: Readonly<Record<LinkedNetwork, LinkKind>> = {
  bitchat: 'ble_mesh',
  nipbe: 'ble_mesh',
  meshtastic: 'lora_radio',
  meshcore: 'lora_radio',
  telegram: 'internet_bridge',
  nostr: 'internet_bridge',
  matrix: 'internet_bridge',
  deltachat: 'internet_bridge',
  briar: 'internet_bridge',
  reticulum: 'internet_bridge',
  berty: 'ble_mesh',
  serval: 'ble_mesh',
};

export interface InteropFlags {
  /** Master switch for all linked networks. */
  enabled: boolean;
  bitchat: {
    enabled: boolean;
    showInbound: boolean;
    tunnel: boolean;
    allowUserPosts: boolean;
    testnet: boolean;
  };
  /** Nostr-over-BLE (NIP-BE draft) */
  nipbe: { enabled: boolean };
  meshtastic: { enabled: boolean };
  meshcore: { enabled: boolean };
  telegram: { enabled: boolean };
  nostr: { enabled: boolean };
  matrix: { enabled: boolean };
  deltachat: { enabled: boolean };
  briar: { enabled: boolean };
  reticulum: { enabled: boolean };
  berty: { enabled: boolean };
  serval: { enabled: boolean };
}

const on = Object.freeze({ enabled: true });

/**
 * Every network ON (the v11.4.1 default, kept as a helper for tests and for an explicit "turn everything on").
 * Relay audit H2: no longer the shipped default.
 */
export const ALL_ON_INTEROP_FLAGS: Readonly<InteropFlags> = Object.freeze({
  enabled: true,
  bitchat: Object.freeze({ enabled: true, showInbound: true, tunnel: true, allowUserPosts: true, testnet: false }),
  nipbe: on,
  meshtastic: on,
  meshcore: on,
  telegram: on,
  nostr: on,
  matrix: on,
  deltachat: on,
  briar: on,
  reticulum: on,
  berty: on,
  serval: on,
});

/** All-OFF flags (used for the reset path and tests that need a clean baseline). */
export const ALL_OFF_INTEROP_FLAGS: Readonly<InteropFlags> = Object.freeze({
  enabled: false,
  bitchat: Object.freeze({ enabled: false, showInbound: true, tunnel: true, allowUserPosts: true, testnet: false }),
  nipbe: Object.freeze({ enabled: false }),
  meshtastic: Object.freeze({ enabled: false }),
  meshcore: Object.freeze({ enabled: false }),
  telegram: Object.freeze({ enabled: false }),
  nostr: Object.freeze({ enabled: false }),
  matrix: Object.freeze({ enabled: false }),
  deltachat: Object.freeze({ enabled: false }),
  briar: Object.freeze({ enabled: false }),
  reticulum: Object.freeze({ enabled: false }),
  berty: Object.freeze({ enabled: false }),
  serval: Object.freeze({ enabled: false }),
});

/**
 * Relay audit H2: the shipped default. Everything OFF, including the BitChat tunnel (carrying strangers' BitChat
 * traffic over our mesh is volunteer forwarding and needs the B3.2 consent).
 */
export const DEFAULT_INTEROP_FLAGS: Readonly<InteropFlags> = Object.freeze({
  ...ALL_OFF_INTEROP_FLAGS,
  bitchat: Object.freeze({ ...ALL_OFF_INTEROP_FLAGS.bitchat, tunnel: false }),
});

/** Turn every linked network (and the master switch) ON, preserving bitchat sub-flags. */
export function allNetworksOn(f: InteropFlags): InteropFlags {
  return {
    ...f,
    enabled: true,
    bitchat: { ...f.bitchat, enabled: true },
    nipbe: { enabled: true }, meshtastic: { enabled: true }, meshcore: { enabled: true },
    telegram: { enabled: true }, nostr: { enabled: true }, matrix: { enabled: true },
    deltachat: { enabled: true }, briar: { enabled: true },
    reticulum: { enabled: true }, berty: { enabled: true }, serval: { enabled: true },
  };
}

export function networkActive(f: InteropFlags, n: LinkedNetwork): boolean {
  if (HARDWARE_NETWORKS.includes(n)) return false; // phone-only build: radio links can never activate
  return f.enabled && f[n].enabled;
}

export function bitchatActive(f: InteropFlags): boolean {
  return networkActive(f, 'bitchat');
}

/** Immutable toggle helper for the settings screen. */
export function withNetwork(f: InteropFlags, n: LinkedNetwork, enabled: boolean): InteropFlags {
  return { ...f, [n]: { ...f[n], enabled } } as InteropFlags;
}

/** Parses persisted flags defensively; anything unknown falls back to the (OFF) default. */
export function parseInteropFlags(raw: unknown): InteropFlags {
  const d = DEFAULT_INTEROP_FLAGS;
  if (!raw || typeof raw !== 'object') return { ...d } as InteropFlags;
  const r = raw as Record<string, unknown>;
  const bool = (v: unknown, dflt: boolean) => (typeof v === 'boolean' ? v : dflt);
  const net = (n: LinkedNetwork) => {
    const x = (r[n] && typeof r[n] === 'object' ? r[n] : {}) as Record<string, unknown>;
    return { enabled: bool(x.enabled, false) };
  };
  const b = (r.bitchat && typeof r.bitchat === 'object' ? r.bitchat : {}) as Record<string, unknown>;
  return {
    enabled: bool(r.enabled, false),
    bitchat: {
      enabled: bool(b.enabled, false),
      showInbound: bool(b.showInbound, d.bitchat.showInbound),
      tunnel: bool(b.tunnel, d.bitchat.tunnel),
      allowUserPosts: bool(b.allowUserPosts, d.bitchat.allowUserPosts),
      testnet: bool(b.testnet, false),
    },
    nipbe: net('nipbe'),
    meshtastic: { enabled: false },
    meshcore: { enabled: false },
    telegram: net('telegram'),
    nostr: net('nostr'),
    matrix: net('matrix'),
    deltachat: net('deltachat'),
    briar: net('briar'),
    reticulum: net('reticulum'),
    berty: net('berty'),
    serval: net('serval'),
  };
}
