/** v11.2: 'max_range' = continuous scan, max TX power, BLE Coded PHY where supported, Wi-Fi Aware beacons (Android 8+ hardware). */
export type DutyCycleMode = 'eco_4s' | 'high_alert_1s' | 'max_range';
/** v11.2: 'wifi_aware' beacons (Android, max_range only). */
export type TransportKind = 'ble' | 'multipeer' | 'nearby' | 'lan_udp' | 'wifi_aware' | 'internet' | 'wifi_direct';

export interface NativeBeaconEvent {
  peerId: string;
  rssi: number;
  txPower: number;
  payloadBase64: string;
  transport: TransportKind;
  timestampMs: number;
}

/** v10.1 wire channels. `mesh` carries every v2 frame (relay/ack/sos/hello/ping…); the rest are v10 legacy. */
/** v11.2.0 'live' = live-walkie segments: Nearby / LAN UDP / Multipeer only (native skips BLE GATT). */
export type MeshWireChannel = 'mesh' | 'chat' | 'voice' | 'anchor' | 'sos' | 'rollcall' | 'hajj_sync' | 'chime' | 'live';

export interface NativePayloadEvent {
  /** Local Nearby connection lifetime. The immediate radio neighbour can be a relay. */
  ingressToken?: string | null;
  peerId: string;
  channel: MeshWireChannel;
  dataBase64: string;
  /** v10.1: which link delivered it (older native builds omit it). */
  transport?: TransportKind;
  timestampMs: number;
}

export interface NativePeerStateEvent {
  /** Local Nearby connection lifetime. The immediate radio neighbour can be a relay. */
  ingressToken?: string | null;
  peerId: string;
  state: 'connected' | 'disconnected' | 'discovering';
  transport: TransportKind;
}

export interface NativeRadioErrorEvent {
  transport: string;
  message: string;
  timestampMs: number;
}

export interface NativeRadioStateEvent {
  bluetoothOn: boolean;
  locationOn: boolean;
}

export interface MeshStartConfig {
  groupHashHex: string;
  localPeerId: string;
  localMemberId: number;
  groupName?: string;
  /** Localised foreground-service notification copy ({app}/{group} placeholders filled natively). */
  fgsTitle?: string;
  fgsText?: string;
  fgsChannelName?: string;
  /** 11.5.0 / 1.1.0 (C05): shown if the engine could not be restored after a process kill ({app} template). */
  fgsPausedText?: string;
  beaconPayloadBase64: string;
  highPowerMode: boolean;
  dutyCycleMode?: DutyCycleMode;
  /** v11.2: relay encrypted frames for other groups (community mesh, ON by default). */
  communityRelayEnabled?: boolean;
}

export interface MeshStartResult {
  ok: boolean;
  errors: Record<string, string>;
}

/** Live links (Connection Status screen). Names are "displayName#memberId" for Nearby, BLE addresses for GATT. */
export interface MeshLinks {
  running: boolean;
  nearby: string[];
  /** Android Nearby quality tiers for established links. Play services does not identify the physical radio. */
  nearbyBandwidthTiers?: number[];
  /** Native send and receive payload totals since the module started. App delivery is acknowledged separately. */
  nearbyPayloads?: { completed: number; completedBytes: number; failed: number; canceled: number };
  nearbyPending: number;
  nearbyDiscovered: number;
  nearbyAdvertising: boolean;
  nearbyDiscovering: boolean;
  /** Round 2 P0 consent: Nearby is held back because Bluetooth or Wi-Fi is off (older native builds omit it). */
  nearbyWaitingForRadios?: boolean;
  gattServer: string[];
  gattClient: string[];
  bleAdvertising: boolean;
  bleScanning: boolean;
  udpListening: boolean;
  multicastLock: boolean;
  bluetoothOn: boolean;
  locationOn: boolean;
  foregroundService: boolean;
  errors: Record<string, string>;
  /** v11.2 (older native builds omit these). */
  bleCodedActive?: boolean;
  hotspotActive?: boolean;
  hotspotJoined?: boolean;
  wifiAwareActive?: boolean;
  udpPeers?: number;
  communityRelayEnabled?: boolean;
  foreignGattLinks?: number;
}

/** v11.2: what this phone's radios can do (iOS reports the honest subset). */
export interface RadioCapabilities {
  platform: 'android' | 'ios';
  sdkInt: number;
  bleCodedPhy: boolean;
  bleExtendedAdvertising: boolean;
  bleMaxAdvDataLength: number;
  wifiAware: boolean;
  localOnlyHotspot: boolean;
  hotspotJoin: boolean;
  lanUdp: boolean;
}

/** v11.2: result of starting the leader's offline LocalOnlyHotspot (Android 8+). */
export interface HotspotStartResult {
  ok: boolean;
  ssid?: string;
  passphrase?: string;
  /** Camera-scannable WIFI:T:WPA;S:…;P:…;; string. */
  qrPayload?: string;
  error?: string;
}

export interface HotspotJoinResult {
  ok: boolean;
  /** 'joined' | 'pending' (system dialog shown) | 'unsupported' | 'failed' */
  state: 'joined' | 'pending' | 'unsupported' | 'failed';
  error?: string;
}

export interface RadioState {
  bluetoothOn: boolean;
  bluetoothPresent: boolean;
  locationOn: boolean;
  wifiOn: boolean;
  sdkInt: number;
  manufacturer: string;
}

export interface PocketGuardHealth {
  batteryOptimizationIgnored: boolean;
  foregroundServiceActive: boolean;
  dutyCycleMode: DutyCycleMode;
  manufacturer: string;
}

/**
 * B3.2: metered state of the active network from Android's ConnectivityManager (read-only; never changes a radio).
 * known=false: no active network or no capabilities (callers treat it as metered).
 */
export interface NetworkMeteredState {
  known: boolean;
  /** true unless the active network has NET_CAPABILITY_NOT_METERED (unknown counts as metered). */
  metered: boolean;
  transport: 'wifi' | 'cellular' | 'ethernet' | 'other' | 'none' | 'unknown' | string;
}
