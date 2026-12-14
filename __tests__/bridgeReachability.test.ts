/**
 * Stage 1 D5: connected but isInternetReachable === false (no VALIDATED: a DNS proxy that stopped answering, a
 * captive portal) used to put the bridge in "no internet" at once, although the bridge host answered by IP. Now the
 * bridge's own /v1/health is probed first, with back-off while the state stays the same.
 */
import * as fs from 'fs';
import * as path from 'path';
import { BridgeReachability, PROBE_BACKOFF_MS, classifyNetwork, probeBridgeHealth } from '@/mesh/bridgeReachability';

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

function harness(results: boolean[]) {
  const applied: Array<[boolean, string]> = [];
  const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = [];
  let probes = 0;
  const r = new BridgeReachability({
    probe: async () => {
      probes++;
      return results.shift() ?? false;
    },
    apply: (online, type) => void applied.push([online, type]),
    setTimer: (fn, ms) => {
      const t = { fn, ms, cleared: false };
      timers.push(t);
      return t;
    },
    clearTimer: (h) => void ((h as { cleared: boolean }).cleared = true),
  });
  return { r, applied, timers, probes: () => probes };
}

describe('Stage 1 D5: probe the bridge before declaring no internet', () => {
  it('connected + reachable / disconnected: applied straight away, no probe', async () => {
    const h = harness([]);
    h.r.onNetworkState({ isConnected: true, isInternetReachable: true, type: 'WIFI' });
    h.r.onNetworkState({ isConnected: true, isInternetReachable: null, type: 'CELLULAR' });
    h.r.onNetworkState({ isConnected: false, isInternetReachable: false, type: 'NONE' });
    await flush();
    expect(h.applied).toEqual([[true, 'wifi'], [true, 'cellular'], [false, 'none']]);
    expect(h.probes()).toBe(0);
  });

  it('connected but "not reachable" and the bridge answers: online', async () => {
    const h = harness([true]);
    h.r.onNetworkState({ isConnected: true, isInternetReachable: false, type: 'WIFI' });
    await flush();
    expect(h.probes()).toBe(1);
    expect(h.applied).toEqual([[true, 'wifi']]);
    expect(h.timers).toHaveLength(0);
  });

  it('no answer: offline, then retried with back-off until the bridge answers', async () => {
    const h = harness([false, false, false, true]);
    h.r.onNetworkState({ isConnected: true, isInternetReachable: false, type: 'WIFI' });
    await flush();
    expect(h.applied).toEqual([[false, 'none']]);
    expect(h.timers.map((t) => t.ms)).toEqual([PROBE_BACKOFF_MS[0]]);
    h.timers[0]!.fn();
    await flush();
    h.timers[1]!.fn();
    await flush();
    h.timers[2]!.fn();
    await flush();
    expect(h.timers.map((t) => t.ms)).toEqual([5_000, 15_000, 30_000]);
    expect(h.applied[h.applied.length - 1]).toEqual([true, 'wifi']);
    expect(h.probes()).toBe(4);
  });

  it('a new network state cancels the pending retry; a late probe result is ignored', async () => {
    let release: (v: boolean) => void = () => {};
    const applied: Array<[boolean, string]> = [];
    const r = new BridgeReachability({ probe: () => new Promise<boolean>((res) => (release = res)), apply: (o, t) => void applied.push([o, t]), setTimer: () => 1, clearTimer: () => {} });
    r.onNetworkState({ isConnected: true, isInternetReachable: false, type: 'WIFI' });
    r.onNetworkState({ isConnected: true, isInternetReachable: true, type: 'CELLULAR' });
    release(false);
    await flush();
    expect(applied).toEqual([[true, 'cellular']]);
  });

  it('classify + health probe helper', async () => {
    expect(classifyNetwork({ isConnected: true, isInternetReachable: false, type: 'ETHERNET' })).toEqual({ online: false, type: 'wifi', suspect: true });
    expect(classifyNetwork({ isConnected: true, isInternetReachable: false, type: 'UNKNOWN' })).toEqual({ online: false, type: 'none', suspect: false });
    const urls: string[] = [];
    const ok = await probeBridgeHealth('http://10.0.2.2:8787', (async (u: string) => { urls.push(u); return { ok: true }; }) as unknown as typeof fetch);
    expect(ok).toBe(true);
    expect(urls).toEqual(['http://10.0.2.2:8787/v1/health']);
    expect(await probeBridgeHealth('http://x', (async () => { throw new Error('dns'); }) as unknown as typeof fetch)).toBe(false);
  });

  it('P2PMeshBridge feeds network states through it only where the bridge is permitted', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/engines/P2PMeshBridge.ts'), 'utf8');
    expect(src).toMatch(/new BridgeReachability\(/);
    expect(src).toMatch(/bridgePermitted\s*\?\s*new BridgeReachability/);
    expect(src).toMatch(/probeBridgeHealth\(bridgeCfg\.baseUrl/);
  });
});

/**
 * Stage 1 round 2 (port check of the RoamMesh review D5 finding): RoamMesh's probe returned early while a probe was in
 * flight and the stale probe scheduled nothing, so a quick validated/unvalidated flap stopped probing for good. Hajj's
 * BridgeReachability starts a fresh probe for every new network state (no in-flight early return), so the newest state
 * always has its own probe and back-off. This pins that down.
 */
describe('Stage 1 round 2: a validation flap never stops the probing', () => {
  it('unvalidated (probe hangs) -> validated -> unvalidated: the newest state probes and keeps backing off', async () => {
    const pending: Array<(v: boolean) => void> = [];
    const applied: Array<[boolean, string]> = [];
    const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = [];
    const r = new BridgeReachability({
      probe: () => new Promise<boolean>((res) => pending.push(res)),
      apply: (online, type) => void applied.push([online, type]),
      setTimer: (fn, ms) => {
        const t = { fn, ms, cleared: false };
        timers.push(t);
        return t;
      },
      clearTimer: (h) => void ((h as { cleared: boolean }).cleared = true),
    });
    const unvalidated = { isConnected: true, isInternetReachable: false, type: 'WIFI' };
    r.onNetworkState(unvalidated); // probe 1 hangs
    r.onNetworkState({ isConnected: true, isInternetReachable: true, type: 'WIFI' });
    r.onNetworkState(unvalidated); // probe 2 starts at once
    expect(pending).toHaveLength(2);
    pending[1]!(false); // the newest probe fails: offline + back-off timer
    await flush();
    pending[0]!(true); // the stale probe finishes late: ignored
    await flush();
    expect(applied).toEqual([[true, 'wifi'], [false, 'none']]);
    const live = timers.filter((t) => !t.cleared);
    expect(live).toHaveLength(1);
    live[0]!.fn(); // the retry runs and the bridge now answers
    expect(pending).toHaveLength(3);
    pending[2]!(true);
    await flush();
    expect(applied[applied.length - 1]).toEqual([true, 'wifi']);
  });
});
