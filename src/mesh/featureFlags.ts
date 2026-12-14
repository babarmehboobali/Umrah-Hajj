/**
 * Release feature flags for transports that cannot be verified without real phones.
 * WIFI_DIRECT_TRANSPORT: experimental Wi-Fi Direct (WifiP2pManager) data link. DEFAULT OFF and hidden from users in
 * 11.5.0 / 1.1.0 — turn on only for a two-phone field test build. When off, the native transport is never constructed.
 */
export const WIFI_DIRECT_TRANSPORT_ENABLED = false;

// Guardian can only be opted in by a dedicated qualification build.
export const GUARDIAN_STATUS_V1_ENABLED = process.env.EXPO_PUBLIC_SMARTPATH_GUARDIAN_STATUS_V1 === '1';
export const GUARDIAN_MANUAL_EMERGENCY_ENABLED = process.env.EXPO_PUBLIC_SMARTPATH_GUARDIAN_MANUAL_EMERGENCY === '1';
