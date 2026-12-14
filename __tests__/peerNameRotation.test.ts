/** Audit item: periodic radio peer-name rotation (~20 min, idle only, never mid-call / SOS / transfer). */
import * as fs from 'fs';
import * as path from 'path';
import { PEER_NAME_IDLE_MS, PEER_NAME_ROTATE_MIN_MS, PEER_NAME_ROTATE_MS, nextPeerNameRotateMs, peerNameRotationDecision } from '../src/mesh/peerNameRotation';

const base = { now: 10 * PEER_NAME_ROTATE_MS, lastRotatedAt: 0, lastTrafficAt: 0, callActive: false, sosActive: false, transferActive: false };

describe('peer-name rotation rules', () => {
  it('rotates after ~20 min when idle', () => {
    expect(PEER_NAME_ROTATE_MS).toBe(20 * 60_000);
    expect(peerNameRotationDecision(base)).toBe('rotate');
  });
  it('not before 20 min', () => {
    expect(peerNameRotationDecision({ ...base, lastRotatedAt: base.now - PEER_NAME_ROTATE_MS + 1 })).toBe('not_due');
  });
  it('never during SOS, a call or a media transfer', () => {
    expect(peerNameRotationDecision({ ...base, sosActive: true })).toBe('busy_sos');
    expect(peerNameRotationDecision({ ...base, callActive: true })).toBe('busy_call');
    expect(peerNameRotationDecision({ ...base, transferActive: true })).toBe('busy_transfer');
  });
  it('waits until this phone has been quiet for a minute', () => {
    expect(peerNameRotationDecision({ ...base, lastTrafficAt: base.now - PEER_NAME_IDLE_MS + 1 })).toBe('busy_traffic');
    expect(peerNameRotationDecision({ ...base, lastTrafficAt: base.now - PEER_NAME_IDLE_MS })).toBe('rotate');
  });
});

describe('bridge wiring', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/engines/P2PMeshBridge.ts'), 'utf8');
  it('checks the rule on a timer and restarts the radio with a fresh opaque name', () => {
    expect(src).toMatch(/setInterval\(\(\) => void this\.maybeRotatePeerName\(\), PEER_NAME_CHECK_MS\)/);
    expect(src).toMatch(/callActive: callEngine\.state\.phase !== 'idle'/);
    expect(src).toMatch(/sosActive: this\.isSosActive \|\| !!link\.mySos/);
    expect(src).toMatch(/transferActive: this\.hdSendsInFlight > 0/);
    expect(src).toMatch(/await this\.start\(this\.group, this\.profile, this\.callbacks\)/);
  });
  it('11.6.0: interval is jittered between 15 and 20 minutes', () => {
    expect(nextPeerNameRotateMs(() => 0)).toBe(PEER_NAME_ROTATE_MIN_MS);
    expect(nextPeerNameRotateMs(() => 0.999999)).toBe(PEER_NAME_ROTATE_MS);
    for (let i = 0; i < 50; i++) {
      const v = nextPeerNameRotateMs();
      expect(v).toBeGreaterThanOrEqual(15 * 60_000);
      expect(v).toBeLessThanOrEqual(20 * 60_000);
    }
  });
  it('11.6.0: honours a shorter per-cycle interval and still waits for idle', () => {
    const b2 = { now: 10_000_000, lastRotatedAt: 10_000_000 - 16 * 60_000, lastTrafficAt: 0, callActive: false, sosActive: false, transferActive: false };
    expect(peerNameRotationDecision({ ...b2, rotateAfterMs: 15 * 60_000 })).toBe('rotate');
    expect(peerNameRotationDecision({ ...b2, rotateAfterMs: 18 * 60_000 })).toBe('not_due');
    expect(peerNameRotationDecision({ ...b2, rotateAfterMs: 15 * 60_000, sosActive: true })).toBe('busy_sos');
  });
});
