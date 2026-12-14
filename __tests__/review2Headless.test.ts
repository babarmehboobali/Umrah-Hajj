/** Review C05 + Wi-Fi Direct flag: headless resume task and the default-OFF experimental transport. */
const running = { v: false };
const headless = { v: false, seen: [] as boolean[] };
const resume = jest.fn(async () => { headless.seen.push(headless.v); });
jest.mock('../src/engines/P2PMeshBridge', () => ({
  p2pMeshController: { isRunning: () => running.v },
  setMeshHeadless: (v: boolean) => { headless.v = v; },
  isMeshHeadless: () => headless.v,
}));
jest.mock('../src/engines/MeshSession', () => ({ resumeMeshIfArmed: () => resume() }));
// A4 r5 (owner authorization 2026-12-07, correction 4): the headless resume now starts anything only when the secure
// boot and identity gates are open (backgroundSecurityGate.ts; the real gate is exercised in identityLegacyResumeA4R5Astra).
// These cases keep their assertions with the gate open; the last case shows the closed gate.
const gate = { open: true };
jest.mock('../src/features/identityRecovery/backgroundSecurityGate', () => ({ backgroundSecurityGateOpen: jest.fn(async () => gate.open) }));
jest.mock('../src/store/useAppStore', () => ({ useAppStore: { persist: { hasHydrated: () => true } } }));
jest.mock('../src/store/useMeshStore', () => ({ useMeshStore: { persist: { hasHydrated: () => true } } }));
jest.mock('../src/store/useMeshLinkStore', () => ({ useMeshLinkStore: { persist: { hasHydrated: () => true } } }));

import umrahMeshResume from '../src/engines/headlessResume';
import { WIFI_DIRECT_TRANSPORT_ENABLED } from '../src/mesh/featureFlags';

describe('C05 headless resume', () => {
  beforeEach(() => { gate.open = true; resume.mockClear(); headless.seen = []; headless.v = false; });
  it('restarts the engine headless (no prompts) and clears the flag afterwards', async () => {
    running.v = false;
    await umrahMeshResume();
    expect(resume).toHaveBeenCalledTimes(1);
    expect(headless.seen).toEqual([true]);
    expect(headless.v).toBe(false);
  });
  it('does nothing when the app already runs the engine (no double engine)', async () => {
    running.v = true;
    await umrahMeshResume();
    expect(resume).not.toHaveBeenCalled();
  });
  it('never throws if the resume fails (native watchdog stops the service)', async () => {
    running.v = false;
    resume.mockImplementationOnce(async () => { throw new Error('boom'); });
    await expect(umrahMeshResume()).resolves.toBeUndefined();
    expect(headless.v).toBe(false);
  });
  it('A4 r5: starts nothing while the security gate stays closed (the 5 s waits authorise nothing) and clears the flag', async () => {
    running.v = false;
    gate.open = false;
    await umrahMeshResume();
    expect(resume).not.toHaveBeenCalled();
    expect(headless.v).toBe(false);
  });
});

describe('Wi-Fi Direct transport flag', () => {
  it('is OFF by default in this release', () => {
    expect(WIFI_DIRECT_TRANSPORT_ENABLED).toBe(false);
  });
});
