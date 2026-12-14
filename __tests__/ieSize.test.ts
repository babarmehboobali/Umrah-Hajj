/**
 * T-R5 (SmartPath SDK SECURE_TRANSPORT_ADAPTER.md, sections 4.4 and 13.2), Hajj side: the largest group text body a
 * RoamMesh sender attaches `_ie` to (2,048-byte text, every optional key, `_ie` and `_wb`) stays within Hajj's
 * MAX_FOREIGN_CIPHERTEXT_CHARS (16,384) and the 32 KiB internet-bridge frame cap under Hajj's outer seal (v1 only:
 * Hajj has no outer seal v2, so a mixed RoamMesh/Hajj group stays on v1). Just over the body budget the kit leaves
 * `_ie` off. Hajj itself never sends `_ie` (stage H1).
 */
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

import { randomBytes } from 'crypto';
import { fitsIeBudget, IE_BODY_BUDGET_BYTES, ReplayStore } from '@modules/smartpath-infoengine/src/group';
import { MAX_MENTIONS } from '@/mesh/ChatControl';
import { encodeFrame, makeFrame, WIRE_BINDING_KEY, wireBindingFor } from '@/mesh/MeshProtocol';
import { MAX_FOREIGN_CIPHERTEXT_CHARS } from '@/mesh/RelayPolicy';
import { bytesToBase64 } from '@/engines/BeaconProtocol';
import { smazCompress } from '@/engines/SmazCodec';
import { ZeroTrustSecurityEngine } from '@/engines/ZeroTrustSecurity';
import { nobleGroupCrypto } from '@/features/smartpath/ieGroupCrypto';
import { buildGroupIeRuntime } from '@/features/smartpath/ieGroupRuntime';
import { standInEngine } from './helpers/ieStandIn';

const KEY = randomBytes(32).toString('base64');
const utf8len = (s: string) => new TextEncoder().encode(s).length;
const FRAME_CAP = 32 * 1024;

const sender = buildGroupIeRuntime({
  engine: standInEngine(),
  crypto: nobleGroupCrypto,
  replay: ReplayStore.fromJSON('{"v":1,"F":0,"g":{}}', Date.now())!,
  groupKeyBase64: KEY,
  memberId: 60999,
  baseMask: 0,
})!;
afterAll(() => sender.close());

function fullBody(id: string, text: string, previewChars = 120): Record<string, unknown> {
  return {
    id,
    senderName: 'S'.repeat(60),
    sentMs: 1_790_000_000_000,
    smazB64: bytesToBase64(smazCompress(text)),
    origBytes: utf8len(text),
    re: { id: 'm_' + 'r'.repeat(30), senderName: 'R'.repeat(60), preview: 'p'.repeat(previewChars) },
    fwd: true,
    mentions: Array.from({ length: MAX_MENTIONS }, (_, i) => 60000 + i),
    expSec: 604800,
  };
}

const TEXTS_2048: [string, string][] = [
  ['ASCII', 'x'.repeat(2048)],
  ['Arabic', 'ب'.repeat(1024)],
  ['Urdu', 'ے'.repeat(1024)],
  ['CJK + 2 bytes', '你'.repeat(682) + 'é'],
  ['emoji', '👋'.repeat(512)],
];

describe('T-R5 size bounds with `_ie`', () => {
  it.each(TEXTS_2048)('%s, 2,048 bytes, every optional key: ciphertext ≤ 16,384 and frame ≤ 32 KiB (outer seal v1)', async (_n, text) => {
    expect(utf8len(text)).toBe(2048);
    const z = new ZeroTrustSecurityEngine();
    const id = 'm_' + 'k'.repeat(30);
    const body = fullBody(id, text);
    const f = sender.sealGroupText(id, text, body);
    expect(f).not.toBeNull();
    body._ie = f;
    const sealed = new TextEncoder().encode(JSON.stringify({ ...body, [WIRE_BINDING_KEY]: wireBindingFor('chat') }));
    expect(sealed.length + 32).toBeLessThanOrEqual(IE_BODY_BUDGET_BYTES + 32); // _wb fits in the 32-byte allowance
    const env = await z.sealPayload(sealed, KEY, 60999);
    expect(env.ciphertextBase64.length).toBeLessThanOrEqual(MAX_FOREIGN_CIPHERTEXT_CHARS);
    const frame = makeFrame(env.nonceHex, 60999, 'chat', env);
    frame.rt = 'f'.repeat(32); // the internet-bridge routing tag, when present
    expect(new TextEncoder().encode(encodeFrame(frame)).length).toBeLessThanOrEqual(FRAME_CAP);
  });

  it('the budget worst case (12,000 bytes incl. the 32-byte allowance) still fits the relay bound', async () => {
    const z = new ZeroTrustSecurityEngine();
    const plain = new TextEncoder().encode(JSON.stringify({ pad: 'a'.repeat(IE_BODY_BUDGET_BYTES - 32 - 10) }) + ' '.repeat(32));
    expect(plain.length).toBeLessThanOrEqual(IE_BODY_BUDGET_BYTES);
    const env = await z.sealPayload(plain, KEY, 60999);
    expect(env.ciphertextBase64.length).toBeLessThanOrEqual(Math.ceil((IE_BODY_BUDGET_BYTES + 32) / 3) * 4);
    expect(env.ciphertextBase64.length).toBeLessThanOrEqual(MAX_FOREIGN_CIPHERTEXT_CHARS);
  });

  it('just over the budget `_ie` is left off (counted), and just under it is attached', () => {
    const text = 'Hello group';
    // Find the reply-preview length at which {...body, _ie} crosses the budget.
    const probe = sender.sealGroupText('m_probe', text, fullBody('m_probe', text))!;
    const base = fullBody('m_probe', text, 0);
    const baseLen = utf8len(JSON.stringify({ ...base, _ie: probe }));
    const fit = IE_BODY_BUDGET_BYTES - 32 - baseLen; // preview chars that land exactly on the budget
    const under = fullBody('m_under', text, fit);
    const over = fullBody('m_overr', text, fit + 1);
    expect(fitsIeBudget({ ...under, _ie: probe })).toBe(true);
    expect(fitsIeBudget({ ...over, _ie: probe })).toBe(false);
    expect(sender.sealGroupText('m_under', text, under)).not.toBeNull();
    expect(sender.sealGroupText('m_overr', text, over)).toBeNull();
    expect(sender.counters()['send-skip-budget']).toBe(1);
  });
});
