/**
 * Three isolated production engines, with the same transport and secure-storage
 * boundaries used by the existing relay-consent and friend message host tests.
 */
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';

type Name = 'A-source' | 'B-relay' | 'C-destination';
type Payload = import('../modules/umrah-p2p-bridge/src/UmrahP2PBridge.types').NativePayloadEvent;
type Wire = import('../src/mesh/MeshProtocol').WireFrame;
const edges: Record<Name, readonly Name[]> = {
  'A-source': ['B-relay'],
  'B-relay': ['A-source', 'C-destination'],
  'C-destination': ['B-relay'],
};
const start = performance.now();
const trace: Array<Record<string,unknown>> = [];
const add = (event: string, data: Record<string,unknown> = {}) => trace.push({
  sequence: trace.length + 1, clock: Date.now(), ms: Number((performance.now() - start).toFixed(3)), event, ...data,
});
const listeners = new Map<Name,(ev:Payload) => void>();
type PeerEvent = import('../modules/umrah-p2p-bridge/src/UmrahP2PBridge.types').NativePeerStateEvent;
const peerListeners = new Map<Name,(ev:PeerEvent) => void>();
const online = new Set<Name>(['A-source','B-relay','C-destination']);

function connected(node: Name, peer: Name) {
  if (!edges[node].includes(peer) || !online.has(node) || !online.has(peer)) throw new Error('Invalid fixture link');
  const listener = peerListeners.get(node);
  if (!listener) throw new Error('Missing production peer callback');
  add('link-connected',{from:node,to:peer});
  listener({peerId:peer,state:'connected',transport:'nearby',ingressToken:token(node,peer)});
}
let error: Error | undefined;
let queued = 0;
const token = (node: Name, peer: Name) => node + ':' + peer;
const linkGenerations = new Map<string,number>();
const edgeKey = (node: Name, peer: Name) => [node,peer].sort().join('|');
const binding = (node: Name, peer: Name) => createHash('sha256')
  .update(edgeKey(node,peer)+'|'+(linkGenerations.get(edgeKey(node,peer)) ?? 0)).digest('hex');
let beforeCharge: (() => Promise<void>) | undefined;

let inject = false;
const unavailable = (route: string) => {
  add('internet-access-attempt', { route });
  error ??= new Error('An internet transport was attempted');
  throw error;
};

function transmit(from: Name, to: readonly Name[], channel: Payload['channel'], dataBase64: string): number {
  let frame: Wire | undefined;
  if (channel === 'mesh') {
    try { frame = JSON.parse(Buffer.from(dataBase64,'base64').toString('utf8')) as Wire; }
    catch { throw new Error('Unexpected unparseable mesh bytes in transport'); }
  }
  for (const dest of to) {
    if (!edges[from].includes(dest)) {
      add('forbidden-edge', { from, to:dest, channel });
      error ??= new Error('Direct endpoint shortcut attempted');
      continue;
    }
    if (!inject || !online.has(from) || !online.has(dest)) continue;
    const meta = frame?.env ? {
      frame:frame.id, ttl:frame.ttl, initialTtl:frame.t0, origin:frame.o, kind:frame.ch, originProof:!!frame.ca,
      sealedEnvelopeSha256:createHash('sha256').update(JSON.stringify(frame.env)).digest('hex'),
    } : {};
    add('link-submit', { from, to:dest, channel, ...meta });
    queued++;
    setImmediate(() => {
      queued--;
      if (!online.has(from) || !online.has(dest)) return;
      const callback = listeners.get(dest);
      if (!callback) { error ??= new Error('Missing native payload listener'); return; }
      add('link-ingress', { from, to:dest, channel, ...meta });
      callback({ peerId:from, channel, dataBase64, transport:'nearby', ingressToken:token(dest,from), timestampMs:Date.now() });
    });
  }
  return inject && online.has(from) ? to.filter(dest => edges[from].includes(dest) && online.has(dest)).length : 0;
}

async function makeNode(name: Name, memberId: number, strict = true) {
  // A4 fix r1: each node is a first install whose profile identity was just created (the fixed seed below) and whose
  // first private-message key is still to be made: the note the fresh identity leaves (setup only, no assertion changed).
  const data = new Map<string,string>([['legacy:smartpath_dm_key_first_install_pending_v1','1']]);
  // Fixed synthetic identity order exercises a first-session A-to-C ratchet introduction.
  const seed={'A-source':'0a','B-relay':'14','C-destination':'1e'}[name].repeat(32);
  const keyData = new Map<string,string>([['umrah_identity_ed25519_v10_2',seed]]);
  const native = {
    isAvailable: () => true,
    isCommunicationQaEmulator: () => false,
    startMesh: async () => ({ ok:true, errors:{} }),
    stopMesh: async () => {},
    broadcastPayload: async (channel:Payload['channel'], bytes:string) => transmit(name,edges[name],channel,bytes),
    sendPayloadTo: async (peer:Name, channel:Payload['channel'], bytes:string) => transmit(name,[peer],channel,bytes),
    getNearbyBinding: async (route: string) => {
      const peer = edges[name].find(next => route === token(name,next));
      return peer && online.has(peer) ? binding(name,peer) : null;
    },
    sendNearbyTokenBytes: async (route: string, claimed: string, bytes: string) => {
      const peer = edges[name].find(next => route === token(name,next));
      if (!peer || claimed !== binding(name,peer)) {
        error ??= new Error('Unexpected token or cross-edge binding');
        return 0;
      }
      return transmit(name,[peer],'mesh',bytes);
    },
    noteEngineRunning: async () => {},
    setWifiDirectEnabled: async () => ({ok:true}),
    setDutyCycleMode: async () => {},
    setCommunityRelayEnabled: async () => {},
    getRadioState: async () => null,
    getLinks: async () => ({}),
    addBeaconListener: () => ({remove:() => {}}),
    addPeerStateListener: (callback: (ev:PeerEvent) => void) => {
      peerListeners.set(name,callback);
      return {remove:() => { peerListeners.delete(name); }};
    },
    addRadioErrorListener: () => ({remove:() => {}}),
    addRadioStateListener: () => ({remove:() => {}}),
    updateBeaconPayload: async () => {},
    addPayloadListener: (callback: (ev:Payload) => void) => {
      listeners.set(name,callback);
      return {remove:() => { listeners.delete(name); }};
    },
    logCommunicationQa: (stage:string, ref:string, bytes:number, detail:number) => {
      if (stage.startsWith('dm_')) add(stage,{node:name,ref,bytes,detail});
    },
  };
  const load = () => ({
    app: (require('../src/store/useAppStore') as typeof import('../src/store/useAppStore')).useAppStore,
    link: (require('../src/store/useMeshLinkStore') as typeof import('../src/store/useMeshLinkStore')).useMeshLinkStore,
    chat: (require('../src/features/nearby/useFriendChatStore') as typeof import('../src/features/nearby/useFriendChatStore')).useFriendChatStore,
    friends: (require('../src/store/useFriendsStore') as typeof import('../src/store/useFriendsStore')).useFriendsStore,
    identity: (require('../src/engines/ProfileIdentity') as typeof import('../src/engines/ProfileIdentity')).profileIdentity,
    keys: (require('../src/engines/DirectKeys') as typeof import('../src/engines/DirectKeys')).directKeys,
    session: require('../src/engines/MeshSession') as typeof import('../src/engines/MeshSession'),
    friendsService: require('../src/features/nearby/nearbyFriends') as typeof import('../src/features/nearby/nearbyFriends'),
    people: require('../src/features/nearby/peopleNearbyService') as typeof import('../src/features/nearby/peopleNearbyService'),
    sessions: require('../src/features/nearby/friendSessions') as typeof import('../src/features/nearby/friendSessions'),
    consent: require('../src/features/consentMesh/relayConsent') as typeof import('../src/features/consentMesh/relayConsent'),
    ledgerApi: require('../src/mesh/relayAccounting/volunteerLedger') as typeof import('../src/mesh/relayAccounting/volunteerLedger'),
    carryPolicy: require('../src/mesh/FriendCarry') as typeof import('../src/mesh/FriendCarry'),
    controller: (require('../src/engines/P2PMeshBridge') as typeof import('../src/engines/P2PMeshBridge')).p2pMeshController,
  });
  let modules!: ReturnType<typeof load>;
  jest.resetModules();
  await jest.isolateModulesAsync(async () => {
    jest.doMock('@modules/umrah-p2p-bridge', () => ({UmrahP2PBridge:native}));
    jest.doMock('@/features/consentMesh/flags', () => ({
      consentMeshEnabled:strict, consentMeshNearbyAuth:strict, consentMeshRelayEnabled:strict,
    }));
    jest.doMock('expo-crypto', () => require('./nodeExpoCrypto'));
    jest.doMock('expo-constants', () => ({__esModule:true,default:{expoConfig:{extra:{}}}}));
    jest.doMock('@noble/hashes/crypto', () => jest.requireActual('../node_modules/@noble/hashes/crypto.js'));
    jest.doMock('@react-native-async-storage/async-storage', () => ({
      getItem:async (key:string) => data.get('legacy:'+key) ?? null,
      setItem:async (key:string,value:string) => {data.set('legacy:'+key,value);},
      removeItem:async (key:string) => {data.delete('legacy:'+key);},
      getAllKeys:async () => [...data.keys()].filter(key=>key.startsWith('legacy:')).map(key=>key.slice(7)),
    }));
    jest.doMock('expo-secure-store', () => ({
      AFTER_FIRST_UNLOCK:1, AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY:2,
      getItemAsync:async (key:string) => keyData.get(key) ?? null,
      setItemAsync:async (key:string,value:string) => {keyData.set(key,value);},
      deleteItemAsync:async (key:string) => {keyData.delete(key);},
    }));
    jest.doMock('@/store/secureKv', () => ({
      secureStorageStatus:() => ({mode:'encrypted'}),
      secureGetItem:async (key:string) => data.get(key) ?? null,
      secureSetItem:async (key:string,value:string) => { data.set(key,value); if (key==='mesh_dtn_carry_v1') add('sealed-custody-write',{node:name,bytes:value.length,clock:Date.now()}); },
      secureRemoveItem:async (key:string) => { data.delete(key); },
      secureGetEncryptedItem:async (key:string) => data.get(key) ?? null,
      secureSetEncryptedItem:async (key:string,value:string) => {
        if (key.startsWith('smartpath-cm3-relay/') && /"bytes":[1-9]/.test(value)) {
          add('relay-budget-write',{node:name});
          if (beforeCharge) await beforeCharge();
        }
        data.set(key,value);
      },
      secureRemoveEncryptedItem:async (key:string) => { data.delete(key); },
    }));
    jest.doMock('expo-haptics', () => ({notificationAsync:async () => {}, NotificationFeedbackType:{Warning:'warning'}}));
    jest.doMock('expo-battery', () => ({
      getBatteryLevelAsync: async () => 0.9, getBatteryStateAsync:async () => 1,
      addBatteryLevelListener:() => ({remove:() => {}}), addBatteryStateListener:() => ({remove:() => {}}),
      BatteryState:{CHARGING:2,FULL:3},
    }));
    jest.doMock('expo-network', () => ({
      getNetworkStateAsync:async () => ({isConnected:false,isInternetReachable:false}),
      addNetworkStateListener:() => ({remove:() => {}}),
    }));
    require('../src/polyfills');
    modules = load();
  });
  const {app,chat,friends,identity,keys,session,ledgerApi,controller} = modules;
  await Promise.all([app.persist.rehydrate(),chat.persist.rehydrate(),friends.persist.rehydrate()]);
  app.setState({
    profile:{ ...app.getState().profile, memberId, displayName:name },
    groupRelayEnabled:false, communityRelayEnabled:false, friendCourierRelayEnabled:false,
    helpMyGroupsEnabled:false, emergencyRelayEnabled:false,
  });
  const ledger = await ledgerApi.initVolunteerLedger({
    getItem:async (key:string) => data.get(key) ?? null,
    setItem:async (key:string,value:string) => {data.set(key,value);},
  });
  ledgerApi.setVolunteerEnvironment({netClass:'unknown',batteryPct:90,charging:false});
  await identity.ensure();
  await keys.ensure();
  await modules.sessions.ensureFriendSessions();
  const qr = identity.buildMyProfileQr(app.getState().profile,keys.publicKey())!;
  const group = await session.createAndStartGroup('Isolated relay '+name,{});
  controller.setInternetBridge(false);
  const sendCarry = controller.sendFriendCarry.bind(controller);
  const captureCarry = jest.spyOn(controller,'sendFriendCarry').mockImplementation(async body => {
    const packet = body as {id?:string;r?:{x?:object}};
    const accepted = modules.carryPolicy.isFriendCarryBody(body,Date.now());
    const result = await sendCarry(body);
    add('courier-selection',{node:name,ref:packet.id?.slice(0,8),accepted,submitted:!!result,
      fields:Object.keys(body),ratchetFields:Object.keys(packet.r ?? {}),setupFields:Object.keys(packet.r?.x ?? {})});
    return result;
  });
  const setPublic = controller.setPublicChannel.bind(controller);
  const capture = jest.spyOn(controller,'setPublicChannel').mockImplementation(hooks => {
    setPublic(hooks && {...hooks,onBody:(raw,nid,hops,frameId,transport,token) => {
      const body = raw as {id?:string; fdm?:number; fdr?:number} | null;
      if (body?.id && (body.fdm===1 || body.fdr===1)) {
        add('friend-body-ingress',{node:name,ref:body.id.slice(0,8),frame:frameId,
            bodyKind:body.fdm===1 ? 'text' : 'receipt',hops,transport});
      }
      hooks.onBody(raw,nid,hops,frameId,transport,token);
    }});
  });
  let stopPeople = modules.people.startPeopleNearby();
  const suspend = () => {
    stopPeople();
    session.stopMeshSession();
  };
  const restart = async () => {
    await session.startMeshSession(group);
    controller.setInternetBridge(false);
    stopPeople = modules.people.startPeopleNearby();
  };
  add('node-started',{node:name,memberId,shortIdentity:identity.userId(),adapters:['simulated-nearby']});
  return {name,...modules,ledger,qr,group,data,suspend,restart,stop:()=>{suspend();capture.mockRestore();captureCarry.mockRestore();}};

}

const tick = async (ms: number) => {
  await jest.advanceTimersByTimeAsync(ms);
  for (let i=0;i<8;i++) await new Promise(resolve=>setImmediate(resolve));
};
async function until(check: () => boolean, limit = 4000) {
  for (let i=0;!check() && i<limit;i+=50) await tick(50);
}
type Node = Awaited<ReturnType<typeof makeNode>>;

async function topology(run: (a:Node,b:Node,c:Node) => Promise<void>, strictSource = true) {
  jest.resetModules();
  trace.length=0;
  linkGenerations.clear();
  error=undefined;
  beforeCharge=undefined;
  const previous=process.env.EXPO_PUBLIC_SMARTPATH_COMM_TRACE;
  const previousAttachments=process.env.EXPO_PUBLIC_SMARTPATH_NATIVE_ATTACHMENTS;
  process.env.EXPO_PUBLIC_SMARTPATH_COMM_TRACE='1';
  process.env.EXPO_PUBLIC_SMARTPATH_NATIVE_ATTACHMENTS='1';
  const previousPrivateRequests=process.env.EXPO_PUBLIC_SMARTPATH_PRIVATE_REQUESTS;
  process.env.EXPO_PUBLIC_SMARTPATH_PRIVATE_REQUESTS='1';
  const previousReceipts=process.env.EXPO_PUBLIC_SMARTPATH_REQUEST_RECEIPTS;
  process.env.EXPO_PUBLIC_SMARTPATH_REQUEST_RECEIPTS='1';
  jest.useFakeTimers({doNotFake:['performance','setImmediate']});
  jest.setSystemTime(new Date('2026-12-06T04:00:00Z'));
  const random=jest.spyOn(Math,'random').mockReturnValue(0.1);
  const fetch=jest.spyOn(globalThis,'fetch').mockImplementation(async () => unavailable('fetch'));
  const socket=jest.spyOn(globalThis,'WebSocket').mockImplementation(() => unavailable('WebSocket'));
  const nodes: Node[]=[];
  try {
    const a=await makeNode('A-source',7111,strictSource); nodes.push(a);
    const b=await makeNode('B-relay',7222); nodes.push(b);
    const c=await makeNode('C-destination',7333); nodes.push(c);
    a.friends.getState().addFriendFromQr(c.qr,a.identity.userId()!);
    c.friends.getState().addFriendFromQr(a.qr,c.identity.userId()!);
    for (const peer of [a,c]) {
      b.friends.getState().addFriendFromQr(peer.qr,b.identity.userId()!);
      peer.friends.getState().addFriendFromQr(b.qr,peer.identity.userId()!);
      expect(b.friends.getState().markFriendVerified(peer.identity.userId()!,peer.identity.publicKeyHex()!)).toBe(true);
    }
    prepareRelay(b);
    // Only the reversible cryptographic setup is seeded. Every trial packet,
    // persistence, receipt and outbox transition below goes through the app.
    for (const [from,to] of [[a,c],[c,a]] as const) {
      from.sessions.notePeerCap(to.identity.userId()!,to.sessions.myCapAdvert()!,Date.now());
    }
    const first=a.identity.userId()! < c.identity.userId()! ? a : c;
    const second=first===a ? c : a;
    if (first===c) {
      // With C the initiator, make its genuine ratchet introduction reach A
      // during the setup before the measured offer. This is independent of
      // the scoped relay trials and never creates a transport edge.
      const party=(node:Node)=>({userId:node.identity.userId()!,ed25519Hex:node.identity.publicKeyHex()!,x25519B64:node.keys.publicKey()!});
      const opened=first.sessions.sealV3(party(first),first.keys.identityPrivate(),party(second),'setup-only',Date.now())!;
      expect(second.sessions.openV3(party(second),second.keys.identityPrivate(),party(first),opened,Date.now())).toMatchObject({ok:true});
    }
    for (const node of nodes) for (const peer of edges[node.name]) connected(node.name,peer);
    await tick(100);
    inject=true;
    add('topology-locked',{edges,adapter:'simulated-nearby',internet:false});
    await run(a,b,c);
    expect(nodes.every(node=>!node.controller.isFriendBridgeUsable())).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
    expect(socket).not.toHaveBeenCalled();
    expect(error).toBeUndefined();
    expect(queued).toBe(0);
  } finally {
    inject=false;
    beforeCharge=undefined;
    for (const node of nodes.reverse()) node.stop();
    random.mockRestore(); fetch.mockRestore(); socket.mockRestore();
    if (previous===undefined) delete process.env.EXPO_PUBLIC_SMARTPATH_COMM_TRACE;
    else process.env.EXPO_PUBLIC_SMARTPATH_COMM_TRACE=previous;
    if (previousAttachments===undefined) delete process.env.EXPO_PUBLIC_SMARTPATH_NATIVE_ATTACHMENTS;
    else process.env.EXPO_PUBLIC_SMARTPATH_NATIVE_ATTACHMENTS=previousAttachments;
    if (previousPrivateRequests===undefined) delete process.env.EXPO_PUBLIC_SMARTPATH_PRIVATE_REQUESTS;
    else process.env.EXPO_PUBLIC_SMARTPATH_PRIVATE_REQUESTS=previousPrivateRequests;
    if (previousReceipts===undefined) delete process.env.EXPO_PUBLIC_SMARTPATH_REQUEST_RECEIPTS;
    else process.env.EXPO_PUBLIC_SMARTPATH_REQUEST_RECEIPTS=previousReceipts;
    jest.useRealTimers();
    for (const event of trace) process.stdout.write('CM_TRACE '+JSON.stringify(event)+'\n');
  }
}

async function send(a:Node,c:Node,text:string) {
  expect(await a.friendsService.sendFriendDm(c.identity.userId()!,text)).toMatchObject({ok:true, links:1});
  const row=a.chat.getState().chats[c.identity.userId()!]!.find(item=>item.text===text)!;
  expect(row).toBeDefined();
  add('logical-outbox',{node:a.name,ref:row.id.slice(0,8),ratcheted:!!a.chat.getState().outbox[row.id]?.body.r});
  expect(a.chat.getState().outbox[row.id]?.body.r).toBeDefined();
  return row.id;
}
async function retryDue(a:Node,id:string) {
  for (let attempt=0; attempt<4; attempt++) {
    const outbox=a.chat.getState().outbox[id];
    add('retry-observation',{ref:id.slice(0,8),tries:outbox?.tries,carry:a.sessions.peerCap(outbox?.userId ?? '')?.carry,
      sealedCap:!!outbox?.body.cs});
    if (!outbox || trace.some(event=>event.event==='friend-body-ingress' && event.node==='B-relay' &&
        event.ref===id.slice(0,8) && trace.some(link=>link.event==='link-ingress' && link.frame===event.frame &&
          link.from===a.name && link.kind==='friend_carry'))) return;
    if (outbox.nextAt > Date.now()) await tick(outbox.nextAt-Date.now());
    await a.friendsService.flushFriendOutbox(Date.now());
    await tick(100);
  }
}
function persisted(node:Node,from:Node,id:string) {
  const raw=node.data.get(node.chat.persist.getOptions().name!);
  const save=raw && JSON.parse(raw).state;
  return !!save?.seen[id] && save.chats[from.identity.userId()!]?.filter((item:{id:string})=>item.id===id).length===1;
}
function forwarded(b:Node,to:Node) {
  return trace.find(e=>e.event==='link-ingress' && e.from===b.name && e.to===to.name && e.kind==='friend_carry');
}

async function proveEgress(b:Node, peer:Node) {
  const key=peer.identity.publicKeyHex()!;
  expect(await b.friendsService.seekRelayEgress(key,()=>true)).toBe(true);
  await until(()=>!!b.friendsService.verifiedRelayEgress(key));
  const route=b.friendsService.verifiedRelayEgress(key);
  expect(route).toMatchObject({token:token(b.name,peer.name),binding:binding(b.name,peer.name)});
  add('destination-proof-verified',{from:b.name,to:peer.name});
}

it('forwards one sealed text and its authenticated receipt through B as the sole path', async () => {
  await topology(async (a,b,c) => {
    await b.consent.activateRelayConsent(a.identity.publicKeyHex()!,c.identity.publicKeyHex()!);
    await proveEgress(b,c);
    await proveEgress(b,a);
    peerListeners.get(b.name)!({peerId:'D-unassigned',state:'connected',transport:'nearby',ingressToken:'unassigned-token'});
    expect(b.controller.hasLiveNearbyToken('unassigned-token')).toBe(true);
    add('unassigned-link-present',{relay:b.name});
    const previousCount=b.link.getState().foreignRelayedCount;
    const startSequence=trace.length;
    const id=await send(a,c,'Synthetic scoped three-node text');
    await retryDue(a,id);
    await until(()=>!!forwarded(b,a));
    const data=forwarded(b,c);
    const receipt=forwarded(b,a);
    add('observed-scoped-path',{ref:id.slice(0,8),data:!!data,receipt:!!receipt,destinationPersisted:persisted(c,a,id),
      senderStatus:a.chat.getState().chats[c.identity.userId()!]?.find(row=>row.id===id)?.st});
    expect(data).toBeDefined();
    const introduction=trace.find(e=>e.event==='courier-selection' && e.node===a.name && e.ref===id.slice(0,8));
    expect(introduction).toMatchObject({accepted:true,submitted:true,setupFields:expect.arrayContaining(['ek','sid'])});
    expect(persisted(c,a,id)).toBe(true);
    expect(receipt).toBeDefined();
    await until(()=>!a.chat.getState().outbox[id]);
    expect(a.chat.getState().chats[c.identity.userId()!]!.find(row=>row.id===id)?.st).toBe('delivered');
    const senderSnapshot=JSON.parse(a.data.get(a.chat.persist.getOptions().name!)!).state;
    expect(senderSnapshot.outbox[id]).toBeUndefined();
    expect(senderSnapshot.chats[c.identity.userId()!].find((row:{id:string})=>row.id===id).st).toBe('delivered');
    expect(Object.values(b.chat.getState().chats).flat().some(row=>row.id===id)).toBe(false);
    const assertPath=(from:Node,to:Node,forward:Record<string,unknown>)=>{
      const start=trace.find(e=>e.event==='link-submit' && e.from===from.name && e.to===b.name && e.frame===forward.frame)!;
      expect(forward).toMatchObject({ttl:Number(start.ttl)-1,sealedEnvelopeSha256:start.sealedEnvelopeSha256});
      const ingress=trace.find(e=>e.event==='friend-body-ingress' && e.node===to.name && e.frame===forward.frame);
      expect(ingress).toMatchObject({ref:id.slice(0,8),hops:2,transport:'nearby'});
    };
    assertPath(a,c,data!);
    assertPath(c,a,receipt!);
    const forwardedIds=(kind: string) => new Set(trace.filter(e=>
      Number(e.sequence)>startSequence && e.event==='link-submit' && e.from===b.name && e.kind===kind &&
      trace.some(ingress=>ingress.event==='link-ingress' && ingress.to===b.name &&
        ingress.frame===e.frame && Number(ingress.ttl)>Number(e.ttl))).map(e=>e.frame));
    expect(forwardedIds('friend_carry').size).toBe(2);
    expect(b.link.getState().foreignRelayedCount-previousCount).toBe(2+forwardedIds('hello').size);
    const committed=trace.find(e=>e.event==='dm_persist' && e.node===c.name && e.ref===id.slice(0,8))!;
    const verified=trace.find(e=>e.event==='dm_receipt' && e.node===a.name && e.ref===id.slice(0,8))!;
    expect(Number(committed.sequence)).toBeLessThan(Number(receipt!.sequence));
    expect(Number(receipt!.sequence)).toBeLessThan(Number(verified.sequence));
    add('recipient-receipt-verified',{ref:id.slice(0,8),dataFrame:data!.frame,receiptFrame:receipt!.frame,
      persistedSequence:committed.sequence,verifiedSequence:verified.sequence});
  });
},15_000);

function prepareRelay(b:Node) {
  b.app.setState({
    connectivityPrompt:'agreed',connectivityConsentAt:1,relayConsentAt:1,
    connectivityConsentVersion:b.ledgerApi.CONNECTIVITY_CONSENT_VERSION,
    communityRelayEnabled:true,friendCourierRelayEnabled:true,
  });
  b.ledger.giveConsent(b.ledgerApi.CONNECTIVITY_CONSENT_VERSION);
  b.session.applyVolunteerSettingsToEngine();
  expect(b.controller.getCourierStats().canForward).toBe(true);
}

it('blocks classic and Courier forwarding after revocation while the general relay switches remain on', async () => {
  await topology(async (a,b,c) => {
    await b.consent.activateRelayConsent(a.identity.publicKeyHex()!,c.identity.publicKeyHex()!);
    await b.consent.revokeRelayConsent();
    expect(b.consent.currentRelayConsent()).toBeNull();
    expect(b.controller.getCourierStats().canForward).toBe(true);
    const previousCount=b.link.getState().foreignRelayedCount;
    const startSequence=trace.length;
    const id=await send(a,c,'Synthetic revoked scoped text');
    await retryDue(a,id);
    await tick(1200);
    assertNoForward(a,b,c,id);
    const forwardedIds=(kind: string) => new Set(trace.filter(e=>
      Number(e.sequence)>startSequence && e.event==='link-submit' && e.from===b.name && e.kind===kind &&
      trace.some(ingress=>ingress.event==='link-ingress' && ingress.to===b.name &&
        ingress.frame===e.frame && Number(ingress.ttl)>Number(e.ttl))).map(e=>e.frame));
    expect(forwardedIds('friend_carry').size).toBe(0);
    expect(b.link.getState().foreignRelayedCount-previousCount).toBe(0+forwardedIds('hello').size);
    add('revocation-control-verified',{ref:id.slice(0,8),courierSeenAtRelay:true,forwarded:false});
  });
},15_000);

it('blocks a scoped handoff when revocation races its encrypted budget write', async () => {
  await topology(async (a,b,c) => {
    await b.consent.activateRelayConsent(a.identity.publicKeyHex()!,c.identity.publicKeyHex()!);
    await proveEgress(b,c);
    let release!: () => void;
    beforeCharge=()=>new Promise(resolve=>{release=resolve;});
    const id=await send(a,c,'Synthetic revoke during budget write');
    await retryDue(a,id);
    await until(()=>!!release);
    expect(release).toBeDefined();
    const stop=b.consent.revokeRelayConsent();
    expect(b.consent.currentRelayConsent()).toBeNull();
    beforeCharge=undefined;
    release();
    await stop;
    await tick(200);
    assertNoForward(a,b,c,id);
    add('revocation-race-verified',{ref:id.slice(0,8),courierSeenAtRelay:true,forwarded:false});
  });
},15_000);

it('accepts a legacy Courier frame at the native boundary and refuses forwarding without an origin signature', async () => {
  await topology(async (a,b,c) => {
    await b.consent.activateRelayConsent(a.identity.publicKeyHex()!,c.identity.publicKeyHex()!);
    const id=await send(a,c,'Synthetic older Courier text');
    await retryDue(a,id);
    await tick(1200);
    assertNoForward(a,b,c,id);
    const old=trace.find(e=>e.event==='link-ingress' && e.from===a.name && e.to===b.name && e.kind==='friend_carry');
    expect(old).toMatchObject({originProof:false});
    add('older-courier-compatibility-verified',{ref:id.slice(0,8),arrived:true,forwarded:false});
  },false);
},15_000);

it('never sends to a live token when the destination has not returned its authenticated proof', async () => {
  await topology(async (a,b,c) => {
    c.friends.getState().removeFriend(b.identity.userId()!);
    await b.consent.activateRelayConsent(a.identity.publicKeyHex()!,c.identity.publicKeyHex()!);
    const id=await send(a,c,'Synthetic unproved live token');
    await retryDue(a,id);
    await tick(300);
    expect(b.controller.hasLiveNearbyToken(token(b.name,c.name))).toBe(true);
    expect(b.friendsService.verifiedRelayEgress(c.identity.publicKeyHex()!)).toBeNull();
    expect(trace.some(e=>e.event==='dm_relay_binding' && e.node===b.name && e.detail===1)).toBe(true);
    expect(trace.some(e=>e.event==='relay-budget-write')).toBe(false);
    assertNoForward(a,b,c,id);
    add('unproved-egress-blocked',{ref:id.slice(0,8)});
  });
},15_000);

it('drops the planned handoff if native rotates the authenticated binding during charging', async () => {
  await topology(async (a,b,c) => {
    await b.consent.activateRelayConsent(a.identity.publicKeyHex()!,c.identity.publicKeyHex()!);
    await proveEgress(b,c);
    let release!: () => void;
    beforeCharge=()=>new Promise(resolve=>{release=resolve;});
    const id=await send(a,c,'Synthetic rotated binding during charge');
    await retryDue(a,id);
    await until(()=>!!release);
    expect(release).toBeDefined();
    // Simulate native replacing the bound connection before JavaScript observes disconnect.
    linkGenerations.set(edgeKey(b.name,c.name),1);
    beforeCharge=undefined;
    release();
    await tick(200);
    expect(trace.some(e=>e.event==='dm_relay_binding' && e.node===b.name && e.detail===3)).toBe(true);
    assertNoForward(a,b,c,id);
    add('rotated-egress-blocked',{ref:id.slice(0,8)});
  });
},15_000);

it('starts a private proof on a cold offer, then forwards a later sender retry', async () => {
  await topology(async (a,b,c) => {
    await b.consent.activateRelayConsent(a.identity.publicKeyHex()!,c.identity.publicKeyHex()!);
    expect(b.friendsService.verifiedRelayEgress(c.identity.publicKeyHex()!)).toBeNull();
    const id=await send(a,c,'Synthetic proof wake and retry');
    await retryDue(a,id);
    await until(()=>!!b.friendsService.verifiedRelayEgress(c.identity.publicKeyHex()!) &&
      !!b.friendsService.verifiedRelayEgress(a.identity.publicKeyHex()!));
    expect(b.friendsService.verifiedRelayEgress(c.identity.publicKeyHex()!)).toMatchObject({token:token(b.name,c.name)});
    expect(b.friendsService.verifiedRelayEgress(a.identity.publicKeyHex()!)).toMatchObject({token:token(b.name,a.name)});
    expect(persisted(c,a,id)).toBe(false);
    for (let attempt=0; attempt<4 && a.chat.getState().outbox[id]; attempt++) {
      const due=a.chat.getState().outbox[id]!.nextAt;
      if (due>Date.now()) await tick(due-Date.now());
      await a.friendsService.flushFriendOutbox(Date.now());
      await tick(120);
    }
    expect(persisted(c,a,id)).toBe(true);
    expect(a.chat.getState().outbox[id]).toBeUndefined();
    expect(trace.some(e=>e.event==='dm_receipt' && e.node===a.name && e.ref===id.slice(0,8))).toBe(true);
    add('cold-proof-retry-verified',{ref:id.slice(0,8)});
  });
},15_000);

function assertNoForward(a:Node,b:Node,c:Node,id:string) {
  const arrived=trace.filter(e=>e.event==='friend-body-ingress' && e.node===b.name && e.ref===id.slice(0,8));
  expect(arrived.some(e=>trace.some(x=>x.event==='link-ingress' && x.frame===e.frame && x.kind==='friend_carry'))).toBe(true);
  expect(trace.some(e=>e.event==='link-submit' && e.from===b.name && arrived.some(x=>x.frame===e.frame))).toBe(false);
  expect(persisted(c,a,id)).toBe(false);
  expect(a.chat.getState().outbox[id]).toBeDefined();
  expect(trace.some(e=>e.event==='dm_receipt' && e.node===a.name && e.ref===id.slice(0,8))).toBe(false);
}

it('paces a durable backlog of receipt retries across link wakes while auth replies for newly persisted text go through', async () => {
  await topology(async (a,b,c) => {
    const now = Date.now();
    const userId = a.identity.userId()!;
    const pending = Array.from({length:64}, (_, i) => `rsat-background-${i.toString().padStart(2,'0')}`);
    for (const id of pending) c.chat.getState().setPendingReceipt(id,
      {id,userId,tries:0,lastAt:now-60_000,nextAt:now-30_000,until:now+240_000});
    const radio = jest.spyOn(c.controller,'sendPublic');
    await c.friendsService.flushFriendOutbox(now,true);
    await c.friendsService.flushFriendOutbox(now+100,true);
    await c.friendsService.flushFriendOutbox(now+200,true);
    const retries = () => radio.mock.calls.map(([body]) => body as {id?:string; fdr?:number})
      .filter(body => body.fdr===1 && pending.includes(body.id ?? ''));
    expect(retries().map(body => body.id)).toEqual([pending[0]]);
    const pendingAfter = c.chat.getState().pendingReceipts;
    expect(pendingAfter[pending[1]!]?.tries).toBe(0);
    expect(Object.keys(pendingAfter)).toEqual(expect.arrayContaining(pending));

    // Deliver a normal encrypted text over the real endpoint frame path while the replay lane is paced.
    const previousA = edges[a.name], previousC = edges[c.name];
    edges[a.name] = [...previousA,c.name];
    edges[c.name] = [...previousC,a.name];
    try {
      const text = 'fresh text during pending receipt replay';
      expect(await a.friendsService.sendFriendDm(c.identity.userId()!,text)).toMatchObject({ok:true,links:2});
      const row = a.chat.getState().chats[c.identity.userId()!]!.find(item=>item.text===text)!;
      expect(a.chat.getState().outbox[row.id]).toBeDefined();
      await until(() => !a.chat.getState().outbox[row.id]);
      expect(persisted(c,a,row.id)).toBe(true);
      expect(a.chat.getState().chats[c.identity.userId()!]?.find(item => item.id===row.id)?.st).toBe('delivered');
      expect(radio.mock.calls.map(([body]) => body as {id?:string; fdr?:number})
        .filter(body => body.fdr===1 && body.id===row.id)).toHaveLength(1);
      await tick(6000);
      await c.friendsService.flushFriendOutbox(Date.now(),true);
      await tick(0);
      expect(retries().map(body => body.id)).toEqual([pending[0],pending[1]]);
    } finally {
      edges[a.name] = previousA;
      edges[c.name] = previousC;
    }
  });
});

it('recovers a real pending receipt when a finite simultaneous classic and Courier saturation window expires', async () => {
  await topology(async (a,_b,c) => {
    const oldA=edges[a.name], oldC=edges[c.name];
    edges[a.name]=[c.name];
    edges[c.name]=[a.name];
    try {
      const incoming=a.controller as unknown as {
        publicIngress:{accept:(peer:string,origin:number,now:number)=>boolean};
        courierIngress:{accept:(peer:string,origin:number,now:number)=>boolean};
        friendLane:{mayInspect:(peer:string,now:number)=>boolean};
      };
      const now=Date.now();
      for (let i=0;i<30;i++) {
        expect(incoming.publicIngress.accept(c.name,4000+i,now)).toBe(true);
        expect(incoming.courierIngress.accept(c.name,4000+i,now)).toBe(true);
      }
      for (let i=0;i<90;i++) expect(incoming.friendLane.mayInspect(c.name,now)).toBe(true);
      const id=await send(a,c,'synthetic durable retry after ingress window');
      await until(()=>persisted(c,a,id));
      await tick(200);
      expect(persisted(c,a,id)).toBe(true);
      expect(c.chat.getState().pendingReceipts[id]).toBeDefined();
      expect(a.chat.getState().outbox[id]).toBeDefined();
      expect(a.chat.getState().chats[c.identity.userId()!]?.find(x=>x.id===id)?.st).not.toBe('delivered');

      // The SOS starts while the legitimate receipt remains pending in this same topology.
      await a.controller.setSos(true);
      await until(()=>trace.some(e=>e.event==='link-submit' && e.from===a.name && e.to===c.name && e.kind==='sos'));
      expect(a.link.getState().mySos).not.toBeNull();
      expect(a.chat.getState().outbox[id]).toBeDefined();
      expect(c.chat.getState().pendingReceipts[id]).toBeDefined();
      await a.controller.setSos(false);
      await tick(0);

      // Persisted intent remains on the recipient while both receive paths are full.
      // Advance in bounded intervals so the production service ticks run as wired.
      for (let i=0;i<19 && a.chat.getState().outbox[id];i++) await tick(5000);
      const senderSnapshot=JSON.parse(a.data.get(a.chat.persist.getOptions().name!)!).state;
      expect(senderSnapshot.outbox[id]).toBeUndefined();
      expect(senderSnapshot.chats[c.identity.userId()!].filter((x:{id:string})=>x.id===id)).toHaveLength(1);
      expect(senderSnapshot.chats[c.identity.userId()!].find((x:{id:string})=>x.id===id).st).toBe('delivered');
      expect(persisted(c,a,id)).toBe(true);
      await tick(0);
      add('bounded-dual-saturation-recovered',{ref:id.slice(0,8),elapsed:Date.now()-now});
    } finally {
      edges[a.name]=oldA;
      edges[c.name]=oldC;
    }
  });
});


it('rehydrates the four legacy friend fields at the original name without an invitation migration', async () => {
  await topology(async (a,b,_c) => {
    const {friends,accountKeys} = a.friends.getState();
    const remote=b.app.getState().profile;
    const userId=b.identity.userId()!;
    const requests=[{id:'rc01-pending',direction:'incoming' as const,userId,memberId:remote.memberId,
      displayName:remote.displayName,role:remote.role,ed25519PublicKeyHex:b.identity.publicKeyHex()!,
      createdAtMs:Date.now(),expiresAtMs:Date.now()+60_000,deliveredOverMesh:true}];
    const blocked=[{userId:'rc01-blocked-profile',displayName:'Blocked fixture',blockedAtMs:Date.now()}];
    const state={friends,accountKeys,requests,blocked};
    const name=a.friends.persist.getOptions().name!;
    expect(name).toBe('umrah-friends-store-v10_2');
    expect(friends.length).toBeGreaterThan(0);
    expect(Object.keys(accountKeys).length).toBeGreaterThan(0);
    a.friends.setState({friends:[],accountKeys:{},requests:[],blocked:[]});
    await tick(0);
    a.data.set(name,JSON.stringify({version:0,state}));
    await a.friends.persist.rehydrate();
    expect(a.friends.getState()).toMatchObject(state);
    expect(a.friends.getState().consentMeshInvitations).toEqual({});
  });
});
