/**
 * T-R4 and the old/new client matrix of 13.3 (SmartPath SDK SECURE_TRANSPORT_ADAPTER.md): bodies with and without
 * `_ie` through frozen copies of the RoamMesh 5.1 and Hajj 11.9.1 receive paths (fixtures/ieLegacyCopies.ts), and the
 * Hajj-shape checks a relay applies to the frame (parseFrame, isValidForeignEnvelopeShape, `_wb`, JSON plaintext).
 * In this Hajj tree the frozen Hajj 11.9.1 copy is also this build's flag-off chat path (the real bridge is covered in
 * ieFlagOff.test.ts). Hajj has no outer seal v2, so the frame checks run under v1 only.
 */
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

import * as fs from 'fs';
import * as path from 'path';
import { createHash, randomBytes } from 'crypto';
import { ReplayStore, type IeFieldV1 } from '@modules/smartpath-infoengine/src/group';
import { parseChatMeta } from '@/mesh/ChatControl';
import { encodeFrame, makeFrame, parseFrame, WIRE_BINDING_KEY, wireBindingFor } from '@/mesh/MeshProtocol';
import { isValidForeignEnvelopeShape, MAX_FOREIGN_CIPHERTEXT_CHARS } from '@/mesh/RelayPolicy';
import { base64ToBytes, bytesToBase64 } from '@/engines/BeaconProtocol';
import { smazCompress, smazDecompress } from '@/engines/SmazCodec';
import { ZeroTrustSecurityEngine } from '@/engines/ZeroTrustSecurity';
import { nobleGroupCrypto } from '@/features/smartpath/ieGroupCrypto';
import { buildGroupIeRuntime } from '@/features/smartpath/ieGroupRuntime';
import type { MeshMessage } from '@/types';
import {
  HAJJ_BRIDGE_BODY_KEYS,
  HAJJ_INTERPRETED_CHAT_KEYS,
  hajj1191DeliverChat,
  hajjDecorateIncoming,
  hajjDecorateIncomingKeys,
  LEGACY_FUNCTION_SHA256,
  roamMesh51DeliverChat,
  type LegacyChatDeps,
} from './fixtures/ieLegacyCopies';
import { KAT, standInEngine } from './helpers/ieStandIn';

const KEY = randomBytes(32).toString('base64');
const SENDER = 4821;
const TEXTS = ['Meet at gate 79 after Isha', 'نلتقي عند البوابة ٧٩ بعد العشاء', 'عشاء کے بعد گیٹ 79 پر ملیں', '在79号门见 👋'];

function rawSender() {
  const rt = buildGroupIeRuntime({
    engine: standInEngine(),
    crypto: nobleGroupCrypto,
    replay: ReplayStore.fromJSON('{"v":1,"F":0,"g":{}}', Date.now())!,
    groupKeyBase64: KEY,
    memberId: SENDER,
    baseMask: 0,
  });
  if (!rt) throw new Error('sender');
  return rt;
}

function chatBody(id: string, text: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { id, senderName: 'Aisha', sentMs: 1_790_000_000_000, smazB64: bytesToBase64(smazCompress(text)), origBytes: new TextEncoder().encode(text).length, ...extra };
}

/** Runs a frozen copy and returns what it shows (MeshMessage), notifies and announces. */
async function runLegacy(copy: 'roammesh-5.1' | 'hajj-11.9.1', body: Record<string, unknown>) {
  const shown: MeshMessage[] = [];
  const notified: Record<string, unknown>[] = [];
  const spoken: Record<string, unknown>[] = [];
  const deps: LegacyChatDeps = {
    parseChatMeta,
    smazDecompress,
    base64ToBytes,
    name: typeof body.senderName === 'string' ? body.senderName : undefined,
    from: SENDER,
    msgId: String(body.id),
    ts: 1_790_000_000_000,
    hops: 1,
    thread: 'group',
    common: { thread: 'group', receivedMs: 1_790_000_000_500 },
    useMeshStore: { getState: () => ({ setCaption: () => undefined }) },
    richChatEngine: { decorateIncoming: hajjDecorateIncoming },
    notificationEngine: { onIncoming: (n) => void notified.push(n) },
    elderlyAnnouncer: { offerText: (t) => void spoken.push(t) },
    isChatLocked: () => false,
  };
  const self = { callbacks: { onMessageReceived: (m: MeshMessage) => void shown.push(m) } };
  const copyBody = JSON.parse(JSON.stringify(body)) as Record<string, unknown>;
  if (copy === 'roammesh-5.1') await roamMesh51DeliverChat.call(self, 'chat', copyBody, deps);
  else await hajj1191DeliverChat.call(self, 'chat', copyBody, deps);
  return { shown, notified, spoken };
}

function fnText(file: string, name: string): string {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', file), 'utf8');
  const m = new RegExp(`^export function ${name}\\b[\\s\\S]*?^}\\n`, 'm').exec(src);
  if (!m) throw new Error(`${name} not found in ${file}`);
  return m[0];
}
const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

describe('frozen legacy receive paths still stand for RoamMesh 5.1 and Hajj 11.9.1', () => {
  it('parseChatMeta, parseFrame and isValidForeignEnvelopeShape are the recorded legacy functions', () => {
    expect(sha(fnText('mesh/ChatControl.ts', 'parseChatMeta'))).toBe(LEGACY_FUNCTION_SHA256.parseChatMeta);
    expect(sha(fnText('mesh/MeshProtocol.ts', 'parseFrame'))).toBe(LEGACY_FUNCTION_SHA256.parseFrame);
    expect(sha(fnText('mesh/RelayPolicy.ts', 'isValidForeignEnvelopeShape'))).toBe(LEGACY_FUNCTION_SHA256.isValidForeignEnvelopeShape);
  });

  it('`_ie` and `ief` are in no interpreted-key list of either app (and no decorateIncoming dispatch key)', () => {
    for (const k of ['_ie', 'ief']) {
      expect(HAJJ_INTERPRETED_CHAT_KEYS as readonly string[]).not.toContain(k);
      expect(HAJJ_BRIDGE_BODY_KEYS as readonly string[]).not.toContain(k);
      expect(hajjDecorateIncomingKeys as readonly string[]).not.toContain(k);
    }
    // This tree's interpreted keys: ChatControl and RichChatEngine never read `_ie` / `ief`.
    for (const f of ['mesh/ChatControl.ts', 'engines/RichChatEngine.ts', 'mesh/MeshProtocol.ts', 'mesh/RelayPolicy.ts']) {
      const src = fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
      expect(src).not.toMatch(/\b_ie\b|\bief\b/);
    }
  });
});

describe('13.3 matrix: a body with `_ie` shows exactly the same MeshMessage on legacy phones', () => {
  const sender = rawSender();
  afterAll(() => sender.close());

  const fixtures: [string, Record<string, unknown>, IeFieldV1][] = [];
  TEXTS.forEach((text, i) => {
    const id = `m_legacy_${i}`;
    const extra = i === 1 ? { re: { id: 'm_prev', senderName: 'K', preview: 'ok' }, fwd: true, mentions: [1001, 1002], expSec: 86400 } : {};
    const body = chatBody(id, text, extra);
    const f = sender.sealGroupText(id, text, body)!;
    fixtures.push([text, body, f]);
  });
  // The section 5.7 vector as a field (the stand-in RAW frames above, plus the exact KAT bytes here).
  fixtures.push(['kat', chatBody(KAT.bodyId, 'kat'), { e: KAT.eB64, q: 1, w: KAT.w }]);

  it.each(['roammesh-5.1', 'hajj-11.9.1'] as const)('%s: deep-equal display, notification and announcement', async (copy) => {
    for (const [, body, f] of fixtures) {
      expect(f).toBeTruthy();
      const without = await runLegacy(copy, body);
      const withIe = await runLegacy(copy, { ...body, _ie: f });
      expect(withIe).toEqual(without);
      expect(without.shown).toHaveLength(1);
      expect(without.shown[0]!.text).toBe(smazDecompress(base64ToBytes(String(body.smazB64))));
    }
  });

  it.each(['roammesh-5.1', 'hajj-11.9.1'] as const)('%s: an engine-only body (never sent) renders an empty bubble without throwing', async (copy) => {
    const id = 'm_engine_only';
    const f = sender.sealGroupText(id, 'hidden', chatBody(id, 'hidden'))!;
    const r = await runLegacy(copy, { id, senderName: 'Aisha', sentMs: 1_790_000_000_000, _ie: f });
    expect(r.shown).toHaveLength(1);
    expect(r.shown[0]!.text).toBe('');
    expect(r.spoken).toHaveLength(0);
  });
});

describe('Hajj-shape checks on frames carrying `_ie` (what every relay sees)', () => {
  const z = new ZeroTrustSecurityEngine();
  const sender = rawSender();
  afterAll(() => sender.close());

  it.each([1] as const)('outer seal v%s: parseFrame keeps the frame; frame/envelope keys unchanged; _wb kept; JSON plaintext; foreign shape valid', async (v) => {
    const id = `m_shape_v${v}`;
    const body = chatBody(id, TEXTS[1]!);
    body._ie = sender.sealGroupText(id, TEXTS[1]!, body)!;
    const sealedBody = { ...body, [WIRE_BINDING_KEY]: wireBindingFor('chat') };
    const env = await z.sealPayload(new TextEncoder().encode(JSON.stringify(sealedBody)), KEY, SENDER);
    const frame = makeFrame(env.nonceHex, SENDER, 'chat', env);
    const wire = encodeFrame(frame);
    const parsed = parseFrame(wire);
    expect(parsed).toEqual(JSON.parse(wire));
    expect(Object.keys(parsed!).sort()).toEqual(['ch', 'env', 'id', 'o', 'ttl', 'v'].concat(frame.t0 !== undefined ? ['t0'] : []).sort());
    expect(Object.keys(parsed!.env as object).sort()).toEqual(['ciphertextBase64', 'nonceHex', 'senderId', 'signatureHex', 'timestampMs']);
    expect(isValidForeignEnvelopeShape(parsed!, Date.now())).toBe(true);
    const plain = JSON.parse(new TextDecoder().decode(await z.decryptVerified(env, KEY))) as Record<string, unknown>;
    expect(typeof plain === 'object' && !Array.isArray(plain)).toBe(true);
    expect(plain[WIRE_BINDING_KEY]).toBe(wireBindingFor('chat'));
    expect(String(plain[WIRE_BINDING_KEY])).toMatch(/^1\|chat\|\d+$/);
    expect(plain._ie).toEqual(body._ie);
    expect(plain.smazB64).toBe(body.smazB64);
  });

  it('the largest body a RoamMesh sender attaches `_ie` to stays inside the Hajj foreign-relay bound', async () => {
    const text = 'ب'.repeat(1024); // 2,048 UTF-8 bytes, the largest text that gets `_ie`
    const id = 'm_' + 'z'.repeat(20);
    const body = chatBody(id, text, { re: { id: 'm_prev', senderName: 'S'.repeat(40), preview: 'p'.repeat(120) }, fwd: true, mentions: Array.from({ length: 20 }, (_, i) => 1000 + i), expSec: 604800 });
    body._ie = sender.sealGroupText(id, text, body)!;
    expect(body._ie).toBeTruthy();
    const env = await z.sealPayload(new TextEncoder().encode(JSON.stringify({ ...body, [WIRE_BINDING_KEY]: wireBindingFor('chat') })), KEY, SENDER);
    expect(env.ciphertextBase64.length).toBeLessThanOrEqual(MAX_FOREIGN_CIPHERTEXT_CHARS);
    expect(isValidForeignEnvelopeShape(makeFrame(env.nonceHex, SENDER, 'chat', env), Date.now())).toBe(true);
  });
});
