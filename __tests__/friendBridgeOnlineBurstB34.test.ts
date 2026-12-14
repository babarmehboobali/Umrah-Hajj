/**
 * B3.4 task A (B3.3 device defect: start burst). Each Hajj start (and each bridge rebuild, e.g. opening another group)
 * posted 27-30 equal-size friend frames (origin = the rotating Nearby sender id) into the friend rendezvous rooms: the
 * bridge-online listener ran the link-up flush, which forces EVERY pending receipt (kept 24 h) and every pending ack
 * as well as the queued messages. The Worker already keeps the receipts uploaded earlier, and acks never use the
 * bridge, so a bridge coming online now forces only the queued messages (the t577u purpose); receipts and acks keep
 * their own schedule. A radio link coming up still forces everything (the cheap radio route).
 */
import * as fs from 'fs';
import * as path from 'path';

const src = fs.readFileSync(path.join(__dirname, '..', 'src/features/nearby/nearbyFriends.ts'), 'utf8');

describe('a bridge coming online forces only the queued messages', () => {
  it('flushFriendOutbox takes the trigger; receipts and acks are forced only by a radio link-up', () => {
    expect(src).toMatch(/export function flushFriendOutbox\(now: number = Date\.now\(\), force = false, trigger: 'link' \| 'bridge' = 'link'\)/);
    expect(src).toMatch(/const forceSchedules = force && trigger === 'link';/);
    expect(src).toMatch(/if \(!forceSchedules && ack\.nextAt > now\) continue;/);
    expect(src).toMatch(/if \(forceSchedules \? receiptAt - r\.lastAt < RECEIPT_FORCE_GAP_MS : r\.nextAt > receiptAt\) continue;/);
  });

  it('the bridge-online listener uses the bridge trigger', () => {
    const at = src.indexOf('setBridgeOnlineListener?.(');
    const listener = src.slice(at, src.indexOf('});', at));
    expect(listener).toContain("flushFriendOutbox(Date.now(), true, 'bridge')");
  });
});
