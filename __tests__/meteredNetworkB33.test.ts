/**
 * B3.3 item 10: metered detection without a fail-open race, re-read on a capability change, and the per-user
 * 'Treat Wi-Fi as metered' switch (hotspots and MiFi that Android reports as unmetered).
 */
import * as fs from 'fs';
import * as path from 'path';
import { MeteredNetworkTracker, classifyMeteredReading, type MeteredReading } from '@/features/connectivity/meteredNetwork';
import { classifyNetwork } from '@/mesh/relayAccounting/volunteerLedger';
import { connectivityStrings } from '@/i18n/connectivityStrings';

const UNMETERED_WIFI: MeteredReading = { known: true, metered: false, transport: 'wifi' };
const METERED_WIFI: MeteredReading = { known: true, metered: true, transport: 'wifi' };
const CELL: MeteredReading = { known: true, metered: true, transport: 'cellular' };

function deferred<T>() {
  let resolve!: (v: T) => void;
  const p = new Promise<T>((r) => { resolve = r; });
  return { p, resolve };
}
const flush = () => new Promise((r) => setImmediate(r));

describe('B3.3 item 10: classify a native metered reading', () => {
  it('unmetered Wi-Fi only when Android says so, the transports agree and the user did not mark Wi-Fi metered', () => {
    expect(classifyMeteredReading('wifi', true, UNMETERED_WIFI, false)).toBe('unmetered_wifi');
    expect(classifyMeteredReading('wifi', true, UNMETERED_WIFI, true)).toBe('metered_wifi');
    expect(classifyMeteredReading('wifi', true, METERED_WIFI, false)).toBe('metered_wifi');
    expect(classifyMeteredReading('wifi', true, null, false)).toBe('unknown');
    expect(classifyMeteredReading('wifi', true, { known: false, metered: true, transport: 'unknown' }, false)).toBe('unknown');
    expect(classifyMeteredReading('cellular', true, UNMETERED_WIFI, false)).toBe('cellular');
    expect(classifyMeteredReading('wifi', false, UNMETERED_WIFI, false)).toBe('unknown');
  });

  it('a reading from another transport than the event (a hand-over in progress) never counts as unmetered', () => {
    // expo-network already says cellular, the native read still sees the old Wi-Fi: not unlimited.
    expect(classifyMeteredReading('cellular', true, UNMETERED_WIFI, false)).toBe('cellular');
    // expo-network says Wi-Fi, the native read still sees cellular: metered.
    expect(classifyMeteredReading('wifi', true, CELL, false)).not.toBe('unmetered_wifi');
    expect(classifyMeteredReading('other', true, UNMETERED_WIFI, false)).toBe('unknown');
  });

  it('classifyNetwork honours the switch too', () => {
    expect(classifyNetwork('wifi', false)).toBe('unmetered_wifi');
    expect(classifyNetwork('wifi', false, true)).toBe('metered_wifi');
  });
});

describe('B3.3 item 10: no fail-open race', () => {
  it('a network change applies a conservative class at once, before the native read returns', () => {
    const applied: string[] = [];
    const d = deferred<MeteredReading | null>();
    const t = new MeteredNetworkTracker({ read: () => d.p, apply: (c) => applied.push(c), treatWifiAsMetered: () => false });
    t.note('wifi', true);
    expect(applied).toEqual(['unknown']);
  });

  it('a slow read from an earlier network is ignored (generation check)', async () => {
    const applied: string[] = [];
    const first = deferred<MeteredReading | null>();
    const second = deferred<MeteredReading | null>();
    const reads = [first, second];
    const t = new MeteredNetworkTracker({ read: () => reads.shift()!.p, apply: (c) => applied.push(c), treatWifiAsMetered: () => false });
    t.note('wifi', true); // unmetered home Wi-Fi, read slow
    t.note('wifi', true); // now a hotspot reported metered
    second.resolve(METERED_WIFI);
    await flush();
    first.resolve(UNMETERED_WIFI); // the stale reading arrives last
    await flush();
    expect(applied[applied.length - 1]).toBe('metered_wifi');
    expect(applied).not.toContain('unmetered_wifi');
  });

  it('a failed read leaves the network metered', async () => {
    const applied: string[] = [];
    const t = new MeteredNetworkTracker({ read: () => Promise.reject(new Error('x')), apply: (c) => applied.push(c), treatWifiAsMetered: () => false });
    t.note('wifi', true);
    await flush();
    expect(applied[applied.length - 1]).toBe('unknown');
  });

  it('a capability change (or the switch) re-reads the last network', async () => {
    const applied: string[] = [];
    let reading: MeteredReading = UNMETERED_WIFI;
    let treat = false;
    const t = new MeteredNetworkTracker({ read: async () => reading, apply: (c) => applied.push(c), treatWifiAsMetered: () => treat });
    t.note('wifi', true);
    await flush();
    expect(applied[applied.length - 1]).toBe('unmetered_wifi');
    reading = METERED_WIFI; // the same Wi-Fi became metered (no expo-network event)
    t.recheck();
    await flush();
    expect(applied[applied.length - 1]).toBe('metered_wifi');
    reading = UNMETERED_WIFI;
    treat = true;
    t.recheck();
    await flush();
    expect(applied[applied.length - 1]).toBe('metered_wifi');
  });

  it('recheck before any network event does nothing', () => {
    const read = jest.fn(async () => UNMETERED_WIFI);
    const t = new MeteredNetworkTracker({ read, apply: () => undefined, treatWifiAsMetered: () => false });
    t.recheck();
    expect(read).not.toHaveBeenCalled();
  });
});

describe('B3.3 item 10: wiring, switch and disclosure', () => {
  const root = path.join(__dirname, '..');
  const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

  it('the engine feeds the ledger through the tracker and re-reads on the native capability event', () => {
    const src = read('src/engines/P2PMeshBridge.ts');
    expect(src).toMatch(/new MeteredNetworkTracker\(/);
    expect(src).toMatch(/UmrahP2PBridge\.addNetworkMeteredListener\(/);
    expect(src).not.toMatch(/void UmrahP2PBridge\.getNetworkMetered\(\)\s*\.then/);
  });

  it('the native module watches capability changes and emits only when the metered state or transport changes', () => {
    const kt = read('modules/umrah-p2p-bridge/android/src/main/java/com/smartpathapps/umrahp2p/UmrahP2PBridgeModule.kt');
    expect(kt).toMatch(/"onNetworkMeteredChanged"/);
    expect(kt).toMatch(/registerDefaultNetworkCallback/);
    expect(kt).toMatch(/override fun onCapabilitiesChanged/);
    expect(kt).toMatch(/unregisterNetworkCallback/);
  });

  it('the store keeps a per-user switch, off by default, persisted', () => {
    const store = read('src/store/useAppStore.ts');
    expect(store).toMatch(/treatWifiAsMetered: false/);
    expect(store).toMatch(/setTreatWifiAsMetered/);
  });

  it('Settings shows the switch and the disclosure mentions hotspots, in en/ar/ur', () => {
    for (const lang of ['en', 'ar', 'ur']) {
      const s = connectivityStrings(lang);
      expect(s.volTreatWifiMetered.length).toBeGreaterThan(5);
      expect(s.volTreatWifiMeteredDesc.length).toBeGreaterThan(10);
      expect(s.consentDisclosures.join(' ')).toMatch(/hotspot|نقطة اتصال|ہاٹ اسپاٹ/i);
    }
    expect(connectivityStrings('ar').volTreatWifiMetered).not.toBe(connectivityStrings('en').volTreatWifiMetered);
    expect(connectivityStrings('ur').volTreatWifiMetered).not.toBe(connectivityStrings('en').volTreatWifiMetered);
    expect(read('src/components/mesh/VolunteerRelayCard.tsx')).toMatch(/testID="volunteer-treatWifiMetered"/);
  });
});
