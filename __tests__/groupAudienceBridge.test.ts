/** Product ingress, send and receipt tests for the confidential group audience. */
(globalThis as any).__DEV__ = false;
const native = {
  isAvailable: () => true,
  startMesh: jest.fn(async () => ({ ok: true, errors: {} })),
  stopMesh: jest.fn(async () => {}),
  broadcastPayload: jest.fn(async () => 1),
  sendPayloadTo: jest.fn(async () => 1),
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

import '../src/polyfills';
import { randomBytes } from 'crypto';
import { createAndStartGroup, stopMeshSession } from '../src/engines/MeshSession';
import { p2pMeshController } from '../src/engines/P2PMeshBridge';
import { zeroTrustSecurity } from '../src/engines/ZeroTrustSecurity';
import { directKeys } from '../src/engines/DirectKeys';
import { deriveDmKey, dmOpen, dmSeal, publicKeyFromPrivate } from '../src/mesh/DirectCrypto';
import { makeFrame, wireBindingFor, WIRE_BINDING_KEY, type MeshChannel, type WireFrame } from '../src/mesh/MeshProtocol';
import { useMeshStore } from '../src/store/useMeshStore';
import { useMeshLinkStore } from '../src/store/useMeshLinkStore';

import { smazCompress } from '../src/engines/SmazCodec';
import { bytesToBase64 } from '../src/engines/BeaconProtocol';
import { GROUP_AUDIENCE, audiencePlaintext, openAudiencePlaintext, type AudienceKind } from '../src/mesh/GroupAudience';
import { useFriendsStore } from '../src/store/useFriendsStore';
import { useChatStore } from '../src/store/useChatStore';
import { chunkHdMedia } from '../src/mesh/hdMedia';

const ctl = p2pMeshController as any;
let key = '';
const OTHER = 4242;
type Body = Record<string, any>;
const sealSpy = jest.spyOn(zeroTrustSecurity, 'sealPayload');

async function ownFrame(ch: MeshChannel, body: Body, from = OTHER): Promise<WireFrame> {
  const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify({ ...body, [WIRE_BINDING_KEY]: wireBindingFor(ch) })), key, from);
  return makeFrame(env.nonceHex, from, ch, env);
}
const msgs = () => useMeshStore.getState().messages;
const self = () => ctl.profile.memberId as number;

function pin(privateKey: Uint8Array) {
  const ed = '7'.repeat(64);
  useFriendsStore.setState({friends:[{
    memberId: OTHER, userId: 'pinned-friend', displayName: 'Other', role: 'pilgrim', addedAtMs: 1,
    ed25519PublicKeyHex: ed, verifiedEd25519Hex: ed, verified: true, x25519PublicKey: publicKeyFromPrivate(privateKey),
  }], blocked: []});
}
function sealedDm(id: string, content: Body, senderPriv: Uint8Array, group = ctl.group.groupId, kind: AudienceKind = typeof content.audienceAck === 'string' ? 'chat_ctrl' : 'chat'): Body {
  const k = deriveDmKey(senderPriv, directKeys.publicKey()!, OTHER, self());
  if (typeof content.text === 'string') content = {smazB64:bytesToBase64(smazCompress(content.text))};
  const e2e = dmSeal(audiencePlaintext({group, id, from: OTHER, to: self(), kind},content), k, new Uint8Array(randomBytes(12)));
  return { id, to: self(), audience: GROUP_AUDIENCE, groupScope: ctl.group.groupId, sentMs: Date.now(), e2e };
}
const payloadsFrom = (mark: number) => sealSpy.mock.calls.slice(mark).flatMap(call => {
  try { return [JSON.parse(new TextDecoder().decode(call[0])) as Body]; }
  catch { return []; }
});
let ackSpy: jest.SpyInstance;
beforeAll(async () => {
  jest.useRealTimers();
  const group = await createAndStartGroup('Confidential audience', {});
  key = group.groupKeyBase64;
  await useFriendsStore.persist.rehydrate();
  expect(ctl.running).toBe(true);
});
beforeEach(() => {
  ackSpy = jest.spyOn(ctl, 'sendAck').mockImplementation(async () => undefined);
  useFriendsStore.setState({friends:[], blocked:[]});
});
afterEach(() => ackSpy.mockRestore());
afterAll(() => stopMeshSession());

test('shared-key addressed text and unverified pairwise text get no public or private receipt', async () => {
  const stranger = new Uint8Array(randomBytes(32));
  const mark = sealSpy.mock.calls.length;
  await ctl.processFrame(await ownFrame('chat', { id: 'plain', to: self(), text: 'Legacy shared-key disclosure' }), undefined, 'internet');
  await ctl.processFrame(await ownFrame('chat', { ...sealedDm('unverified', {text:'hello'}, stranger), spk:publicKeyFromPrivate(stranger) }), undefined, 'internet');
  expect(msgs().some(m => ['plain','unverified'].includes(m.id))).toBe(false);
  expect(ackSpy).not.toHaveBeenCalled();
  expect(payloadsFrom(mark).some(body => body.audience === GROUP_AUDIENCE && body.to === OTHER)).toBe(false);
});

test('a group replay of a valid ciphertext is rejected, then a verified exact retry receives a sealed receipt', async () => {
  const peer = new Uint8Array(randomBytes(32));
  pin(peer);
  const mark = sealSpy.mock.calls.length;
  await ctl.processFrame(await ownFrame('chat', sealedDm('retry', {text:'secret'}, peer, 'different-group')), undefined, 'internet');
  expect(msgs().some(m => m.id === 'retry')).toBe(false);
  await ctl.processFrame(await ownFrame('chat', sealedDm('retry', {text:'secret'}, peer)), undefined, 'internet');
  expect(msgs().find(m => m.id === 'retry')?.text).toBe('secret');
  expect(ackSpy).not.toHaveBeenCalled();
  const receipt = payloadsFrom(mark).filter(body => body.audience === GROUP_AUDIENCE && body.to === OTHER).at(-1)!;
  const plain = dmOpen(receipt.e2e, deriveDmKey(peer, directKeys.publicKey()!, OTHER, self())!);
  expect(openAudiencePlaintext(plain!, {group: ctl.group.groupId, id: receipt.id, from: self(), to: OTHER, kind: 'chat_ctrl'})).toEqual({audienceAck:'retry'});
});

test('group chat remains available and only a private authenticated ACK completes addressed delivery', async () => {
  const peer = new Uint8Array(randomBytes(32));
  await ctl.processFrame(await ownFrame('chat', { id: 'public-group-message', text: 'hello group' }), 'peerA', 'ble');
  expect(ackSpy).toHaveBeenCalledWith(['public-group-message']);
  expect(await p2pMeshController.sendTextMessage('cannot share without verification', {to:OTHER})).toBeNull();
  pin(peer);
  const mark = sealSpy.mock.calls.length;
  const sent = await p2pMeshController.sendTextMessage('addressed text', {to:OTHER});
  expect(sent?.e2e).toBe(true);
  const wire = payloadsFrom(mark).find(body => body.to === OTHER && body.e2e);
  expect(wire?.audience).toBe(GROUP_AUDIENCE);
  expect(JSON.stringify(wire)).not.toContain('addressed text');
  await ctl.processFrame(await ownFrame('ack', { for: [sent!.id] }), 'peerA', 'ble');
  const getPending = () => useMeshLinkStore.getState().outbox.find(item => item.msgId === sent!.id);
  expect(getPending()?.ackedBy ?? []).not.toContain(OTHER);
  await ctl.processFrame(await ownFrame('chat_ctrl', sealedDm('verified-ack', {audienceAck: sent!.id}, peer)), 'peerA', 'ble');
  const pending = getPending();
  expect(pending === undefined || pending.ackedBy.includes(OTHER)).toBe(true);
});


test('real HD send exposes no addressed upgrade bytes in the shared group envelope', async () => {
  const peer = new Uint8Array(randomBytes(32));
  const administrator = new Uint8Array(randomBytes(32));
  pin(peer);
  const mark = sealSpy.mock.calls.length;
  const bytes = 'A'.repeat(20_000);
  await ctl.sendHdUpgrade(ctl.group, OTHER, 'private-hd', 'photo', bytes, {w:128,h:128,plan:'hd_fast'});
  const frames = payloadsFrom(mark).filter(body => body.to === OTHER && body.audience === GROUP_AUDIENCE);
  expect(frames).toHaveLength(2);
  const chunks = frames.map(frame => {
    expect(frame.hd).toBeUndefined();
    expect(dmOpen(frame.e2e, deriveDmKey(administrator, directKeys.publicKey()!, OTHER, self())!)).toBeNull();
    const plain = dmOpen(frame.e2e, deriveDmKey(peer, directKeys.publicKey()!, OTHER, self())!)!;
    return (openAudiencePlaintext(plain, {group:ctl.group.groupId,id:'private-hd',from:self(),to:OTHER,kind:'hd'})!.hd as {d:string}).d;
  });
  expect(chunks.join('')).toBe(bytes);
  expect(await ctl.transmit('chat', {id:'legacy-unsafe',to:OTHER,text:'legacy'})).toBe(0);
});


test('ignores outer acknowledgements, group read claims and revoked outbox ciphertext', async () => {
  const peer = new Uint8Array(randomBytes(32));
  pin(peer);
  const sent = (await p2pMeshController.sendTextMessage('protect read and retry', {to:OTHER}))!;
  const pending = () => useMeshLinkStore.getState().outbox.find(item => item.msgId === sent.id);
  expect(pending()).toBeDefined();
  const forged = {...sealedDm('outside-ack', {k:'unrecognized'}, peer, ctl.group.groupId, 'chat_ctrl'), audienceAck:sent.id};
  await ctl.processFrame(await ownFrame('chat_ctrl', forged), 'peerA', 'ble');
  await ctl.processFrame(await ownFrame('read', {from:OTHER,for:[sent.id]}), 'peerA', 'ble');
  expect(pending()?.ackedBy ?? []).not.toContain(OTHER);
  expect(useChatStore.getState().readBy[sent.id] ?? []).not.toContain(OTHER);
  const queued = JSON.parse(pending()!.body);
  useFriendsStore.setState({friends:[]});
  expect(await ctl.transmit('chat', queued)).toBe(0);
});

test.each([true,false])('completes addressed constrained HD with base first = %s', async baseFirst => {
  const peer = new Uint8Array(randomBytes(32));
  pin(peer);
  const mid = baseFirst ? 'hd-after-base' : 'hd-before-base';
  const group = ctl.group.groupId;
  const chunks = chunkHdMedia({mid,kind:'photo',b64:'A'.repeat(20_000),w:128,h:128});
  const baseFrame = () => ownFrame('photo', sealedDm(mid,{jpg:'AAAA',w:16,h:16},peer,group,'photo'))
    .then(frame => ctl.processFrame(frame, 'peerA', 'ble'));
  if (baseFirst) await baseFrame();
  for (const hd of chunks) {
    await ctl.processFrame(await ownFrame('media_hd', sealedDm(mid,{hd},peer,group,'hd')), 'peerA', 'ble');
  }
  if (!baseFirst) await baseFrame();
  expect(msgs().find(message => message.id === mid)).toMatchObject({type:'photo',imageW:128,toId:self(),mediaQuality:'hd'});
});

async function oldGroupFrame(ch: MeshChannel, body: Body): Promise<WireFrame> {
  const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(body)), key, OTHER);
  return makeFrame(env.nonceHex, OTHER, ch, env);
}

test('older addressed plaintext is rejected before it can reach own-group forwarding', async () => {
  const gateway = typeof ctl.gatewayLive === 'function' ? jest.spyOn(ctl,'gatewayLive').mockReturnValue(true) : undefined;
  const forward = jest.spyOn(ctl,'offerRelayedToInternet').mockImplementation(() => undefined);
  try {
    const oldFrame = await oldGroupFrame('chat',{id:'old-addressed-forward',to:self(),text:'old addressed text'});
    await ctl.processFrame(oldFrame,'old-peer','ble');
    expect(forward.mock.calls.some(([frame]) => (frame as WireFrame).id === oldFrame.id)).toBe(false);
    expect(msgs().some(message => message.id === 'old-addressed-forward')).toBe(false);
    expect(ackSpy).not.toHaveBeenCalled();
    const peer = new Uint8Array(randomBytes(32));
    const scoped = await ownFrame('chat',sealedDm('scoped-forwards-opaque',{text:'private scoped'},peer));
    await ctl.processFrame(scoped,'old-peer','ble');
    expect(forward.mock.calls.some(([frame]) => (frame as WireFrame).id === scoped.id)).toBe(true);
    expect(msgs().some(message => message.id === 'scoped-forwards-opaque')).toBe(false);
  } finally {
    forward.mockRestore();
    gateway?.mockRestore();
  }
});

test('peer pin and matching scope are both required for old pairwise and spoofed addressed messages', async () => {
  const peer = new Uint8Array(randomBytes(32));
  const impersonator = new Uint8Array(randomBytes(32));
  const mark = sealSpy.mock.calls.length;
  await ctl.processFrame(await oldGroupFrame('chat',sealedDm('old-no-pin',{text:'no pin'},peer)),'old-peer','ble');
  pin(peer);
  const e2e = dmSeal(JSON.stringify({text:'old unscoped payload'}),
    deriveDmKey(peer,directKeys.publicKey()!,OTHER,self())!,new Uint8Array(randomBytes(12)));
  await ctl.processFrame(await oldGroupFrame('chat',{id:'old-unscoped',to:self(),e2e}),'old-peer','ble');
  await ctl.processFrame(await oldGroupFrame('chat',{
    id:'old-unscoped-labelled',to:self(),audience:GROUP_AUDIENCE,groupScope:ctl.group.groupId,e2e,
  }),'old-peer','ble');
  const claimedKey = publicKeyFromPrivate(impersonator);
  await ctl.processFrame(await oldGroupFrame('hello',{name:'Claimed group member',pk:claimedKey}),'old-peer','ble');
  expect(useMeshLinkStore.getState().members[OTHER]?.pk).toBe(claimedKey);
  const impostor = sealedDm('old-false-pin',{text:'not the pinned sender'},impersonator);
  await ctl.processFrame(await oldGroupFrame('chat',{...impostor,spk:claimedKey}),'old-peer','ble');
  const cleanImpostor = sealedDm('old-false-pin-clean',{text:'not the pinned sender'},impersonator);
  await ctl.processFrame(await oldGroupFrame('chat',cleanImpostor),'old-peer','ble');
  expect(msgs().some(message => ['old-no-pin','old-unscoped','old-unscoped-labelled','old-false-pin','old-false-pin-clean'].includes(message.id))).toBe(false);
  expect(ackSpy).not.toHaveBeenCalled();
  expect(payloadsFrom(mark).some(body => body.to === OTHER && body.audience === GROUP_AUDIENCE)).toBe(false);
});

test('older group polls and replies still work; verified private replies remain scoped', async () => {
  await ctl.processFrame(await oldGroupFrame('chat',{
    id:'old-group-poll',text:'Where to meet?',poll:{q:'Where to meet?',o:['Gate A','Gate B']},
  }),'old-peer','ble');
  const reference = {id:'old-group-poll',senderName:'Other',preview:'Where to meet?'};
  await ctl.processFrame(await oldGroupFrame('chat',{id:'old-group-reply',text:'Gate B',re:reference}),'old-peer','ble');
  expect(msgs().find(message => message.id === 'old-group-poll')?.poll?.o).toEqual(['Gate A','Gate B']);
  expect(msgs().find(message => message.id === 'old-group-reply')).toMatchObject({replyTo:reference});
  expect(ackSpy).toHaveBeenCalledWith(['old-group-reply']);
  const peer = new Uint8Array(randomBytes(32));
  pin(peer);
  const mark = sealSpy.mock.calls.length;
  const payload = sealedDm('new-scoped-reply',{smazB64:bytesToBase64(smazCompress('Private vote')),re:reference},peer);
  await ctl.processFrame(await ownFrame('chat',payload),'old-peer','ble');
  expect(msgs().find(message => message.id === 'new-scoped-reply')).toMatchObject({
    text:'Private vote',e2e:true,toId:self(),replyTo:reference,
  });
  expect(ackSpy).not.toHaveBeenCalledWith(['new-scoped-reply']);
  expect(payloadsFrom(mark).some(body => body.audience === GROUP_AUDIENCE && body.to === OTHER)).toBe(true);
});

test('queued older addressed text is refused while a queued ordinary group poll still transmits', async () => {
  const link = useMeshLinkStore.getState();
  const prior = link.outbox;
  const now = Date.now();
  useMeshLinkStore.setState({outbox:[]});
  const enqueue = (id: string, body: Body) => link.enqueueOutbox({
    msgId:id,ch:'chat',body:JSON.stringify({id,...body}),createdMs:now,expiresMs:now+60_000,
    attempts:0,lastSentMs:0,lastLinks:0,recipients:[OTHER],ackedBy:[],openRecipients:false,
  });
  const mark = sealSpy.mock.calls.length;
  try {
    enqueue('old-queued-addressed',{to:OTHER,text:'private old queue'});
    enqueue('old-queued-poll',{text:'Group poll',poll:{q:'Meet?',o:['Yes','No']}});
    await ctl.flushOutbox(false);
    const sent = payloadsFrom(mark);
    expect(sent.some(body => body.id === 'old-queued-addressed')).toBe(false);
    expect(sent.some(body => body.id === 'old-queued-poll')).toBe(true);
  } finally { useMeshLinkStore.setState({outbox:prior}); }
});

test('legacy addressed live HD cannot be applied as public media; unaddressed HD still upgrades', async () => {
  const id = 'old-live-photo-base';
  await ctl.processFrame(await oldGroupFrame('photo',{id,jpg:'AAAA',w:16,h:16}),'old-peer','ble');
  const chunks = chunkHdMedia({mid:id,kind:'photo',b64:'A'.repeat(20_000),w:128,h:128});
  const receiveLive = async (body: Body) => {
    const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(body)), key, OTHER);
    await ctl.handleNativePayload({channel:'live',peerId:'old-peer',transport:'nearby',
      dataBase64:bytesToBase64(new TextEncoder().encode(JSON.stringify(env)))});
  };
  for (const chunk of chunks) await receiveLive({...chunk,to:self()});
  expect(msgs().find(message => message.id === id)).toMatchObject({imageW:16});
  for (const chunk of chunks) await receiveLive(chunk);
  expect(msgs().find(message => message.id === id)).toMatchObject({imageW:128,mediaQuality:'hd'});
});

test('a usable group link waking a running outbox flush sends text added during that flush',async () => {
  jest.useFakeTimers();
  const prior = useMeshLinkStore.getState().outbox;
  useMeshLinkStore.setState({outbox:[]});
  const now = Date.now();
  const sent: string[] = [];
  let finish!: () => void;
  const blocked = new Promise<void>(resolve => { finish = resolve; });
  const wire = jest.spyOn(ctl,'transmit').mockImplementation(async (_channel, body) => {
    const id = (body as {id:string}).id;
    sent.push(id);
    if (id === 'busy-group-photo') await blocked;
    return 1;
  });
  try {
    const enqueue = (id:string,ch:MeshChannel) => useMeshLinkStore.getState().enqueueOutbox({
      msgId:id,ch,body:JSON.stringify({id}),createdMs:now,expiresMs:now+60_000,
      attempts:0,lastSentMs:0,lastLinks:0,recipients:[OTHER],ackedBy:[],openRecipients:false,
    });
    enqueue('busy-group-photo','photo');
    const inFlight = ctl.flushOutbox(false);
    enqueue('new-group-text','chat');
    await ctl.flushOutbox(true);
    expect(sent).toEqual(['busy-group-photo']);
    finish();
    await inFlight;
    await jest.advanceTimersByTimeAsync(1999);
    expect(sent).toEqual(['busy-group-photo']);
    await jest.advanceTimersByTimeAsync(1);
    expect(sent[1]).toBe('new-group-text');
  } finally {
    finish();
    wire.mockRestore();
    useMeshLinkStore.setState({outbox:prior});
    jest.useRealTimers();
  }
});
