/**
 * A5 r6 final correction (Hajj), 2026-12-08 — owner decision "A5 old-backup groups and final corrections", items 1-5.
 *
 *  Q  (item 1, AUTH-03): a queued protected operation (admin delete signed with the roster key, Guardian event) carries
 *     its originating signer and the durable local authorization generation. At dequeue/retry and at the final transport
 *     handoff an item whose tag does not match the active signer + generation, or that has no tag (older build), is
 *     QUARANTINED (kept, inactive, visible) — never transmitted and never deleted. Plain chat and independent SOS keep
 *     their A4 behaviour.
 *  R  (item 2): roster changes created in memory that belong to a superseded identity (a restore committed and the
 *     roster signer active afterwards is another key) are withheld at the restore fence and then quarantined (in memory
 *     and durably); a delayed sync replay or a later roster persistence never carries them. A same-identity restore
 *     re-admits them (decision RS-2 behaviour kept).
 *  S  (item 4, AUTH-02): an admin delete that began before a restore and resumes after its commit makes no persistent
 *     change, no queue entry and no transport handoff.
 *  G  (item 3, GROUP-01): a group restored from a backup is inactive (no send, no admin action, no signing; SOS still
 *     works) until authenticated roster evidence arrives: an event signed by an authorized admin AFTER the restore whose
 *     replayed state includes this phone. A stale member's replay of the old log is not evidence.
 *  D  (item 5, DATA-01): counts before/after (queue + quarantine, messages, roster events).
 *
 * A restore commit is a real IdentityRestoreJournal transaction (note, journal, committed restore generation record,
 * mandatory consistency check registered by IdentityBackup) without identity slots: the durable authorization generation
 * and the in-process restore generation both advance. Labels: SIMULATED (Jest; production modules, platform simulated).
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
jest.mock('expo-battery', () => ({}));
jest.mock('expo-network', () => ({}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

import { generateRosterKeyPair, signRosterEvent, type RosterEvent } from '@/engines/RosterLog';

const mockA = generateRosterKeyPair();
const mockB = generateRosterKeyPair();
let mockSigner: { publicKeyHex: string; privateKeyHex: string } | null = mockA;
let mockEnsure: () => Promise<any> = async () => mockA;
jest.mock('@/engines/RosterIdentity', () => ({
  ...jest.requireActual('@/engines/RosterIdentity'),
  getCachedRosterSigner: () => mockSigner,
  ensureRosterIdentity: () => mockEnsure(),
}));

import { P2PMeshController } from '@/engines/P2PMeshBridge';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useMeshStore } from '@/store/useMeshStore';
import { makeOutboxItem } from '@/mesh/MeshProtocol';
import { rosterSyncBridge, setDefaultRosterSigner } from '@/engines/RosterSyncBridge';
import { persistRosterLog } from '@/engines/RosterIdentity';
import { secureGetItem } from '@/store/secureKv';
import * as journal from '@/engines/IdentityRestoreJournal';
import '@/engines/IdentityBackup'; // registers the mandatory restore consistency check and post applier

const GEN_RECORD = 'smartpath_identity_restore_generation_v1';
const ADMIN = 1001;
const MEMBER = 2002;
const GID = 'g-q';
const KEY = 'a2V5LXE=';

/** A restore commits (real journal transaction): durable generation record + in-process generation + authority epoch. */
async function restoreCommits() {
  const genBefore = await secureGetItem(GEN_RECORD);
  await journal.runRestoreTransaction([], { groups: [], profilePatch: null }, {
    beforeCommit: async () => undefined, applyPost: async () => undefined, revertPost: async () => undefined,
  });
  const genAfter = await secureGetItem(GEN_RECORD);
  if (genAfter === genBefore) throw new Error('restore generation did not advance');
}

function bridge(over: Record<string, unknown> = {}) {
  const sent: { ch: string; body: any; fence: unknown }[] = [];
  const fake: any = Object.assign(Object.create(P2PMeshController.prototype), {
    running: true, flushing: false, lastFlushMs: 0, localBatteryPct: 80,
    group: { groupId: GID, groupKeyBase64: KEY }, profile: { memberId: ADMIN, displayName: 'Admin' },
    isRelayOnly: () => false,
    newMsgId: (p: string) => `${p}-${Math.random().toString(36).slice(2)}`,
    buildChatBody: (id: string, content: Record<string, unknown>) => ({ body: { id, c: content }, e2e: false }),
    purgeDeletedMessage: () => undefined,
    guardian: { retryAllowed: async () => true },
    transmit: async (ch: string, body: any, _ack?: unknown, fence?: unknown) => {
      sent.push({ ch, body, fence });
      return 1;
    },
  }, over);
  return { fake, sent };
}

const quarantined = () => ((useMeshLinkStore.getState() as any).quarantinedOutbox ?? []) as any[];
const outboxIds = () => useMeshLinkStore.getState().outbox.map((i) => i.msgId);
const age = () => useMeshLinkStore.setState((s) => ({ outbox: s.outbox.map((i) => ({ ...i, lastSentMs: Date.now() - 120_000 })) }));

function seedMessage(id: string) {
  useMeshStore.setState({
    groups: [{ groupId: GID, groupName: 'Q', groupKeyBase64: KEY, admins: [ADMIN] } as any],
    activeGroupId: GID,
    group: { groupId: GID, groupName: 'Q', groupKeyBase64: KEY, admins: [ADMIN] } as any,
    messages: [{ id, senderId: MEMBER, senderName: 'm', type: 'text', text: 'hello', groupId: GID, timestampMs: Date.now() - 1000, hopCount: 0, verifiedSignature: true } as any],
  } as any);
}

beforeEach(() => {
  setDefaultRosterSigner(null);
  mockSigner = mockA;
  mockEnsure = async () => mockA;
  useMeshLinkStore.setState({ members: {}, outbox: [], deliveries: {}, outboxGroupId: GID, outboxByGroup: {}, mySos: null, quarantinedOutbox: [] } as never);
});

describe('Q (item 1, AUTH-03) queued protected operations are bound to their signer and authorization generation', () => {
  it('Q1 admin delete queued under A; a restore commits; the retry is not transmitted and the item is quarantined (kept)', async () => {
    seedMessage('m-q1');
    const { fake, sent } = bridge();
    expect(await (P2PMeshController.prototype as any).sendDeleteForEveryone.call(fake, 'm-q1')).toBe(true);
    expect(sent.length).toBe(1);
    const queued = useMeshLinkStore.getState().outbox.length;
    sent.length = 0;
    await restoreCommits();
    age();
    await P2PMeshController.prototype.flushOutbox.call(fake, false);
    const q = quarantined();
    console.log(`Q1 admin delete across a committed restore: retried=${sent.length} outbox=${outboxIds().length} quarantined=${q.length} reason=${q[0]?.reason}`);
    expect(sent.length).toBe(0);
    expect(outboxIds()).toEqual([]);
    expect(q.length).toBe(1);
    expect(q[0].item.body).toContain('asig');
    // DATA-01: nothing deleted (queue + quarantine = before).
    expect(outboxIds().length + q.length).toBe(queued);
  });

  it('Q2 identity changed (roster signer B now active) with the same generation: quarantined, not transmitted', async () => {
    seedMessage('m-q2');
    const { fake, sent } = bridge();
    expect(await (P2PMeshController.prototype as any).sendDeleteForEveryone.call(fake, 'm-q2')).toBe(true);
    sent.length = 0;
    mockSigner = mockB;
    age();
    await P2PMeshController.prototype.flushOutbox.call(fake, false);
    console.log(`Q2 admin delete with another active signer: retried=${sent.length} quarantined=${quarantined().length}`);
    expect(sent.length).toBe(0);
    expect(quarantined().length).toBe(1);
  });

  it('Q3 control: no restore, same signer: the retry is transmitted with a dispatch fence that is open', async () => {
    seedMessage('m-q3');
    const { fake, sent } = bridge();
    expect(await (P2PMeshController.prototype as any).sendDeleteForEveryone.call(fake, 'm-q3')).toBe(true);
    const first = sent[0]!;
    sent.length = 0;
    age();
    await P2PMeshController.prototype.flushOutbox.call(fake, false);
    console.log(`Q3 control retry: retried=${sent.length} firstFence=${typeof first.fence} retryFence=${typeof sent[0]?.fence} open=${typeof sent[0]?.fence === 'function' ? (sent[0]!.fence as () => boolean)() : 'n/a'}`);
    expect(sent.length).toBe(1);
    expect(quarantined().length).toBe(0);
    expect(typeof first.fence).toBe('function');
    expect(typeof sent[0]!.fence).toBe('function');
    expect((sent[0]!.fence as () => boolean)()).toBe(true);
  });

  it('Q4 final dispatch: a restore committing while the item is being sealed closes the fence handed to transport', async () => {
    seedMessage('m-q4');
    const { fake, sent } = bridge();
    expect(await (P2PMeshController.prototype as any).sendDeleteForEveryone.call(fake, 'm-q4')).toBe(true);
    sent.length = 0;
    age();
    let before: unknown = 'NO_FENCE';
    let after: unknown = 'NO_FENCE';
    fake.transmit = async (ch: string, body: any, _a?: unknown, fence?: () => boolean) => {
      sent.push({ ch, body, fence });
      if (typeof fence === 'function') before = fence();
      await restoreCommits();
      if (typeof fence === 'function') after = fence();
      return 0;
    };
    await P2PMeshController.prototype.flushOutbox.call(fake, false);
    console.log(`Q4 dispatch fence across a commit during sealing: before=${before} after=${after}`);
    expect(before).toBe(true);
    expect(after).toBe(false);
  });

  it('Q5 legacy untagged protected items (admin delete, Guardian) are quarantined; plain chat and independent SOS are sent', async () => {
    const now = Date.now() - 60_000;
    const st = useMeshLinkStore.getState();
    st.enqueueOutbox(makeOutboxItem('legacy-del', 'chat_ctrl', JSON.stringify({ id: 'legacy-del', c: { k: 'del', tid: 'x', gid: GID, apk: mockA.publicKeyHex, asig: 'ab' } }), [MEMBER], now));
    st.enqueueOutbox({ ...makeOutboxItem('legacy-g', 'chat_ctrl', JSON.stringify({ id: 'legacy-g' }), [MEMBER], now), guardian: true, expiresMs: Date.now() + 3600_000 });
    st.enqueueOutbox(makeOutboxItem('chat-1', 'chat', JSON.stringify({ id: 'chat-1', t: 'hi' }), [MEMBER], now));
    st.enqueueOutbox(makeOutboxItem('sos-1', 'sos', JSON.stringify({ id: 'sos-1' }), [MEMBER], now));
    useMeshLinkStore.setState({ mySos: { id: 'sos-1', seq: 1 } as any });
    const before = useMeshLinkStore.getState().outbox.length;
    const { fake, sent } = bridge();
    await P2PMeshController.prototype.flushOutbox.call(fake, false);
    const ids = sent.map((s) => s.body.id).sort();
    const q = quarantined().map((x) => x.item.msgId).sort();
    console.log(`Q5 legacy queue: sent=${ids.join(',')} quarantined=${q.join(',')}`);
    expect(ids).toEqual(['chat-1', 'sos-1']);
    expect(q).toEqual(['legacy-del', 'legacy-g']);
    expect(outboxIds().length + quarantined().length).toBe(before);
  });
});

describe('S (item 4, AUTH-02) an admin delete suspended across a restore commit changes nothing', () => {
  it('S1 suspended while obtaining the roster signer: no local delete, no queue entry, no transport', async () => {
    seedMessage('m-s1');
    mockSigner = null;
    let resolveEnsure!: (s: any) => void;
    let entered = false;
    mockEnsure = () => { entered = true; return new Promise((r) => (resolveEnsure = r)); };
    const { fake, sent } = bridge();
    const deleting = (P2PMeshController.prototype as any).sendDeleteForEveryone.call(fake, 'm-s1');
    for (let i = 0; i < 50 && !entered; i++) await Promise.resolve();
    expect(entered).toBe(true);
    await restoreCommits();
    resolveEnsure(mockA);
    const result = await deleting;
    const msg = useMeshStore.getState().messages.find((m) => m.id === 'm-s1') as any;
    console.log(`S1 admin delete suspended across commit: result=${result} deletedForAll=${!!msg?.deletedForAll} outbox=${outboxIds().length} sent=${sent.length}`);
    expect(result).toBe(false);
    expect(!!msg?.deletedForAll).toBe(false);
    expect(msg?.text).toBe('hello');
    expect(outboxIds()).toEqual([]);
    expect(sent.length).toBe(0);
  });
});

describe('R (item 2) roster changes of a superseded authority are quarantined at the restore fence', () => {
  const ev = (gid: string) => rosterSyncBridge.getEventLog(gid).map((e) => e.type);
  const diskLog = async (gid: string) => JSON.parse((await secureGetItem(`umrah_roster_log_v11_2:${gid}`)) ?? '[]') as RosterEvent[];
  const durableQuarantine = () => {
    const out: any[] = [];
    for (const rows of ((globalThis as any).__jestSqlCipherRows ?? new Map()).values()) {
      for (const [k, v] of rows) if (String(k).startsWith('smartpath_roster_quarantine_v1_')) out.push(JSON.parse(String(v)));
    }
    return out;
  };

  it('R1 an unpersisted own change of identity A: withheld at the commit, quarantined once identity B is active, never replayed or persisted', async () => {
    const gid = 'g-r1';
    rosterSyncBridge.createGroupRoster(gid, 'R1', { signer: mockA });
    await persistRosterLog(gid);
    rosterSyncBridge.createAdminAddEvent(gid, mockB.publicKeyHex, { signer: mockA });
    expect(ev(gid)).toEqual(['create', 'add']);
    await restoreCommits();
    const withheld = ev(gid);
    setDefaultRosterSigner(mockB); // the restored identity's roster signer is loaded
    const live = ev(gid);
    const q = ((rosterSyncBridge as any).quarantinedOwnEvents?.() ?? []).filter((x: any) => x.gid === gid);
    // A delayed sync replay sends exactly getEventLog (P2PMeshBridge hello handler); a later persist writes exportEvents.
    const replay: RosterEvent[] = [];
    const { fake } = bridge({ transmit: async (_c: string, body: any) => { replay.push(...body.events); return 1; } });
    await P2PMeshController.prototype.broadcastRosterEvents.call(fake, gid, rosterSyncBridge.getEventLog(gid));
    await persistRosterLog(gid);
    const disk = (await diskLog(gid)).map((e) => e.type);
    const dq = durableQuarantine().filter((r) => r.gid === gid);
    console.log(`R1 superseded own roster event: afterCommit=${withheld.join(',')} live=${live.join(',')} quarantined=${q.length} replay=${replay.map((e) => e.type).join(',')} disk=${disk.join(',')} durableQuarantine=${dq.length}`);
    expect(withheld).toEqual(['create']);
    expect(live).toEqual(['create']);
    expect(rosterSyncBridge.getRosterState(gid)?.members[mockB.publicKeyHex]).toBeUndefined();
    expect(q.length).toBe(1);
    expect(q[0].event.type).toBe('add');
    expect(replay.map((e) => e.type)).toEqual(['create']);
    expect(disk).toEqual(['create']);
    expect(dq.length).toBe(1);
    expect(dq[0].events.map((e: RosterEvent) => e.type)).toEqual(['add']);
  });

  it('R2 the fence closes while the roster log is being written: the superseded event does not stay on disk; it is quarantined', async () => {
    const gid = 'g-r2';
    rosterSyncBridge.createGroupRoster(gid, 'R2', { signer: mockA });
    await persistRosterLog(gid);
    rosterSyncBridge.createAdminAddEvent(gid, mockB.publicKeyHex, { signer: mockA });
    const writing = persistRosterLog(gid);
    const committing = restoreCommits();
    await writing;
    await committing;
    setDefaultRosterSigner(mockB);
    await persistRosterLog(gid);
    const disk = (await diskLog(gid)).map((e) => e.type);
    const dq = durableQuarantine().filter((r) => r.gid === gid);
    console.log(`R2 fence closed during the roster write: disk=${disk.join(',')} live=${ev(gid).join(',')} durableQuarantine=${dq.length}`);
    expect(disk).toEqual(['create']);
    expect(ev(gid)).toEqual(['create']);
    expect(dq.length).toBe(1);
  });

  it('R0 control: a restore reservation released without a transaction (identity not superseded) quarantines nothing', async () => {
    const gid = 'g-r0';
    rosterSyncBridge.createGroupRoster(gid, 'R0', { signer: mockA });
    rosterSyncBridge.createAdminAddEvent(gid, mockB.publicKeyHex, { signer: mockA });
    const release = await journal.reserveIdentityRestore();
    release();
    console.log(`R0 canceled restore: live=${ev(gid).join(',')}`);
    expect(ev(gid)).toEqual(['create', 'add']);
  });

  it('R4 control: a same-identity restore (signer A active again) re-admits the unpersisted own change; nothing quarantined', async () => {
    const gid = 'g-r4';
    rosterSyncBridge.createGroupRoster(gid, 'R4', { signer: mockA });
    rosterSyncBridge.createAdminAddEvent(gid, mockB.publicKeyHex, { signer: mockA });
    const qBefore = rosterSyncBridge.quarantinedOwnEvents().length;
    await restoreCommits();
    const during = ev(gid);
    setDefaultRosterSigner(mockA);
    const after = ev(gid);
    console.log(`R4 same-identity restore: afterCommit=${during.join(',')} signerA=${after.join(',')} newlyQuarantined=${rosterSyncBridge.quarantinedOwnEvents().length - qBefore}`);
    expect(during).toEqual([]);
    expect(after).toEqual(['create', 'add']);
    expect(rosterSyncBridge.quarantinedOwnEvents().length).toBe(qBefore);
  });

  it('R3 control (DATA-01): roster events persisted under an open authority stay after a restore (nothing removed)', async () => {
    const gid = 'g-r3';
    rosterSyncBridge.createGroupRoster(gid, 'R3', { signer: mockA });
    rosterSyncBridge.createAdminAddEvent(gid, mockB.publicKeyHex, { signer: mockA });
    await persistRosterLog(gid);
    const before = ev(gid).length;
    await restoreCommits();
    await persistRosterLog(gid);
    console.log(`R3 persisted roster events across a restore: before=${before} live=${ev(gid).length} disk=${(await diskLog(gid)).length}`);
    expect(ev(gid)).toEqual(['create', 'add']);
    expect((await diskLog(gid)).length).toBe(before);
  });
});

describe('G (item 3, GROUP-01) a group restored from a backup stays inactive until authenticated evidence', () => {
  const T = Date.now() - 10_000;
  const leader = generateRosterKeyPair();
  const stale = generateRosterKeyPair();
  const sign = (e: Omit<RosterEvent, 'sig'>, priv: string) => signRosterEvent(e, priv);
  const pendingGroup = (gid: string) => ({
    groupId: gid, groupName: gid, groupKeyBase64: KEY, admins: [ADMIN],
    restoreVerification: { state: 'pending', restoredAtMs: T },
  });
  const verification = (gid: string) => (useMeshStore.getState().groups.find((g) => g.groupId === gid) as any)?.restoreVerification;
  const oldLog = (gid: string): RosterEvent[] => [
    sign({ gid, ver: 1, type: 'create', actor: leader.publicKeyHex, name: gid, role: 'group_leader', keyVer: 1, ts: T - 5000 }, leader.privateKeyHex),
    sign({ gid, ver: 2, type: 'add', actor: leader.publicKeyHex, subject: mockA.publicKeyHex, role: 'pilgrim', ts: T - 4000 }, leader.privateKeyHex),
    sign({ gid, ver: 3, type: 'add', actor: leader.publicKeyHex, subject: stale.publicKeyHex, role: 'pilgrim', ts: T - 3000 }, leader.privateKeyHex),
  ];
  const incoming = (gid: string, events: RosterEvent[]) => {
    const { fake } = bridge({ group: { groupId: gid, groupKeyBase64: KEY }, callbacks: { onMessageReceived: () => undefined } });
    return (P2PMeshController.prototype as any).handleIncomingRosterEvents.call(fake, gid, events, MEMBER, 1, Date.now());
  };

  it('G1 a stale member\'s replay of the old log and a non-admin\'s fresh event are not evidence; the group stays inactive', async () => {
    const gid = 'g-old-1';
    useMeshStore.setState({ groups: [pendingGroup(gid) as any], activeGroupId: gid } as any);
    await incoming(gid, oldLog(gid));
    const afterStale = verification(gid)?.state;
    await incoming(gid, [sign({ gid, ver: 4, type: 'add', actor: stale.publicKeyHex, subject: mockA.publicKeyHex, role: 'pilgrim', ts: Date.now() }, stale.privateKeyHex)]);
    const afterMember = verification(gid)?.state;
    console.log(`G1 evidence rejected: afterStaleReplay=${afterStale} afterNonAdminFreshEvent=${afterMember}`);
    expect(afterStale).toBe('pending');
    expect(afterMember).toBe('pending');
  });

  it('G2 an authorized admin event signed after the restore, whose state includes this phone, activates the group', async () => {
    const gid = 'g-old-2';
    useMeshStore.setState({ groups: [pendingGroup(gid) as any], activeGroupId: gid } as any);
    await incoming(gid, [...oldLog(gid), sign({ gid, ver: 4, type: 'add', actor: leader.publicKeyHex, subject: mockA.publicKeyHex, role: 'pilgrim', ts: Date.now() }, leader.privateKeyHex)]);
    const v = verification(gid);
    console.log(`G2 admin confirmation after restore: state=${v?.state} evidence=${JSON.stringify(v?.evidence ?? null)}`);
    expect(v?.state).toBe('verified');
    expect(v?.evidence?.actor).toBe(leader.publicKeyHex);
  });

  it('G3 removed after the restore by an admin: stays inactive (no auto-activation with a warning)', async () => {
    const gid = 'g-old-3';
    useMeshStore.setState({ groups: [pendingGroup(gid) as any], activeGroupId: gid } as any);
    await incoming(gid, [...oldLog(gid), sign({ gid, ver: 4, type: 'remove', actor: leader.publicKeyHex, subject: mockA.publicKeyHex, ts: Date.now() }, leader.privateKeyHex)]);
    console.log(`G3 removed after restore: state=${verification(gid)?.state}`);
    expect(verification(gid)?.state).toBe('pending');
  });

  it('G4 while inactive: chat is not queued or sent, an admin delete is refused, Guardian has no context; SOS is still sent', async () => {
    const gid = 'g-old-4';
    useMeshStore.setState({
      groups: [pendingGroup(gid) as any], activeGroupId: gid, group: pendingGroup(gid) as any,
      messages: [{ id: 'm-g4', senderId: MEMBER, senderName: 'm', type: 'text', text: 'x', groupId: gid, timestampMs: Date.now() - 1000, hopCount: 0, verifiedSignature: true } as any],
    } as any);
    useMeshLinkStore.setState({ outboxGroupId: gid } as never);
    const routed: string[] = [];
    const { fake } = bridge({
      group: { groupId: gid, groupKeyBase64: KEY },
      transmit: P2PMeshController.prototype['transmit' as keyof P2PMeshController],
      liveRouter: { route: async (frame: any) => { routed.push(frame.ch); return { meshLinks: 1, routes: ['mesh'] }; } },
      seenFrames: { add: () => undefined }, historyCache: { add: () => undefined },
      frameAckIds: new Map(), frameMsgIds: new Map(), lastRadioTrafficAt: 0,
    });
    const chatLinks = await (P2PMeshController.prototype as any).sendReliable.call(fake, 'chat', { id: 'c-g4', t: 'hi' });
    const queuedChat = outboxIds().includes('c-g4');
    const del = await (P2PMeshController.prototype as any).sendDeleteForEveryone.call(fake, 'm-g4');
    const guardianCtx = (P2PMeshController.prototype as any).guardianContext.call(Object.assign(fake, { privateGroupPeerKey: () => 'k' }), MEMBER);
    useMeshLinkStore.setState({ mySos: { id: 'sos-g4', seq: 1 } as any });
    await (P2PMeshController.prototype as any).sendReliable.call(fake, 'sos', { id: 'sos-g4' });
    console.log(`G4 inactive restored group: chatLinks=${chatLinks} chatQueued=${queuedChat} adminDelete=${del} guardianCtx=${guardianCtx === null ? 'null' : 'present'} routed=${routed.join(',')}`);
    expect(chatLinks).toBe(0);
    expect(queuedChat).toBe(false);
    expect(del).toBe(false);
    expect(guardianCtx).toBeNull();
    expect(routed).toEqual(['sos']);
  });
});
