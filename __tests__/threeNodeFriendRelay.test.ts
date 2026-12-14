/**
 * Three isolated Hajj production engines, with the same transport and secure-storage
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
  sequence: trace.length + 1, ms: Number((performance.now() - start).toFixed(3)), event, ...data,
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
  listener({peerId:peer,state:'connected',transport:'ble'});
}
let error: Error | undefined;
let queued = 0;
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
      frame:frame.id, ttl:frame.ttl, initialTtl:frame.t0, origin:frame.o, kind:frame.ch,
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
      callback({ peerId:from, channel, dataBase64, transport:'ble', timestampMs:Date.now() });
    });
  }
  return inject && online.has(from) ? to.filter(dest => edges[from].includes(dest) && online.has(dest)).length : 0;
}

async function makeNode(name: Name, memberId: number) {
  const data = new Map<string,string>();
  const keyData = new Map<string,string>();
  const native = {
    isAvailable: () => true,
    isCommunicationQaEmulator: () => false,
    startMesh: async () => ({ ok:true, errors:{} }),
    stopMesh: async () => {},
    broadcastPayload: async (channel:Payload['channel'], bytes:string) => transmit(name,edges[name],channel,bytes),
    sendPayloadTo: async (peer:Name, channel:Payload['channel'], bytes:string) => transmit(name,[peer],channel,bytes),
    sendNearbyTokenBytes: async () => { error ??= new Error('Unexpected direct token send'); return 0; },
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
    chat: (require('../src/features/nearby/useFriendChatStore') as typeof import('../src/features/nearby/useFriendChatStore')).useFriendChatStore,
    friends: (require('../src/store/useFriendsStore') as typeof import('../src/store/useFriendsStore')).useFriendsStore,
    identity: (require('../src/engines/ProfileIdentity') as typeof import('../src/engines/ProfileIdentity')).profileIdentity,
    keys: (require('../src/engines/DirectKeys') as typeof import('../src/engines/DirectKeys')).directKeys,
    session: require('../src/engines/MeshSession') as typeof import('../src/engines/MeshSession'),
    friendsService: require('../src/features/nearby/nearbyFriends') as typeof import('../src/features/nearby/nearbyFriends'),
    people: require('../src/features/nearby/peopleNearbyService') as typeof import('../src/features/nearby/peopleNearbyService'),
    sessions: require('../src/features/nearby/friendSessions') as typeof import('../src/features/nearby/friendSessions'),
    dtn: require('../src/mesh/dtnStorage') as typeof import('../src/mesh/dtnStorage'),
    cache: require('../src/mesh/DtnRelayCache') as typeof import('../src/mesh/DtnRelayCache'),
    ledgerApi: require('../src/mesh/relayAccounting/volunteerLedger') as typeof import('../src/mesh/relayAccounting/volunteerLedger'),
    controller: (require('../src/engines/P2PMeshBridge') as typeof import('../src/engines/P2PMeshBridge')).p2pMeshController,
  });
  let modules!: ReturnType<typeof load>;
  await jest.isolateModulesAsync(async () => {
    jest.doMock('@modules/umrah-p2p-bridge', () => ({UmrahP2PBridge:native}));
    jest.doMock('expo-crypto', () => require('./nodeExpoCrypto'));
    jest.doMock('expo-constants', () => ({__esModule:true,default:{expoConfig:{extra:{}}}}));
    jest.doMock('@noble/hashes/crypto', () => jest.requireActual('../node_modules/@noble/hashes/crypto.js'));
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
      secureSetEncryptedItem:async (key:string,value:string) => { data.set(key,value); },
      secureRemoveEncryptedItem:async (key:string) => { data.delete(key); },
    }));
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
  const qr = identity.buildMyProfileQr(app.getState().profile,keys.publicKey())!;
  const group = await session.createAndStartGroup('Isolated relay '+name,{});
  controller.setInternetBridge(false);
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
  add('node-started',{node:name,memberId,shortIdentity:identity.userId(),adapters:['simulated-ble']});
  return {name,...modules,ledger,qr,group,suspend,restart,stop:()=>{suspend();capture.mockRestore();}};

}

const pause = (ms:number) => new Promise(resolve => setTimeout(resolve,ms));

beforeEach(() => {
  trace.length = 0;
  error = undefined;
  for (const name of Object.keys(edges) as Name[]) online.add(name);
});

it('delivers a private text and its authenticated receipt through the only permitted middle node, with Stop All as a negative control',async () => {
  const env = process.env.EXPO_PUBLIC_SMARTPATH_COMM_TRACE;
  process.env.EXPO_PUBLIC_SMARTPATH_COMM_TRACE = '1';
  const fetch = jest.spyOn(globalThis,'fetch').mockImplementation(async () => unavailable('fetch'));
  const socket = jest.spyOn(globalThis,'WebSocket').mockImplementation(() => unavailable('WebSocket'));
  const nodes: Awaited<ReturnType<typeof makeNode>>[] = [];
  try {
    const a = await makeNode('A-source',7111); nodes.push(a);
    const b = await makeNode('B-relay',7222); nodes.push(b);
    const c = await makeNode('C-destination',7333); nodes.push(c);
    const aId = a.identity.userId()!, cId = c.identity.userId()!;
    expect(a.friends.getState().addFriendFromQr(c.qr,aId)).toMatchObject({ok:true});
    expect(c.friends.getState().addFriendFromQr(a.qr,cId)).toMatchObject({ok:true});
    expect(b.friends.getState().friends).toHaveLength(0);
    expect(nodes.every(node=>!node.controller.isFriendBridgeUsable())).toBe(true);

    function preparedRelay() {
      b.app.setState({
        connectivityPrompt:'agreed',connectivityConsentAt:1,relayConsentAt:1,
        connectivityConsentVersion:b.ledgerApi.CONNECTIVITY_CONSENT_VERSION,
        communityRelayEnabled:true,friendCourierRelayEnabled:true,
      });
      b.ledger.giveConsent(b.ledgerApi.CONNECTIVITY_CONSENT_VERSION);
      b.session.applyVolunteerSettingsToEngine();
    }
    preparedRelay();
    b.ledger.stopAll();
    b.session.applyVolunteerSettingsToEngine();
    expect(b.ledgerApi.volunteerRadioAllowed()).toBe(false);
    add('relay-paused',{node:b.name,reason:b.ledger.state().pausedReason,edges});
    inject = true;
    const message = 'Synthetic three-node private relay check';
    expect(await a.friendsService.sendFriendDm(cId,message)).toMatchObject({ok:true, links:1});
    const row = a.chat.getState().chats[cId]!.find(item => item.text===message)!;
    const id = row.id;
    const ref = id.slice(0,8);
    const firstData = trace.find(e => e.event==='link-submit' && e.from===a.name && e.to===b.name && e.kind==='chat')!;
    expect(firstData).toBeDefined();
    await pause(1_100);
    expect(trace.some(e=>e.event==='link-ingress' && e.frame===firstData.frame && e.to===b.name)).toBe(true);
    expect(trace.some(e=>e.event==='friend-body-ingress' && e.frame===firstData.frame && e.node===b.name && e.ref===ref)).toBe(true);
    expect(trace.some(e=>e.event==='link-submit' && e.frame===firstData.frame && e.from===b.name)).toBe(false);
    expect(c.chat.getState().chats[aId]?.some(item=>item.id===id) ?? false).toBe(false);
    expect(a.chat.getState().outbox[id]).toBeDefined();
    expect(trace.some(e=>e.event==='dm_receipt' && e.ref===ref)).toBe(false);
    add('paused-control-verified',{ref,firstFrame:firstData.frame,observationMs:1100});

    b.ledger.resume();
    b.session.applyVolunteerSettingsToEngine();
    expect(b.ledgerApi.volunteerRadioAllowed()).toBe(true);
    add('relay-resumed',{node:b.name,ref});
    add('sender-retry',{node:a.name,ref});
    await a.friendsService.flushFriendOutbox(Date.now(),true);
    const deadline = performance.now()+3_600;
    while (performance.now()<deadline && a.chat.getState().outbox[id]) await pause(20);
    expect(c.chat.getState().chats[aId]?.filter(item=>item.id===id && item.text===message)).toHaveLength(1);
    expect(await c.chat.persist.getOptions().storage?.getItem('hajj-friend-chat-v1')).toMatchObject({
      state: {
        seen: {[id]:expect.any(Number)},
        chats: {[aId]:expect.arrayContaining([expect.objectContaining({id,text:message,mine:false})])},
      },
    });
    expect(a.chat.getState().chats[cId]!.find(item=>item.id===id)).toMatchObject({st:'delivered'});
    expect(a.chat.getState().outbox[id]).toBeUndefined();
    expect(Object.values(b.chat.getState().chats).flat().some(item=>item.id===id)).toBe(false);

    const dataIngress = trace.find(e=>e.event==='friend-body-ingress' && e.node===c.name &&
      e.bodyKind==='text' && e.ref===ref)!;
    expect(dataIngress).toMatchObject({hops:2,transport:'ble'});
    const forward = trace.find(e=>e.event==='link-submit' && e.from===b.name && e.to===c.name && e.frame===dataIngress.frame)!;
    expect(forward).toBeDefined();
    const initial = trace.find(e=>e.event==='link-submit' && e.from===a.name && e.frame===forward.frame)!;
    expect(forward).toMatchObject({ttl:Number(initial.ttl)-1,sealedEnvelopeSha256:initial.sealedEnvelopeSha256});
    const committed = trace.find(e=>e.node===c.name && e.event==='dm_persist' && e.ref===ref)!;
    expect(committed).toBeDefined();
    const verified = trace.find(e=>e.node===a.name && e.event==='dm_receipt' && e.ref===ref)!;
    expect(verified).toBeDefined();
    const ackIngress = trace.find(e=>e.event==='friend-body-ingress' && e.node===a.name &&
      e.bodyKind==='receipt' && e.ref===ref)!;
    expect(ackIngress).toMatchObject({hops:2,transport:'ble'});
    const returnLink = trace.find(e=>e.event==='link-submit' && e.from===b.name && e.to===a.name &&
      e.frame===ackIngress.frame && Number(e.sequence)>Number(committed.sequence) &&
      Number(e.sequence)<Number(verified.sequence))!;
    expect(returnLink).toBeDefined();
    const receipt = trace.find(e=>e.event==='link-submit' && e.from===c.name && e.frame===returnLink.frame)!;
    expect(returnLink).toMatchObject({ttl:Number(receipt.ttl)-1,sealedEnvelopeSha256:receipt.sealedEnvelopeSha256});
    expect(fetch).not.toHaveBeenCalled();
    expect(socket).not.toHaveBeenCalled();
    // An independent capability advertisement can still be in the native test queue
    // after the matching receipt. Drain immediate deliveries before checking isolation.
    for (let turn=0; queued && turn<16; turn++) await new Promise(resolve => setImmediate(resolve));
    expect(queued).toBe(0);
    expect(error).toBeUndefined();
    add('authenticated-delivery-verified',{ref,dataFrame:forward.frame,receiptFrame:returnLink.frame,
      destinationPersisted:committed.sequence,sourceVerifiedReceipt:verified.sequence});
  } finally {
    inject=false;
    for (const node of nodes.reverse()) node.stop();
    fetch.mockRestore();
    socket.mockRestore();
    if (env===undefined) delete process.env.EXPO_PUBLIC_SMARTPATH_COMM_TRACE;
    else process.env.EXPO_PUBLIC_SMARTPATH_COMM_TRACE=env;
    for (const event of trace) process.stdout.write('RELAY_TRACE '+JSON.stringify(event)+'\n');
  }
},15_000);


it('delivers an independently stored Courier frame and its authenticated receipt while the source is unavailable', async () => {
  const oldTrace = process.env.EXPO_PUBLIC_SMARTPATH_COMM_TRACE;
  process.env.EXPO_PUBLIC_SMARTPATH_COMM_TRACE = '1';
  const fetch = jest.spyOn(globalThis,'fetch').mockImplementation(async () => unavailable('fetch'));
  const socket = jest.spyOn(globalThis,'WebSocket').mockImplementation(() => unavailable('WebSocket'));
  jest.useFakeTimers({doNotFake:['performance','setImmediate']});
  const nodes: Awaited<ReturnType<typeof makeNode>>[] = [];
  const tick = async (ms: number) => {
    await jest.advanceTimersByTimeAsync(ms);
    for (let i=0;i<6;i++) await new Promise(resolve=>setImmediate(resolve));
  };
  const until = async (predicate:()=>boolean, budget: number) => {
    for (let ms=0;!predicate() && ms<budget;ms+=50) await tick(50);
    expect(predicate()).toBe(true);
  };
  try {
    const a = await makeNode('A-source',7111); nodes.push(a);
    const b = await makeNode('B-relay',7222); nodes.push(b);
    const c = await makeNode('C-destination',7333); nodes.push(c);
    const aId = a.identity.userId()!, cId = c.identity.userId()!;
    expect(a.friends.getState().addFriendFromQr(c.qr,aId)).toMatchObject({ok:true});
    expect(c.friends.getState().addFriendFromQr(a.qr,cId)).toMatchObject({ok:true});
    expect(b.friends.getState().friends).toHaveLength(0);
    b.app.setState({
      connectivityPrompt:'agreed',connectivityConsentAt:1,relayConsentAt:1,
      connectivityConsentVersion:b.ledgerApi.CONNECTIVITY_CONSENT_VERSION,
      communityRelayEnabled:true,friendCourierRelayEnabled:true,
    });
    b.ledger.giveConsent(b.ledgerApi.CONNECTIVITY_CONSENT_VERSION);
    b.session.applyVolunteerSettingsToEngine();
    expect(b.controller.getCourierStats().canForward).toBe(true);
    const timersStarted = Date.now();
    inject = true;
    // Establish capability via genuine encrypted DMs and receipts before taking C offline.
    await a.friendsService.sendFriendDm(cId,'Synthetic capability warmup A');
    await until(()=>a.sessions.peerCap(cId)?.carry===1 && c.sessions.peerCap(aId)?.carry===1 &&
      !Object.keys(a.chat.getState().outbox).length,1_000);
    online.delete(c.name);
    add('destination-unavailable',{node:c.name,clock:Date.now(),timersStarted});
    // Keep capability setup traffic out of the production ten-second forwarding budget.
    await tick(timersStarted+16_500-Date.now());

    const text = 'Synthetic independent stored courier text';
    expect(await a.friendsService.sendFriendDm(cId,text)).toMatchObject({ok:true});
    const id = a.chat.getState().chats[cId]!.find(item=>item.text===text)!.id;
    const ref = id.slice(0,8);
    const due = a.chat.getState().outbox[id]!.nextAt;
    await tick(Math.max(0,due-Date.now()));
    // This is the normal due retry, with no fabricated capability, packet, or handoff.
    await a.friendsService.flushFriendOutbox(Date.now());
    const carrierIngress = () => trace.find(e=>e.event==='friend-body-ingress' && e.node===b.name && e.ref===ref &&
      trace.some(x=>x.frame===e.frame && x.from===a.name && x.kind==='friend_carry'));
    await until(()=>Boolean(carrierIngress()),500);
    const arrived = carrierIngress();
    expect(arrived).toBeDefined();
    const frame = String(arrived!.frame);
    const original = trace.find(e=>e.event==='link-submit' && e.from===a.name && e.frame===frame)!;
    expect(c.chat.getState().chats[aId]?.some(item=>item.id===id) ?? false).toBe(false);
    // The production ten-second save tick must produce an authenticated snapshot that reloads the exact frame.
    add('courier-candidate-before-save',{node:b.name,ref,frame,stats:b.controller.getCourierStats(),clock:Date.now()});
    await tick(Math.max(0,timersStarted+20_050-Date.now()));
    const restored = new b.cache.DtnRelayCache();
    const restoredCount = await b.dtn.createDtnPersistence().load(restored,b.group.groupId);
    add('snapshot-read-result',{node:b.name,ref,restoredCount,clock:Date.now(),stats:b.controller.getCourierStats()});
    expect(restored.copiesLeft(frame)).toBeGreaterThan(0);
    const stored = restored.due(Date.now(),12,c.name).find(item=>item.frame.id===frame);
    expect(stored?.frame.ttl).toBe(Number(original.ttl)-1);
    expect(createHash('sha256').update(JSON.stringify(stored!.frame.env)).digest('hex')).toBe(original.sealedEnvelopeSha256);
    add('courier-durable-snapshot-verified',{node:b.name,ref,frame,copiesLeft:restored.copiesLeft(frame)});

    b.ledger.stopAll();
    b.session.applyVolunteerSettingsToEngine();
    expect(b.ledgerApi.volunteerRadioAllowed()).toBe(false);
    add('relay-paused',{node:b.name,ref,reason:b.ledger.state().pausedReason});
    online.delete(a.name);
    a.suspend();
    add('source-unavailable',{node:a.name,ref});
    online.add(c.name);
    add('destination-in-range',{node:c.name,ref});
    await tick(250);
    expect(c.chat.getState().chats[aId]?.some(item=>item.id===id) ?? false).toBe(false);
    expect(a.chat.getState().outbox[id]).toBeDefined();
    expect(trace.some(e=>e.event==='link-submit' && e.from===b.name && e.to===c.name && e.frame===frame)).toBe(false);

    b.ledger.resume();
    b.session.applyVolunteerSettingsToEngine();
    add('relay-resumed',{node:b.name,ref});
    connected(b.name,c.name);
    await until(()=>Boolean(c.chat.getState().chats[aId]?.some(item=>item.id===id)),1_000);
    expect(c.chat.getState().chats[aId]?.filter(item=>item.id===id && item.text===text)).toHaveLength(1);
    const snapshot = await c.chat.persist.getOptions().storage?.getItem('hajj-friend-chat-v1');
    expect(snapshot).toMatchObject({state:{seen:{[id]:expect.any(Number)},
      chats:{[aId]:expect.arrayContaining([expect.objectContaining({id,text,mine:false})])}}});
    const persistenceMarker = () => trace.find(e=>e.node===c.name && e.event==='dm_persist' && e.ref===ref);
    await until(()=>Boolean(persistenceMarker()),500);
    const committed = persistenceMarker()!;
    const storedForward = trace.find(e=>e.event==='link-submit' && e.from===b.name && e.to===c.name && e.frame===frame)!;
    expect(storedForward).toMatchObject({ttl:stored!.frame.ttl,sealedEnvelopeSha256:original.sealedEnvelopeSha256});
    expect(Number(storedForward.sequence)).toBeGreaterThan(Number(trace.find(e=>e.event==='relay-resumed')!.sequence));
    expect(committed).toBeDefined();
    await until(()=>trace.some(e=>e.event==='friend-body-ingress' && e.node===b.name && e.bodyKind==='receipt' && e.ref===ref),500);
    expect(trace.some(e=>e.event==='dm_receipt' && e.ref===ref && e.node===a.name)).toBe(false);
    expect(trace.some(e=>e.event==='link-submit' && e.from===a.name && Number(e.sequence)>Number(trace.find(x=>x.event==='source-unavailable')!.sequence))).toBe(false);
    expect(Object.values(b.chat.getState().chats).flat().some(item=>item.id===id)).toBe(false);
    add('verified-destination-while-source-offline',{ref,frame});

    online.add(a.name);
    await a.restart();
    add('source-reconnected',{node:a.name,ref});
    connected(b.name,a.name);
    await until(()=>a.chat.getState().chats[cId]!.some(item=>item.id===id && item.st==='delivered'),1_000);
    expect(a.chat.getState().outbox[id]).toBeUndefined();
    const ackAtA = trace.find(e=>e.event==='friend-body-ingress' && e.node===a.name && e.bodyKind==='receipt' && e.ref===ref)!;
    const ackFromC = trace.find(e=>e.event==='link-submit' && e.from===c.name && e.to===b.name && e.frame===ackAtA.frame)!;
    const ackFromB = trace.find(e=>e.event==='link-submit' && e.from===b.name && e.to===a.name && e.frame===ackAtA.frame)!;
    expect(ackAtA).toMatchObject({hops:2});
    expect(ackFromB).toMatchObject({ttl:Number(ackFromC.ttl)-1,sealedEnvelopeSha256:ackFromC.sealedEnvelopeSha256});
    expect(Number(ackFromC.sequence)).toBeGreaterThan(Number(committed.sequence));
    expect(Number(ackFromC.sequence)).toBeLessThan(Number(trace.find(e=>e.event==='source-reconnected')!.sequence));
    const last = trace.find(e=>e.event==='dm_receipt' && e.node===a.name && e.ref===ref)!;
    expect(trace.filter(e=>e.node===a.name && (e.event==='dm_courier' || e.event==='dm_public') && e.ref===ref &&
      Number(e.sequence)>Number(arrived!.sequence) && Number(e.sequence)<Number(last.sequence))).toHaveLength(0);
    expect(queued).toBe(0);
    expect(error).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
    expect(socket).not.toHaveBeenCalled();
    add('custody-authenticated-delivery-verified',{ref,frame,receiptFrame:ackAtA.frame});
  } finally {
    inject=false;
    for (const node of nodes.reverse()) node.stop();
    jest.useRealTimers();
    fetch.mockRestore();
    socket.mockRestore();
    if (oldTrace===undefined) delete process.env.EXPO_PUBLIC_SMARTPATH_COMM_TRACE;
    else process.env.EXPO_PUBLIC_SMARTPATH_COMM_TRACE=oldTrace;
    for (const e of trace) process.stdout.write('CUSTODY_TRACE '+JSON.stringify(e)+'\n');
  }
},15_000);
