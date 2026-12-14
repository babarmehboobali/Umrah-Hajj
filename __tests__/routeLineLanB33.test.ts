/**
 * B3.3 item 14 (device, gateway run: 'No phone in range and no internet yet' on messages already read by every member
 * when the sender was linked only by LAN UDP). Hajj had the same cause: broadcastPayload did not count the LAN UDP
 * peers it sent to, so the radio route was never recorded. Now the native count includes the live LAN peers, and the
 * info line never says 'no route yet' for a message someone already received.
 */
import * as fs from 'fs';
import * as path from 'path';
import { routeLineFor } from '@/features/chat/routeLine';

const S = { routeMeshLabel: 'Nearby phones', routeInternetLabel: 'Internet', infoSentVia: 'Sent via {routes}', infoNoRouteYet: 'No phone in range and no internet yet — it will send automatically.' };

describe('B3.3 item 14: message-info route line', () => {
  it('names the recorded routes', () => {
    expect(routeLineFor(['mesh', 'internet'], false, S)).toBe('Sent via Nearby phones • Internet');
    expect(routeLineFor(['mesh'], true, S)).toBe('Sent via Nearby phones');
  });

  it('no recorded route and nobody reached yet: the honest waiting line', () => {
    expect(routeLineFor([], false, S)).toBe(S.infoNoRouteYet);
  });

  it('no recorded route but someone already received or read it: never claims there was no route', () => {
    expect(routeLineFor([], true, S)).toBeNull();
  });

  it('the native broadcast counts the live LAN UDP peers it sends to', () => {
    const kt = fs.readFileSync(path.join(__dirname, '../modules/umrah-p2p-bridge/android/src/main/java/com/smartpathapps/umrahp2p/UmrahP2PBridgeModule.kt'), 'utf8');
    const fnStart = kt.indexOf('AsyncFunction("broadcastPayload")');
    const body = kt.slice(fnStart, kt.indexOf('AsyncFunction("sendPayloadTo")'));
    // B3.4 review: the LAN count arrives when its send has finished and is added to the resolved total.
    expect(body).toMatch(/udpBroadcast\(envelopeBytes, p05\) \{ reached -> finish\(reached\) \}/);
    expect(body).toMatch(/promise\.resolve\(total\.get\(\)\)/);
    expect(kt).toMatch(/private fun udpBroadcast\(envelope: ByteArray, frame: String\?, onCount: \(Int\) -> Unit\)/);
  });

  it('the info modal renders through the helper', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/components/chat/MessageInfoModal.tsx'), 'utf8');
    expect(src).toMatch(/routeLineFor\(/);
  });
});
