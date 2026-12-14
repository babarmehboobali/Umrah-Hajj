import * as fs from 'fs';
import * as path from 'path';

// t411u: Play policy — the app must not request the direct battery-optimisation exemption.
test('REQUEST_IGNORE_BATTERY_OPTIMIZATIONS is blocked, not requested', () => {
  const cfg = fs.readFileSync(path.join(__dirname, '../app.config.ts'), 'utf8');
  const perms = cfg.slice(cfg.indexOf('permissions: ['), cfg.indexOf('blockedPermissions: ['));
  const blocked = cfg.slice(cfg.indexOf('blockedPermissions: ['), cfg.indexOf(']', cfg.indexOf('blockedPermissions: [')));
  expect(perms).not.toMatch(/REQUEST_IGNORE_BATTERY_OPTIMIZATIONS/);
  expect(blocked).toMatch(/REQUEST_IGNORE_BATTERY_OPTIMIZATIONS/);
  const kt = fs.readFileSync(path.join(__dirname, '../modules/umrah-p2p-bridge/android/src/main/java/com/smartpathapps/umrahp2p/UmrahP2PBridgeModule.kt'), 'utf8');
  expect(kt).not.toMatch(/Settings\.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS/);
});
