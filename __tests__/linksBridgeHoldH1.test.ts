/**
 * Relay audit H1 (RELAY_TECHNOLOGY_STATUS_REPORT.md section 6): the linked-networks Worker client (/v1/links) must not
 * bypass INTERNET_BRIDGE_SECURITY_HOLD. /v1/links only speaks the legacy shared APP HMAC key, so while the hold is on
 * it is unconfigured in EVERY build, even when a key was injected at build time; no request ever reaches the Worker.
 */
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { meshBridgeUrl: 'https://bridge.test', meshBridgeKey: 'legacy-key' } } } }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(async () => undefined), AFTER_FIRST_UNLOCK: 0 }));
import { getLinksBridgeConfig, linksBridgeConfigFor, INTERNET_BRIDGE_SECURITY_HOLD } from '@/config/bridge';
import { ALL_ON_INTEROP_FLAGS, parseInteropFlags } from '@/interop/flags';
import { InternetLinksService, useInternetLinkStore } from '@/interop/internetLinks';
import * as fs from 'fs';
import * as path from 'path';

describe('H1: /v1/links respects the security hold', () => {
  it('the hold is on and the links config is unconfigured with no key, even with a build-time key', () => {
    expect(INTERNET_BRIDGE_SECURITY_HOLD).toBe(true);
    const c = getLinksBridgeConfig();
    expect(c.isConfigured).toBe(false);
    expect(c.appKey).toBe('');
  });

  it('lifting the hold (owner decision) restores the configured legacy client', () => {
    const lifted = linksBridgeConfigFor(false);
    expect(lifted.isConfigured).toBe(true);
    expect(lifted.appKey).toBe('legacy-key');
    expect(linksBridgeConfigFor(true).isConfigured).toBe(false);
  });

  it('the service never calls /v1/links while the hold is on (status, inbox and public post)', async () => {
    const calls: string[] = [];
    const fetchFn = (async (url: string) => {
      calls.push(url);
      return { ok: true, json: async () => ({ nets: { matrix: true }, messages: [], cursor: 0 }) } as Response;
    }) as unknown as typeof fetch;
    const svc = new InternetLinksService({ connect: () => ({ send() {}, close() {}, onopen: null, onmessage: null, onclose: null, onerror: null }) as never, loadKey: async () => '1'.repeat(63) + '2', fetchFn });
    await svc.apply(parseInteropFlags(ALL_ON_INTEROP_FLAGS));
    await svc.refreshStatus();
    useInternetLinkStore.setState({ workerLive: { telegram: true, matrix: true, deltachat: true, briar: true } });
    await svc.pollInbox();
    await svc.postPublic('salam');
    svc.stop();
    expect(calls.filter((u) => u.includes('/v1/links'))).toEqual([]);
  });

  it('internetLinks reads only the hold-aware config', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src/interop/internetLinks.ts'), 'utf8');
    expect(src).not.toMatch(/getMeshBridgeConfig\(/);
  });
});
