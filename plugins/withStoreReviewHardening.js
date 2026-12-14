const { withAndroidManifest } = require('@expo/config-plugins');

/**
 * Enforces Google Play & Apple 2026 review hardening:
 * - v10.1: REMOVES android:usesPermissionFlags="neverForLocation" from BLUETOOTH_SCAN & NEARBY_WIFI_DEVICES.
 *   With that flag Android may filter BLE advertisements from scan results and Nearby Connections can fail to
 *   discover peers. The app already asks for foreground location (shown in the permissions guide).
 * - Explicitly strips SEND_SMS, READ_SMS, and ACCESS_BACKGROUND_LOCATION
 */
function withStoreReviewHardening(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    const perms = manifest['uses-permission'] || [];
    const forbidden = new Set([
      'android.permission.SEND_SMS',
      'android.permission.READ_SMS',
      'android.permission.RECEIVE_SMS',
      'android.permission.ACCESS_BACKGROUND_LOCATION',
    ]);

    manifest['uses-permission'] = perms
      .filter((p) => !forbidden.has(p?.$?.['android:name']))
      .map((p) => {
        const name = p?.$?.['android:name'];
        if (
          name === 'android.permission.BLUETOOTH_SCAN' ||
          name === 'android.permission.NEARBY_WIFI_DEVICES'
        ) {
          const attrs = { ...p.$ };
          delete attrs['android:usesPermissionFlags'];
          return { ...p, $: attrs };
        }
        return p;
      });

    return cfg;
  });
}

module.exports = withStoreReviewHardening;
