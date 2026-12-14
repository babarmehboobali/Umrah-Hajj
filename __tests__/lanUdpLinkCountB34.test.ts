/**
 * B3.4 task A (B3.3 review finding on the shared LAN UDP link count, present in Hajj since B3.3 item 14): the native
 * broadcast returned the number of LAN UDP peers heard in the last 2 minutes, before and whatever the send did. A peer
 * that had left (or a send that failed, e.g. Wi-Fi gone) still counted as a link, so the engine spent DTN copies,
 * marked outbox items as sent and recorded 'Sent via nearby phones' falsely. Now only peers heard within the last
 * 45 s (two hello intervals plus slack) whose unicast send of every part succeeded are counted; the count waits for
 * the send (bounded), and an unknown result counts 0 (the message stays queued and is retried). Unicast targets and
 * the broadcast itself are unchanged. Kotlin cannot be built here, so this checks the source.
 * B3.4 review: the wait is no longer a fixed 1.5 s (see below).
 */
import * as fs from 'fs';
import * as path from 'path';

const kt = fs.readFileSync(path.join(__dirname, '../modules/umrah-p2p-bridge/android/src/main/java/com/smartpathapps/umrahp2p/UmrahP2PBridgeModule.kt'), 'utf8');
const fn = kt.slice(kt.indexOf('private fun udpBroadcast(envelope: ByteArray'), kt.indexOf('// ---------------------------------------------------------------- Bluetooth on/off'));
const broadcast = kt.slice(kt.indexOf('AsyncFunction("broadcastPayload")'), kt.indexOf('AsyncFunction("sendPayloadTo")'));

describe('LAN UDP link count', () => {
  it('counts only recently heard peers', () => {
    expect(kt).toMatch(/private const val UDP_LINK_FRESH_MS = 45_000L/);
    expect(fn).toMatch(/UDP_LINK_FRESH_MS/);
  });

  it('counts a peer only when every part of its unicast send succeeded, after the send ran', () => {
    expect(fn).toMatch(/udpTxExecutor\.execute/);
    expect(fn).toMatch(/allSent/);
    expect(fn).not.toMatch(/return peers\.size/);
  });

  // B3.4 review finding (UmrahP2PBridgeModule.kt:1210): the count waited at most 1.5 s on the single-threaded sender and
  // returned 0 on timeout while the datagrams were still sent, so a large envelope (about 84 parts to about 23 targets,
  // 1 ms apart) or a send queued behind others reported no LAN link: the DTN never marked it flushed and re-sent it on
  // every flush, and the sender's own media showed as not sent. broadcastPayload now resolves its promise when the LAN
  // send has finished, without blocking the module queue; only a send stuck far beyond any real one counts 0.
  it('broadcastPayload resolves when the LAN send finished, with no fixed 1.5 s cut-off', () => {
    expect(kt).not.toMatch(/UDP_COUNT_WAIT_MS = 1_500L/);
    expect(fn).not.toMatch(/\.get\(UDP_COUNT_WAIT_MS/);
    expect(broadcast).toMatch(/AsyncFunction\("broadcastPayload"\) \{ channel: String, dataBase64: String, promise: Promise ->/);
    expect(broadcast).toMatch(/udpBroadcast\(envelopeBytes, p05\) \{ reached ->/);
    expect(broadcast).toMatch(/promise\.resolve\(/);
  });

  it('a send stuck far beyond any real one still settles once, counting no LAN link', () => {
    const m = kt.match(/private const val UDP_COUNT_MAX_WAIT_MS = ([0-9_]+)L/);
    expect(m).not.toBeNull();
    expect(Number(m![1]!.replace(/_/g, ''))).toBeGreaterThanOrEqual(20_000);
    expect(fn).toMatch(/UDP_COUNT_MAX_WAIT_MS/);
    expect(fn).toMatch(/compareAndSet\(false, true\)/);
  });
});
