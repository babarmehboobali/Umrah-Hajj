/**
 * B3.4 task A (B3.3 device defect): while a member's message was held (another recipient unreachable), the gateway
 * uploaded its own delivery ack again for every sender retry (about 20 acks a minute on the volunteer's mobile data).
 * The ack still goes over the radio for every retry (the sender nearby may have missed it), but over the internet only
 * once per message and window: the Worker keeps the first one for every member reached through it.
 */
import * as fs from 'fs';
import * as path from 'path';
import { AckUplinkLimiter, ACK_UPLINK_REPEAT_MS } from '@/mesh/ackUplink';

describe('own delivery acks go to the internet once per message and window', () => {
  it('the first ack goes; repeats within the window do not; after the window one more goes', () => {
    const l = new AckUplinkLimiter();
    const t = 1_000_000;
    expect(l.internetIds(['m1'], t)).toEqual(['m1']);
    l.noteUploaded(['m1'], t);
    expect(l.internetIds(['m1'], t + 15_000)).toEqual([]);
    expect(l.internetIds(['m1', 'm2'], t + 20_000)).toEqual(['m2']);
    expect(l.internetIds(['m1'], t + ACK_UPLINK_REPEAT_MS + 1)).toEqual(['m1']);
  });

  it('an ack the bridge did not take (offline, refused) is not marked: the next one is offered again', () => {
    const l = new AckUplinkLimiter();
    expect(l.internetIds(['m1'], 0)).toEqual(['m1']);
    expect(l.internetIds(['m1'], 15_000)).toEqual(['m1']);
  });

  it('the table is bounded', () => {
    const l = new AckUplinkLimiter(3);
    for (let i = 0; i < 10; i++) l.noteUploaded([`m${i}`], i);
    expect(l.size()).toBeLessThanOrEqual(3);
  });

  it('engine wiring: sendAck asks the limiter, and the internet route refuses an ack frame with nothing new for it', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src/engines/P2PMeshBridge.ts'), 'utf8');
    const send = src.slice(src.indexOf('private async sendAck('), src.indexOf('// ------------------------------------------------------------------ public API (screens)'));
    expect(send).toContain('this.ackUplink.internetIds(');
    const router = src.slice(src.indexOf('private liveRouter: LiveRouter = createLiveRouter('), src.indexOf('/** v11.4.2: own-group signed frames kept'));
    expect(router).toContain('this.frameAckIds.get(f.id)');
    expect(router).toContain('this.ackUplink.noteUploaded(');
  });
});
