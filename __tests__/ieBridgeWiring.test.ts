import { useFriendsStore } from '../src/store/useFriendsStore';
import { audiencePlaintext, GROUP_AUDIENCE } from '../src/mesh/GroupAudience';
/**
 * T-R3, Hajj stage H1 (SmartPath SDK SECURE_TRANSPORT_ADAPTER.md, sections 12 and 13.2): rm-ie-v1 receive wiring in
 * the REAL P2PMeshBridge pipeline (real outer seal and signatures, real @noble, the stand-in native engine, recording
 * radio stub). The build flag is on through the real featureFlags module, and the environment ALSO asks for sending
 * (EXPO_PUBLIC_SMARTPATH_ENGINE_SEND=force): Hajj has no send path, so no outgoing body ever carries `_ie`.
 * Fields are produced with the kit as a RoamMesh sender produces them.
 */
const savedEnv = { engine: process.env.EXPO_PUBLIC_SMARTPATH_ENGINE, send: process.env.EXPO_PUBLIC_SMARTPATH_ENGINE_SEND };
process.env.EXPO_PUBLIC_SMARTPATH_ENGINE = '1';
process.env.EXPO_PUBLIC_SMARTPATH_ENGINE_SEND = 'force';
(globalThis as any).__DEV__ = false;
const sent: Array<{ to: string | null; data: string }> = [];
const native = {
  isAvailable: () => true,
  startMesh: jest.fn(async () => ({ ok: true, errors: {} })),
  stopMesh: jest.fn(async () => {}),
  broadcastPayload: jest.fn(async (_c: string, data: string) => { sent.push({ to: null, data }); return 1; }),
  sendPayloadTo: jest.fn(async (peer: string, _c: string, data: string) => { sent.push({ to: peer, data }); return 1; }),
  noteEngineRunning: jest.fn(async () => {}),
  setWifiDirectEnabled: jest.fn(async () => ({ ok: true })),
  addBeaconListener: () => ({ remove: () => {} }),
  addPayloadListener: () => ({ remove: () => {} }),
  addPeerStateListener: () => ({ remove: () => {} }),
  addRadioErrorListener: () => ({ remove: () => {} }),
  addRadioStateListener: () => ({ remove: () => {} }),
  updateBeaconPayload: jest.fn(async () => {}),
  setDutyCycleMode: jest.fn(async () => {}),
  setCommunityRelayEnabled: jest.fn(async () => {}),
  getRadioState: jest.fn(async () => null),
  getLinks: jest.fn(async () => ({})),
};
jest.mock('@modules/umrah-p2p-bridge', () => ({ UmrahP2PBridge: native }), { virtual: true });
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
jest.mock('@noble/hashes/crypto', () => jest.requireActual('../node_modules/@noble/hashes/crypto.js'));
jest.mock('expo-battery', () => ({ getBatteryLevelAsync: jest.fn(async () => 0.8), getBatteryStateAsync: jest.fn(async () => 1), addBatteryLevelListener: jest.fn(() => ({ remove: jest.fn() })), addBatteryStateListener: jest.fn(() => ({ remove: jest.fn() })), BatteryState: { CHARGING: 2, FULL: 3 } }), { virtual: true });
jest.mock('expo-network', () => ({ getNetworkStateAsync: jest.fn(async () => ({ isConnected: false, isInternetReachable: false })), addNetworkStateListener: jest.fn(() => ({ remove: jest.fn() })) }), { virtual: true });
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }), { virtual: true });
jest.mock('@modules/smartpath-infoengine', () => {
  const { standInEngine } = require('./helpers/ieStandIn');
  const engine = standInEngine();
  return { getInfoEngine: () => engine, isInfoEngineModuleLinked: () => true };
});
const mockReplayKv = new Map<string, string>();
jest.mock('@/store/secureKv', () => {
  const actual = jest.requireActual('@/store/secureKv');
  return {
    ...actual,
    secureGetItem: (k: string) => (k === 'smartpath-ie-replay-v1' ? Promise.resolve(mockReplayKv.get(k) ?? null) : actual.secureGetItem(k)),
    secureSetItem: (k: string, v: string) => (k === 'smartpath-ie-replay-v1' ? Promise.resolve(void mockReplayKv.set(k, v)) : actual.secureSetItem(k, v)),
  };
});

import '../src/polyfills';
import * as fs from 'fs';
import * as path from 'path';
import { randomBytes } from 'crypto';
import { createAndStartGroup, stopMeshSession } from '../src/engines/MeshSession';
import { p2pMeshController, RELAY_ONLY_GROUP_PREFIX } from '../src/engines/P2PMeshBridge';
import { zeroTrustSecurity } from '../src/engines/ZeroTrustSecurity';
import { directKeys } from '../src/engines/DirectKeys';
import { notificationEngine } from '../src/engines/NotificationEngine';
import { deriveDmKey, dmSeal, publicKeyFromPrivate } from '../src/mesh/DirectCrypto';
import { makeFrame, SeenCache, wireBindingFor, WIRE_BINDING_KEY, type MeshChannel, type WireFrame } from '../src/mesh/MeshProtocol';
import { nearbyChannelKeyBase64 } from '../src/mesh/reservedGroupKey';
import { useMeshStore } from '../src/store/useMeshStore';
import { useMeshLinkStore } from '../src/store/useMeshLinkStore';
import { bytesToBase64 } from '../src/engines/BeaconProtocol';
import { smazCompress } from '../src/engines/SmazCodec';
import * as flags from '../src/config/featureFlags';
import type { IeFieldV1 } from '@modules/smartpath-infoengine/src/group';
import { createGroupIeRuntime, type GroupIeRuntime } from '../src/features/smartpath/ieGroupRuntime';
import type { MeshGroup, MeshMessage } from '../src/types';
import { memoryKv, standInEngine } from './helpers/ieStandIn';

const ctl = p2pMeshController as any;
let group: MeshGroup;
let key = '';
const OTHER = 4242;
async function verifyFixturePeer(x25519PublicKey: string): Promise<void> {
  await useFriendsStore.persist.rehydrate();
  const id = 'ab'.repeat(32);
  useFriendsStore.setState({ friends: [{
    userId: 'HUR-IEQA', memberId: OTHER, displayName: 'Verified fixture', role: 'pilgrim', addedAtMs: Date.now(),
    ed25519PublicKeyHex: id, verified: true, verifiedEd25519Hex: id, x25519PublicKey,
  }] });
}
const sleep = (ms = 10) => new Promise((r) => setTimeout(r, ms));
const sealSpy = jest.spyOn(zeroTrustSecurity, 'sealPayload');

type Body = Record<string, any>;
/** Bodies this phone sealed (in order). */
const bodiesSince = (mark: number): Body[] => sealSpy.mock.calls.slice(mark).map((c) => JSON.parse(new TextDecoder().decode(c[0])) as Body);
const chatOf = (xs: Body[]) => xs.filter((b) => b[WIRE_BINDING_KEY] === wireBindingFor('chat'));

async function ownFrame(ch: MeshChannel, body: Body, opts: { bind?: boolean; from?: number } = {}): Promise<WireFrame> {
  const from = opts.from ?? OTHER;
  const b = opts.bind === false ? body : { ...body, [WIRE_BINDING_KEY]: wireBindingFor(ch) };
  const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(b)), key, from);
  return makeFrame(env.nonceHex, from, ch, env);
}
const smazBody = (id: string, text: string, extra: Body = {}): Body => ({ id, senderName: 'Other', sentMs: Date.now(), smazB64: bytesToBase64(smazCompress(text)), origBytes: new TextEncoder().encode(text).length, ...extra });
const msg = (id: string): MeshMessage | undefined => useMeshStore.getState().messages.find((m) => m.id === id);

/** A RoamMesh member of the same group (its sender epoch seals what Hajj receives). */
let senderRt: GroupIeRuntime;
const rt = (): GroupIeRuntime => ctl.ie as GroupIeRuntime;

beforeAll(async () => {
  jest.useRealTimers();
  group = await createAndStartGroup('IeWiring', {});
  key = group.groupKeyBase64;
  expect(ctl.running).toBe(true);
  senderRt = (await createGroupIeRuntime(group, OTHER, { engine: standInEngine(), kv: memoryKv() }))!;
  expect(senderRt).not.toBeNull();
  // B3.4 (owner decision 2026-12-03): passing a member's frame on is Offline group relay; this phone has agreed.
  const { CONNECTIVITY_CONSENT_VERSION, initVolunteerLedger, setVolunteerEnvironment } = require('../src/mesh/relayAccounting/volunteerLedger');
  const { useAppStore } = require('../src/store/useAppStore');
  (await initVolunteerLedger({ getItem: async () => null, setItem: async () => undefined })).giveConsent(CONNECTIVITY_CONSENT_VERSION);
  setVolunteerEnvironment({ netClass: 'unmetered_wifi', batteryPct: 90, charging: false });
  useAppStore.setState({ groupRelayEnabled: true });
});
afterAll(async () => {
  await senderRt?.close();
  stopMeshSession();
  if (savedEnv.engine === undefined) delete process.env.EXPO_PUBLIC_SMARTPATH_ENGINE;
  else process.env.EXPO_PUBLIC_SMARTPATH_ENGINE = savedEnv.engine;
  if (savedEnv.send === undefined) delete process.env.EXPO_PUBLIC_SMARTPATH_ENGINE_SEND;
  else process.env.EXPO_PUBLIC_SMARTPATH_ENGINE_SEND = savedEnv.send;
});

describe('start: the runtime comes up through the lazy require (flag on, Android, engine checks, loopback)', () => {
  it('has a runtime with advertMask 1 and engine caps', () => {
    expect(flags.SMARTPATH_ENGINE_ENABLED).toBe(true);
    expect(ctl.ie).not.toBeNull();
    expect(rt().advertMask).toBe(1);
    expect(ctl.engineCaps).toBe(rt().engineCaps);
    expect(p2pMeshController.engineCounters()).toMatchObject({ advertMask: 1 });
  });
});

describe('Hajj never attaches `_ie` (stage H1), even when the environment asks for sending', () => {
  it("the send mode stays 'off'; the send mark still records the variable so the release/QA checks refuse the build", () => {
    expect(process.env.EXPO_PUBLIC_SMARTPATH_ENGINE_SEND).toBe('force');
    expect(flags.SMARTPATH_ENGINE_SEND_MODE).toBe('off');
    expect(flags.SMARTPATH_ENGINE_SEND_BUILD_MARK).toBe('smartpath-engine-send:force');
  });

  it('no outgoing body carries `_ie`: group text (every member advertised), outbox resend, DMs, caption, location, broadcast list, hello, public', async () => {
    const seal = jest.spyOn(rt(), 'sealGroupText');
    const now = Date.now();
    // Everything RoamMesh's 'gated' mode would want: a fresh advert from every known member.
    for (const id of [OTHER, 4343, 5555]) ctl.engineCaps.note(id, 1, now);
    const otherPriv = new Uint8Array(randomBytes(32));
    const members = useMeshLinkStore.getState().members;
    useMeshLinkStore.setState({ members: { ...members, [OTHER]: { memberId: OTHER, name: 'O', lastHeardMs: now, hops: 1, pk: publicKeyFromPrivate(otherPriv) }, 4343: { memberId: 4343, name: 'N', lastHeardMs: now, hops: 1 } } });
    await verifyFixturePeer(publicKeyFromPrivate(otherPriv));
    const voice = await p2pMeshController.sendOpusVoiceNote(1, undefined, bytesToBase64(new Uint8Array(100)), {});
    expect(voice).not.toBeNull();
    const dmSeals = jest.spyOn(directKeys, 'seal');
    const mark = sealSpy.mock.calls.length;
    const g1 = await p2pMeshController.sendTextMessage('Hello group · مرحبا');
    const g2 = await p2pMeshController.sendTextMessage('with options', { mentions: [OTHER], forwarded: true, replyTo: { id: g1!.id, senderName: 'K', preview: 'ok' } });
    expect(await p2pMeshController.sendTextMessage('dm with key', { to: OTHER })).toMatchObject({e2e:true});
    expect(await p2pMeshController.sendTextMessage('dm without key', { to: 4343 })).toBeNull();
    await p2pMeshController.sendVoiceCaption(voice!.id, 'a caption');
    await p2pMeshController.sendLocationShare({ lat: 21.4225, lng: 39.8262, label: 'Gate 79' });
    await p2pMeshController.sendBroadcastMessage([OTHER, 4343], 'to each');
    for (let i = 0; i < 3; i++) await ctl.sendHello();
    ctl.setPublicChannel({ keyBase64: nearbyChannelKeyBase64(), onBody: () => undefined });
    await p2pMeshController.sendPublic({ pub: 1, k: 'msg', t: 'public hello' });
    ctl.setPublicChannel(null);
    // An outbox retry of the group text goes out again, still without `_ie`.
    useMeshLinkStore.setState({ outbox: useMeshLinkStore.getState().outbox.map((o) => (o.msgId === g1!.id ? { ...o, lastSentMs: Date.now() - 60_000 } : o)) });
    ctl.lastFlushMs = 0;
    await p2pMeshController.flushOutbox(true);
    const bodies = bodiesSince(mark);
    expect(bodies.length).toBeGreaterThanOrEqual(10);
    for (const b of bodies) expect(b).not.toHaveProperty('_ie');
    const groupTexts = chatOf(bodies).filter((b) => b.id === g1!.id || b.id === g2!.id);
    expect(groupTexts.filter((b) => b.id === g1!.id).length).toBeGreaterThanOrEqual(2); // first send + outbox resend
    for (const b of groupTexts) expect(b.smazB64).toEqual(expect.any(String));
    expect(bodies.some((b) => b.e2e)).toBe(true);
    expect(bodies.some((b) => b.capFor === voice!.id)).toBe(true);
    expect(bodies.some((b) => b.loc)).toBe(true);
    for (const o of useMeshLinkStore.getState().outbox) expect(JSON.parse(o.body)).not.toHaveProperty('_ie');
    for (const c of dmSeals.mock.calls) expect(JSON.parse(c[0] as string)).not.toHaveProperty('_ie');
    expect(seal).not.toHaveBeenCalled();
    dmSeals.mockRestore();
    seal.mockRestore();
    useMeshLinkStore.setState({ members });
    ctl.engineCaps.clear();
  });

  it('the bridge has no send path: no `_ie` assignment, no sealGroupText call, no send gate', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'engines', 'P2PMeshBridge.ts'), 'utf8');
    expect(src).not.toMatch(/\[IE_BODY_KEY_LITERAL\]\s*=/);
    expect(src).not.toMatch(/\['_ie'\]\s*=|\._ie\s*=|_ie:/);
    expect(src).not.toMatch(/sealGroupText/);
    expect(src).not.toMatch(/engineSendAllowed|engineRoster|SMARTPATH_ENGINE_SEND_MODE/);
    // What the bridge does with the key: read it from received own-group chat (takeInbound deletes it) and count it.
    expect(src.match(/IE_BODY_KEY_LITERAL/g)).toHaveLength(3);
  });
});

describe('receive', () => {
  const sealFrom = (id: string, text: string, body: Body): IeFieldV1 => senderRt.sealGroupText(id, text, body)!;

  it("binding 'legacy' with `_ie` shows smaz and opens nothing", async () => {
    const before = { ...rt().counters() };
    const observe = jest.spyOn(rt(), 'observe');
    const body = smazBody('m_rx_legacy', 'legacy bound');
    body._ie = sealFrom('m_rx_legacy', 'legacy bound', body);
    await ctl.processFrame(await ownFrame('chat', body, { bind: false }), 'peerA', 'ble');
    expect(msg('m_rx_legacy')?.text).toBe('legacy bound');
    expect(observe).not.toHaveBeenCalled();
    expect(rt().counters()['skipped-binding']).toBe((before['skipped-binding'] ?? 0) + 1);
    observe.mockRestore();
  });

  it('takeInbound deletes `_ie` before the body reaches deliver (rich chat never sees it)', async () => {
    const { richChatEngine } = require('../src/engines/RichChatEngine') as typeof import('../src/engines/RichChatEngine');
    const seen: Body[] = [];
    const deco = jest.spyOn(richChatEngine, 'decorateIncoming').mockImplementation(async (b: any, m: MeshMessage) => { seen.push({ ...b }); return m; });
    const body = smazBody('m_rx_strip', 'stripped');
    body._ie = sealFrom('m_rx_strip', 'stripped', body);
    await ctl.processFrame(await ownFrame('chat', body), 'peerA', 'ble');
    const junk = smazBody('m_rx_junk', 'junk field');
    junk._ie = 'not a field';
    await ctl.processFrame(await ownFrame('chat', junk), 'peerA', 'ble');
    deco.mockRestore();
    expect(seen.map((b) => b.id)).toEqual(['m_rx_strip', 'm_rx_junk']);
    for (const b of seen) expect(b).not.toHaveProperty('_ie');
    expect(msg('m_rx_junk')?.text).toBe('junk field');
  });

  it('outer `_ie` on a DM, or `_ie` inside the e2e plaintext, is never observed', async () => {
    const self = ctl.profile.memberId as number;
    const observe = jest.spyOn(rt(), 'observe');
    const open = jest.spyOn(rt(), 'openForDisplay');
    const before = { ...rt().counters() };
    const dm = smazBody('m_rx_dm', 'outer dm', { to: self });
    dm._ie = sealFrom('m_rx_dm', 'outer dm', smazBody('m_rx_dm', 'outer dm'));
    await ctl.processFrame(await ownFrame('chat', dm), 'peerA', 'ble');
    expect(msg('m_rx_dm')).toBeUndefined(); // a group-key-only body cannot be delivered as a DM
    expect(rt().counters()['skipped-dm'] ?? 0).toBe(before['skipped-dm'] ?? 0);

    const otherPriv = new Uint8Array(randomBytes(32));
    const members = useMeshLinkStore.getState().members;
    useMeshLinkStore.setState({ members: { ...members, [OTHER]: { memberId: OTHER, name: 'O', lastHeardMs: Date.now(), hops: 1, pk: publicKeyFromPrivate(otherPriv) } } });
    await verifyFixturePeer(publicKeyFromPrivate(otherPriv));
    const k = deriveDmKey(otherPriv, directKeys.publicKey()!, OTHER, self);
    const inner = smazBody('m_rx_e2e', 'inner text');
    const innerContent = { smazB64: inner.smazB64, origBytes: inner.origBytes, _ie: sealFrom('m_rx_e2e', 'inner text', inner) };
    const audience = {group: group.groupId, id:'m_rx_e2e', from: OTHER, to: self, kind:'chat'} as const;
    const e2e = dmSeal(audiencePlaintext(audience,innerContent), k, new Uint8Array(randomBytes(12)));
    await ctl.processFrame(await ownFrame('chat', { id: 'm_rx_e2e', sentMs: Date.now(), to: self, audience: GROUP_AUDIENCE, groupScope: group.groupId, e2e }), 'peerA', 'ble');
    expect(msg('m_rx_e2e')?.text).toBe('inner text');
    expect(msg('m_rx_e2e')?.e2e).toBe(true);
    await sleep();
    expect(observe).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    observe.mockRestore();
    open.mockRestore();
    useMeshLinkStore.setState({ members });
  });

  it('smaz + `_ie`: smaz shown at once, then shadow `match` (deferred)', async () => {
    const body = smazBody('m_rx_shadow', 'shadow text');
    body._ie = sealFrom('m_rx_shadow', 'shadow text', body);
    const before = rt().counters().match ?? 0;
    await ctl.processFrame(await ownFrame('chat', body), 'peerA', 'ble');
    expect(msg('m_rx_shadow')?.text).toBe('shadow text');
    await sleep();
    expect(rt().counters().match).toBe(before + 1);
  });

  it('an engine-only body renders the engine text; its replay after a simulated restart is dropped silently', async () => {
    const text = 'engine only · سلام';
    const f = sealFrom('m_rx_eng', text, smazBody('m_rx_eng', text));
    const body = { id: 'm_rx_eng', senderName: 'Other', sentMs: Date.now(), _ie: f };
    await ctl.processFrame(await ownFrame('chat', body), 'peerA', 'ble');
    const m = msg('m_rx_eng')!;
    expect(m.text).toBe(text);
    expect(m.compressedBytes).toBe(Buffer.from(f.w, 'base64').length);
    expect(m.originalBytes).toBe(new TextEncoder().encode(text).length);
    expect(mockReplayKv.get('smartpath-ie-replay-v1')).toBeTruthy(); // persisted before display

    // Restart: the runtime and the in-memory msgId/nonce caches are gone; the persisted window survives.
    const old = rt();
    await old.close();
    const fresh = (await createGroupIeRuntime(group, ctl.profile.memberId))!;
    ctl.ie = fresh;
    ctl.engineCaps = fresh.engineCaps;
    ctl.seenMessages = new SeenCache(2000, 6 * 60 * 60 * 1000);
    ctl.ackLimiter = new ctl.ackLimiter.constructor(3000);
    // The store drops a repeated id, so its message count alone cannot show the replay was dropped: watch what deliver
    // hands on (bubble, notification, elderly read-aloud) and remove the original (deleted or expired) first.
    const { elderlyAnnouncer } = require('../src/engines/ElderlyAnnouncer') as typeof import('../src/engines/ElderlyAnnouncer');
    const delivered: string[] = [];
    const cb = ctl.callbacks;
    const origOnMsg = cb.onMessageReceived;
    cb.onMessageReceived = (mm: MeshMessage) => { delivered.push(mm.id); origOnMsg(mm); };
    const notify = jest.spyOn(notificationEngine, 'onIncoming').mockImplementation(async () => undefined);
    const speak = jest.spyOn(elderlyAnnouncer, 'offerText').mockImplementation(() => undefined);
    const ack = jest.spyOn(ctl, 'sendAck');
    const relay = jest.spyOn(ctl, 'scheduleRelay');
    useMeshStore.setState({ messages: useMeshStore.getState().messages.filter((x) => x.id !== 'm_rx_eng') });
    const count = useMeshStore.getState().messages.length;
    try {
      await ctl.processFrame(await ownFrame('chat', body), 'peerB', 'ble'); // an outbox retry: new outer nonce, same body
      expect(delivered).toEqual([]);
      expect(notify).not.toHaveBeenCalled();
      expect(speak).not.toHaveBeenCalled();
      expect(useMeshStore.getState().messages.length).toBe(count);
      expect(msg('m_rx_eng')).toBeUndefined();
      expect(msg('ienodec_m_rx_eng')).toBeUndefined();
      expect(fresh.counters().replay).toBe(1);
      // The retry is still ACKed (the sender's outbox stops) and relayed as before; only the display is dropped.
      expect(ack).toHaveBeenCalledWith(['m_rx_eng']);
      expect(relay).toHaveBeenCalled();
    } finally {
      cb.onMessageReceived = origOnMsg;
      [notify, speak, ack, relay].forEach((s) => s.mockRestore());
    }
  });

  it('an engine-only body that fails shows the placeholder', async () => {
    const f = sealFrom('m_rx_bad', 'never shown', smazBody('m_rx_bad', 'never shown'));
    const w = Buffer.from(f.w, 'base64');
    w[2] = (w[2] ?? 0) ^ 0x40;
    await ctl.processFrame(await ownFrame('chat', { id: 'm_rx_bad', senderName: 'Other', sentMs: Date.now(), _ie: { ...f, w: w.toString('base64') } }), 'peerA', 'ble');
    expect(msg('m_rx_bad')).toBeUndefined();
    expect(msg('ienodec_m_rx_bad')).toMatchObject({ type: 'system', text: 'A message could not be shown on this phone.' });
  });

  it('an exception in observe never blocks onMessageReceived, the notification, the ACK or relay', async () => {
    const order: string[] = [];
    const cb = ctl.callbacks;
    const origOnMsg = cb.onMessageReceived;
    cb.onMessageReceived = (m: MeshMessage) => { order.push('onMessageReceived'); origOnMsg(m); };
    const notify = jest.spyOn(notificationEngine, 'onIncoming').mockImplementation(async () => { order.push('notification'); });
    const ack = jest.spyOn(ctl, 'sendAck').mockImplementation(async () => { order.push('ack'); });
    const relay = jest.spyOn(ctl, 'scheduleRelay');
    const observe = jest.spyOn(rt(), 'observe').mockImplementation(() => { order.push('observe'); throw new Error('boom'); });
    const body = smazBody('m_rx_throw', 'still shown');
    body._ie = sealFrom('m_rx_throw', 'still shown', body);
    await expect(ctl.processFrame(await ownFrame('chat', body), 'peerA', 'ble')).resolves.toBeUndefined();
    expect(msg('m_rx_throw')?.text).toBe('still shown');
    expect(relay).toHaveBeenCalled();
    // G-R1 (text reliability batch 1b): the group ACK now follows the durable store write, so it comes after onMessageReceived.
    expect(order).toEqual(['onMessageReceived', 'ack', 'notification', 'observe']);
    cb.onMessageReceived = origOnMsg;
    [notify, ack, relay, observe].forEach((s) => s.mockRestore());
  });

  it('rememberForCatchup counts `_ie`', async () => {
    const add = jest.spyOn(ctl.historyCache, 'add');
    const body = smazBody('m_rx_hist', 'history');
    body._ie = sealFrom('m_rx_hist', 'history', body);
    await ctl.processFrame(await ownFrame('chat', body), 'peerA', 'ble');
    const call = add.mock.calls.find((c: any[]) => c[1] === 'm_rx_hist')!;
    expect((call[3] as { bytes: number }).bytes).toBe(body.smazB64.length + body._ie.w.length + 64);
    add.mockRestore();
  });
});

describe('hello advert and learning', () => {
  it('`ief` only on scheduled hellos (0, 1, 2, 15) and only with a runtime', async () => {
    ctl.helloIndex = 0;
    const mark = sealSpy.mock.calls.length;
    for (let i = 0; i < 16; i++) await ctl.sendHello();
    const hellos = bodiesSince(mark).filter((b) => b[WIRE_BINDING_KEY] === wireBindingFor('hello'));
    expect(hellos).toHaveLength(16);
    expect(hellos.map((h, i) => (h.ief === 1 ? i : -1)).filter((i) => i >= 0)).toEqual([0, 1, 2, 15]);
    const saved = ctl.ie;
    ctl.ie = null;
    ctl.helloIndex = 0;
    const mark2 = sealSpy.mock.calls.length;
    await ctl.sendHello();
    expect(bodiesSince(mark2)[0]!).not.toHaveProperty('ief');
    ctl.ie = saved;
  });

  it('a received hello `ief` is noted for its outer-authenticated sender (absent keeps it, 0 revokes)', async () => {
    ctl.engineCaps.clear();
    await ctl.processFrame(await ownFrame('hello', { name: 'Other', ief: 1 }), 'peerA', 'ble');
    expect(ctl.engineCaps.maskOf(OTHER, Date.now())).toBe(1);
    await ctl.processFrame(await ownFrame('hello', { name: 'Other' }), 'peerA', 'ble');
    expect(ctl.engineCaps.maskOf(OTHER, Date.now())).toBe(1);
    await ctl.processFrame(await ownFrame('hello', { name: 'Other', ief: 0 }), 'peerA', 'ble');
    expect(ctl.engineCaps.maskOf(OTHER, Date.now())).toBe(0);
  });
});

describe('relay-only radio, group switch and stop', () => {
  it('syncContext with a reserved key disables the sidecar; switching back restores it', async () => {
    p2pMeshController.syncContext({ ...group, groupKeyBase64: nearbyChannelKeyBase64() }, ctl.profile);
    expect(rt().advertMask).toBe(0);
    p2pMeshController.syncContext(group, ctl.profile);
    expect(rt().advertMask).toBe(1);
  });

  it('the relay-only radio (`relay_` group on a throwaway, non-reserved key) gets no runtime and sends no hello', async () => {
    const r0 = rt();
    const relay: MeshGroup = { ...group, groupId: `${RELAY_ONLY_GROUP_PREFIX}${group.groupId}`, groupKeyBase64: Buffer.from(randomBytes(32)).toString('base64') };
    await ctl.start(relay, ctl.profile, ctl.callbacks);
    expect(ctl.ie).toBeNull();
    expect(ctl.engineCaps).toBeNull();
    expect(ctl.ieScope).toBeNull();
    expect(p2pMeshController.engineCounters()).toBeNull();
    expect(r0.advertMask).toBe(0); // the group's runtime was closed
    const mark = sealSpy.mock.calls.length;
    await ctl.sendHello();
    expect(bodiesSince(mark)).toHaveLength(0);
    await ctl.start(group, ctl.profile, ctl.callbacks);
    expect(ctl.ie).not.toBeNull();
    expect(rt().advertMask).toBe(1);
  });

  it('stop() closes it and forgets adverts', () => {
    const r = rt();
    const close = jest.spyOn(r, 'close');
    ctl.stop(false);
    expect(ctl.ie).toBeNull();
    expect(ctl.engineCaps).toBeNull();
    expect(ctl.helloIndex).toBe(0);
    expect(close).toHaveBeenCalled();
  });
});
