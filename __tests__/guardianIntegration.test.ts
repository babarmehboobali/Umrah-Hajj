process.env.EXPO_PUBLIC_SMARTPATH_GUARDIAN_STATUS_V1 = '1';
process.env.EXPO_PUBLIC_SMARTPATH_GUARDIAN_MANUAL_EMERGENCY = '1';
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-battery', () => ({}));
jest.mock('expo-network', () => ({ getNetworkStateAsync: jest.fn(async () => ({ isConnected: false })) }), { virtual: true });
jest.mock('expo-constants', () => ({ __esModule: true, default: {} }), { virtual: true });
jest.mock('@modules/umrah-p2p-bridge', () => ({ UmrahP2PBridge: { isAvailable: () => false } }), { virtual: true });

const mockDisk = new Map<string, string>();
let mockFailure = false;
jest.mock('@/store/persistStorage', () => ({
  persistStateStorage: {
    getItem: async (name: string) => mockDisk.get(name) ?? null,
    setItem: async (name: string, value: string) => {
      if (!mockFailure) mockDisk.set(name, value);
      return !mockFailure;
    },
    removeItem: async (name: string) => { mockDisk.delete(name); },
  },
  registerPersistedStore: () => undefined,
}));
jest.mock('@/store/secureKv', () => ({
  secureGetEncryptedItem: async (name: string) => mockDisk.get(name) ?? null,
  secureStorageStatus: () => ({ mode: 'encrypted' }),
}));

import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { GuardianRuntime, durableGuardianThread } from '@/features/guardian/GuardianRuntime';
import { admitGuardian, guardianDigest, guardianEpoch, GUARDIAN_TTL_MS, signGuardian, verifyGuardian,
  type GuardianPacket } from '@/features/guardian/GuardianProtocol';
import { replayRosterLog, signRosterEvent } from '@/engines/RosterLog';
import { profileIdentity } from '@/engines/ProfileIdentity';
import { dueItems, makeOutboxItem } from '@/mesh/MeshProtocol';
import { MESH_LINK_STORAGE_KEY, useMeshLinkStore } from '@/store/useMeshLinkStore';

import '@/polyfills';
import { P2PMeshController } from '@/engines/P2PMeshBridge';
import { zeroTrustSecurity } from '@/engines/ZeroTrustSecurity';
import { rosterSyncBridge } from '@/engines/RosterSyncBridge';
import * as rosterIdentity from '@/engines/RosterIdentity';
import { directKeys } from '@/engines/DirectKeys';
import { useFriendsStore } from '@/store/useFriendsStore';
import { deriveDmKey, dmOpen, dmSeal, publicKeyFromPrivate } from '@/mesh/DirectCrypto';
import { GROUP_AUDIENCE, audiencePlaintext, openAudiencePlaintext } from '@/mesh/GroupAudience';
import { makeFrame, wireBindingFor, WIRE_BINDING_KEY, type MeshChannel, type WireFrame } from '@/mesh/MeshProtocol';

const group = 'synthetic-guardian-group';
const now = 1796560000000;
const pair = (byte: number) => {
  const seed = new Uint8Array(32).fill(byte);
  return { seed, privateKeyHex: bytesToHex(seed), publicKeyHex: bytesToHex(ed25519.getPublicKey(seed)) };
};
const [,a,b,memberA,memberB,outsider] = [0,1,2,3,4,5].map(pair) as ReturnType<typeof pair>[];
const sign = (identity: ReturnType<typeof pair>) => (data: string) => bytesToHex(ed25519.sign(utf8ToBytes(data), identity.seed));
const create = signRosterEvent({ gid: group, ver: 1, type: 'create', actor: memberA!.publicKeyHex, ts: now }, memberA!.privateKeyHex);
const add = signRosterEvent({ gid: group, ver: 2, type: 'add', actor: memberA!.publicKeyHex, subject: memberB!.publicKeyHex, ts: now }, memberA!.privateKeyHex);
const accepted = replayRosterLog(group, [create, add]);
const removed = replayRosterLog(group, [create, add, signRosterEvent({
  gid: group, ver: 3, type: 'remove', actor: memberA!.publicKeyHex, subject: memberB!.publicKeyHex, ts: now,
}, memberA!.privateKeyHex)]);
const epoch = guardianEpoch(group, accepted)!;
const local = 1107;
const peer = 2107;

function incoming(type: 'event' | 'binding' | 'receipt', opts: Partial<Parameters<typeof signGuardian>[0]> = {}) {
  return signGuardian({
    type, group, epoch, from: b!.publicKeyHex, to: a!.publicKeyHex,
    id: 'fixture-' + type, issued: now, expires: now + GUARDIAN_TTL_MS,
    seq: type === 'event' ? 1 : 0, kind: type === 'event' ? 'confirmed_safe' : null, reply: null,
    ...opts,
  }, memberB!, sign(b!))!;
}

function endpoint() {
  let roster = accepted;
  const emit = jest.fn(async (_channel: string, _body: { id: string; packet: GuardianPacket }) => 1);
  const runtime = new GuardianRuntime(
    id => id === peer && roster.members[memberA!.publicKeyHex] ? {
      group, self: a!.publicKeyHex, peerKey: b!.publicKeyHex, roster, signer: memberA!,
    } : null,
    (_id, packet) => ({ id: packet.id, packet }),
    emit as unknown as ConstructorParameters<typeof GuardianRuntime>[2],
    () => true,
  );
  const fromPeer = (packet: GuardianPacket, ch: 'chat_ctrl' | 'sos' = 'chat_ctrl') =>
    runtime.receive(peer, packet, packet.id, ch, now);
  return { runtime, emit, fromPeer, revoke: () => { roster = removed; } };
}

beforeEach(async () => {
  jest.spyOn(Date, 'now').mockReturnValue(now);
  jest.spyOn(profileIdentity, 'signDetached').mockImplementation(sign(a!));
  mockFailure = false;
  mockDisk.clear();
  useMeshLinkStore.setState({ guardianRecords: [], outbox: [], outboxGroupId: group });
  await useMeshLinkStore.persist.rehydrate();
});

afterEach(() => jest.restoreAllMocks());

it('validates real account and roster signatures, direction, roster binding and lifetime', () => {
  const event = incoming('event');
  const verify = (raw: unknown, roster = accepted, clock = now) =>
    verifyGuardian(raw, group, roster, b!.publicKeyHex, a!.publicKeyHex, clock,
      (data, signature, key) => profileIdentity.verifyDetached(data, signature, key));
  expect(verify(event)).toEqual(event);
  expect(verify({ ...event, seq: 2 })).toBeNull();
  expect(verify({ ...event, group: 'other-group' })).toBeNull();
  expect(verify({ ...event, v: 2 })).toBeNull();
  expect(verify({ ...event, to: outsider!.publicKeyHex })).toBeNull();
  expect(verify({ ...event, accountSig: 'ab'.repeat(64) })).toBeNull();
  expect(verify({ ...event, memberSig: 'ab'.repeat(64) })).toBeNull();
  expect(verify(event, accepted, event.expires)).toBeNull();
  expect(verify(event, removed)).toBeNull();
  expect(verify({ ...event, location: {} })).toBeNull();
});

it('holds a status receipt until the encrypted commit and handles duplicate and out-of-order events', async () => {
  const { emit, fromPeer } = endpoint();
  const latest = incoming('event', { seq: 4 });
  mockFailure = true;
  await fromPeer(latest);
  expect(emit).not.toHaveBeenCalled();
  mockFailure = false;
  await fromPeer(latest);
  expect(emit).toHaveBeenCalledTimes(1);
  await useMeshLinkStore.persist.rehydrate();
  await fromPeer(latest);
  await fromPeer(incoming('event', { id: 'fixture-late', seq: 2 }));
  await fromPeer(incoming('event', { id: 'fixture-collision', seq: 4 }));
  const rows = await durableGuardianThread(group, a!.publicKeyHex, b!.publicKeyHex, now);
  expect(rows.map(row => row.packet.seq)).toEqual([4, 2]);
  expect(emit).toHaveBeenCalledTimes(3);
  expect((await durableGuardianThread('other-group', a!.publicKeyHex, b!.publicKeyHex, now))).toHaveLength(0);
});

it('uses the existing SOS priority and commits only an exact recipient proof with the outbox removal', async () => {
  const { emit, runtime, fromPeer, revoke } = endpoint();
  expect(await runtime.queue(peer, 'medical')).toBe('verify-member');
  expect(await runtime.verifyMember(peer)).toBe(true);
  const probe = emit.mock.calls[0]![1].packet;
  await fromPeer(incoming('binding', { reply: 'ab'.repeat(32) }));
  expect(await runtime.queue(peer, 'medical')).toBe('verify-member');
  await fromPeer(incoming('binding', { reply: guardianDigest(probe) }));
  expect(await runtime.queue(peer, 'medical')).toBe('queued');
  const item = useMeshLinkStore.getState().outbox[0]!;
  const original = JSON.parse(item.body).packet;
  expect(item.ch).toBe('sos');
  const text = makeOutboxItem('ordinary', 'chat', '{}', [peer], now);
  expect(dueItems([text, item], now).map(i => i.msgId)).toEqual([item.msgId, text.msgId]);
  expect(await runtime.queue(peer, 'help')).toBe('unavailable');
  expect(await runtime.retryAllowed(item)).toBe(true);

  await fromPeer(incoming('receipt', { reply: 'ab'.repeat(32) }));
  expect(useMeshLinkStore.getState().outbox).toEqual([item]);
  const proof = incoming('receipt', { reply: guardianDigest(original) });
  mockFailure = true;
  await fromPeer(proof);
  expect(await runtime.retryAllowed(item)).toBe(true);
  expect(JSON.parse(mockDisk.get(MESH_LINK_STORAGE_KEY)!).state.guardianRecords[0].confirmed).toBeUndefined();
  mockFailure = false;
  await useMeshLinkStore.persist.rehydrate();
  await fromPeer(proof);
  expect((await durableGuardianThread(group, a!.publicKeyHex, b!.publicKeyHex, now))[0]?.confirmed).toBe(true);
  expect(useMeshLinkStore.getState().outbox).toHaveLength(0);
  await fromPeer(proof);
  expect(useMeshLinkStore.getState().guardianRecords).toHaveLength(1);
  revoke();
  expect(await runtime.retryAllowed(item)).toBe(false);
});

it('keeps manual action and derived safety states separate', async () => {
  const { emit, fromPeer } = endpoint();
  const event = incoming('event', { kind: 'help' });
  await fromPeer(event);
  expect(emit).not.toHaveBeenCalled();
  await fromPeer(event, 'sos');
  expect(emit).toHaveBeenCalledTimes(1);
  expect(incoming('event', { kind: 'checkin_overdue' as never })).toBeNull();
});
it('opens Guardian through normal addressed ingress and returns a private receipt after encrypted persistence', async () => {
  const ctl = new P2PMeshController() as any;
  const groupKeyBase64 = Buffer.alloc(32, 19).toString('base64');
  ctl.group = { groupId: group, groupName: 'Synthetic Guardian', groupKeyBase64 };
  ctl.running = true;
  ctl.profile = { memberId: local, displayName: 'Synthetic QA' };
  rosterSyncBridge.ingestEvents(group, [create, add]);
  jest.spyOn(rosterIdentity, 'getCachedRosterSigner').mockReturnValue(memberA!);
  jest.spyOn(profileIdentity, 'publicKeyHex').mockReturnValue(a!.publicKeyHex);
  const xA = new Uint8Array(32).fill(90), xB = new Uint8Array(32).fill(91);
  const pkA = publicKeyFromPrivate(xA), pkB = publicKeyFromPrivate(xB);
  const secret = deriveDmKey(xA, pkB, local, peer)!;
  await useFriendsStore.persist.rehydrate();
  useFriendsStore.setState({ friends: [{
    userId: 'guardian-peer', memberId: peer, verified: true, verifiedEd25519Hex: b!.publicKeyHex,
    ed25519PublicKeyHex: b!.publicKeyHex, x25519PublicKey: pkB,
  }] } as any);
  jest.spyOn(directKeys, 'open').mockImplementation((cipher, self, other, pub) => {
    const shared = deriveDmKey(xA, pub!, self, other);
    return shared ? dmOpen(cipher, shared) : null;
  });
  jest.spyOn(directKeys, 'seal').mockImplementation((text, self, other, pub) => {
    const shared = deriveDmKey(xA, pub!, self, other);
    return shared ? dmSeal(text, shared, new Uint8Array(12).fill(2)) : null;
  });
  const route = jest.spyOn(ctl.liveRouter, 'route').mockResolvedValue({ routes: [], meshLinks: 1 });
  const original = incoming('event', { kind: 'medical' });
  const inbound = { group, id: original.id, from: peer, to: local, kind: 'sos' as const };
  const send = async (contents: object, channel: MeshChannel = 'sos') => {
    const env = await zeroTrustSecurity.sealPayload(utf8ToBytes(JSON.stringify({
      ...contents, [WIRE_BINDING_KEY]: wireBindingFor(channel),
    })), groupKeyBase64, peer);
    await ctl.processFrame(makeFrame(env.nonceHex, peer, channel, env), 'synthetic-local-peer', 'ble');
  };
  // A member with the shared group key cannot get a receipt for an unsealed safety action.
  await send({ id: original.id, guardianPacket: original });
  expect(route).not.toHaveBeenCalled();
  const addressed = { id: original.id, to: local, audience: GROUP_AUDIENCE, groupScope: group,
    e2e: dmSeal(audiencePlaintext(inbound, { guardianPacket: original }), deriveDmKey(xB, pkA, peer, local)!, new Uint8Array(12).fill(1)) };
  await send(addressed);
  expect(route).toHaveBeenCalledTimes(1);
  const transport = route.mock.calls[0]![0] as WireFrame<Parameters<typeof zeroTrustSecurity.decryptVerified>[0]>;
  expect(transport.ch).toBe('chat_ctrl');
  const body = JSON.parse(new TextDecoder().decode(await zeroTrustSecurity.decryptVerified(transport.env, groupKeyBase64)));
  expect(JSON.stringify(body)).not.toContain(original.id);
  const reply = openAudiencePlaintext(dmOpen(body.e2e, secret)!,
    { group, id: body.id, from: local, to: peer, kind: 'chat_ctrl' })?.guardianPacket as GuardianPacket;
  expect(reply.type).toBe('receipt');
  expect(reply.reply).toBe(guardianDigest(original));
  expect((await durableGuardianThread(group, a!.publicKeyHex, b!.publicKeyHex, now))[0]?.packet.id).toBe(original.id);
  expect(useMeshLinkStore.getState().incomingSos).toEqual({});

  const privateControl = (id: string, content: object) => ({
    id, to: local, audience: GROUP_AUDIENCE, groupScope: group, e2e: dmSeal(audiencePlaintext(
      { group, id, from: peer, to: local, kind: 'chat_ctrl' }, content as Record<string, unknown>),
    secret, new Uint8Array(12).fill(id.length)),
  });
  expect(await ctl.verifyGuardianMember(peer)).toBe(true);
  const sentProbe = route.mock.calls[1]![0] as WireFrame<Parameters<typeof zeroTrustSecurity.decryptVerified>[0]>;
  const probeBody = JSON.parse(new TextDecoder().decode(await zeroTrustSecurity.decryptVerified(sentProbe.env, groupKeyBase64)));
  const probe = openAudiencePlaintext(dmOpen(probeBody.e2e, secret)!,
    { group, id: probeBody.id, from: local, to: peer, kind: 'chat_ctrl' })?.guardianPacket as GuardianPacket;
  const binding = incoming('binding', { reply: guardianDigest(probe) });
  await send(privateControl(binding.id, { guardianPacket: binding }), 'chat_ctrl');
  expect(await ctl.queueGuardian(peer, 'safe')).toBe('queued');
  const item = useMeshLinkStore.getState().outbox.find(row => row.guardian)!;
  await send({ id: 'shared-key-ack', for: [item.msgId], from: peer, name: 'Synthetic' }, 'ack');
  await send(privateControl('legacy-addressed-ack', { audienceAck: item.msgId }), 'chat_ctrl');
  expect(useMeshLinkStore.getState().outbox.find(row => row.msgId === item.msgId)?.ackedBy).toEqual([]);
  const outgoingBody = JSON.parse(item.body);
  const outgoing = openAudiencePlaintext(dmOpen(outgoingBody.e2e, secret)!,
    { group, id: outgoingBody.id, from: local, to: peer, kind: 'sos' })?.guardianPacket as GuardianPacket;
  const proof = incoming('receipt', { reply: guardianDigest(outgoing) });
  await send(privateControl(proof.id, { guardianPacket: proof }), 'chat_ctrl');
  expect(useMeshLinkStore.getState().outbox.find(row => row.msgId === item.msgId)).toBeUndefined();
  expect((await durableGuardianThread(group, a!.publicKeyHex, b!.publicKeyHex, now))
    .find(row => row.packet.id === item.msgId)?.confirmed).toBe(true);
});

it('bounds one verified sender without letting its status stream consume the emergency reserve', () => {
  let records = [] as NonNullable<ReturnType<typeof admitGuardian>>;
  for (let seq = 1; seq <= 8; seq++) {
    records = admitGuardian(records, { packet: incoming('event', { id: 'status-' + seq, seq }),
      peer, peerMember: memberB!.publicKeyHex, mine: false }, now)!;
  }
  expect(admitGuardian(records, { packet: incoming('event', { id: 'status-9', seq: 9 }),
    peer, peerMember: memberB!.publicKeyHex, mine: false }, now)).toBeNull();
  expect(admitGuardian(records, { packet: incoming('event', { id: 'emergency-9', seq: 9, kind: 'medical' }),
    peer, peerMember: memberB!.publicKeyHex, mine: false }, now)).toHaveLength(9);
});
