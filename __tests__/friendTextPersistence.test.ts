import { FRIEND_DM_MAX_PER_FRIEND } from '@/features/nearby/nearbyFriendsPolicy';
import { hasDurableFriendDelivery, useFriendChatStore } from '@/features/nearby/useFriendChatStore';

let mockSealedValue: string | null = null;
const mockWrite = jest.fn<boolean | Promise<boolean> | undefined, [string, string]>((_, value) => {
  mockSealedValue = value;
  return true;
});
const mockRead = jest.fn(async () => mockSealedValue);
jest.mock('@/store/persistStorage', () => ({ persistStateStorage: {
  getItem: () => mockRead(), setItem: (key: string,value: string) => mockWrite(key,value), removeItem: () => undefined,
}, registerPersistedStore: () => undefined }));

it('persists the received text and deduplication marker together before a receipt is eligible', async () => {
  const user = 'HUR-PEER';
  const message = { id:'receipt-text', mine:false, ts:10, text:'durable fixture' } as const;
  mockWrite.mockClear().mockImplementationOnce(() => {}); // Simulated save failure leaves the row provisional.
  useFriendChatStore.getState().addReceivedText(user,message,10);
  expect(useFriendChatStore.getState().chats[user]).toEqual([message]);
  expect(await hasDurableFriendDelivery(message.id)).toBe(false);
  useFriendChatStore.setState(state => state); // Re-snapshot after an authenticated duplicate.
  expect(await hasDurableFriendDelivery(message.id)).toBe(true);
  expect(JSON.parse(mockSealedValue!).state).toMatchObject({
    chats: { [user]: [message] }, seen: { [message.id]:10 },
  });
  useFriendChatStore.getState().addReceivedText(user,message,11);
  expect(useFriendChatStore.getState().chats[user]).toEqual([message]);
});

it('fails closed when the persisted snapshot cannot be read', async () => {
  mockRead.mockRejectedValueOnce(new Error('Storage unavailable'));
  expect(await hasDurableFriendDelivery('receipt-text')).toBe(false);
});

it('does not rewrite the encrypted snapshot for a replayed delivery receipt', () => {
  const chat = useFriendChatStore.getState();
  const user = 'HUR-RECEIPT-PEER';
  const receiverMessage = { id:'outgoing-receipt-text', mine:true, ts:12, text:'outgoing fixture', st:'sent' } as const;
  chat.add(user,receiverMessage);
  expect(chat.queue({
    id:receiverMessage.id, userId:user, firstAt:12, nextAt:20, tries:1,
    body:{ pub:1, fdm:1, to:user, from:'HUR-LOCAL', fm:1, id:receiverMessage.id, ts:12 },
  })).toBe(true);
  mockWrite.mockClear();
  chat.dequeue(receiverMessage.id);
  chat.setStatus(user,receiverMessage.id,'delivered');
  const snapshot = JSON.parse(mockSealedValue!).state;
  expect(snapshot.outbox[receiverMessage.id]).toBeUndefined();
  expect(snapshot.chats[user][0].st).toBe('delivered');
  expect(mockWrite).toHaveBeenCalledTimes(2);
  mockWrite.mockClear();

  for (let replay = 0; replay < 10; replay++) {
    // The FDR handler does these two operations after authenticating an ordinary receipt.
    chat.dequeue(receiverMessage.id);
    chat.setStatus(user,receiverMessage.id,'delivered');
  }

  expect(mockWrite).not.toHaveBeenCalled();
  expect(useFriendChatStore.getState().chats[user]?.[0]?.st).toBe('delivered');
});

it('coalesces receipt replays during a failed save and repairs it once', async () => {
  const chat = useFriendChatStore.getState();
  const user = 'HUR-REPAIR-PEER';
  const message = { id:'outgoing-repair-text', mine:true, ts:13, text:'repair fixture', st:'sent' } as const;
  chat.add(user,message);
  mockWrite.mockClear();
  let failWrite = () => {};
  mockWrite.mockImplementationOnce(() => new Promise(resolve => { failWrite = () => resolve(false); }));
  chat.setStatus(user,message.id,'delivered');
  for (let replay = 0; replay < 10; replay++) {
    chat.dequeue(message.id);
    chat.setStatus(user,message.id,'delivered');
  }
  expect(mockWrite).toHaveBeenCalledTimes(1);
  failWrite();
  await Promise.resolve();
  await Promise.resolve();
  expect(mockWrite).toHaveBeenCalledTimes(2);
  expect(JSON.parse(mockSealedValue!).state.chats[user][0].st).toBe('delivered');
  chat.setStatus(user,message.id,'delivered');
  expect(mockWrite).toHaveBeenCalledTimes(2);
});

type ChatState = ReturnType<typeof useFriendChatStore.getState>;

async function restartWithDurableSnapshot() {
  let runtime!: typeof import('@/features/nearby/useFriendChatStore');
  jest.isolateModules(() => { runtime = require('@/features/nearby/useFriendChatStore'); });
  await runtime.useFriendChatStore.persist.rehydrate();
  return runtime;
}

function stageOutgoing(chat: ChatState, userId: string, id: string) {
  const now = 15;
  const accepted = chat.queue({
    id, userId, firstAt:now, nextAt:now + 1, tries:1,
    body:{pub:1, fdm:1, from:'HUR-LOCAL', to:userId, fm:1, id, ts:now},
  });
  if (accepted) chat.add(userId,{id, text:'outgoing fixture', mine:true, ts:now, st:'sent'});
  return accepted;
}

it('recovers the outbox and status together when interrupted at the first persisted receipt change', async () => {
  const user = 'HUR-INTERRUPT-PEER';
  const id = 'atomic-receipt-fixture';
  const chat = useFriendChatStore.getState();
  expect(stageOutgoing(chat,user,id)).toBe(true);
  mockWrite.mockClear().mockImplementationOnce((_,value) => { mockSealedValue = value; return true; });
  let subsequentWrites = 0;
  mockWrite.mockImplementation((key,value) => {
    // The process dies after its first SQLite commit. Later operations never land.
    subsequentWrites++;
    return false;
  });
  try {
    chat.confirmDelivery(user,id);
    const fresh = await restartWithDurableSnapshot();
    const recovered = fresh.useFriendChatStore.getState();
    expect(recovered.outbox[id]).toBeUndefined();
    expect(recovered.chats[user]?.find(row => row.id===id)?.st).toBe('delivered');
    expect(subsequentWrites).toBe(0);
    const writes = mockWrite.mock.calls.length;
    recovered.confirmDelivery(user,id);
    expect(mockWrite.mock.calls.length).toBe(writes);
  } finally {
    mockWrite.mockImplementation((_,value) => { mockSealedValue = value; return true; });
  }
});

it('reloads the queued message after interrupted receipt commit and commits an authenticated retry once', async () => {
  const user = 'HUR-FAILED-COMMIT';
  const id = 'uncommitted-receipt-fixture';
  const chat = useFriendChatStore.getState();
  expect(stageOutgoing(chat,user,id)).toBe(true);
  mockWrite.mockClear().mockReturnValueOnce(false).mockReturnValueOnce(false);
  chat.confirmDelivery(user,id);
  // Only committed bytes survive. Create an independent store with no process-local receipt state.
  const fresh = await restartWithDurableSnapshot();
  const restored = fresh.useFriendChatStore.getState();
  expect(restored.outbox[id]).toBeDefined();
  expect(restored.chats[user]?.find(row => row.id===id)?.st).toBe('sent');
  mockWrite.mockReset().mockImplementation((_,value) => { mockSealedValue = value; return true; });
  restored.confirmDelivery(user,id);
  for (let i=0; i<10; i++) restored.confirmDelivery(user,id);
  expect(mockWrite).toHaveBeenCalledTimes(1);
  const delivered = (await restartWithDurableSnapshot()).useFriendChatStore.getState();
  expect(delivered.outbox[id]).toBeUndefined();
  expect(delivered.chats[user]?.find(row => row.id===id)?.st).toBe('delivered');
});

it('admits only within per-friend and global bounds and frees one durable slot for a matching receipt', async () => {
  // Isolate the capacity test from records created by the other fixtures.
  mockSealedValue = null;
  const fresh = (await restartWithDurableSnapshot()).useFriendChatStore.getState();
  for (let peer=0; peer<4; peer++) {
    for (let n=0; n<50; n++) expect(stageOutgoing(fresh,`HUR-FULL-${peer}`,`full-${peer}-${n}`)).toBe(true);
  }
  expect(stageOutgoing(fresh,'HUR-FULL-0','over-per-peer')).toBe(false);
  expect(stageOutgoing(fresh,'HUR-FULL-4','over-global')).toBe(false);
  mockWrite.mockClear();
  fresh.confirmDelivery('HUR-FULL-4','full-0-0');
  expect(mockWrite).not.toHaveBeenCalled();
  fresh.confirmDelivery('HUR-FULL-0','full-0-0');
  fresh.confirmDelivery('HUR-FULL-0','full-0-0');
  expect(mockWrite).toHaveBeenCalledTimes(1);
  const store = (await restartWithDurableSnapshot()).useFriendChatStore;
  const durable = store.getState();
  expect(Object.keys(durable.outbox)).toHaveLength(199);
  expect(durable.chats['HUR-FULL-0']?.some(row => row.id==='full-0-0' && row.st==='delivered')).toBe(true);
  expect(stageOutgoing(durable,'HUR-FULL-4','refill')).toBe(true);
  expect(Object.keys(store.getState().outbox)).toHaveLength(200);
});

it('keeps concurrent receipts when an older snapshot fails after a newer commit', async () => {
  const user = 'HUR-CONCURRENT';
  const first = 'older-receipt-fixture';
  const second = 'newer-receipt-fixture';
  mockSealedValue = null;
  const chat = (await restartWithDurableSnapshot()).useFriendChatStore.getState();
  expect(stageOutgoing(chat,user,first)).toBe(true);
  expect(stageOutgoing(chat,user,second)).toBe(true);
  mockWrite.mockClear();
  let failOlderWrite = () => {};
  mockWrite.mockImplementationOnce(() => new Promise(resolve => { failOlderWrite = () => resolve(false); }));
  chat.confirmDelivery(user,first);
  chat.confirmDelivery(user,first); // Replay while the first snapshot is in flight.
  chat.confirmDelivery(user,second);
  expect(mockWrite).toHaveBeenCalledTimes(2);
  failOlderWrite();
  await Promise.resolve();
  await Promise.resolve();
  expect(mockWrite).toHaveBeenCalledTimes(2);
  const durable = (await restartWithDurableSnapshot()).useFriendChatStore.getState();
  for (const id of [first,second]) {
    expect(durable.outbox[id]).toBeUndefined();
    expect(durable.chats[user]?.find(row => row.id===id)?.st).toBe('delivered');
  }
});

it('withholds recipient durability across interruption and restores one row on retry', async () => {
  const user = 'HUR-RECIPIENT-RESTART';
  const id = 'recipient-restart-text';
  const message = {id, text:'recipient restart fixture', mine:false, ts:17} as const;
  const before = await restartWithDurableSnapshot();
  mockWrite.mockReturnValueOnce(false);
  before.useFriendChatStore.getState().addReceivedText(user,message,17);
  expect(before.useFriendChatStore.getState().chats[user]).toEqual([message]);
  expect(await before.hasDurableFriendDelivery(id)).toBe(false);

  const restarted = await restartWithDurableSnapshot();
  expect(restarted.useFriendChatStore.getState().chats[user]).toBeUndefined();
  expect(await restarted.hasDurableFriendDelivery(id)).toBe(false);
  restarted.useFriendChatStore.getState().addReceivedText(user,message,17);
  expect(await restarted.hasDurableFriendDelivery(id)).toBe(true);
  const verified = await restartWithDurableSnapshot();
  expect(verified.useFriendChatStore.getState().chats[user]).toEqual([message]);
  expect(await verified.hasDurableFriendDelivery(id)).toBe(true);
});


it.each(['legacy', 'journaled'] as const)(
  'retains delayed %s text under the existing chat and deduplication limits before a receipt',
  async mode => {
    const user = `HUR-FULL-${mode}`;
    const id = `delayed-${mode}`;
    const now = 32_000;
    const rows = Array.from({length:FRIEND_DM_MAX_PER_FRIEND},(_,n) => ({
      id:`current-${n}`, mine:false, ts:now-500+n, text:'previous message',
    }));
    useFriendChatStore.setState({
      chats:{[user]:rows},
      seen:Object.fromEntries(Array.from({length:2000},(_,n) => [`recent-${n}`,now])),
      receiveScopes:{},
      pendingReceipts:{},
    });
    const chat = useFriendChatStore.getState();
    const incoming = {id,mine:false,ts:now-1500,rxAt:now-1000,text:'delayed message'};
    const scope = mode==='journaled' ? 'verified-peer-scope' : undefined;
    if (scope) {
      expect(chat.commitJournaledText(user,incoming,{id,userId:user,receiveScope:scope,
        tries:0,nextAt:now+5000,until:now+10000,lastAt:now})).toBe(true);
    } else {
      chat.addReceivedText(user,incoming,now);
    }
    const saved = JSON.parse(mockSealedValue!).state;
    expect(saved.chats[user]).toHaveLength(FRIEND_DM_MAX_PER_FRIEND);
    expect(saved.chats[user].filter((row: {id:string}) => row.id===id)).toEqual([incoming]);
    expect(saved.chats[user].some((row: {id:string}) => row.id===rows.at(-1)!.id)).toBe(true);
    expect(Object.keys(saved.seen)).toHaveLength(2000);
    expect(await hasDurableFriendDelivery(id,scope)).toBe(true);
    if (scope) expect(saved.pendingReceipts[id]?.receiveScope).toBe(scope);
    const {useFriendChatStore:restored} = await restartWithDurableSnapshot();
    expect(restored.getState().chats[user]?.filter(row => row.id===id)).toEqual([incoming]);
  },
);

it.each(['legacy', 'journaled'] as const)('does not confirm %s text absent because its ID belongs to an outgoing row', async mode => {
  const user = `HUR-COLLISION-${mode}`;
  const id = `collision-${mode}`;
  useFriendChatStore.setState({seen:{},receiveScopes:{},pendingReceipts:{},chats:{[user]:[{id,mine:true,ts:4000,text:'existing outbound'}]}});
  const chat = useFriendChatStore.getState();
  const message = {id,mine:false,ts:4000,text:'different receive'};
  if (mode==='journaled') {
    expect(chat.commitJournaledText(user,message,{id,userId:user,receiveScope:'scope',
      tries:0,nextAt:9000,until:19000,lastAt:4001})).toBe(false);
  } else {
    chat.addReceivedText(user,message,4001);
  }
  expect(await hasDurableFriendDelivery(id)).toBe(false);
  expect(chat.chats[user]).toEqual([{id,mine:true,ts:4000,text:'existing outbound'}]);
});

it('does not write another snapshot when a completed handoff races a verified receipt', async () => {
  const user = 'HUR-LATE-HANDOFF';
  const id = 'already-confirmed-during-native-handoff';
  const chat = useFriendChatStore.getState();
  expect(stageOutgoing(chat,user,id)).toBe(true);
  chat.confirmDelivery(user,id);
  await Promise.resolve();
  mockWrite.mockClear();

  // The awaiting transport now returns and its retry tick attempts to update an already removed entry.
  for (let completion=0;completion<10;completion++) {
    chat.updateOutbox(id,{tries:2,nextAt:33+completion});
    chat.setStatus(user,id,'sent');
  }
  expect(mockWrite.mock.calls).toHaveLength(0);
  const {useFriendChatStore:restored} = await restartWithDurableSnapshot();
  expect(restored.getState().outbox[id]).toBeUndefined();
  expect(restored.getState().chats[user]?.find(row => row.id===id)?.st).toBe('delivered');
});

it('restores a legacy receipt intent after interruption immediately after the text snapshot', async () => {
  mockSealedValue = null;
  const fresh = await restartWithDurableSnapshot();
  const userId = 'HUR-ATOMIC-LEGACY-PEER';
  const message = { id:'proofsafe-legacy-text', mine:false, ts:15, text:'synthetic text' } as const;
  const receipt = { id:message.id, userId, tries:0, nextAt:20, until:90, lastAt:15 };
  mockWrite.mockClear().mockImplementationOnce((_,value) => { mockSealedValue = value; return true; });
  mockWrite.mockReturnValue(false);
  try {
    // Reflect.apply also lets this regression run on the original three-argument setter.
    Reflect.apply(fresh.useFriendChatStore.getState().addReceivedText, undefined, [userId,message,15,receipt]);
    const resumed = await restartWithDurableSnapshot();
    const state = resumed.useFriendChatStore.getState();
    expect(state.chats[userId]).toEqual([message]);
    expect(state.pendingReceipts[message.id]).toEqual(receipt);
    expect(state.seen[message.id]).toBe(15);
    expect(mockWrite).toHaveBeenCalledTimes(1);
    expect(await resumed.hasDurableFriendDelivery(message.id)).toBe(true);
  } finally {
    mockWrite.mockReset().mockImplementation((_,value) => { mockSealedValue = value; return true; });
  }
});
