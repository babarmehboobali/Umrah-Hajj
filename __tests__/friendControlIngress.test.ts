(globalThis as any).__DEV__ = false;
const native = {
  isAvailable: () => true,
  startMesh: jest.fn(async () => ({ ok: true, errors: {} })),
  stopMesh: jest.fn(async () => {}),
  broadcastPayload: jest.fn(async (_channel: string, _data: string) => 1),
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
  sendNearbyTokenBytes: jest.fn(async () => 1),
};
jest.mock('@modules/umrah-p2p-bridge', () => ({ UmrahP2PBridge: native }), { virtual: true });
jest.mock('@/features/nearby/friendRequestProof', () => {
  const originalEnv = process.env;
  process.env = { ...originalEnv, EXPO_PUBLIC_SMARTPATH_REQUEST_RECEIPTS: '1' };
  try {
    return jest.requireActual('@/features/nearby/friendRequestProof');
  } finally {
    process.env = originalEnv;
  }
});
jest.mock('@/features/nearby/friendRendezvous', () => {
  const originalEnv = process.env;
  process.env = { ...originalEnv, EXPO_PUBLIC_SMARTPATH_REQUEST_RECEIPTS: '1', EXPO_PUBLIC_SMARTPATH_PRIVATE_REQUESTS: '1' };
  try {
    return jest.requireActual('@/features/nearby/friendRendezvous');
  } finally {
    process.env = originalEnv;
  }
});
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
jest.mock('@noble/hashes/crypto', () => jest.requireActual('../node_modules/@noble/hashes/crypto.js'));
jest.mock('expo-battery', () => ({ getBatteryLevelAsync: jest.fn(async () => 0.8), getBatteryStateAsync: jest.fn(async () => 1), addBatteryLevelListener: jest.fn(() => ({ remove: jest.fn() })), addBatteryStateListener: jest.fn(() => ({ remove: jest.fn() })), BatteryState: { CHARGING: 2, FULL: 3 } }), { virtual: true });
jest.mock('expo-network', () => ({ getNetworkStateAsync: jest.fn(async () => ({ isConnected: false, isInternetReachable: false })), addNetworkStateListener: jest.fn(() => ({ remove: jest.fn() })) }), { virtual: true });
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }), { virtual: true });

import '../src/polyfills';
import { useFriendChatStore } from '@/features/nearby/useFriendChatStore';
import { usePeopleNearbyStore } from '@/features/nearby/usePeopleNearbyStore';
function setAdultVisible() { usePeopleNearbyStore.getState().setVisible(true); }

import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { endpointSignature } from '@/features/nearby/friendRequestProof';
import { buildSignedProfileQr, profileIdentity } from '@/engines/ProfileIdentity';
import { handleNearbyFriendBody, refreshFriendBridgeTags } from '@/features/nearby/nearbyFriends';
import { useFriendsStore } from '@/store/useFriendsStore';
import { useAppStore } from '@/store/useAppStore';
import { FriendContinuations, friendContinuationTag } from '@/features/nearby/friendContinuations';
import { FRIEND_CONTROL_LIMIT, FriendControlIngress } from '@/features/nearby/friendControlIngress';
import { PublicIngressGuard, FriendLaneGuard, InFlightFrameInspection } from '@/features/nearby/nearbyPolicy';
import { makeFrame, ForeignSeenCache } from '@/mesh/MeshProtocol';
import { zeroTrustSecurity } from '@/engines/ZeroTrustSecurity';
import { nearbyChannelKeyBase64 } from '@/features/nearby/nearbyPolicy';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { createAndStartGroup, stopMeshSession } from '@/engines/MeshSession';
const bridge = p2pMeshController as any;
const PUB = nearbyChannelKeyBase64();
let sender = 30500;
let got: Record<string, unknown>[] = [];
async function wire(body: object, hint = true, ttl = 1) {
  const origin = sender++;
  const env = await zeroTrustSecurity.sealPayload(utf8ToBytes(JSON.stringify(body)), PUB, origin);
  return { ...makeFrame(env.nonceHex, origin, 'chat', env, ttl), ...(hint ? { pc: 1 as const } : {}) };
}
function exhaustPublic(link: string) {
  for (let i = 0; i < 32; i++) bridge.publicIngress.accept(link, i + 20000, Date.now());
}
beforeAll(async () => {
  await createAndStartGroup('Request ingress', {});
  await refreshFriendBridgeTags();
});
beforeEach(() => {
  bridge.publicIngress = new PublicIngressGuard();
  bridge.friendLane = new FriendLaneGuard();
  bridge.controlIngress = new FriendControlIngress();
  bridge.inspectedControls = new ForeignSeenCache(256, 120000);
  got = [];
  bridge.setPublicChannel({keyBase64:PUB, onBody:(raw: Record<string, unknown>, from: number, hops: number) => {
    got.push(raw);
    handleNearbyFriendBody(raw, from, Date.now(), hops, 'nearby');
  }});
});
afterAll(() => stopMeshSession());
afterEach(() => jest.restoreAllMocks());

it('rescues a signed request after both ordinary and established-friend inspection are exhausted; a hint cannot create an inbox row', async () => {
  setAdultVisible();
  const link = 'busy';
  exhaustPublic(link);
  while (bridge.friendLane.mayInspect(link, Date.now())) { /* fill existing decrypt budget */ }
  const ts = Date.now(), to = bridge.getNearbySenderId(ts);
  const seed = new Uint8Array(32).fill(77);
  const qr = buildSignedProfileQr({ ...useAppStore.getState().profile, displayName:'Reserved request', memberId:31000 }, seed);
  const env = {kind:'friend_req',toUserId:'nearby:'+to,fromQr:qr,ts,sig:''};
  const pkt = () => 'HUR_FR1:' + JSON.stringify(env);
  const req = () => ({pub:1, fr:'req', to, q:'a'.repeat(32), pkt:pkt(), ts});
  const before = useFriendsStore.getState().requests.length;
  // The channel MAC proves only integrity under the publicly known room key; the inner signature must still pass.
  await bridge.processFrame(await wire(req()), link, 'ble');
  expect(useFriendsStore.getState().requests).toHaveLength(before);
  env.sig = bytesToHex(ed25519.sign(utf8ToBytes('friend_req|'+env.toUserId+'|'+qr+'|'+ts),seed));
  const prior = await wire(req(), false);
  await bridge.processFrame(prior, link, 'ble');
  expect(useFriendsStore.getState().requests).toHaveLength(before);
  const f = await wire(req());
  const radio = {dataBase64:Buffer.from(JSON.stringify(f)).toString('base64'),peerId:link,transport:'ble',channel:'mesh'};
  await bridge.handleNativePayload(radio);
  await bridge.handleNativePayload(radio);
  expect(useFriendsStore.getState().requests).toHaveLength(before + 1);
  expect(useFriendsStore.getState().friends.some(f => f.displayName === 'Reserved request')).toBe(false);
  expect(got.filter(x=>x.pkt === req().pkt)).toHaveLength(1);
});

it('isolates provisional decrypts per native link, discards unrelated bodies, and coalesces simultaneous copies', async () => {
  const link = 'saturated';
  exhaustPublic(link);
  exhaustPublic('quiet');
  const decrypt = jest.spyOn(zeroTrustSecurity,'decryptVerified');
  const noise = await wire({pub:1, here:1});
  await Promise.all(Array.from({length:16}, () => bridge.processFrame(noise, link, 'ble')));
  expect(decrypt).toHaveBeenCalledTimes(1);
  for (let i=0;i<15;i++) await bridge.processFrame(await wire({pub:1, here:1}), link, 'ble');
  expect(decrypt).toHaveBeenCalledTimes(FRIEND_CONTROL_LIMIT.perLink5s);
  expect(got).toHaveLength(0);
  const proof = {pub:1, frStored:1, q:'b'.repeat(32),sig:'0'.repeat(128)};
  await bridge.processFrame(await wire({...proof, injectedRoomBody:true}), 'quiet','ble');
  expect(got).toEqual([proof]);
  const refused = await wire(proof);
  await bridge.processFrame({...refused,ttl:0,t0:1},'quiet','ble');
  await bridge.processFrame(refused,'quiet','internet');
  expect(got).toHaveLength(1);
});

it('global and per-link windows reopen independently; rotating claimed senders cannot expand native link capacity', () => {
  const guard = new FriendControlIngress(), t = 200000;
  const charge=(link:string, n:number, at:number) => Array.from({length:n},()=>guard.inspect(link,at)).filter(Boolean).length;
  for(let n=0;n<3;n++) expect(charge('link'+n,20,t)).toBe(FRIEND_CONTROL_LIMIT.perLink5s);
  expect(charge('fourth',1,t)).toBe(0);
  for(let n=1;n<=2;n++) for(let p=0;p<3;p++) expect(charge('link'+p,6,t+n*5001)).toBe(6);
  expect(charge('unused',1,t+20000)).toBe(0);
  expect(charge('link0',1,t+60001)).toBe(1);
});

it('adds only the coarse hint to eligible wire frames and leaves room traffic on its existing path', async () => {
  native.broadcastPayload.mockClear();
  const receipt = {pub:1,frStored:1,q:'d'.repeat(32),sig:'0'.repeat(128)};
  await bridge.sendPublic(receipt,1);
  await bridge.sendPublic({pub:1,here:1},1);
  const frames = native.broadcastPayload.mock.calls.map((x:any[]) => JSON.parse(Buffer.from(x[1],'base64').toString()));
  expect(frames.map(f=>f.pc)).toEqual([1,undefined]);
  expect(JSON.stringify(frames)).not.toContain(receipt.q);
});

it('carries local inspection authority into private handling without taking it from a packet', async () => {
  const grants: unknown[] = [];
  const box = { pub:1, frBox:'request',epk:'1'.repeat(64),s:{v:2,n:'n'.repeat(16),m:'m'.repeat(24),c:'AAAA'} };
  const previous = bridge.publicChannel;
  bridge.setPublicChannel({...previous, onPrivateFriendBox:(...args: unknown[]) => {
    grants.push(args[5]);
    return true;
  }});
  try {
    await bridge.processFrame(await wire({...box,reservation:true}), 'active', 'ble');
    expect(typeof grants[0]).toBe('function');
    exhaustPublic('busy-box');
    await bridge.processFrame(await wire(box), 'busy-box', 'ble');
    expect(grants[1]).toBe(true);
    expect(got).toHaveLength(0);
  } finally { bridge.setPublicChannel(previous); }
});

it('an inspection denied by the global burst never consumes the quiet link minute quota', () => {
  const guard = new FriendControlIngress(), t = 200000;
  for (const link of ['heavy-a','heavy-b','heavy-c']) {
    for (let n = 0; n < 6; n++) expect(guard.inspect(link,t)).toBe(true);
  }
  for (let n = 0; n < 6; n++) expect(guard.inspect('quiet',t)).toBe(false);
  for (let burst = 1; burst <= 3; burst++) {
    for (let n = 0; n < 6; n++) expect(guard.inspect('quiet',t+burst*5001)).toBe(true);
  }
  expect(guard.inspect('quiet',t+20000)).toBe(false);
});

it('protects opened reply work from new requests without increasing hard limits', () => {
  const guard = new FriendControlIngress(), t = 200000;
  const request = {frBox:'request',fr:'ack',frStored:1};
  const stored = {pub:1,frStored:1,q:'a'.repeat(32),sig:'0'.repeat(128)};
  const clearAcceptance = {fr:'ack'}, privateReply = {frBox:'reply'};
  for (const elapsed of [0,5001,10002]) {
    for (const link of ['busy-a','busy-b','busy-c']) {
      // Conflicting clear markers cannot upgrade the opaque request class.
      for (let n = 0; n < 12; n++) {
        expect(guard.admit(link,t+elapsed,request,true)).toBe(n < 4);
      }
    }
    for (let n = 0; n < 64; n++) expect(guard.admit('extra-' + n,t+elapsed,request,true)).toBe(false);
    for (const link of ['busy-a','busy-b','busy-c']) {
      expect(guard.admit(link,t+elapsed,clearAcceptance,true)).toBe(true);
      expect(guard.admit(link,t+elapsed,stored,true)).toBe(true);
      expect(guard.admit(link,t+elapsed,privateReply,true)).toBe(false);
    }
    expect(guard.admit('fourth',t+elapsed,clearAcceptance,true)).toBe(false);
  }
  expect(guard.admit('fourth',t+20000,privateReply,true)).toBe(false);
  expect(guard.admit('fourth',t+60001,privateReply,true)).toBe(true);
  const idle = new FriendControlIngress();
  for (let n = 0; n < 6; n++) expect(idle.admit('normal',t,request,false)).toBe(true);
  expect(idle.admit('normal',t,request,false)).toBe(false);
});

it('keeps an opaque reply admitted on the same noisy link while a local request awaits a reply', async () => {
  const prior = useFriendChatStore.getState().pendingReqs;
  const old = bridge.publicChannel;
  const received = jest.fn((_body: {frBox:string}) => true);
  const now = Date.now();
  useFriendChatStore.setState({pendingReqs:{queued:{nid:1,myNid:2,at:now,expiresAt:now+60_000}}});
  bridge.setPublicChannel({...old,onPrivateFriendBox:received});
  const link = 'noisy-reserved';
  exhaustPublic(link);
  try {
    const seal = {v:2,n:'n'.repeat(16),m:'m'.repeat(24),c:'AAAA'};
    for (let n = 0; n < 5; n++) {
      await bridge.processFrame(await wire({pub:1,frBox:'request',epk:String(n).repeat(64),s:seal}),link,'ble');
    }
    await bridge.processFrame(await wire({pub:1,frBox:'reply',epk:'e'.repeat(64),s:seal}),link,'ble');
    expect(received.mock.calls.map(([body]) => body.frBox))
      .toEqual(['request','request','request','request','reply']);
  } finally {
    useFriendChatStore.setState({pendingReqs:prior});
    bridge.setPublicChannel(old);
  }
});

it('admits all eight signed storage receipts between eight requests and eight acceptances without expanding the burst', async () => {
  setAdultVisible();
  const prior = useFriendChatStore.getState().pendingReqs;
  const now = Date.now();
  const local = profileIdentity.publicKeyHex()!;
  expect(local).toMatch(/^[0-9a-f]{64}$/);
  const seed = new Uint8Array(32).fill(42);
  const endpoint = {nid:31000,seed,key:bytesToHex(ed25519.getPublicKey(seed))};
  const ids = Array.from({length:9}, (_, i) => i.toString(16).padStart(32,'0'));
  const links = ['shape-a','shape-b','shape-c'];
  for (const link of links) exhaustPublic(link);
  const pending = Object.fromEntries(ids.map(q => [q,{
    nid:endpoint.nid, myNid:1, at:now, expiresAt:now+60_000,
    retry:{owner:local,pkt:'',proof:{key:endpoint.key,sig:''},attempts:1,lastAt:now,nextAt:now+1000},
  }]));
  useFriendChatStore.setState({pendingReqs:pending});
  const receipt = (q: string, signedQ = q) =>
    ({pub:1,frStored:1,q,sig:endpointSignature('stored',signedQ,local,endpoint)});
  const beforeFriends = useFriendsStore.getState().friends.length;
  try {
    const to = bridge.getNearbySenderId(now);
    for (let i = 0; i < 8; i++) {
      await bridge.processFrame(await wire({pub:1,fr:'req',to,pkt:'HUR_FR1:{}',q:ids[i],ts:now}),links[i%3],'ble');
    }
    for (let i = 0; i < 8; i++) {
      await bridge.processFrame(await wire(receipt(ids[i]!)),links[i%3],'ble');
    }
    for (let i = 0; i < 8; i++) {
      await bridge.processFrame(await wire({pub:1,fr:'ack',to,pkt:'HUR_FR1:{}',q:ids[i],ts:now}),links[i%3],'ble');
    }
    expect(got.filter(body => body.fr === 'req')).toHaveLength(8);
    expect(got.filter(body => body.frStored === 1)).toHaveLength(8);
    expect(got.filter(body => body.fr === 'ack')).toHaveLength(2);
    for (const q of ids.slice(0,8)) expect(useFriendChatStore.getState().pendingReqs[q]?.retry?.receivedAt).toEqual(expect.any(Number));

    bridge.controlIngress = new FriendControlIngress();
    const wrongSeed = new Uint8Array(32).fill(43);
    const ninth = ids[8]!;
    const wrongSigner = {...receipt(ninth),sig:endpointSignature('stored',ninth,local,{...endpoint,seed:wrongSeed})};
    await bridge.processFrame(await wire(wrongSigner),links[0],'ble');
    await bridge.processFrame(await wire(receipt(ninth,ids[0]!)),links[0],'ble');
    expect(got.filter(body => body.frStored === 1)).toHaveLength(10);
    expect(useFriendChatStore.getState().pendingReqs[ninth]?.retry?.receivedAt).toBeUndefined();
    expect(useFriendsStore.getState().friends).toHaveLength(beforeFriends);
  } finally {
    useFriendChatStore.setState({pendingReqs:prior});
  }
});


it('reserves capacity before decrypting and protects the ordinary floor under continuous admitted peers', () => {
  const guard = new FriendControlIngress(), now = 230000;
  for (const time of [now,now+5000,now+10000]) {
    for (let n=0;n<6;n++) expect(guard.inspect('ordinary-'+n,time,12)).toBe(true);
    expect(guard.inspect('new-ordinary',time,12)).toBe(false);
    for (let n=0;n<12;n++) expect(guard.inspectContinuation('native-'+n,time,'key-'+n)).toBe(true);
    expect(guard.inspectContinuation('outside',time,'key-rotating')).toBe(false);
  }
  expect(guard.inspect('ordinary',now+15000,12)).toBe(false);
  expect(guard.inspectContinuation('other',now+15000,'other-key')).toBe(false);
  expect(guard.inspect('fresh',now+60000,12)).toBe(true);

  const onePeer = new FriendControlIngress();
  expect(onePeer.inspectContinuation('old-one',now,'pinned')).toBe(true);
  expect(onePeer.inspectContinuation('replacement',now,'pinned')).toBe(true);
  expect(onePeer.inspectContinuation('third-generation',now,'pinned')).toBe(false);
  expect(onePeer.inspect('ordinary-on-link',now,12)).toBe(true);
});


it('keeps tags specific to the request, signed receipt, native generation and frame', () => {
  const paths = new FriendContinuations();
  const t = 500000, q = 'a'.repeat(32), other = 'b'.repeat(32);
  const binding = '1'.repeat(64), changed = '2'.repeat(64), receiptSignature = '3'.repeat(128);
  const token = 'session-one', replacement = 'session-two';
  const live = new Set([token]);
  const current = (p: {token: string}) => live.has(p.token);
  const tag = friendContinuationTag(binding,'frame-001',q,receiptSignature)!;
  for (const requestId of [q,other]) paths.grant({requestId,endpointKey:'key',token,binding,receiptSignature},t,t,t+120000,false);
  expect(paths.lookup(token,t+2,current,{frameId:'frame-001',tag:tag}).permit?.requestId).toBe(q);
  const otherTag = friendContinuationTag(binding,'frame-001',other,receiptSignature);
  expect(paths.lookup(token,t+2,current,{frameId:'frame-001',tag:otherTag}).permit?.requestId).toBe(other);
  expect(paths.lookup(token,t+2,current,{frameId:'frame-002',tag:tag}).permit).toBeUndefined();
  expect(paths.lookup(token,t+2,current,{frameId:'frame-001',tag:friendContinuationTag(binding,'frame-001')}).permit).toBeUndefined();
  expect(paths.lookup(undefined,t+2,current).reserved).toBe(0);
  expect(paths.lookup(undefined,t+5000,current).reserved).toBe(1);
  live.delete(token); live.add(replacement);
  expect(paths.lookup(replacement,t+6000,current,{frameId:'frame-001',tag:tag}).permit).toBeUndefined();
  paths.grant({requestId:q,endpointKey:'key',token:replacement,binding:changed,receiptSignature},t+6000,t,t+120000,false);
  expect(paths.lookup(replacement,t+6000,current,{frameId:'frame-001',tag:tag}).permit).toBeUndefined();
  const moved = friendContinuationTag(changed,'frame-002',q,receiptSignature);
  paths.accepted(q);
  expect(paths.lookup(replacement,t+6000,current,{frameId:'frame-002',tag:moved}).permit?.requestId).toBe(q);
  paths.accepted(q);
  expect(paths.lookup(replacement,t+6000,current,{frameId:'frame-002',tag:moved}).permit).toBeUndefined();
  paths.grant({requestId:other,endpointKey:'key',token:replacement,binding:changed,receiptSignature},t+90001,t,t+120000,false);
  expect(paths.lookup(replacement,t+90001,current).permit).toBeUndefined();
  paths.clear();
  expect(paths.lookup(replacement,t+6000,current).reserved).toBe(0);
});


it('carries a valid continuation tag through native frame parsing without diverting ordinary replies', async () => {
  const link = 'direct-control-fixture', token = 'live-token', q = 'c'.repeat(32);
  const binding = '4'.repeat(64), receiptSignature = '5'.repeat(128);
  const box = {pub:1,frBox:'reply',epk:'6'.repeat(64),s:{v:2,n:'A'.repeat(16),m:'A'.repeat(24),c:'AAAA'}};
  const privateHandler = jest.fn((..._args: unknown[]) => true);
  bridge.nearbyIngressTokens.add(token);
  bridge.setPublicChannel({
    keyBase64:PUB, onBody:jest.fn(), onPrivateFriendBox:privateHandler,
    friendContinuationAdmission: (ingress: string | undefined, _now: number,
        claim?: import('@/features/nearby/friendContinuations').FriendContinuationClaim) => {
      const valid = !!claim && ('requestId' in claim ? claim.requestId===q :
        claim.authorizeTag?.() && claim.tag===friendContinuationTag(binding,claim.frameId,q,receiptSignature));
      return {reserved:12,permit:ingress===token && valid ? {requestId:q,endpointKey:'key'} : undefined};
    },
  });
  try {
    exhaustPublic(link);
    const send = async (frame: Awaited<ReturnType<typeof wire>>) =>
      bridge.handleNativePayload({dataBase64:Buffer.from(JSON.stringify(frame)).toString('base64'),
        peerId:link, transport:'nearby', channel:'mesh', ingressToken:token});
    const ordinary = await wire(box);
    await send(ordinary);
    expect(privateHandler.mock.calls[0]?.[5]).toBe(true);
    const protectedFrame = await wire(box);
    const fc = friendContinuationTag(binding,protectedFrame.id,q,receiptSignature)!;
    await send({...protectedFrame,...{fc}});
    expect(privateHandler.mock.calls[1]?.[5]).toEqual({requestId:q});
    const copied = await wire(box);
    await send({...copied,...{fc}});
    expect(privateHandler.mock.calls[2]?.[5]).toBe(true);
  } finally { bridge.nearbyIngressTokens.delete(token); }
});


it('withdraws a directed control that finished sealing after permission was revoked', async () => {
  const token = 'withdrawn-fixture';
  bridge.nearbyIngressTokens.add(token);
  let allow = true;
  const actual = zeroTrustSecurity.sealPayload.bind(zeroTrustSecurity);
  let release!: () => void;
  const paused = new Promise<void>(resolve=>{release=resolve;});
  jest.spyOn(zeroTrustSecurity,'sealPayload').mockImplementationOnce(async (...args)=>{
    await paused;
    return actual(...args);
  });
  native.sendNearbyTokenBytes.mockClear();
  try {
    const send = p2pMeshController.sendOnNearbyConnection({pub:1},token,'1'.repeat(64),false,undefined,()=>allow);
    allow = false;
    release();
    await expect(send).resolves.toBe(false);
    expect(native.sendNearbyTokenBytes).not.toHaveBeenCalled();
  } finally { bridge.nearbyIngressTokens.delete(token); }
});

it('shares an outer inspection across simultaneous carrier copies and leaves budget for an addressed receipt', async () => {
  const lan = 'busy-lan';
  const nearby = 'owned-nearby';
  const ble = 'busy-ble';
  exhaustPublic(lan);
  exhaustPublic(nearby);
  exhaustPublic(ble);
  const decrypt = jest.spyOn(zeroTrustSecurity, 'decryptVerified');
  const me = 'HUR-QA-RECEIVER';
  jest.spyOn(profileIdentity, 'userId').mockReturnValue(me);
  const receipt = { pub: 1, fdr: 1, id: 'receipt-after-concurrent-copies', to: me, from: 'HUR-QA-FRIEND' };
  const copyGroups = 50;
  for (let i = 0; i < copyGroups; i++) {
    const frame = await wire({ pub: 1, diagnosticFixture: i }, false);
    await Promise.all([
      ...Array.from({ length: 5 }, () => bridge.processFrame(frame, lan, 'lan_udp')),
      bridge.processFrame(frame, nearby, 'nearby'),
      bridge.processFrame(frame, ble, 'ble'),
    ]);
  }
  const frame = await wire(receipt, false);
  await Promise.all([
    bridge.processFrame(frame, nearby, 'nearby'),
    bridge.processFrame(frame, lan, 'lan_udp'),
  ]);
  expect(got.filter(body => body.id === receipt.id)).toEqual([receipt]);
  expect(decrypt).toHaveBeenCalledTimes(copyGroups + 1);
});

it('admits a Courier receipt envelope under classic saturation after replicated Courier traffic', async () => {
  const originLink = 'receipt-replay-lan';
  const now = Date.now();
  const { FRIEND_CARRY_LABEL, FRIEND_CARRY_TTL } = require('@/mesh/FriendCarry');
  const courierKey = nearbyChannelKeyBase64(FRIEND_CARRY_LABEL);
  const sealed = {v:2,n:'A'.repeat(16),c:'A'.repeat(4),m:'A'.repeat(24)};
  const me = 'HUR-QA-RSAT';
  jest.spyOn(profileIdentity,'userId').mockReturnValue(me);
  const receipt = (id: string) => ({pub:1, fdr:1, id, to:me, from:'HUR-QA-PEER', fm:2341, s:sealed, cs:sealed});
  const asCourier = async (body: object) => {
    const origin = sender++;
    const env = await zeroTrustSecurity.sealPayload(utf8ToBytes(JSON.stringify(body)),courierKey,origin);
    return makeFrame(env.nonceHex,origin,'friend_carry',env,FRIEND_CARRY_TTL);
  };

  exhaustPublic(originLink);
  while (bridge.friendLane.mayInspect(originLink,now)) { /* inject the captured classic budget condition */ }
  const subject = receipt('post-burst-receipt');
  await bridge.processFrame(await wire(subject,false),originLink,'lan_udp');
  expect(got.some(body=>body.id===subject.id)).toBe(false);
  const background = Array.from({length:6},(_,i)=>receipt(`replayed-receipt-${i}`));
  for (const body of background) {
    const frame=await asCourier(body);
    await Promise.all(Array.from({length:5},()=>bridge.processFrame({...frame},originLink,'lan_udp')));
  }
  await bridge.processFrame(await asCourier(subject),originLink,'lan_udp');
  expect(got.filter(body=>body.id===subject.id)).toEqual([subject]);
});

it('bounds concurrent copy waiters and frees a failed inspection without sharing another context', async () => {
  const queue = new InFlightFrameInspection(1);
  let reject!: (error:Error) => void;
  const open = jest.fn(() => new Promise<unknown>((_,fail) => { reject=fail; }));
  const admit = jest.fn(() => true);
  const initial = queue.inspect('current-context:whole-envelope','nearby:live',admit,open);
  expect(initial).toBeInstanceOf(Promise);
  for (let i=0;i<250;i++) {
    expect(queue.inspect('current-context:whole-envelope','nearby:live',admit,open)).toBeNull();
  }
  for (let i=0;i<7;i++) {
    expect(queue.inspect('current-context:whole-envelope',`adapter-${i}`,admit,open)).toBe(initial);
  }
  expect(queue.inspect('current-context:whole-envelope','extra-adapter',admit,open)).toBeNull();
  expect(queue.inspect('old-context:whole-envelope','nearby:old',admit,open)).toBeUndefined();
  expect(admit).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledTimes(1);
  reject(new Error('synthetic interrupted open'));
  await expect(initial).rejects.toThrow('synthetic interrupted open');
  const fresh = jest.fn(async () => 'fresh');
  await expect(queue.inspect('old-context:whole-envelope','nearby:new',admit,fresh)).resolves.toBe('fresh');
  expect(admit).toHaveBeenCalledTimes(2);
});

it('keeps dual-budget denial bounded and admits a valid wrapper retry after the original window reopens', async () => {
  const now = Date.now();
  const time = jest.spyOn(Date,'now').mockReturnValue(now);
  const { FRIEND_CARRY_LABEL, FRIEND_CARRY_TTL } = require('@/mesh/FriendCarry');
  const route = 'fully-saturated-rsat';
  const me = 'HUR-QA-RSAT-ROLL';
  jest.spyOn(profileIdentity,'userId').mockReturnValue(me);
  const sealed = {v:2,n:'A'.repeat(16),c:'A'.repeat(4),m:'A'.repeat(24)};
  const receipt = {pub:1,fdr:1,id:'bounded-replay-rsat',to:me,from:'HUR-QA-PEER',fm:2341,s:sealed,cs:sealed};
  const sendCourier = async () => {
    const origin = sender++;
    const env = await zeroTrustSecurity.sealPayload(utf8ToBytes(JSON.stringify(receipt)),nearbyChannelKeyBase64(FRIEND_CARRY_LABEL),origin);
    return makeFrame(env.nonceHex,origin,'friend_carry',env,FRIEND_CARRY_TTL);
  };
  exhaustPublic(route);
  while (bridge.friendLane.mayInspect(route,now)) { /* fill recorded classic gate */ }
  for (let i=0;i<30;i++) bridge.courierIngress.accept(route,sender+i,now);
  const classic = await wire(receipt,false);
  const first = await sendCourier();
  await bridge.processFrame(classic,route,'lan_udp');
  await bridge.processFrame(first,route,'lan_udp');
  expect(got.filter(body=>body.id===receipt.id)).toHaveLength(0);
  time.mockReturnValue(now+60_001);
  const retry = await sendCourier();
  await bridge.processFrame(retry,route,'lan_udp');
  await bridge.processFrame(retry,route,'ble');
  expect(got.filter(body=>body.id===receipt.id)).toEqual([receipt]);
});
