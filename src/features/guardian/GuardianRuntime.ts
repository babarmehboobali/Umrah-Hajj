import * as Crypto from 'expo-crypto';
import { profileIdentity } from '@/engines/ProfileIdentity';
import type { RosterSigner } from '@/engines/RosterSyncBridge';
import type { RosterState } from '@/engines/RosterLog';
import { GUARDIAN_MANUAL_EMERGENCY_ENABLED, GUARDIAN_STATUS_V1_ENABLED } from '@/mesh/featureFlags';
import { enqueue, makeOutboxItem, OUTBOX_RULES, type OutboxItem } from '@/mesh/MeshProtocol';
import { loadAuthorizationGeneration, makeAuthorizationTag } from '@/engines/AuthorizationTag';
import { identityAuthorityFence } from '@/engines/IdentityRestoreJournal';
import { secureGetEncryptedItem, secureStorageStatus } from '@/store/secureKv';
import { useMeshLinkStore, MESH_LINK_STORAGE_KEY } from '@/store/useMeshLinkStore';
import {
  admitGuardian, guardianAction, guardianDigest, guardianEpoch, guardianStatus, GUARDIAN_TTL_MS,
  signGuardian, verifyGuardian, type GuardianKind, type GuardianPacket, type GuardianRecord,
} from './GuardianProtocol';

type Context = { group: string; self: string; peerKey: string; roster: RosterState; signer: RosterSigner };
type Channel = 'chat_ctrl' | 'sos';
type Body = { id: string } & Record<string, unknown>;
type Durable = { guardianRecords?: GuardianRecord[]; outbox?: OutboxItem[] };

const enabled = () => GUARDIAN_STATUS_V1_ENABLED || GUARDIAN_MANUAL_EMERGENCY_ENABLED;
const enabledKind = (kind: unknown) =>
  (GUARDIAN_STATUS_V1_ENABLED && guardianStatus(kind)) || (GUARDIAN_MANUAL_EMERGENCY_ENABLED && guardianAction(kind));

async function durableLink(): Promise<Durable | null> {
  try {
    const raw = await secureGetEncryptedItem(MESH_LINK_STORAGE_KEY);
    return raw ? JSON.parse(raw).state : null;
  } catch {
    return null;
  }
}

export async function durableGuardianThread(group: string, self: string, peerKey: string, now: number): Promise<GuardianRecord[]> {
  if (!enabled()) return [];
  const records = (await durableLink())?.guardianRecords;
  return Array.isArray(records) ? records.filter(row =>
    row.packet.group === group && row.packet.expires > now &&
    (row.mine ? row.packet.from === self && row.packet.to === peerKey :
      row.packet.from === peerKey && row.packet.to === self),
  ).sort((a, b) => b.packet.issued - a.packet.issued || b.packet.seq - a.packet.seq) : [];
}

export class GuardianRuntime {
  // The first exchange authenticates which roster key belongs to the selected verified account.
  private readonly probes = new Map<string, GuardianPacket>();
  private readonly bindings = new Map<string, GuardianPacket>();
  private readonly pending = new Set<string>();

  constructor(
    private readonly context: (peer: number) => Context | null,
    private readonly seal: (peer: number, packet: GuardianPacket, channel: Channel) => Body | undefined,
    private readonly emit: (channel: Channel, body: Body) => Promise<number>,
    private readonly allowResponse: (id: string, now: number) => boolean,
  ) {}

  private session(ctx: Context, epoch: string): string {
    return JSON.stringify([ctx.group, ctx.self, ctx.peerKey, epoch]);
  }

  private current(peer: number, ctx: Context, epoch: string): boolean {
    const actual = this.context(peer);
    return !!actual && actual.group === ctx.group && actual.self === ctx.self && actual.peerKey === ctx.peerKey &&
      actual.signer.publicKeyHex === ctx.signer.publicKeyHex && guardianEpoch(actual.group, actual.roster) === epoch;
  }

  private make(ctx: Context, epoch: string, type: GuardianPacket['type'], now: number,
    opts: { kind?: GuardianKind; seq?: number; reply?: string } = {}): GuardianPacket | null {
    return signGuardian({
      type, group: ctx.group, epoch, from: ctx.self, to: ctx.peerKey, id: Crypto.randomUUID(),
      issued: now, expires: now + GUARDIAN_TTL_MS, seq: opts.seq ?? 0, kind: opts.kind ?? null, reply: opts.reply ?? null,
    }, ctx.signer, value => profileIdentity.signDetached(value));
  }

  private async respond(peer: number, ctx: Context, packet: GuardianPacket, type: 'binding' | 'receipt', now: number) {
    if (packet.expires <= now || !this.current(peer, ctx, packet.epoch) || !this.allowResponse('guardian:' + packet.id, now)) return;
    const reply = this.make(ctx, packet.epoch, type, now, { reply: guardianDigest(packet) });
    const sealed = reply && this.seal(peer, reply, 'chat_ctrl');
    if (sealed) await this.emit('chat_ctrl', sealed);
  }

  async verifyMember(peer: number): Promise<boolean> {
    if (!enabled()) return false;
    const ctx = this.context(peer);
    const epoch = ctx && guardianEpoch(ctx.group, ctx.roster);
    if (!ctx || !epoch) return false;
    const now = Date.now();
    const session = this.session(ctx, epoch);
    const last = this.probes.get(session);
    if (last && now - last.issued < 5_000) return false;
    const probe = this.make(ctx, epoch, 'probe', now);
    const sealed = probe && this.seal(peer, probe, 'chat_ctrl');
    if (!probe || !sealed) return false;
    this.probes.set(session, probe);
    while (this.probes.size > 16) this.probes.delete(this.probes.keys().next().value!);
    return await this.emit('chat_ctrl', sealed) > 0;
  }

  async queue(peer: number, kind: GuardianKind): Promise<'queued' | 'verify-member' | 'unavailable'> {
    if (!enabledKind(kind) || secureStorageStatus().mode !== 'encrypted' || !useMeshLinkStore.persist.hasHydrated()) return 'unavailable';
    // A5 r6 final correction (owner decision 2026-12-08, item 1): the event is admitted under the authority open now and
    // tagged with its signer (this phone's profile key) and the durable authorization generation. A restore reserved, run
    // or recovered during the await below refuses it (nothing signed, recorded or queued).
    const authority = identityAuthorityFence();
    if ((await loadAuthorizationGeneration()) === null || !authority()) return 'unavailable';
    const ctx = this.context(peer);
    const epoch = ctx && guardianEpoch(ctx.group, ctx.roster);
    if (!ctx || !epoch) return 'unavailable';
    const now = Date.now();
    const member = this.bindings.get(this.session(ctx, epoch));
    if (!member || member.expires <= now || !ctx.roster.members[member.member]) return 'verify-member';
    const state = useMeshLinkStore.getState();
    const channel = guardianAction(kind) ? 'sos' : 'chat_ctrl';
    if ((state.outbox.length >= OUTBOX_RULES.maxItems &&
        (channel !== 'sos' || state.outbox.every(item => item.ch === 'sos'))) || state.outbox.some(item =>
      item.guardian && (item.recipients.includes(peer) || (item.ch === 'sos' && channel === 'sos')) &&
      item.expiresMs > now)) return 'unavailable';
    // Allocate the next sequence together with the encrypted event and outbox item.
    const seq = Math.max(now, ...state.guardianRecords.filter(row =>
      row.mine && row.packet.from === ctx.self && row.packet.group === ctx.group &&
      row.packet.to === ctx.peerKey && row.packet.epoch === epoch,
    ).map(row => row.packet.seq + 1));
    const packet = this.make(ctx, epoch, 'event', now, { seq, kind });
    const sealed = packet && this.seal(peer, packet, channel);
    if (!packet || !sealed) return 'unavailable';
    const row = { packet, peer, peerMember: member.member, mine: true };
    const records = admitGuardian(state.guardianRecords, row, now);
    if (!records) return 'unavailable';
    const auth = makeAuthorizationTag('profile', ctx.self);
    if (!auth || !authority()) return 'unavailable';
    const item: OutboxItem = { ...makeOutboxItem(packet.id, channel, JSON.stringify(sealed), [peer], now),
      guardian: true, expiresMs: packet.expires, protectedOp: 'guardian', auth };
    useMeshLinkStore.setState({ guardianRecords: records, outbox: enqueue(state.outbox, item) });
    return await this.retryAllowed(item) ? 'queued' : 'unavailable';
  }

  async retryAllowed(item: OutboxItem): Promise<boolean> {
    const peer = item.recipients[0];
    const ctx = peer && this.context(peer);
    if (!enabled() || !peer || !ctx || item.recipients.length !== 1 || item.expiresMs <= Date.now()) return false;
    const disk = await durableLink();
    const row = disk?.guardianRecords?.find(record => record.mine && !record.confirmed && record.peer === peer && record.packet.id === item.msgId);
    return !!row && enabledKind(row.packet.kind) && row.packet.group === ctx.group && row.packet.from === ctx.self &&
      row.packet.to === ctx.peerKey && !!ctx.roster.members[row.peerMember] && this.current(peer, ctx, row.packet.epoch) &&
      disk?.outbox?.some(stored => stored.msgId === item.msgId && stored.guardian && stored.body === item.body) === true;
  }

  async receive(peer: number, raw: unknown, id: string, channel: Channel, now: number) {
    if (!enabled() || secureStorageStatus().mode !== 'encrypted' || !useMeshLinkStore.persist.hasHydrated()) return;
    const ctx = this.context(peer);
    if (!ctx) return;
    const packet = verifyGuardian(raw, ctx.group, ctx.roster, ctx.peerKey, ctx.self, now,
      (data, signature, key) => profileIdentity.verifyDetached(data, signature, key));
    if (!packet || packet.id !== id) return;
    const session = this.session(ctx, packet.epoch);
    if (packet.type === 'probe') {
      if (channel === 'chat_ctrl') await this.respond(peer, ctx, packet, 'binding', now);
      return;
    }
    if (packet.type === 'binding') {
      const challenge = this.probes.get(session);
      if (channel !== 'chat_ctrl' || !challenge || challenge.expires <= now || packet.reply !== guardianDigest(challenge)) return;
      this.probes.delete(session);
      this.bindings.set(session, packet);
      while (this.bindings.size > 16) this.bindings.delete(this.bindings.keys().next().value!);
      return;
    }
    if (packet.type === 'receipt') {
      if (channel !== 'chat_ctrl') return;
      const state = useMeshLinkStore.getState();
      const row = state.guardianRecords.find(record => record.mine && !record.confirmed && record.peer === peer &&
        record.packet.group === ctx.group && record.packet.epoch === packet.epoch &&
        record.packet.from === ctx.self && record.packet.to === ctx.peerKey && record.peerMember === packet.member &&
        record.packet.expires > now && guardianDigest(record.packet) === packet.reply);
      if (!row || !this.current(peer, ctx, packet.epoch)) return;
      // Persist the verified recipient state and outbox removal in one existing encrypted snapshot.
      useMeshLinkStore.setState({
        guardianRecords: state.guardianRecords.map(record => record === row ? { ...record, confirmed: true } : record),
        outbox: state.outbox.filter(item => item.msgId !== row.packet.id),
      });
      if (!(await durableLink())?.guardianRecords?.some(record => record.packet.id === row.packet.id &&
          record.packet.from === ctx.self && record.confirmed) && this.current(peer, ctx, packet.epoch)) {
        const latest = useMeshLinkStore.getState();
        const original = state.outbox.find(item => item.msgId === row.packet.id);
        useMeshLinkStore.setState({
          guardianRecords: latest.guardianRecords.map(record => record.packet.id === row.packet.id &&
            record.packet.from === ctx.self ? row : record),
          ...(original && !latest.outbox.some(item => item.msgId === original.msgId) ? { outbox: [...latest.outbox, original] } : {}),
        });
      }
      return;
    }
    if (!enabledKind(packet.kind) || channel !== (guardianAction(packet.kind) ? 'sos' : 'chat_ctrl')) return;
    const ref = guardianDigest(packet);
    if (this.pending.size >= 16 || this.pending.has(ref)) return;
    this.pending.add(ref);
    try {
      const alreadyStored = (state: Durable | null) =>
        state?.guardianRecords?.some(record => !record.mine && guardianDigest(record.packet) === ref) === true;
      if (alreadyStored(useMeshLinkStore.getState()) && alreadyStored(await durableLink())) {
        await this.respond(peer, ctx, packet, 'receipt', Date.now());
        return;
      }
      if (!this.current(peer, ctx, packet.epoch)) return;
      const state = useMeshLinkStore.getState();
      const row = { packet, peer, peerMember: packet.member, mine: false };
      const records = admitGuardian(state.guardianRecords, row, now);
      if (!records) return;
      useMeshLinkStore.setState({ guardianRecords: records });
      if (alreadyStored(await durableLink())) {
        await this.respond(peer, ctx, packet, 'receipt', Date.now());
      }
    } finally {
      this.pending.delete(ref);
    }
  }
}
