/**
 * §99 step 3, A9 (U010): Hajj port of the RoamMesh boot / app-update resume (RoamMesh recovery01b static checks).
 * After a reboot or an app update Android does not restart a sticky service, so an armed Hajj mesh stayed off until
 * the app was opened. UmrahMeshBootReceiver resumes it ONLY when the user had left the radio on ("armed", cleared by
 * stop). Android delivers nothing to a force-stopped app, so a force-stop is respected until the user opens the app.
 * OWNER-VISIBLE: adds the RECEIVE_BOOT_COMPLETED permission to the Hajj manifest.
 */
import * as fs from 'fs';
import * as path from 'path';

const NATIVE = path.join(__dirname, '../modules/umrah-p2p-bridge/android/src/main');
const kt = (f: string) => fs.readFileSync(path.join(NATIVE, 'java/com/smartpathapps/umrahp2p', f), 'utf8');
const manifest = fs.readFileSync(path.join(NATIVE, 'AndroidManifest.xml'), 'utf8');

describe('A9: recovery after process death, reboot and app update (Hajj)', () => {
  const svc = kt('UmrahMeshForegroundService.kt');
  const bootPath = path.join(NATIVE, 'java/com/smartpathapps/umrahp2p/UmrahMeshBootReceiver.kt');

  it('sticky restart and boot/update resume both start the headless engine', () => {
    expect(svc).toMatch(/return START_STICKY/);
    expect(svc).toMatch(/val restarted = intent == null \|\| intent\.action == ACTION_RESUME/);
    expect(svc).toMatch(/startService\(Intent\(this, UmrahMeshHeadlessService::class\.java\)\)/);
  });

  it('boot / update resume ONLY an armed mesh (user left the radio on)', () => {
    expect(fs.existsSync(bootPath)).toBe(true);
    const boot = kt('UmrahMeshBootReceiver.kt');
    expect(boot).toMatch(/ACTION_BOOT_COMPLETED -> "boot"/);
    expect(boot).toMatch(/ACTION_MY_PACKAGE_REPLACED -> "update"/);
    expect(boot).toMatch(/else -> return/);
    expect(svc).toMatch(/fun resume\(context: Context, reason: String\): Boolean \{\n      if \(!isArmed\(context\)\) return false/);
    // A restart (sticky or resume) whose mesh is not armed stops at once.
    expect(svc).toMatch(/if \(restarted && !prefs\.getBoolean\("armed", false\)\) \{\n\s*stopSelf\(\)\n\s*return START_NOT_STICKY/);
  });

  it('the receiver is not exported, listens only for boot and package-replaced, and the permission is declared', () => {
    expect(manifest).toMatch(/UmrahMeshBootReceiver[\s\S]*android:exported="false"[\s\S]*BOOT_COMPLETED[\s\S]*MY_PACKAGE_REPLACED/);
    const receiver = manifest.slice(manifest.indexOf('<receiver'), manifest.indexOf('</receiver>'));
    expect((receiver.match(/<action /g) ?? []).length).toBe(2);
    expect(manifest).toMatch(/<uses-permission android:name="android\.permission\.RECEIVE_BOOT_COMPLETED" \/>/);
    const cfg = fs.readFileSync(path.join(__dirname, '../app.config.ts'), 'utf8');
    expect(cfg).toMatch(/'android\.permission\.RECEIVE_BOOT_COMPLETED'/);
    expect(cfg.slice(cfg.indexOf('blockedPermissions'))).not.toMatch(/RECEIVE_BOOT_COMPLETED/);
  });

  it('a refused start (background limits) never crashes the receiver', () => {
    expect(svc).toMatch(/fun resume\([\s\S]*?try \{[\s\S]*?startForegroundService\(intent\)[\s\S]*?\} catch \(e: Exception\) \{[\s\S]*?false/);
  });

  it('the no-zombie watchdog still stops a service whose engine never came back', () => {
    expect(svc).toMatch(/private val engineWatchdog = Runnable \{ if \(!engineAlive\) pauseNoZombie\(\) \}/);
  });

  it('restarts are counted with a reason for diagnostics (no message content)', () => {
    expect(svc).toMatch(/putInt\("restarts"/);
    expect(svc).not.toMatch(/putString\("lastRestart", [^)]*text/);
  });

  it('the headless resume still waits for hydration and resumes only an armed mesh', () => {
    const h = fs.readFileSync(path.join(__dirname, '../src/engines/headlessResume.ts'), 'utf8');
    expect(h.indexOf('await resumeMeshIfArmed();')).toBeGreaterThan(h.indexOf('hydrated(useAppStore'));
  });
});
