// SmartPath Apps — confidential. Startup loopback: seal and open one fixed text with a throwaway root key and an
// in-memory replay store. A pass also proves that the native associated data equals the TS layout (sealer step 4).
import type { InfoEngine } from '../infoengine';
import { toBase64 } from '../engine';
import type { GroupCrypto } from './crypto';
import { encodeIeField, parseIeField } from './field';
import { GroupTextReceiver, GroupTextSender } from './groupText';
import { deriveGroupRootKey } from './keys';
import { ReplayStore } from './replay';
import { createGroupTransport } from './transport';

const LOOPBACK_TEXT = 'SmartPath loopback · مرحبا · سلام · 你好 · 👋';
const LOOPBACK_MEMBER = 4821;
const LOOPBACK_BODY_ID = 'm_loopback_0001';

/** Never throws. ok only when the round trip is exact, a wrong context is refused and a replay is refused. */
export function groupLoopbackSelfTest(engine: InfoEngine, crypto: GroupCrypto): { ok: boolean; detail: string } {
  let sender: GroupTextSender | null = null;
  let receiver: GroupTextReceiver | null = null;
  try {
    const t = Date.now();
    const root = deriveGroupRootKey(crypto, toBase64(crypto.randomBytes(32)), () => false);
    const replay = ReplayStore.fromJSON('{"v":1,"F":0,"g":{}}', t); // in memory: nothing is written
    if (!replay) return { ok: false, detail: 'replay store' };
    const transport = createGroupTransport({ crypto, root, replay, now: () => t });
    sender = new GroupTextSender({ engine, transport, selfMemberId: LOOPBACK_MEMBER, randomBytes: (n) => crypto.randomBytes(n), now: () => t, profileApproved: false });
    receiver = new GroupTextReceiver({ engine, transport, maxSessions: 2 });
    const field = sender.seal(LOOPBACK_BODY_ID, LOOPBACK_TEXT);
    if (!field) return { ok: false, detail: 'seal: ' + String(sender.lastSkip) };
    const wired: unknown = JSON.parse(JSON.stringify({ _ie: field }))._ie;
    const parsed = parseIeField(wired);
    if (!parsed) return { ok: false, detail: 'field parse' };
    const re = encodeIeField(parsed.epoch, parsed.seq, parsed.wire);
    if (re.e !== field.e || re.q !== field.q || re.w !== field.w) return { ok: false, detail: 'field round trip' };
    const wrongCtx = receiver.open(wired, LOOPBACK_MEMBER, LOOPBACK_BODY_ID + 'x');
    if (wrongCtx.ok || wrongCtx.reason !== 'auth') return { ok: false, detail: 'wrong context: ' + (wrongCtx.ok ? 'opened' : wrongCtx.reason) };
    const wrongSender = receiver.open(wired, LOOPBACK_MEMBER + 1, LOOPBACK_BODY_ID);
    if (wrongSender.ok) return { ok: false, detail: 'wrong sender opened' };
    const r = receiver.open(wired, LOOPBACK_MEMBER, LOOPBACK_BODY_ID);
    if (!r.ok) return { ok: false, detail: 'open: ' + r.reason };
    if (r.text !== LOOPBACK_TEXT) return { ok: false, detail: 'text mismatch' };
    const again = receiver.open(wired, LOOPBACK_MEMBER, LOOPBACK_BODY_ID);
    if (again.ok || again.reason !== 'replay') return { ok: false, detail: 'replay: ' + (again.ok ? 'opened' : again.reason) };
    return { ok: true, detail: 'ok' };
  } catch (e) {
    return { ok: false, detail: 'exception: ' + (e instanceof Error ? e.message : String(e)) };
  } finally {
    try {
      sender?.close();
      receiver?.close();
    } catch {
      // best effort
    }
  }
}
