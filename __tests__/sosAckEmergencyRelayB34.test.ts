/**
 * B3.4 task D (device defect (c), Hajj emulator run 2026-12-03, steps.log 14:05:00, RC6-d): with only Emergency relay
 * ON on B (the phone linking A and C), C showed A's full-screen SOS alert and acknowledged it, but B did not pass C's
 * ack on (relay log 14:03:30, ch=ack id 7c6911f7804c): an ack is an ordinary own-group frame and was gated by Offline
 * group relay, so A's SOS screen never showed that C had the alert.
 *
 * Now: an acknowledgement of a member's SOS (every id it acknowledges is an SOS this phone has seen from the group) is
 * part of the emergency path and is carried under Emergency relay, on every hop, like the SOS and its cancel. An
 * ordinary ack, or an ack that also covers an ordinary message, stays under Offline group relay; Emergency relay never
 * carries chat or ordinary acks.
 */
import * as fs from 'fs';
import * as path from 'path';
import { ackCoversOnlySos, controlsFor, emergencyGateChannel } from '@/mesh/relayControls';

const seenSos = new Set(['sos_1', 'sos_2']);
const isSos = (id: string) => seenSos.has(id);

describe('an SOS acknowledgement is carried under Emergency relay', () => {
  it('an ack whose ids are all seen SOS ids is an emergency frame; any other ack is not', () => {
    expect(ackCoversOnlySos({ for: ['sos_1'], from: 17230 }, isSos)).toBe(true);
    expect(ackCoversOnlySos({ for: ['sos_1', 'sos_2'], from: 17230 }, isSos)).toBe(true);
    expect(ackCoversOnlySos({ for: ['sos_1', 'chat_9'], from: 17230 }, isSos)).toBe(false);
    expect(ackCoversOnlySos({ for: ['chat_9'], from: 17230 }, isSos)).toBe(false);
    expect(ackCoversOnlySos({ for: [], from: 17230 }, isSos)).toBe(false);
    expect(ackCoversOnlySos({ for: 'sos_1', from: 17230 }, isSos)).toBe(false);
    expect(ackCoversOnlySos(null, isSos)).toBe(false);
  });

  it('on the radio, an emergency ack needs Emergency relay only; an ordinary ack needs Offline group relay', () => {
    expect(controlsFor({ source: 'own', ch: emergencyGateChannel('ack', true), path: 'radio' })).toEqual(['emergencyRelay']);
    expect(controlsFor({ source: 'own', ch: emergencyGateChannel('ack', false), path: 'radio' })).toEqual(['groupRelay']);
  });

  it('Emergency relay never carries chat or other ordinary frames, whatever the flag says', () => {
    for (const ch of ['chat', 'read', 'hello', 'voice', 'photo'] as const) {
      expect([ch, controlsFor({ source: 'own', ch: emergencyGateChannel(ch, true), path: 'radio' })]).toEqual([ch, ['groupRelay']]);
    }
    expect(emergencyGateChannel('beacon_relay', true)).toBe('sos');
  });

  const bridge = fs.readFileSync(path.join(__dirname, '../src/engines/P2PMeshBridge.ts'), 'utf8');
  const own = bridge.slice(bridge.indexOf('private async processOwnFrame('), bridge.indexOf('private async deliver('));

  it('the engine remembers the SOS ids of its group and marks an ack that covers only them as emergency', () => {
    expect(own).toMatch(/if \(frame\.ch === 'sos' && typeof body\.id === 'string'\) this\.groupSosIds\.add\(body\.id, now\);/);
    expect(own).toMatch(/\(frame\.ch === 'ack' && ackCoversOnlySos\(body, \(id\) => this\.groupSosIds\.has\(id, now\)\)\)/);
    expect(own.indexOf('groupSosIds.add')).toBeLessThan(own.indexOf('ackCoversOnlySos'));
  });

  it('every gate decision uses the emergency gate channel (radio carry, DTN purge)', () => {
    expect(bridge).not.toMatch(/function relayGateChannel/);
    expect((bridge.match(/emergencyGateChannel\(frame\.ch, /g) ?? []).length).toBeGreaterThanOrEqual(2);
  });
});
