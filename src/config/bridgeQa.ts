/**
 * Bridge base URL rule (spec): origin only, scheme://host[:port] with at most a trailing '/'. No path (the client signs
 * '/v1/...' and the Worker checks the path it receives, so a prefix such as https://staging.example/bridge could never
 * authenticate), no query, fragment or user info. The same rule is in plugins/withQaBridgeCleartext.js and
 * scripts/build-smartpath-qa.sh.
 */
export const QA_BRIDGE_URL_RE = /^https?:\/\/[^\s/?#@]+\/?$/i;

/**
 * QA only: a bridge build made with EXPO_PUBLIC_SMARTPATH_BRIDGE=device-qa and an explicit origin-only http(s)
 * EXPO_PUBLIC_SMARTPATH_BRIDGE_URL (a local or authorised staging bridge). Such a build signs every mesh-bridge request
 * with the phone's own dk1 key (src/mesh/bridgeDeviceAuth, SDK relay/BRIDGE_DEVICE_AUTH.md), so no shared key is in
 * the APK. Release builds set neither variable and keep the hold. The variables are written literally on process.env
 * so Metro inlines them at build time; users cannot change them.
 */
export function deviceQaBridgeUrl(): string | null {
  if (process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE !== 'device-qa') return null;
  const raw = (process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE_URL ?? '').trim();
  return QA_BRIDGE_URL_RE.test(raw) ? raw.replace(/\/+$/, '') : null;
}

