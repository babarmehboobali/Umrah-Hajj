/**
 * 1.1.3 rich chat engine: polls, pin-for-everyone, view-once photos, live location, stickers, video/documents over
 * fast links, 24 h statuses, block filter. Effects only — every decision lives in the pure modules
 * `src/mesh/ChatRich.ts` and `src/mesh/bulkMedia.ts` (unit-tested).
 *
 * It talks to the mesh only through `RichBridgePort` (implemented by P2PMeshBridge), so mesh routing and crypto stay
 * untouched: content goes out on the existing `chat` channel (with fallback text), controls on `chat_ctrl`, and big
 * media chunks on the native fast-only `live` channel.
 */
import * as Crypto from 'expo-crypto';
import type { MeshGroup, MeshMessage } from '@/types';
import { smazCompress } from './SmazCodec';
import { bytesToBase64 } from './BeaconProtocol';
import { mediaStore } from './MediaStore';
import { useMeshStore } from '@/store/useMeshStore';
import { useChatStore } from '@/store/useChatStore';
import { useStatusStore } from '@/store/useStatusStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { isBlocked, useChatPrefsStore } from '@/store/useChatPrefsStore';
import { useAppStore } from '@/store/useAppStore';
import { bulkAllowed } from '@/features/hypermesh/continuity';
import { freeDiskBytes, hasRoomForBulk } from '@/features/files/storageGuard';

/**
 * §99 step 3, A8 (U006): the group bulk stream (videos, documents) waits while continuity mode is on, while an SOS is
 * active (own or a member's), or below 15 % battery with the battery saver on. Text, voice notes, photos, location and
 * SOS never use this lane. A stream that waited is sent later when the receiver asks for the file again (mreq).
 */
function bulkStreamAllowed(): boolean {
  const app = useAppStore.getState();
  const mesh = useMeshStore.getState();
  return bulkAllowed({ continuity: app.continuityMode === true, sos: mesh.isSosActive || Object.values(mesh.peers).some((p) => p.isSos), batteryPct: app.localBatteryPct, saver: app.batterySaverEnabled !== false });
}
import {
  LIVE_MAX_MS,
  LIVE_UPDATE_EVERY_MS,
  RICH_VERSION,
  applyBallot,
  bulkFallbackText,
  canApplyLiveUpdate,
  canApplyPin,
  canReportViewOnceOpened,
  isLiveShareAlreadyEnded,
  isViewOnceOpenedForAnotherSender,
  isLiveActive,
  isStatusFresh,
  normaliseBallot,
  parseBulkMeta,
  parseLiveMeta,
  parsePollMeta,
  parseRichCtrl,
  parseStickerId,
  parseViewOnce,
  pollFallbackText,
  shouldServeMediaRequest,
  type PollMeta,
  type RichCtrl,
} from '@/mesh/ChatRich';
import {
  BULK_MAX_BYTES,
  BulkAssembler,
  b64ToBytes,
  bytesToB64,
  chunkBulk,
  chunksForResume,
  isAssembled,
  isBulkChunk,
  makeBulkResume,
  openBulk,
  parseBulkResume,
  safeExtension,
  sealBulk,
  type BulkResumeRequest,
} from '@/mesh/bulkMedia';

type ReplyTo = { id: string; senderName: string; preview: string };
export interface RichSendOpts {
  to?: number;
  replyTo?: ReplyTo;
}

export interface RichBridgePort {
  selfId(): number;
  selfName(): string;
  group(): MeshGroup | null;
  isRunning(): boolean;
  newId(prefix: string): string;
  buildChatBody(id: string, content: Record<string, unknown>, to?: number, kind?: 'chat_ctrl'): { body: Record<string, unknown> & { id: string }; e2e: boolean } | null;
  localBase(id: string, type: MeshMessage['type'], to: number | undefined, e2e: boolean, replyTo?: ReplyTo): MeshMessage;
  emitLocal(msg: MeshMessage): void;
  sendReliable(ch: 'chat' | 'chat_ctrl', body: Record<string, unknown> & { id: string }, to?: number): Promise<number>;
  transmit(ch: 'chat_ctrl', body: Record<string, unknown>): Promise<number>;
  sendLive(body: unknown): Promise<number>;
  hasFastLink(): Promise<boolean>;
  quickLocation(): Promise<{ lat: number; lng: number } | null>;
  kidAllows(from: number, ch: string): boolean;
  kidMode(): boolean;
}

const BLOCKABLE_CHANNELS = new Set(['chat', 'chat_ctrl', 'voice', 'photo', 'typing', 'media_hd']);
const CHUNK_PAUSE_MS = 20;
/**
 * §99 step 3, A11 (U032): while an SOS (own or a member's), continuity mode or low battery holds the bulk lane, a
 * running stream waits between chunks, checking every second. After 90 s it gives up, before the receiver's 2-minute
 * assembly window ends, so the receiver can ask again for the missing chunks (A13 resume).
 */
const BULK_YIELD_POLL_MS = 1_000;
const BULK_YIELD_MAX_MS = 90_000;
/** A13 (U023): a resume asks for at most this many chunks (makeBulkResume's cap); more missing = full stream. */
const BULK_RESUME_MAX = 64;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function msgById(id: string): MeshMessage | undefined {
  return useMeshStore.getState().messages.find((m) => m.id === id);
}

function fallbackContent(text: string): Record<string, unknown> {
  return { smazB64: bytesToBase64(smazCompress(text)), origBytes: new TextEncoder().encode(text).length, rv: RICH_VERSION };
}

class RichChatEngine {
  private port: RichBridgePort | null = null;
  private assembler = new BulkAssembler();
  private pendingBlobs = new Map<string, { from: number; blobB64: string }>();
  private liveTimers = new Map<string, ReturnType<typeof setInterval>>();
  private servedMs = new Map<string, number>();
  private sendingBulk = new Set<string>();
  /** A19 (U027): receiver storage verdict per incoming bulk message ('pending' while the async check runs). */
  private bulkRoom = new Map<string, 'ok' | 'low' | 'pending'>();

  attach(port: RichBridgePort): void {
    this.port = port;
  }

  private p(): RichBridgePort | null {
    return this.port && this.port.group() ? this.port : null;
  }

  /** Kid mode: live location only to a parent-approved person in a 1:1 chat, never to a whole group. */
  liveLocationAllowed(to?: number): boolean {
    const p = this.port;
    if (!p || !p.kidMode()) return true;
    return to !== undefined && p.kidAllows(to, 'chat');
  }

  // ------------------------------------------------------------ block filter
  isBlockedSender(from: number, ch: string): boolean {
    if (!BLOCKABLE_CHANNELS.has(ch)) return false;
    const gid = this.port?.group()?.groupId;
    return isBlocked(useChatPrefsStore.getState().blocked, gid, from);
  }

  // ------------------------------------------------------------ polls
  async sendPoll(poll: PollMeta, opts: RichSendOpts = {}): Promise<MeshMessage | null> {
    const p = this.p();
    const clean = parsePollMeta(poll);
    if (!p || !clean) return null;
    const id = p.newId('poll');
    const content: Record<string, unknown> = { ...fallbackContent(pollFallbackText(clean)), poll: clean };
    if (opts.replyTo) content.re = opts.replyTo;
    const addressed = p.buildChatBody(id, content, opts.to);
    if (!addressed) return null;
    const { body, e2e } = addressed;
    const local: MeshMessage = { ...p.localBase(id, 'text', opts.to, e2e, opts.replyTo), text: pollFallbackText(clean), poll: { ...clean, votes: {} } };
    p.emitLocal(local);
    await p.sendReliable('chat', body, opts.to);
    return local;
  }

  async vote(pollMsgId: string, choices: number[]): Promise<boolean> {
    const p = this.p();
    const orig = msgById(pollMsgId);
    if (!p || !orig?.poll || orig.deletedForAll) return false;
    const ballot = normaliseBallot(choices, orig.poll.o.length, !!orig.poll.multi);
    if (!ballot) return false;
    useMeshStore.getState().updateMessage(pollMsgId, { poll: { ...orig.poll, votes: applyBallot(orig.poll.votes, p.selfId(), ballot) } });
    const destination = orig.toId === undefined ? undefined : orig.senderId === p.selfId() ? orig.toId : orig.senderId;
    const addressed = p.buildChatBody(p.newId('ctrl'), { k: 'vote', tid: pollMsgId, ch: ballot, at: Date.now(), rv: RICH_VERSION }, destination, 'chat_ctrl');
    if (!addressed) return false;
    const { body } = addressed;
    await p.sendReliable('chat_ctrl', body, destination);
    return true;
  }

  // ------------------------------------------------------------ pin for everyone
  canPinForAll(m: MeshMessage): boolean {
    const p = this.port;
    if (!p) return false;
    const g = useMeshStore.getState().groups.find((x) => x.groupId === m.groupId) ?? p.group();
    return canApplyPin({ isGroup: m.toId === undefined, admins: g?.admins, participants: m.toId !== undefined ? [m.senderId, m.toId] : undefined }, p.selfId());
  }

  async pinForAll(m: MeshMessage, remove: boolean): Promise<boolean> {
    const p = this.p();
    if (!p || !this.canPinForAll(m)) return false;
    this.applyPin(m, p.selfId(), remove);
    const addressed = p.buildChatBody(p.newId('ctrl'), remove ? { k: 'pin', tid: m.id, rm: true, at: Date.now(), rv: RICH_VERSION } : { k: 'pin', tid: m.id, at: Date.now(), rv: RICH_VERSION }, m.toId, 'chat_ctrl');
    if (!addressed) return false;
    const { body } = addressed;
    await p.sendReliable('chat_ctrl', body, m.toId);
    return true;
  }

  private applyPin(m: MeshMessage, by: number, remove: boolean): void {
    const thread = m.thread ?? 'group';
    const chat = useChatStore.getState();
    if (remove) {
      if (chat.pinnedByThread[thread] === m.id) chat.unpinMessage(thread);
      useMeshStore.getState().updateMessage(m.id, { pinnedBy: undefined });
    } else {
      chat.pinMessage(thread, m.id);
      useMeshStore.getState().updateMessage(m.id, { pinnedBy: by });
    }
  }

  // ------------------------------------------------------------ view once
  async sendViewOnce(jpegB64: string, w: number, h: number, opts: RichSendOpts & { hint: string }): Promise<MeshMessage | null> {
    const p = this.p();
    const vo = parseViewOnce({ b64: jpegB64, w, h });
    if (!p || !vo) return null;
    const id = p.newId('vo');
    const fallback = `🔥 📷 ×1\n${opts.hint}`;
    const content: Record<string, unknown> = { ...fallbackContent(fallback), vo };
    const addressed = p.buildChatBody(id, content, opts.to);
    if (!addressed) return null;
    const { body, e2e } = addressed;
    // The sender never keeps the picture (WhatsApp behaviour); only the "opened" state is tracked.
    const local: MeshMessage = { ...p.localBase(id, 'photo', opts.to, e2e), text: undefined, viewOnce: { w: vo.w, h: vo.h } };
    p.emitLocal(local);
    await p.sendReliable('chat', body, opts.to);
    return local;
  }

  /** Called when the recipient closes the viewer: wipe the file for good and tell the sender. */
  async markViewOnceOpened(m: MeshMessage): Promise<void> {
    const p = this.port;
    if (!p || !m.viewOnce || m.senderId === p.selfId()) return;
    if (m.viewOnce.uri) await mediaStore.remove(m.viewOnce.uri);
    useMeshStore.getState().updateMessage(m.id, { viewOnce: { w: m.viewOnce.w, h: m.viewOnce.h, openedAtMs: Date.now() } });
    if (!p.group()) return;
    const addressed = p.buildChatBody(p.newId('ctrl'), { k: 'vo_open', tid: m.id, at: Date.now(), rv: RICH_VERSION }, m.toId !== undefined ? m.senderId : undefined, 'chat_ctrl');
    if (!addressed) return;
    const { body } = addressed;
    await p.sendReliable('chat_ctrl', body, m.toId !== undefined ? m.senderId : undefined);
  }

  // ------------------------------------------------------------ stickers
  async sendSticker(id: string, art: string, opts: RichSendOpts = {}): Promise<MeshMessage | null> {
    const p = this.p();
    const stk = parseStickerId(id);
    if (!p || !stk) return null;
    const mid = p.newId('stk');
    const content: Record<string, unknown> = { ...fallbackContent(art), stk };
    if (opts.replyTo) content.re = opts.replyTo;
    const addressed = p.buildChatBody(mid, content, opts.to);
    if (!addressed) return null;
    const { body, e2e } = addressed;
    const local: MeshMessage = { ...p.localBase(mid, 'text', opts.to, e2e, opts.replyTo), text: art, sticker: stk };
    p.emitLocal(local);
    await p.sendReliable('chat', body, opts.to);
    return local;
  }

  // ------------------------------------------------------------ live location
  async startLiveLocation(durationMs: number, opts: RichSendOpts & { label: string }): Promise<MeshMessage | 'no_location' | null> {
    const p = this.p();
    if (!p) return null;
    if (!this.liveLocationAllowed(opts.to)) return null; // Kid mode: defence in depth (UI checks first)
    const pos = await p.quickLocation();
    if (!pos) return 'no_location';
    const now = Date.now();
    const until = now + Math.min(Math.max(60_000, durationMs), LIVE_MAX_MS);
    const id = p.newId('live');
    const label = opts.label.slice(0, 120);
    const text = `📍 ${label}`;
    // `loc` keeps older versions useful: they show a normal location pin for the start point.
    const content: Record<string, unknown> = { ...fallbackContent(text), loc: { lat: pos.lat, lng: pos.lng, label }, live: { until } };
    const addressed = p.buildChatBody(id, content, opts.to);
    if (!addressed) return null;
    const { body, e2e } = addressed;
    const local: MeshMessage = {
      ...p.localBase(id, 'text', opts.to, e2e),
      text,
      location: { lat: pos.lat, lng: pos.lng, label },
      live: { until, lat: pos.lat, lng: pos.lng, updatedMs: now },
    };
    p.emitLocal(local);
    await p.sendReliable('chat', body, opts.to);
    this.scheduleLive(id);
    return local;
  }

  async stopLiveLocation(msgId: string): Promise<void> {
    const p = this.port;
    const timer = this.liveTimers.get(msgId);
    if (timer) clearInterval(timer);
    this.liveTimers.delete(msgId);
    const m = msgById(msgId);
    if (!p || !m?.live || m.senderId !== p.selfId()) return;
    useMeshStore.getState().updateMessage(msgId, { live: { ...m.live, ended: true } });
    if (!p.group()) return;
    const addressed = p.buildChatBody(p.newId('ctrl'), { k: 'live', tid: msgId, end: true, at: Date.now(), rv: RICH_VERSION }, m.toId, 'chat_ctrl');
    if (!addressed) return;
    const { body } = addressed;
    await p.sendReliable('chat_ctrl', body, m.toId);
  }

  /** Restarts update timers for my still-active live shares (after an app restart). Idempotent. */
  resumeLiveShares(): void {
    const p = this.port;
    if (!p) return;
    const now = Date.now();
    // §99 step 3, A6 (U020): also called at engine start. Only my shares in the active group: a share from another
    // group would otherwise send its positions under this group's key.
    const gid = p.group()?.groupId;
    for (const m of useMeshStore.getState().messages) {
      if (m.groupId !== undefined && gid !== undefined && m.groupId !== gid) continue;
      if (m.senderId === p.selfId() && isLiveActive(m.live, now) && !this.liveTimers.has(m.id)) this.scheduleLive(m.id);
    }
  }

  private scheduleLive(id: string): void {
    if (this.liveTimers.has(id)) return;
    const timer = setInterval(() => void this.pushLiveUpdate(id), LIVE_UPDATE_EVERY_MS);
    this.liveTimers.set(id, timer);
  }

  private async pushLiveUpdate(id: string): Promise<void> {
    const p = this.port;
    const m = msgById(id);
    const now = Date.now();
    if (!p || !m?.live || !isLiveActive(m.live, now)) {
      const t = this.liveTimers.get(id);
      if (t) clearInterval(t);
      this.liveTimers.delete(id);
      return;
    }
    if (!p.isRunning() || !p.group()) return;
    // A6: a share started in another group stays quiet while a different group is active (it resumes on return).
    if (m.groupId !== undefined && m.groupId !== p.group()?.groupId) return;
    const pos = await p.quickLocation();
    if (!pos) return;
    useMeshStore.getState().updateMessage(id, { live: { ...m.live, lat: pos.lat, lng: pos.lng, updatedMs: now }, location: { ...(m.location ?? { lat: pos.lat, lng: pos.lng }), lat: pos.lat, lng: pos.lng } });
    // Position updates are flooded, not queued: a stale position is worse than none.
    const addressed = p.buildChatBody(p.newId('ctrl'), { k: 'live', tid: id, lat: pos.lat, lng: pos.lng, at: now, rv: RICH_VERSION }, m.toId, 'chat_ctrl');
    if (!addressed) return;
    const { body } = addressed;
    await p.transmit('chat_ctrl', body);
  }

  // ------------------------------------------------------------ video / documents (fast links only)
  /**
   * Seals the file with a fresh key, announces it on `chat` (fallback text for older apps) and streams the chunks on
   * the fast `live` channel if a Wi-Fi/Nearby neighbour is connected. Without one, the announce still goes out and
   * receivers can tap "Download when nearby" later (`mreq`).
   */
  async sendBulkFile(
    file: { uri: string; name: string; mime: string; size: number; k: 'video' | 'doc'; dur?: number; w?: number; h?: number },
    opts: RichSendOpts & { hint: string },
  ): Promise<{ msg: MeshMessage; streamed: boolean } | 'too_big' | 'read_failed' | null> {
    const p = this.p();
    if (p && !this.liveLocationAllowed(opts.to)) return null; // Kid mode: big media only to approved people in 1:1
    if (!p) return null;
    if (!Number.isFinite(file.size) || file.size <= 0 || file.size > BULK_MAX_BYTES) return 'too_big';
    const id = p.newId(file.k === 'video' ? 'vid' : 'doc');
    const plainB64 = await mediaStore.readBase64(file.uri);
    const plain = plainB64 ? b64ToBytes(plainB64) : null;
    if (!plain || plain.length === 0) return 'read_failed';
    if (plain.length > BULK_MAX_BYTES) return 'too_big';
    const sealed = sealBulk(plain, id, (n) => Crypto.getRandomBytes(n));
    if (!sealed) return 'read_failed';
    const chunks = chunkBulk(id, sealed.blobB64);
    if (chunks.length === 0) return 'too_big';
    const ext = safeExtension(file.name, file.mime);
    const localUri = await mediaStore.saveBinary(id, ext, plainB64!);
    const meta = { k: file.k, name: file.name.slice(0, 140), mime: file.mime.slice(0, 100), size: plain.length, n: chunks.length, key: sealed.keyB64, dur: file.dur, w: file.w, h: file.h };
    const clean = parseBulkMeta(meta);
    if (!clean) return 'read_failed';
    const fallback = bulkFallbackText(clean, opts.hint);
    const content: Record<string, unknown> = { ...fallbackContent(fallback), bulk: clean };
    if (opts.replyTo) content.re = opts.replyTo;
    const addressed = p.buildChatBody(id, content, opts.to);
    if (!addressed) return null;
    const { body, e2e } = addressed;
    const local: MeshMessage = { ...p.localBase(id, 'text', opts.to, e2e, opts.replyTo), text: fallback, bulk: { ...clean, uri: localUri, got: clean.n } };
    p.emitLocal(local);
    await p.sendReliable('chat', body, opts.to);
    const fast = await p.hasFastLink();
    if (fast) void this.streamChunks(id, sealed.blobB64);
    return { msg: local, streamed: fast };
  }

  private async streamChunks(id: string, blobB64: string, resume?: BulkResumeRequest): Promise<void> {
    const p = this.port;
    if (!p || this.sendingBulk.has(id)) return;
    if (!bulkStreamAllowed()) return;
    this.sendingBulk.add(id);
    try {
      const all = chunkBulk(id, blobB64);
      // A13 (U023): a resume request gets only the chunks it names (byte-identical to the first stream).
      for (const c of resume ? chunksForResume(all, resume) : all) {
        if (!(await this.waitForBulkTurn())) return;
        await p.sendLive(c);
        await sleep(CHUNK_PAUSE_MS);
      }
    } finally {
      this.sendingBulk.delete(id);
    }
  }

  /** A11 (U032): true when the next chunk may go; false after BULK_YIELD_MAX_MS of SOS / continuity / low battery. */
  private async waitForBulkTurn(): Promise<boolean> {
    const start = Date.now();
    while (!bulkStreamAllowed()) {
      if (Date.now() - start >= BULK_YIELD_MAX_MS || !this.port?.isRunning()) return false;
      await sleep(BULK_YIELD_POLL_MS);
    }
    return true;
  }

  /** A19 (U027): room for a received file of `size` bytes? Unknown free space allows (save failures still show). */
  private async roomFor(size: number): Promise<boolean> {
    return hasRoomForBulk(await freeDiskBytes(), size);
  }

  private markLowStorage(mid: string): void {
    this.bulkRoom.set(mid, 'low');
    this.trimBulkRoom();
    const m = msgById(mid);
    if (m?.bulk && !m.bulk.uri) useMeshStore.getState().updateMessage(mid, { bulk: { ...m.bulk, got: 0, failed: false, lowStorage: true } });
  }

  private trimBulkRoom(): void {
    while (this.bulkRoom.size > 16) {
      const first = this.bulkRoom.keys().next().value;
      if (first === undefined) break;
      this.bulkRoom.delete(first);
    }
  }

  /** Receiver: ask the author to stream the file again (they must be on Wi-Fi/Nearby with us). */
  async requestBulk(m: MeshMessage): Promise<boolean | 'low_storage'> {
    const p = this.p();
    if (!p || !m.bulk || m.bulk.uri) return false;
    // A19 (U027): never ask for a file this phone has no room for; the sender is told nothing.
    if (!(await this.roomFor(m.bulk.size))) {
      this.markLowStorage(m.id);
      return 'low_storage';
    }
    this.bulkRoom.set(m.id, 'ok');
    this.trimBulkRoom();
    // A13 (U023): with chunks already here (within the assembly window), ask only for the missing ones. The `rs`
    // field is additive: older senders ignore it and re-stream everything, which the assembler de-duplicates.
    this.assembler.prune(Date.now());
    const missing = this.assembler.missing(m.senderId, m.id, BULK_RESUME_MAX + 1);
    const rs = missing && missing.length > 0 && missing.length <= BULK_RESUME_MAX ? makeBulkResume(m.id, missing) : null;
    const got = rs ? Math.max(0, m.bulk.n - rs.idx.length) : 0;
    const cur = msgById(m.id)?.bulk ?? m.bulk;
    useMeshStore.getState().updateMessage(m.id, { bulk: { ...cur, failed: false, lowStorage: false, got } });
    const ctrl: Record<string, unknown> = { k: 'mreq', tid: m.id, at: Date.now(), rv: RICH_VERSION };
    if (rs) ctrl.rs = rs;
    const addressed = p.buildChatBody(p.newId('ctrl'), ctrl, m.toId !== undefined ? m.senderId : undefined, 'chat_ctrl');
    if (!addressed) return false;
    const { body } = addressed;
    await p.transmit('chat_ctrl', body);
    return p.hasFastLink();
  }

  private async serveBulk(orig: MeshMessage, resume?: BulkResumeRequest): Promise<void> {
    if (!orig.bulk?.uri || !orig.bulk.key) return;
    const now = Date.now();
    if (!shouldServeMediaRequest(this.servedMs.get(orig.id), now)) return;
    this.servedMs.set(orig.id, now);
    const port = this.port;
    if (!port || !(await port.hasFastLink())) return;
    const b64 = await mediaStore.readBase64(orig.bulk.uri);
    const plain = b64 ? b64ToBytes(b64) : null;
    if (!plain) return;
    const sealed = sealBulk(plain, orig.id, (n) => Crypto.getRandomBytes(n), orig.bulk.key);
    if (sealed) await this.streamChunks(orig.id, sealed.blobB64, resume);
  }

  /** Native fast `live` channel body. Returns true if it was a bulk chunk (handled here). */
  acceptLiveBody(from: number, body: unknown): boolean {
    if (!isBulkChunk(body)) return false;
    const p = this.port;
    if (!p) return true;
    // Kid mode: never accept media from people a parent has not approved; blocked people are dropped too.
    if (!p.kidAllows(from, 'photo') || this.isBlockedSender(from, 'chat')) return true;
    const announce = msgById(body.mid);
    if (announce && (announce.senderId !== from || !announce.bulk || announce.bulk.uri)) return true;
    // A19 (U027): a file this phone has no room for is not assembled (chunks dropped, nothing written).
    const room = this.bulkRoom.get(body.mid);
    if (room === 'low') return true;
    if (room === undefined && announce?.bulk) {
      this.bulkRoom.set(body.mid, 'pending');
      this.trimBulkRoom();
      const size = announce.bulk.size;
      void this.roomFor(size).then((ok) => {
        if (this.bulkRoom.get(body.mid) !== 'pending') return;
        if (ok) this.bulkRoom.set(body.mid, 'ok');
        else {
          this.assembler.drop(from, body.mid);
          this.markLowStorage(body.mid);
        }
      });
    }
    const r = this.assembler.accept(from, body, Date.now());
    if (!r) return true;
    if (isAssembled(r)) {
      void this.finishBulk(r.mid, r.from, r.blobB64);
    } else if (announce?.bulk && (r.got === 1 || r.got % 10 === 0)) {
      useMeshStore.getState().updateMessage(r.mid, { bulk: { ...announce.bulk, got: r.got, failed: false } });
    }
    return true;
  }

  private async finishBulk(mid: string, from: number, blobB64: string): Promise<void> {
    const m = msgById(mid);
    if (!m?.bulk?.key) {
      this.pendingBlobs.set(mid, { from, blobB64 });
      if (this.pendingBlobs.size > 2) {
        const first = this.pendingBlobs.keys().next().value;
        if (first) this.pendingBlobs.delete(first);
      }
      return;
    }
    if (m.senderId !== from) return;
    if (this.bulkRoom.get(mid) === 'low' || !(await this.roomFor(m.bulk.size))) {
      this.markLowStorage(mid);
      return;
    }
    const plain = openBulk(blobB64, m.bulk.key);
    if (!plain || plain.length !== m.bulk.size) {
      useMeshStore.getState().updateMessage(mid, { bulk: { ...m.bulk, failed: true, got: 0 } });
      return;
    }
    const uri = await mediaStore.saveBinary(mid, safeExtension(m.bulk.name, m.bulk.mime), bytesToB64(plain));
    this.bulkRoom.delete(mid);
    useMeshStore.getState().updateMessage(mid, { bulk: { ...m.bulk, uri, got: m.bulk.n, failed: !uri, lowStorage: false } });
  }

  // ------------------------------------------------------------ statuses
  async postStatus(txt: string, bg: number): Promise<boolean> {
    const p = this.p();
    if (!p) return false;
    const now = Date.now();
    const sid = p.newId('st');
    const parsed = parseRichCtrl({ k: 'status', id: sid, sid, txt, bg, at: now });
    if (!parsed || parsed.k !== 'status' || !parsed.txt) return false;
    useStatusStore.getState().upsert({ sid, from: p.selfId(), name: p.selfName(), txt: parsed.txt, bg: parsed.bg ?? 0, at: now, groupId: p.group()?.groupId }, now);
    const addressed = p.buildChatBody(p.newId('ctrl'), { k: 'status', sid, txt: parsed.txt, bg: parsed.bg ?? 0, at: now, rv: RICH_VERSION }, undefined, 'chat_ctrl');
    if (!addressed) return false;
    const { body } = addressed;
    await p.sendReliable('chat_ctrl', body);
    return true;
  }

  async deleteStatus(sid: string): Promise<void> {
    const p = this.p();
    if (!p) return;
    useStatusStore.getState().remove(sid, p.selfId());
    const addressed = p.buildChatBody(p.newId('ctrl'), { k: 'status', sid, rm: true, at: Date.now(), rv: RICH_VERSION }, undefined, 'chat_ctrl');
    if (!addressed) return;
    const { body } = addressed;
    await p.transmit('chat_ctrl', body);
  }

  async markStatusSeen(sid: string, author: number): Promise<void> {
    const p = this.p();
    useStatusStore.getState().markSeen(sid);
    if (!p || author === p.selfId()) return;
    // Seen receipts follow the read-receipt privacy toggle (checked by the caller) and go only to the author.
    const addressed = p.buildChatBody(p.newId('ctrl'), { k: 'st_seen', sid, at: Date.now(), rv: RICH_VERSION }, author, 'chat_ctrl');
    if (!addressed) return;
    const { body } = addressed;
    await p.transmit('chat_ctrl', body);
  }

  // ------------------------------------------------------------ incoming
  /** Adds rich fields to an incoming `chat` message (body already decrypted + verified). */
  async decorateIncoming(body: Record<string, unknown>, msg: MeshMessage): Promise<MeshMessage> {
    const poll = body.poll !== undefined ? parsePollMeta(body.poll) : null;
    if (poll) return { ...msg, poll: { ...poll, votes: {} } };
    const stk = body.stk !== undefined ? parseStickerId(body.stk) : null;
    if (stk) return { ...msg, sticker: stk };
    if (body.live !== undefined && msg.location) {
      const live = parseLiveMeta(body.live, msg.timestampMs);
      if (live) return { ...msg, live: { until: live.until, lat: msg.location.lat, lng: msg.location.lng, updatedMs: msg.timestampMs } };
    }
    if (body.vo !== undefined) {
      const vo = parseViewOnce(body.vo);
      if (vo) {
        const uri = await mediaStore.saveBinary(`${msg.id}-vo`, 'jpg', vo.b64);
        return { ...msg, type: 'photo', text: undefined, viewOnce: { uri, w: vo.w, h: vo.h } };
      }
    }
    if (body.bulk !== undefined) {
      const bulk = parseBulkMeta(body.bulk);
      if (bulk) {
        const out: MeshMessage = { ...msg, bulk: { ...bulk, got: 0 } };
        const pending = this.pendingBlobs.get(msg.id);
        if (pending) {
          this.pendingBlobs.delete(msg.id);
          setTimeout(() => void this.finishBulk(msg.id, pending.from, pending.blobB64), 0);
        }
        return out;
      }
    }
    return msg;
  }

  /** `chat_ctrl` bodies with a 1.1.3 kind. Returns true if handled (or deliberately dropped). */
  handleCtrl(body: Record<string, unknown>, from: number, now: number): boolean {
    return this.receiveCtrl(body, from, now) !== null;
  }

  /**
   * Stage 1 (group confirmation, 2026-12-07): applies a 1.1.3 control and says what it did here, so the bridge knows
   * what its ACK may claim. Null when the body is not a 1.1.3 kind.
   */
  receiveCtrl(body: Record<string, unknown>, from: number, now: number): RichCtrlOutcome | null {
    const ctrl = parseRichCtrl(body);
    if (!ctrl) return null;
    // A13 (U023): additive resume field on mreq; only honoured when it names this very message.
    const rs = ctrl.k === 'mreq' && body.rs !== undefined ? parseBulkResume(body.rs) : null;
    return this.applyCtrl(ctrl, from, now, rs && ctrl.k === 'mreq' && rs.mid === ctrl.tid ? rs : undefined);
  }

  private applyCtrl(ctrl: RichCtrl, from: number, now: number, resume?: BulkResumeRequest): RichCtrlOutcome {
    const p = this.port;
    if (!p) return REJECTED;
    const selfId = p.selfId();
    const store = useMeshStore.getState();
    if (ctrl.k === 'status') {
      if (ctrl.rm) {
        useStatusStore.getState().remove(ctrl.sid, from);
        return { k: 'status', sid: ctrl.sid, from };
      }
      if (!ctrl.txt || !isStatusFresh(ctrl.at, now)) return REJECTED;
      const name = useMeshLinkStore.getState().members[from]?.name ?? store.peers[from]?.displayName ?? `#${from}`;
      useStatusStore.getState().upsert({ sid: ctrl.sid, from, name, txt: ctrl.txt, bg: ctrl.bg ?? 0, at: ctrl.at, groupId: p.group()?.groupId }, now);
      return { k: 'status', sid: ctrl.sid, from };
    }
    if (ctrl.k === 'st_seen') {
      const mine = useStatusStore.getState().items.find((s) => s.sid === ctrl.sid && s.from === selfId);
      if (!mine) return REJECTED;
      useStatusStore.getState().addSeenBy(ctrl.sid, from);
      return { k: 'seen', sid: ctrl.sid };
    }
    const orig = msgById(ctrl.tid);
    if (!orig) return MISSING;
    // A message deleted for everyone is final here: the control can no longer change it.
    if (orig.deletedForAll) return { k: 'row', tid: orig.id, fields: ['deletedForAll'] };
    switch (ctrl.k) {
      case 'vote': {
        if (!orig.poll) return REJECTED;
        const ballot = normaliseBallot(ctrl.ch, orig.poll.o.length, !!orig.poll.multi);
        if (!ballot) return REJECTED;
        store.updateMessage(orig.id, { poll: { ...orig.poll, votes: applyBallot(orig.poll.votes, from, ballot) } });
        return { k: 'row', tid: orig.id, fields: ['poll'] };
      }
      case 'pin': {
        const g = store.groups.find((x) => x.groupId === orig.groupId) ?? p.group();
        const ok = canApplyPin({ isGroup: orig.toId === undefined, admins: g?.admins, participants: orig.toId !== undefined ? [orig.senderId, orig.toId] : undefined }, from);
        if (!ok) return REJECTED;
        this.applyPin(orig, from, ctrl.rm === true);
        // The pin bar is the chat store's pinnedByThread: the ACK also waits for that record on disk (review r2 P1).
        return { k: 'row', tid: orig.id, fields: ['pinnedBy'], pinThread: orig.thread ?? 'group' };
      }
      case 'live': {
        // A resend (e.g. after this phone restarted) of a control for a share that already ended here: the ended share is
        // the durable state, so it is confirmed from that row instead of being rejected and retried for hours.
        if (isLiveShareAlreadyEnded({ senderId: orig.senderId, ended: orig.live?.ended }, from)) return { k: 'row', tid: orig.id, fields: ['live'] };
        if (!canApplyLiveUpdate({ senderId: orig.senderId, liveUntil: orig.live?.until, ended: orig.live?.ended }, from, ctrl.at)) return REJECTED;
        if (ctrl.end) {
          store.updateMessage(orig.id, { live: { ...orig.live!, ended: true } });
          return { k: 'row', tid: orig.id, fields: ['live'] };
        }
        // An out-of-order update is superseded by the newer position already kept here.
        if ((orig.live?.updatedMs ?? 0) > ctrl.at) return { k: 'row', tid: orig.id, fields: ['live'] };
        store.updateMessage(orig.id, {
          live: { ...orig.live!, lat: ctrl.lat, lng: ctrl.lng, updatedMs: ctrl.at },
          location: { ...(orig.location ?? { lat: ctrl.lat!, lng: ctrl.lng! }), lat: ctrl.lat!, lng: ctrl.lng! },
        });
        return { k: 'row', tid: orig.id, fields: ['live', 'location'] };
      }
      case 'vo_open': {
        if (!orig.viewOnce) return REJECTED;
        // A group open report about another member's photo: processed here, nothing kept (processing ACK only).
        if (isViewOnceOpenedForAnotherSender(orig, from, selfId)) return EPHEMERAL;
        if (!canReportViewOnceOpened(orig, from, selfId)) return REJECTED;
        const openedBy = Array.from(new Set([...(orig.viewOnce.openedBy ?? []), from]));
        store.updateMessage(orig.id, { viewOnce: { ...orig.viewOnce, openedBy, openedAtMs: orig.viewOnce.openedAtMs ?? ctrl.at } });
        return { k: 'row', tid: orig.id, fields: ['viewOnce'] };
      }
      case 'mreq': {
        if (orig.senderId !== selfId || !orig.bulk) return REJECTED;
        if (orig.toId !== undefined && orig.toId !== from) return REJECTED;
        void this.serveBulk(orig, resume);
        return EPHEMERAL;
      }
    }
    return REJECTED;
  }
}

/**
 * Stage 1 (group confirmation, 2026-12-07): what an incoming 1.1.3 control did on this phone, and so what its ACK may
 * claim.
 * - row: message `tid` holds the effect in `fields` (or a final state that supersedes it); ACK after a read-back.
 * - status / seen: the status store holds the effect; ACK after a read-back.
 * - ephemeral: processed, nothing to keep (a bulk re-send request is served); ACK at once.
 * - missing: the target message is not here yet; no ACK, so the sender keeps the control pending and retries.
 * - rejected: not authorised, invalid or stale; never ACKed.
 */
export type RichCtrlOutcome =
  | { k: 'row'; tid: string; fields: readonly (keyof MeshMessage)[]; pinThread?: string }
  | { k: 'status'; sid: string; from: number }
  | { k: 'seen'; sid: string }
  | { k: 'ephemeral' }
  | { k: 'missing' }
  | { k: 'rejected' };
const REJECTED: RichCtrlOutcome = { k: 'rejected' };
const MISSING: RichCtrlOutcome = { k: 'missing' };
const EPHEMERAL: RichCtrlOutcome = { k: 'ephemeral' };

export const richChatEngine = new RichChatEngine();
