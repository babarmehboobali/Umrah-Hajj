import { communicationQa } from './communicationQa';
import { jpegFileName, validThumb, DIRECT_PREVIEW_MAX, validDirectMedia, validDirectMediaBytes, type DirectMedia } from './directAttachmentMedia';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { base64ToBytes, bytesToBase64 } from '@/engines/BeaconProtocol';
import type { DirectRoute } from './friendDirectLinks';

export const DIRECT_ATTACHMENT_MAX = 5 * 1024 * 1024;
export const LAN_RANGE = 48 * 1024;
const BYTES_RANGE = 4 * 1024;
const FILE_RANGE = 128 * 1024;
// At this size BYTES already requires eight acknowledged ranges. Keep smaller notes on BYTES.
const FILE_MIN = 32 * 1024;
const FLIGHT_TIMEOUT = 6_000;
const LAN_RETRY_MS = 1_500;
const PROMOTE_BLE_MS = 1_000;
const LIFE = 24 * 60 * 60_000;
const MAX_ACTIVE = 4;
const STORAGE_BUDGET = 12 * DIRECT_ATTACHMENT_MAX;
// Keep both historical limits. Charge disk units separately from journal slots, so
// a small encoded note does not consume the same byte quota as a half-MiB file.
const STORAGE_RECORD_LIMIT = STORAGE_BUDGET / (512 * 1024);
const SMALL_MEDIA_SLOTS = 4;
const SMALL_MEDIA_STORAGE = SMALL_MEDIA_SLOTS * DIRECT_PREVIEW_MAX;
const digest = /^[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const payloadId = /^-?[0-9]{1,19}$/;

export interface Manifest { id: string; name: string; size: number; hash: string; created: number; media?: DirectMedia }
type Progress = { k: 'progress'; offset: number; complete: boolean };
type Data = { k: 'data'; thumb?: string; offset: number; bytes: string };
type Descriptor = { k: 'file'; offset: number; length: number; payload: string };
export type TransferAction = 'pause'|'resume'|'cancel'|'download';
type Flow = { k:'flow'; sender:boolean; seq:number; state:'pause'|'wait'|'resume'|'cancel' };
type Control = (Flow | { k: 'offer'; resumed?:number; name: string; size: number; created: number; media?: DirectMedia } | Progress | Data | Descriptor | { k: 'ready'; payload: string }) & {
  id: string;
  hash: string;
};
type Range = {lan?:true; at: number; length: number; files: boolean; hash?: string };
// Namespaced v3 delete reference. Neither the filename nor the digest is exposed in plaintext.
export function attachmentRecallId(file: Pick<Manifest,'id'|'hash'>): string {
  return 'att:' + bytesToHex(sha256(new TextEncoder().encode(file.id + ':' + file.hash))).slice(0,60);
}

interface Item extends Manifest {
  thumb?:string;
  removed?: true;
  hold?: 'pause'|'wait'|'cancel';
  remote?: 'pause'|'wait'|'cancel';
  seq?: number;
  remoteSeq?: number;
  carrier?: string;
  peer: string;
  scope: string;
  mine: boolean;
  ranges: Range[];
  offset: number;
  complete: boolean;
  failures: number;
  due: number;
  queuedAt: number;
}
interface Path extends DirectRoute { files?: true; local?: true; via?:string; bulk?:true; address?:string }
interface AttachmentOwner { peer: string; scope: string }
interface Context extends AttachmentOwner { path: Path }
interface TransferIo {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
  now(): number;
  clearedAt?(peer: string): number;
  // A preferred outbound path may differ from the independently verified incoming path.
  // Re-resolve a supplied binding against live admission. It is not itself evidence of a route.
  path(peer: string, binding?: Context): Context | null;
  allowed(owner: AttachmentOwner): boolean;
  seek?(peer: string, scope: string, revalidate?: boolean): Promise<unknown>;
  manualFiles?: boolean;
  failedPath?(ctx:Context): void;
  lanPath?(owner: AttachmentOwner): Context | null;
  wakeAt?(deadline: number): void;
  // QA18: consecutive non-FILE ranges the sender may keep in flight on this path (default 1).
  // The receiver is unchanged: it stores only the next in-order range and acknowledges each one.
  window?(context: Context): number;
  send(context: Context, message: Control): Promise<boolean>;
  stage(context: Context, message: Control): Promise<{ payload: string; length: number } | null>;
  expect(context: Context, payload: string, length: number): Promise<boolean>;
  submit(context: Context, payload: string): Promise<boolean>;
  cancel(context: Context, payload: string): Promise<unknown>;
}
// Volatile UI evidence only. Never persist a live route or infer receiver bytes from it.
export type AttachmentView = Item & { handoff?: 'offer' | 'data' };
type Flight = { parts?: number[]; retried?: true; handed?: 'offer' | 'data'; item: Item; ctx: Context; start: number; end: number; begin: number; offer?: true; file?: string; submitted?: boolean };
export const enum MediaOfferDecision {
  AcceptedNew = 1, AcceptedExisting, Malformed, RouteChanged, Policy, DigestConflict,
  TypedUnsupported, WrongPayload, ManifestConflict, Cleared, Expired, ActiveLimit,
  PeerBusy, StorageLimit, StorageError
}
type Expected = { item: Item; ctx: Context; payload: string; at: number; until: number };

function storageReservation(size: number): number {
  return Math.ceil(size / BYTES_RANGE) * BYTES_RANGE;
}

function hasAttachmentStorage(list: readonly Item[], size: number, typed: boolean, id: string): boolean {
  const recordLimit = typed ? STORAGE_RECORD_LIMIT : STORAGE_RECORD_LIMIT - SMALL_MEDIA_SLOTS;
  const byteLimit = typed ? STORAGE_BUDGET : STORAGE_BUDGET - SMALL_MEDIA_STORAGE;
  const occupied = list.reduce((reserved, item) => reserved + (item.removed ? 0 : storageReservation(item.size)), 0);
  const allowed = list.length < recordLimit && occupied + storageReservation(size) <= byteLimit;
  communicationQa('media_capacity',id,Math.ceil(occupied / 1024),list.length);
  return allowed;
}

export function isAttachmentOffer(raw: unknown): raw is Extract<Control,{k:'offer'}> {
  return parse(raw)?.k === 'offer';
}

function validCount(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max;
}
function validName(name: unknown): name is string {
  return typeof name === 'string' && name.length >= 1 && name.length <= 100 &&
    name === name.trim() && !/[\\/:\u0000-\u001f\u007f]/.test(name);
}
function stopped(x:Item) { return !!x.hold || x.remote==='cancel'; }
function samePath(a: Context, b: Context): boolean {
  return a.peer===b.peer && a.path.via===b.path.via && a.path.local===b.path.local && a.path.bulk===b.path.bulk && a.path.address===b.path.address && a.scope === b.scope && a.path.token === b.path.token && a.path.binding === b.path.binding;
}
function parse(value: unknown): Control | null {
  if (!value || typeof value !== 'object') return null;
  const m = value as Control;
  if (typeof m.id !== 'string' || !uuid.test(m.id) || typeof m.hash !== 'string' || !digest.test(m.hash)) return null;
  switch (m.k) {
    case 'flow':
      return typeof m.sender==='boolean' && validCount(m.seq,Number.MAX_SAFE_INTEGER) && m.seq>0 &&
        (m.state==='resume'||m.state==='pause'||m.state==='cancel'||(m.state==='wait'&&!m.sender)) ? m : null;
    case 'offer':
      return validName(m.name) && validCount(m.size, DIRECT_ATTACHMENT_MAX) && m.size > 0 && validCount(m.created, Number.MAX_SAFE_INTEGER) &&
        (m.media === undefined || validDirectMedia(m.media,m.size)) ? m : null;
    case 'progress':
      return validCount(m.offset, DIRECT_ATTACHMENT_MAX) && typeof m.complete === 'boolean' ? m : null;
    case 'data':
      return validCount(m.offset, DIRECT_ATTACHMENT_MAX) && typeof m.bytes === 'string' && m.bytes.length <= 4 * Math.ceil(FILE_RANGE / 3) ? m : null;
    case 'file':
      return validCount(m.offset, DIRECT_ATTACHMENT_MAX) && validCount(m.length, 256 * 1024) &&
        m.length > 0 && typeof m.payload === 'string' && payloadId.test(m.payload) ? m : null;
    case 'ready':
      return typeof m.payload === 'string' && payloadId.test(m.payload) ? m : null;
    default:
      return null;
  }
}

class IncompleteSavedAttachment extends Error {}

export class DirectAttachments {
  private readonly index = 'smartpath-direct-attachments-v1';
  private journal: Item[] | undefined;
  private chain = Promise.resolve<unknown>(undefined);
  private flight: Flight | undefined;
  private incoming: Expected | undefined;
  private verifiedPrefixes = new WeakMap<Item, Context>();
  private receiverOffsets = new Map<string, { offset: number; ctx: Context }>();
  private readonly lanMissed = new Set<string>();
  private fileBackoff = new Map<string, {until:number; delay:number}>();
  private readonly consentRetries = new Map<Item, { valid: () => boolean; due: number; sent: number }>();
  private nextSeek = 0;
  private nextRecoverySeek = 0;
  private seekCursor = 0;
  private samples = new Map<string, { bytes?: number; file?: number }>();
  // QA18: one decoded block of an outgoing file. Outgoing blocks are written once at queue time and
  // never rewritten, so 4 KiB and 48 KiB ranges need not decode the same 128 KiB block repeatedly.
  private sourceBlock: { key: string; data: Uint8Array } | undefined;

  constructor(private readonly io: TransferIo) {}

  private run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.chain.then(task);
    this.chain = next.catch(() => undefined);
    return next;
  }

  private load(): Promise<Item[]> {
    return this.journal ? Promise.resolve(this.journal) : this.io.get(this.index).then(raw => {
      this.journal = raw ? JSON.parse(raw) as Item[] : [];
      return this.journal;
    });
  }

  private async save(item: Item): Promise<void> {
    const list = (await this.load()).filter(x => !(x.id === item.id && x.scope === item.scope && x.mine === item.mine));
    const next = [...list, item];
    await this.io.set(this.index, JSON.stringify(next));
    this.journal = next;
  }

  // QA18: merge received 4 KiB ranges into one 128 KiB block record once they exactly tile an aligned
  // block. The merged record has the shape verifyPrefix already accepts (files, FILE_RANGE, digest),
  // so the journal stays near 40 records instead of ~1,200 and each save stays small.
  // Order is crash-safe: write merged block, drop the small blobs, then the caller saves the journal.
  // Any interruption leaves a first record whose stored length mismatches, which verifyPrefix
  // truncates, losing at most this block's progress.
  private async coalesce(item: Item): Promise<Range[]> {
    const ranges = item.ranges;
    const last = ranges[ranges.length - 1];
    if (item.mine || !last || last.files || last.lan) return ranges;
    const end = last.at + last.length;
    const blockStart = Math.floor((end - 1) / FILE_RANGE) * FILE_RANGE;
    const blockLength = Math.min(FILE_RANGE, item.size - blockStart);
    if (end !== blockStart + blockLength) return ranges;
    let first = ranges.length;
    while (first > 0) {
      const r = ranges[first - 1]!;
      if (r.files || r.lan || r.at < blockStart) break;
      first--;
    }
    const small = ranges.slice(first);
    if (small.length < 2 || small[0]!.at !== blockStart) return ranges;
    for (let i = 1; i < small.length; i++) if (small[i]!.at !== small[i - 1]!.at + small[i - 1]!.length) return ranges;
    const merged = new Uint8Array(blockLength);
    for (const r of small) {
      const stored = await this.io.get(this.blob(item, r.at));
      if (!stored) return ranges;
      const bytes = base64ToBytes(stored);
      if (bytes.length !== r.length || (r.hash && bytesToHex(sha256(bytes)) !== r.hash)) return ranges;
      merged.set(bytes, r.at - blockStart);
    }
    const encoded = bytesToBase64(merged);
    await this.io.set(this.blob(item, blockStart), encoded);
    if (await this.io.get(this.blob(item, blockStart)) !== encoded) return ranges;
    for (const r of small.slice(1)) await this.dropBlob(this.blob(item, r.at));
    return [...ranges.slice(0, first), {at: blockStart, length: blockLength, files: true, hash: bytesToHex(sha256(merged))}];
  }

  private dropBlob(key: string): Promise<void> {
    if (this.sourceBlock?.key === key) this.sourceBlock = undefined;
    return this.io.remove(key);
  }

  private identity(item: Item): string {
    return JSON.stringify([item.scope, item.mine, item.id]);
  }

  private blob(item: Item, at: number): string {
    return this.index + '/' + bytesToHex(sha256(new TextEncoder().encode(this.identity(item)))) + '/' + at;
  }

  private async read(item: Item, at: number, size: number): Promise<Uint8Array> {
    const parts = new Uint8Array(size);
    let copied = 0;
    for (const range of item.ranges) {
      const start = Math.max(at, range.at), end = Math.min(at + size, range.at + range.length);
      if (start >= end) continue;
      const key = this.blob(item, range.at);
      const cached = item.mine && this.sourceBlock?.key === key && this.sourceBlock.data.length === range.length ? this.sourceBlock.data : undefined;
      const stored = cached ? undefined : await this.io.get(key);
      if (!cached && !stored) throw new IncompleteSavedAttachment('Missing saved attachment bytes');
      const data = cached ?? base64ToBytes(stored!);
      if (data.length !== range.length) throw new IncompleteSavedAttachment('Invalid saved attachment bytes');
      if (item.mine && !cached) this.sourceBlock = {key, data};
      parts.set(data.subarray(start - range.at, end - range.at), start - at);
      copied += end - start;
    }
    if (copied !== size) throw new IncompleteSavedAttachment('Incomplete attachment range');
    return parts;
  }

  private async prune(now: number): Promise<Item[]> {
    const all = await this.load();
    const expired = all.filter(item => now - item.queuedAt > LIFE || item.queuedAt <= (this.io.clearedAt?.(item.peer) ?? -1));
    const recovered = new Map<Item, Item>();
    // A crash can leave the sender's range plan durable before the payload or final journal write.
    for (const item of all) {
      if (!item.mine || item.due !== Number.MAX_SAFE_INTEGER || expired.includes(item)) continue;
      try {
        const data = await this.read(item, 0, item.size);
        if (bytesToHex(sha256(data)) === item.hash && (!item.media || validDirectMediaBytes(item.media,data))) {
          recovered.set(item, { ...item, due: now });
        } else {
          expired.push(item);
        }
      } catch (error) {
        if (!(error instanceof IncompleteSavedAttachment)) throw error;
        expired.push(item);
      }
    }
    if (!expired.length && !recovered.size) return all;
    for (const item of expired) {
      this.receiverOffsets.delete(this.identity(item));
      for (const range of item.ranges) await this.dropBlob(this.blob(item,range.at));
      if (!item.mine && !item.complete) await this.dropBlob(this.blob(item,item.offset));
    }
    const kept = all.filter(item => !expired.includes(item)).map(item => recovered.get(item) ?? item);
    await this.io.set(this.index, JSON.stringify(kept));
    this.journal = kept;
    return kept;
  }

  async queue(ctx: AttachmentOwner, id: string, name: string, bytes: Uint8Array, media?: DirectMedia, thumb?: string): Promise<Manifest> {
    return this.run(async () => {
      const now = this.io.now();
      const list = await this.prune(now);
      if (!this.io.allowed(ctx) || !uuid.test(id) || !validName(name) || bytes.length === 0 || bytes.length > DIRECT_ATTACHMENT_MAX ||
          (media !== undefined && !validDirectMediaBytes(media,bytes)))
        throw new Error('Invalid or unavailable Nearby attachment');
      if (list.filter(x => x.mine && !x.complete && x.hold!=='cancel' && x.remote!=='cancel').length >= MAX_ACTIVE) throw new Error('Nearby attachment queue full');
      if (!hasAttachmentStorage(list,bytes.length,media !== undefined,id)) throw new Error('Nearby attachment storage full');
      this.sourceBlock = undefined;
      const showThumb=media?.kind==='image'||(!media&&jpegFileName(name));
      const item: Item = {...(showThumb&&validThumb(thumb)?{thumb}:{}),id, name, size: bytes.length, hash: bytesToHex(sha256(bytes)), created: now, ...(media ? {media} : {}),
        peer: ctx.peer, scope: ctx.scope, mine: true, offset: 0, ranges: [], complete: false, failures: 0, due: now, queuedAt: now};
      // Save the range plan first so an interruption leaves a bounded, discoverable partial record.
      for (let at = 0; at < bytes.length; at += FILE_RANGE) {
        item.ranges.push({at, length: Math.min(FILE_RANGE, bytes.length - at), files: true});
      }
      await this.save({...item, due: Number.MAX_SAFE_INTEGER});
      for (const range of item.ranges) {
        await this.io.set(this.blob(item, range.at), bytesToBase64(bytes.subarray(range.at, range.at + range.length)));
      }
      await this.save(item);
      return item;
    });
  }

  private async verifyPrefix(ctx: Context, item: Item): Promise<Item | null> {
    const verifiedOn = this.verifiedPrefixes.get(item);
    if (item.complete || item.offset === 0 || (verifiedOn && samePath(verifiedOn,ctx))) return item;

    // FastReceiver-style checkpoint recovery: consume at most one range at a time and keep only a verified prefix.
    // Older partial journals have no range digests and safely resume from the first unverifiable range.
    let offset = 0;
    let kept = 0;
    for (const range of item.ranges) {
      const length = Math.min(range.files ? FILE_RANGE : range.lan ? LAN_RANGE : BYTES_RANGE, item.size - offset);
      if (range.at !== offset || length <= 0 || range.length !== length || offset + length > item.offset || !range.hash) break;
      const stored = await this.io.get(this.blob(item,range.at));
      if (!stored || stored.length !== 4 * Math.ceil(length / 3)) break;
      const bytes = base64ToBytes(stored);
      if (bytes.length !== length || bytesToHex(sha256(bytes)) !== range.hash) break;
      offset += length;
      kept++;
    }
    if (!this.pathCurrent(ctx) || !this.io.allowed(ctx)) return null;
    if (offset === item.offset && kept === item.ranges.length) {
      this.verifiedPrefixes.set(item,ctx);
      return item;
    }
    // Discard the invalid suffix before updating the journal. A crash during cleanup leaves it detectable on retry.
    for (const range of item.ranges.slice(kept)) await this.dropBlob(this.blob(item,range.at));
    const resumed = {...item, thumb:offset?item.thumb:undefined, offset, ranges:item.ranges.slice(0,kept)};
    await this.save(resumed);
    const expected = this.incoming;
    if (expected?.item === item) {
      this.incoming = undefined;
      void this.io.cancel(expected.ctx,expected.payload).catch(() => {});
    }
    this.verifiedPrefixes.set(resumed,ctx);
    return resumed;
  }

  private async notify(item:Item) {
    const ctx=this.io.path(item.peer);
    if (!ctx || ctx.scope!==item.scope || !this.io.allowed(ctx) || !item.seq) return;
    await this.io.send(ctx,{k:'flow',sender:item.mine,seq:item.seq,state:item.hold??'resume',id:item.id,hash:item.hash}).catch(()=>false);
  }
  private same(a:Item|undefined,b:Item): a is Item { return !!a && this.identity(a)===this.identity(b); }

  private async interrupt(item:Item) {
    this.receiverOffsets.delete(this.identity(item));
    // QA18: compare by durable identity. Stored items are fresh objects after every prune, so reference
    // equality missed the live flight: it then timed out, counted a failure, cooled a working path and
    // saved its stale copy over the receiver's wait/pause state.
    const live=this.flight;
    if (live && this.same(live.item,item)) {
      const f=live;
      this.flight=undefined;
      if(f.file) await this.io.cancel(f.ctx,f.file).catch(()=>{});
    }
    const inbound=this.incoming;
    if (inbound && this.same(inbound.item,item)) {
      const f=inbound;
      this.incoming=undefined;
      await this.io.cancel(f.ctx,f.payload).catch(()=>{});
    }
    this.io.wakeAt?.(this.io.now());
  }
  control(ctx:AttachmentOwner, selected:AttachmentView, action:TransferAction, valid:()=>boolean):Promise<boolean>{
    return this.run(async()=>{
      const item=(await this.prune(this.io.now())).find(x=>x.id===selected.id && x.hash===selected.hash &&
        x.mine===selected.mine && x.scope===ctx.scope && x.peer===ctx.peer);
      if (!item || item.complete || item.removed || item.hold==='cancel' || item.remote==='cancel' ||
          item.seq!==selected.seq || !valid()) return false;
      if (action==='download' && (item.mine || item.hold!=='wait') ||
          action==='resume' && item.hold!=='pause' || action==='pause' && !!item.hold) return false;
      const next:Item={...item,thumb:action==='cancel'?undefined:item.thumb,hold:action==='download'||action==='resume'?undefined:action,
        seq:(item.seq??0)+1,failures:0,due:this.io.now()};
      await this.save(next);
      await this.interrupt(item);
      this.consentRetries.delete(item);
      if (valid()) {
        // Local handoff of Download/Resume is not a peer receipt. If it disappears,
        // the sender can still be showing 'waiting for recipient' for 30 seconds.
        if (!next.mine && !next.hold && !next.remote) {
          const due = this.io.now() + 1_500;
          this.consentRetries.set(next, {valid, due, sent: 0});
          this.io.wakeAt?.(due);
        }
        await this.notify(next);
      }
      return true;
    });
  }
  private async retryConsent(list: Item[], now: number): Promise<void> {
    for (const [item, retry] of this.consentRetries) {
      // A new persisted offset, pause, cancellation or deletion replaces this exact item.
      // Never restore a transient permission to send from a journal or a new session.
      if (!list.includes(item) || item.mine || item.complete || item.removed ||
          item.hold || item.remote || !retry.valid() || !this.io.allowed(item)) {
        this.consentRetries.delete(item);
        continue;
      }
      if (now >= retry.due) {
        if (this.io.seek && !this.io.path(item.peer) && now >= this.nextRecoverySeek) {
          this.nextRecoverySeek = now + 20_000;
          void this.io.seek(item.peer, item.scope, true).catch(() => {});
        }
        // Resend exactly the authorized sequence. Duplicates cannot supersede a newer instruction.
        await this.notify(item);
        if (++retry.sent >= 4) {
          this.consentRetries.delete(item);
          continue;
        }
        retry.due = this.io.now() + 1_500 * 2 ** retry.sent;
      }
      this.io.wakeAt?.(retry.due);
    }
  }


  private async progress(ctx: Context, item: Item): Promise<boolean> {
    const checked = await this.verifyPrefix(ctx,item);
    if (!checked || !this.pathCurrent(ctx) || !this.io.allowed(ctx)) return false;
    return this.io.send(ctx, {k:'progress', id:checked.id, hash:checked.hash, offset:checked.offset, complete:checked.complete});
  }

  private useFile(ctx: Context, count: number, now: number): boolean {
    if (!ctx.path.files || count < FILE_MIN || now < (this.fileBackoff.get(ctx.path.binding)?.until ?? 0)) return false;
    const result = this.samples.get(ctx.path.binding);
    if (!result?.file || !result.bytes) return true;
    return count / result.file < Math.ceil(count / BYTES_RANGE) * BYTES_RANGE / result.bytes;
  }

  private pathCurrent(ctx: Context): boolean {
    const path = this.io.path(ctx.peer,ctx);
    return !!path && samePath(path,ctx);
  }

  private postponeFile(ctx: Context, now: number): void {
    if (this.fileBackoff.size >= 32) this.fileBackoff.clear();
    // A single transient FILE refusal should not strand an entire transfer on 4 KiB writes.
    const last = this.fileBackoff.get(ctx.path.binding);
    const delay = last && now - last.until < 60_000 ? Math.min(30_000,last.delay * 2) : 4_000;
    this.fileBackoff.set(ctx.path.binding,{until:now + delay,delay});
    const sample = this.samples.get(ctx.path.binding);
    if (sample) delete sample.file;
  }

  private outbound(item:Item, now:number): Context | null {
    const route = this.io.path(item.peer);
    if (!route || route.scope !== item.scope || route.peer !== item.peer || !this.io.allowed(route)) return null;
    if (route.path.files && now < (this.fileBackoff.get(route.path.binding)?.until ?? 0)) {
      const alt = this.io.lanPath?.(item);
      if (alt && alt.scope === item.scope && alt.peer === item.peer && alt.path.local && alt.path.bulk &&
          alt.path.via === 'lan_udp' && this.io.allowed(alt) && this.pathCurrent(alt) &&
          (!item.media || alt.path.typedAttachments === 1)) return alt;
    }
    return route;
  }

  private flightWake(f:Flight):number {
    if (!f.retried && f.handed === 'data' && f.ctx.path.bulk && f.ctx.path.via === 'lan_udp')
      return f.begin + LAN_RETRY_MS;
    return f.begin + FLIGHT_TIMEOUT;
  }

  private async rangeData(item:Item, start:number, end:number, ctx:Context):Promise<Control> {
    const bytes = await this.read(item,start,end-start);
    // Preview pixels may only travel inside the first accepted encrypted range.
    const sample=start===0 && (ctx.path.bulk || !ctx.path.local) && validThumb(item.thumb) ? {thumb:item.thumb} : {};
    return {...sample,k:'data', id:item.id, hash:item.hash, offset:start, bytes:bytesToBase64(bytes)};
  }

  tick(): Promise<void> {
    return this.run(async () => {
      const now = this.io.now();
      const list = await this.prune(now);
      if (this.consentRetries.size) await this.retryConsent(list, now);
      if (this.incoming && (this.incoming.until <= now || !list.includes(this.incoming.item) ||
          !this.io.allowed(this.incoming.ctx) || !this.pathCurrent(this.incoming.ctx))) {
        const old = this.incoming;
        this.incoming = undefined;
        void this.io.cancel(old.ctx, old.payload).catch(() => {});
      }
      if (this.flight) {
        const f = this.flight;
        // QA18: a mid-window acknowledgement saves a fresh copy of the item. Match it by durable identity and
        // follow that copy, or the still-healthy window was dropped and re-offered (an extra round trip).
        const stored = list.find(x => this.same(x, f.item));
        if (stored && stored.hash === f.item.hash) f.item = stored;
        const current = !!stored && stored.hash === f.item.hash;
        const live = this.io.path(f.ctx.peer,f.ctx);
        const usable = current && live && samePath(live,f.ctx) && this.io.allowed(live) &&
          (!f.item.media || live.path.typedAttachments === 1);
        const fast = usable && f.ctx.path.via === 'ble' && now - f.begin >= PROMOTE_BLE_MS
          ? this.outbound(f.item,now) : null;
        if (fast && (fast.path.files || (fast.path.bulk && fast.path.via === 'lan_udp')) &&
            (!f.item.media || fast.path.typedAttachments === 1) && this.pathCurrent(fast)) {
          // Renegotiate progress with the receiver. Never copy an ACK or proof to another radio.
          this.flight = undefined;
          this.receiverOffsets.delete(this.identity(f.item));
          this.io.wakeAt?.(now);
        } else if (usable && now - f.begin < FLIGHT_TIMEOUT) {
          if (now >= this.flightWake(f)) {
            // One loss recovery on this same verified LAN binding. A duplicate causes only
            // a durable progress response. The original deadline and abuse limits still apply.
            f.retried = true;
            this.io.wakeAt?.(f.begin + FLIGHT_TIMEOUT);
            let at = f.start;
            for (const to of (f.parts ?? [f.end]).filter(b => b > f.start)) {
              const data = await this.rangeData(f.item,at,to,f.ctx);
              if (this.io.now() >= f.begin + FLIGHT_TIMEOUT || !this.pathCurrent(f.ctx) || !this.io.allowed(f.ctx) ||
                  !(await this.io.send(f.ctx,data))) break;
              at = to;
            }
          }
          this.io.wakeAt?.(this.flightWake(f));
          return;
        } else {
          this.flight = undefined;
          this.receiverOffsets.delete(this.identity(f.item));
          // QA18: one lost Wi-Fi datagram is not a dead link. Keep a still-verified LAN route for one more
          // try; only a second consecutive LAN timeout cools it (Bluetooth bulk keeps the original rule).
          const lanMiss = usable && f.ctx.path.bulk && f.ctx.path.via === 'lan_udp' && !this.lanMissed.has(f.ctx.scope);
          if (lanMiss) this.lanMissed.add(f.ctx.scope);
          else if (usable && f.ctx.path.bulk) { this.lanMissed.delete(f.ctx.scope); this.io.failedPath?.(f.ctx); }
          if (f.file) {
            this.postponeFile(f.ctx,now);
            void this.io.cancel(f.ctx,f.file).catch(() => {});
          }
          if (!current) return;
          const due = now + Math.min(30_000, 500 * 2 ** Math.min(6, f.item.failures));
          await this.save({...f.item, failures: f.item.failures + 1, due});
          if (usable) {
            // Local handoff can succeed after the peer's proof has aged out. Refresh the same
            // authenticated binding before recovery, with a bounded rate even under repeated loss.
            if (f.offer && now >= this.nextRecoverySeek && this.io.seek) {
              this.nextRecoverySeek = now + 20_000;
              void this.io.seek(f.item.peer,f.item.scope,true).catch(() => {});
            }
          }
          this.io.wakeAt?.(due);
          return;
        }
      }
      const item = list.filter(x => x.mine && !x.complete && !stopped(x) && x.due <= now)
        .sort((a,b) => a.due - b.due).find(x => {
          const path = this.io.path(x.peer);
          return path && x.scope === path.scope && this.io.allowed(path) && (!x.media || path.path.typedAttachments === 1);
        });
      if (!item) {
        // A link event can arrive before a durable retry is due. Keep that wake even if this tick has no work.
        const due = list.filter(x => x.mine && !x.complete && !stopped(x) && x.due > now && x.due !== Number.MAX_SAFE_INTEGER)
          .reduce((earliest,x) => Math.min(earliest,x.due),Infinity);
        if (Number.isFinite(due)) this.io.wakeAt?.(due);
        const candidates = list.filter(x => x.mine && !x.complete && !stopped(x) && x.due <= now && !this.io.path(x.peer));
        const pending = candidates[this.seekCursor % candidates.length];
        if (pending && now >= this.nextSeek) {
          this.seekCursor++;
          this.nextSeek = now + 20_000;
          await this.io.seek?.(pending.peer,pending.scope);
        }
        if (pending && this.io.seek) this.io.wakeAt?.(this.nextSeek);
        return;
      }
      const ctx = this.outbound(item,now);
      if (!ctx || ctx.scope !== item.scope || !this.io.allowed(ctx) || (item.media && ctx.path.typedAttachments !== 1)) return;
      if (now >= this.nextSeek) {
        this.nextSeek = now + 20_000;
        // Give ongoing transfers a chance to refresh without suspending their current proof.
        void this.io.seek?.(item.peer,item.scope).catch(() => {});
      }
      const remembered = this.receiverOffsets.get(this.identity(item));
      const current = remembered && samePath(remembered.ctx,ctx) ? remembered.offset : undefined;
      if (current === undefined || current >= item.size) {
        this.flight = {item, ctx, start:0, end:item.size, begin:now, offer:true};
        const queued = await this.io.send(ctx, {k:'offer', ...(item.seq?{resumed:item.seq}:{}), id:item.id, hash:item.hash, name:item.name, size:item.size, created:item.created, ...(item.media ? {media:item.media} : {})});
        if (queued) {
          this.flight.handed = 'offer';
          this.io.wakeAt?.(now + FLIGHT_TIMEOUT);
        }
        else await this.retryAfterRefusal(item,now);
        return;
      }
      const remaining = item.size - current;
      const filePath = this.useFile(ctx, Math.min(remaining, FILE_RANGE), now);
      const end = current + Math.min(remaining, filePath ? FILE_RANGE : ctx.path.bulk && ctx.path.via==='lan_udp' ? LAN_RANGE : BYTES_RANGE);
      const data = await this.rangeData(item,current,end,ctx);
      if (!this.pathCurrent(ctx) || !this.io.allowed(ctx)) {
        this.io.wakeAt?.(this.io.now());
        return;
      }
      const flight: Flight = {item, ctx, start:current, end, begin:now};
      this.flight = flight;
      if (filePath) {
        const stage = await this.io.stage(ctx, data);
        if (stage) {
          flight.file = stage.payload;
          if (!(await this.io.send(ctx, {k:'file', id:item.id, hash:item.hash, offset:current, payload:stage.payload, length:stage.length}))) {
            void this.io.cancel(ctx,stage.payload).catch(() => {});
            await this.retryAfterRefusal(item,now);
          }
        } else {
          // Mark the local route as slow for this trial, so resume can use bounded BYTES.
          this.postponeFile(ctx,now);
          this.flight = undefined;
          this.io.wakeAt?.(now);
        }
      } else {
        if (await this.io.send(ctx,data)) {
          flight.handed = 'data';
          // QA18 window: send the next consecutive ranges now rather than one per acknowledgement.
          // Each is a normal sealed range for this same verified path; the receiver still accepts
          // only its next offset, so a gap simply times out and resumes from the durable offset.
          const width = Math.max(1, Math.min(8, Math.floor(this.io.window?.(ctx) ?? 1)));
          const step = ctx.path.bulk && ctx.path.via==='lan_udp' ? LAN_RANGE : BYTES_RANGE;
          const parts = [end];
          while (parts.length < width && parts[parts.length - 1]! < item.size) {
            const at = parts[parts.length - 1]!, to = Math.min(item.size, at + step);
            const more = await this.rangeData(item,at,to,ctx);
            if (this.flight !== flight || !this.pathCurrent(ctx) || !this.io.allowed(ctx) || !(await this.io.send(ctx,more))) break;
            parts.push(to);
          }
          if (parts.length > 1 && this.flight === flight) { flight.parts = parts; flight.end = parts[parts.length - 1]!; }
        }
        else await this.retryAfterRefusal(item,now);
      }
      if (this.flight === flight) this.io.wakeAt?.(this.flightWake(flight));
    });
  }

  private async retryAfterRefusal(item: Item, now: number): Promise<void> {
    this.flight = undefined;
    const due = now + Math.min(30_000, 500 * 2 ** Math.min(6, item.failures));
    this.io.wakeAt?.(due);
    const ctx=this.io.path(item.peer);
    if(ctx?.path.bulk && ctx.scope===item.scope)this.io.failedPath?.(ctx);
    await this.save({...item, failures: item.failures + 1, due});
  }

  receive(ctx: Context, raw: unknown, nativePayload?: string, onOffer?: (decision: MediaOfferDecision) => void): Promise<void> {
    return this.run(async () => {
      const now = this.io.now();
      const m = parse(raw);
      const live = this.io.path(ctx.peer,ctx);
      if (!m) return onOffer?.(MediaOfferDecision.Malformed);
      if (!live || !samePath(live, ctx)) return onOffer?.(MediaOfferDecision.RouteChanged);
      if (!this.io.allowed(ctx)) return onOffer?.(MediaOfferDecision.Policy);
      const list = await this.prune(now);
      const mine = m.k==='flow' ? !m.sender : m.k === 'progress' || m.k === 'ready';
      const existing = list.find(x => x.scope === ctx.scope && x.id === m.id && x.mine === mine);
      if (existing?.removed) return onOffer?.(MediaOfferDecision.Cleared);
      if (existing && existing.hash !== m.hash) return onOffer?.(MediaOfferDecision.DigestConflict);
      if ((existing?.media || (m.k === 'offer' && m.media)) && live.path.typedAttachments !== 1) return onOffer?.(MediaOfferDecision.TypedUnsupported);
      if (m.k==='flow') {
        if(nativePayload || !existing || existing.complete || existing.hold==='cancel'||existing.remote==='cancel' ||
           (m.seq<=(existing.remoteSeq??0) && !(m.seq===existing.remoteSeq && m.state===existing.remote && this.same(this.flight?.item,existing) && !!this.flight?.offer)) || (m.state==='wait' && (existing.offset!==0 || existing.media)))return;
        const remote=m.state==='resume'?undefined:m.state;
        await this.save({...existing,thumb:remote==='cancel'?undefined:existing.thumb,remote,remoteSeq:m.seq,failures:0,due:now+(remote?30000:0)});
        await this.interrupt(existing);
        if(remote && remote!=='cancel' && existing.mine)this.io.wakeAt?.(now+30000);
        return;
      }
      if(existing?.hold) { if(!nativePayload)await this.notify(existing);return; }
      if(existing?.remote==='cancel')return;
      if(existing?.remote && m.k!=='offer' && m.k!=='progress')return;
      if (m.k === 'offer') {
        if (nativePayload) return onOffer?.(MediaOfferDecision.WrongPayload);
        communicationQa('media_offer_verified',m.id,m.size);
        if (existing) {
          // Reoffers may resume only the original immutable manifest.
          if (existing.size === m.size && existing.name === m.name && existing.created === m.created &&
              existing.media?.kind === m.media?.kind &&
              (existing.media?.kind !== 'voice' || (m.media?.kind === 'voice' && existing.media.durationMs === m.media.durationMs))) {
            onOffer?.(MediaOfferDecision.AcceptedExisting);
            // A resumed sender may have lost its control packet. Only a strictly
            // newer authenticated offer can recover its own pause, never ours.
            if(existing.remote==='pause' && validCount(m.resumed,Number.MAX_SAFE_INTEGER) &&
                m.resumed>(existing.remoteSeq??0)){
              const resumed={...existing,remote:undefined,remoteSeq:m.resumed};
              await this.save(resumed);
              await this.progress(ctx,resumed);
            }else if(!existing.remote)await this.progress(ctx,existing);
          } else onOffer?.(MediaOfferDecision.ManifestConflict);
          return;
        }
        if (m.created <= (this.io.clearedAt?.(ctx.peer) ?? -1)) return onOffer?.(MediaOfferDecision.Cleared);
        if (Math.abs(now - m.created) > LIFE) return onOffer?.(MediaOfferDecision.Expired);
        if (list.filter(x => !x.mine && !x.complete && x.hold!=='cancel' && x.remote!=='cancel').length >= MAX_ACTIVE) return onOffer?.(MediaOfferDecision.ActiveLimit);
        if (list.some(x => x.scope === ctx.scope && !x.mine && !x.complete && !stopped(x) && !x.remote)) return onOffer?.(MediaOfferDecision.PeerBusy);
        if (!hasAttachmentStorage(list,m.size,m.media !== undefined,m.id)) return onOffer?.(MediaOfferDecision.StorageLimit);
        const item: Item = {id:m.id, name:m.name, size:m.size, hash:m.hash, created:m.created, ...(m.media ? {media:m.media} : {}),
          peer:ctx.peer, scope:ctx.scope, mine:false, ranges:[], offset:0, complete:false, failures:0, due:0, queuedAt:now,
          ...(this.io.manualFiles && !m.media ? {hold:'wait' as const,seq:1} : {})};
        try { await this.save(item); }
        catch (error) {
          onOffer?.(MediaOfferDecision.StorageError);
          throw error;
        }
        onOffer?.(MediaOfferDecision.AcceptedNew);
        if(item.hold)await this.notify(item);
        else await this.progress(ctx, item);
        return;
      }
      if (!existing) return;
      const f = this.flight;
      if (m.k === 'progress' || m.k === 'ready') {
        if (nativePayload || !f || f.item.id !== m.id || !samePath(f.ctx,ctx)) return;
        if (m.k === 'progress') this.lanMissed.delete(ctx.scope);
        if (m.k === 'ready') {
          if (f.file === m.payload && !f.submitted) {
            f.submitted = true;
            if (await this.io.submit(ctx,m.payload)) f.handed = 'data';
            else {
              this.postponeFile(ctx,now);
              this.flight = undefined;
              void this.io.cancel(ctx,m.payload).catch(() => {});
              this.io.wakeAt?.(now);
            }
          }
          return;
        }
        if (!f.offer && f.parts && !m.complete && m.offset > f.start && m.offset < f.end && f.parts.includes(m.offset)) {
          // A durable acknowledgement inside the window: credit it and keep the rest in flight.
          f.start = m.offset;
          f.begin = now;
          this.receiverOffsets.set(this.identity(existing), {offset:m.offset,ctx});
          await this.save({...existing, offset:m.offset, due:now, failures:0, remote:undefined, carrier:ctx.path.via ?? (ctx.path.local ? undefined : 'nearby')});
          this.io.wakeAt?.(this.flightWake(f));
          return;
        }
        if (m.offset > f.end || (!f.offer && m.offset !== f.end) || m.complete !== (m.offset === existing.size)) return;
        this.flight = undefined;
        if (f.file) void this.io.cancel(ctx,f.file).catch(() => {});
        if (m.offset > f.start && (f.file || this.receiverOffsets.has(this.identity(existing)))) {
          if (!this.samples.has(ctx.path.binding) && this.samples.size >= 32) this.samples.clear();
          const old = this.samples.get(ctx.path.binding) ?? {};
          if (f.file) this.fileBackoff.delete(ctx.path.binding);
          const mode = f.file ? 'file' : 'bytes';
          const rate = (m.offset - f.start) / Math.max(1, now - f.begin);
          this.samples.set(ctx.path.binding, {...old, [mode]:old[mode] ? (old[mode]! * 3 + rate) / 4 : rate});
        }
        if (m.complete) this.receiverOffsets.delete(this.identity(existing));
        else this.receiverOffsets.set(this.identity(existing), {offset:m.offset,ctx});
        await this.save({...existing, thumb:m.complete?undefined:existing.thumb, offset:m.offset, complete:m.complete, due:now, failures:0,remote:undefined,carrier:ctx.path.via ?? (ctx.path.local ? undefined : 'nearby')});
        if (m.complete) communicationQa('media_receipt',m.id,m.offset);
        return;
      }
      if (m.k === 'file') {
        if (nativePayload || existing.complete || m.offset !== existing.offset || !ctx.path.files || this.incoming) return;
        if (await this.io.expect(ctx, m.payload, m.length)) {
          this.incoming = {ctx, item:existing, payload:m.payload, at:m.offset, until:now + 6_000};
          await this.io.send(ctx, {k:'ready', id:m.id, hash:m.hash, payload:m.payload});
        }
        return;
      }
      if (m.k !== 'data') return;
      if (nativePayload) {
        const expected = this.incoming;
        if (!expected || expected.until <= now || expected.payload !== nativePayload ||
          expected.item.id !== m.id || expected.at !== m.offset || !samePath(expected.ctx,ctx)) return;
        this.incoming = undefined;
      }
      if (existing.complete || m.offset < existing.offset) { await this.progress(ctx,existing); return; }
      if (m.offset !== existing.offset) return;
      const data = base64ToBytes(m.bytes);
      const lan=ctx.path.bulk && ctx.path.via==='lan_udp';
      const max = nativePayload ? FILE_RANGE : lan ? LAN_RANGE : BYTES_RANGE;
      if (data.length !== Math.min(max, existing.size - existing.offset) || bytesToBase64(data) !== m.bytes) return;
      await this.io.set(this.blob(existing, m.offset), m.bytes);
      const stored = await this.io.get(this.blob(existing,m.offset));
      if (stored !== m.bytes) return;
      const canPreview=existing.media?.kind==='image'||(!existing.media&&jpegFileName(existing.name));
      const thumb=m.offset===0 ? (canPreview && validThumb(m.thumb) ? m.thumb : undefined) : existing.thumb;
      const next = {...existing, thumb, carrier:ctx.path.via ?? (ctx.path.local ? undefined : 'nearby'), offset: existing.offset + data.length,
        ranges:[...existing.ranges,{at:m.offset, length:data.length, files:Boolean(nativePayload),lan:lan ? true as const : undefined, hash:bytesToHex(sha256(data))}]};
      next.ranges = await this.coalesce(next);
      if (next.offset === next.size) {
        // If the final digest fails or a stored range disappears, a reoffer must inspect the prefix again.
        this.verifiedPrefixes.delete(existing);
        const hash = sha256.create();
        try {
          for (const range of next.ranges) hash.update(await this.read(next, range.at, range.length));
        } catch (error) {
          if (!(error instanceof IncompleteSavedAttachment)) throw error;
          return;
        }
        if (bytesToHex(hash.digest()) !== next.hash) return;
        if (next.media && !validDirectMediaBytes(next.media,await this.read(next,0,next.size))) return;
        next.thumb=undefined;
        next.complete = true;
      }
      await this.save(next);
      if (next.complete) communicationQa('media_persist',next.id,next.size);
      const verifiedOn = this.verifiedPrefixes.get(existing);
      if (existing.offset === 0 || (verifiedOn && samePath(verifiedOn,ctx))) this.verifiedPrefixes.set(next,ctx);
      await this.progress(ctx,next);
    });
  }

  // Commit the tombstone before removing encrypted ranges. Replayed offers must not restore the item.
  private async discard(item: Item): Promise<boolean> {
    const marker: Item = {...item, thumb:undefined, removed:true, complete:true, name:'', media:undefined, due:0};
    await this.save(marker);
    this.receiverOffsets.delete(this.identity(item));
    const f = this.flight;
    if (this.same(f?.item,item)) {
      this.flight = undefined;
      if (f.file) void this.io.cancel(f.ctx,f.file).catch(() => {});
      this.io.wakeAt?.(this.io.now());
    }
    const incoming = this.incoming;
    if (this.same(incoming?.item,item)) {
      this.incoming = undefined;
      void this.io.cancel(incoming.ctx,incoming.payload).catch(() => {});
    }
    // Keep the range plan until all removals succeed. A storage failure is retried at pruning.
    for (const range of item.ranges) await this.dropBlob(this.blob(item,range.at));
    if (!item.mine && !item.complete) await this.dropBlob(this.blob(item,item.offset));
    await this.save({...marker,ranges:[]});
    return true;
  }

  removeLocal(ctx: AttachmentOwner, id:string, mine:boolean, hash:string, current = () => true):Promise<boolean> {
    return this.run(async () => {
      const item = (await this.prune(this.io.now())).find(x => !x.removed && x.peer === ctx.peer &&
        x.scope === ctx.scope && x.id === id && x.mine === mine && x.hash === hash);
      return item && current() ? this.discard(item) : false;
    });
  }

  recallIncoming(ctx: AttachmentOwner, reference:string, current = () => true):Promise<boolean> {
    return this.run(async () => {
      if (!/^att:[0-9a-f]{60}$/.test(reference)) return false;
      const item = (await this.prune(this.io.now())).find(x => !x.mine && !x.removed &&
        x.peer === ctx.peer && x.scope === ctx.scope && attachmentRecallId(x) === reference);
      const now = this.io.now();
      if (!item || item.created > now + 300_000 || now - item.created > LIFE || !current()) return false;
      return this.discard(item);
    });
  }

  reconnectCandidates(): Promise<Pick<Context,'peer'|'scope'>[]> {
    return this.run(async () => {
      const pending = (await this.prune(this.io.now())).filter(item => !item.complete && !stopped(item) && (!item.mine || item.due !== Number.MAX_SAFE_INTEGER));
      const peers = new Map<string,Pick<Context,'peer'|'scope'>>();
      for (const item of pending) {
        if (!peers.has(item.scope)) peers.set(item.scope,{peer:item.peer,scope:item.scope});
      }
      return [...peers.values()];
    });
  }

  list(ctx: Pick<Context,'peer'|'scope'>): Promise<AttachmentView[]> {
    return this.run(async () => {
      const items = (await this.prune(this.io.now())).filter(item => !item.removed && item.peer === ctx.peer && item.scope === ctx.scope);
      const f = this.flight;
      if (!f?.handed || f.ctx.peer !== ctx.peer || f.ctx.scope !== ctx.scope) return items;
      const elapsed = this.io.now() - f.begin;
      const live = this.io.path(ctx.peer,f.ctx);
      if (elapsed < 0 || elapsed >= FLIGHT_TIMEOUT || !live || !samePath(live,f.ctx) ||
          !this.io.allowed(live) || (f.item.media && live.path.typedAttachments !== 1)) return items;
      return items.map(item => item.mine && !item.complete && item.id === f.item.id && item.hash === f.item.hash
        ? {...item, handoff:f.handed} : item);
    });
  }

  completed(ctx: Pick<Context,'peer'|'scope'>, id: string, mine: boolean): Promise<{ name: string; data: Uint8Array; media?: DirectMedia } | null> {
    return this.run(async () => {
      const item = (await this.prune(this.io.now())).find(x => x.id === id && x.scope === ctx.scope && x.mine === mine && x.peer === ctx.peer && !x.removed && x.complete);
      if (!item) return null;
      const data = await this.read(item, 0, item.size);
      return bytesToHex(sha256(data)) === item.hash && (!item.media || validDirectMediaBytes(item.media,data))
        ? {name:item.name, data, ...(item.media ? {media:item.media} : {})} : null;
    });
  }
}

export type { AttachmentOwner, Context, Control, Item, TransferIo };
