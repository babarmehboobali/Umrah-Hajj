/**
 * 1.3.0 / 11.8.0 — forward-secret friend DM sessions (fdm v3) with DUAL-OPEN migration.
 *
 * Rollout rules (a 1.2.1 / 11.7.1 phone must keep chatting with an upgraded one):
 *  - an upgraded phone advertises `cap: 3` + its signed-prekey inside a SEALED field (`cs`) of every friend DM and
 *    receipt (old builds ignore unknown fields); nothing is sent in v3 to a friend until they advertised it;
 *  - the friend whose userId sorts lower starts the session (no crossing handshakes); until a session exists both
 *    sides keep using the legacy sealed format, which every version can open;
 *  - a friend that sends a sealed legacy DM/receipt WITHOUT `cap` is (again) treated as an old build: the session is
 *    dropped and queued messages are re-sealed in the legacy format (they reinstalled an older APK);
 *  - if a v3 message cannot be opened (session lost after a reinstall/restore), the receiver answers with a sealed
 *    "reset" receipt; the sender drops its session and re-sends those messages in the legacy format.
 *
 * Sessions, prekeys and peer capabilities are kept in the SQLCipher-encrypted store (secureKv).
 */
import * as Crypto from 'expo-crypto';
import { x25519 } from '@noble/curves/ed25519';
import { toBase64, fromBase64 } from '@/crypto/bytes';
import {
  canSend,
  envelopeDigest,
  initInitiator,
  initResponder,
  isRatchetState,
  ratchetDecrypt,
  ratchetEncrypt,
  type Fdm3Envelope,
  type PartyIdentity,
  type RandomBytes,
  type RatchetState,
} from '@/crypto/friendRatchet';
import { secureGetItem, secureSetItem } from '@/store/secureKv';
import {
  completeJournalText, hasJournaledDigest, readJournalText, receiveJournalAddress, reserveJournalText,
  type ReceiveContext, type ReceiveDelivery, type ReceiveJournal,
} from './friendReceiveJournal';

export const FDM_CAP = 3;
const STORE_KEY = 'smartpath-fdm3-v1';
/** A signed prekey is replaced every 30 days; the previous one still opens new sessions for 30 more days. */
export const SPK_ROTATE_MS = 30 * 24 * 3600_000;
/** Port of RoamMesh 5.1 F5: X3DH ephemeral keys already used to build a session, remembered per friend (newest last). */
export const USED_EK_MAX = 64;

export interface CapAdvert {
  cap: number;
  spk: string;
  sid: number;
  /** 1.4.0 / 11.9.0: this phone understands the Smart Courier `friend_carry` channel (a routing preference only). */
  carry?: 1;
  fcall?: 1;
}
export interface PeerCap extends CapAdvert {
  at: number;
}
interface Spk {
  id: number;
  priv: string;
  pub: string;
  at: number;
}
interface Persisted {
  v: 1;
  spk: Spk | null;
  prevSpk: Spk | null;
  caps: Record<string, PeerCap>;
  sessions: Record<string, RatchetState>;
  /** userId -> envelope digests already opened (verbatim re-sends after their key was used). */
  opened: Record<string, string[]>;
  receiveJournal: ReceiveJournal;
  /**
   * Port of RoamMesh 5.1 F5: friend's X3DH ephemeral keys that already built a session here. Kept across dropSession /
   * notePeerLegacy (both clear `opened`), so an old first message can never rebuild its session. Optional on disk:
   * stores written before this field load with an empty map.
   */
  eks: Record<string, string[]>;
}

const empty = (): Persisted => ({ v: 1, spk: null, prevSpk: null, caps: {}, sessions: {}, opened: {}, receiveJournal: {}, eks: {} });
let data: Persisted = empty();
let loaded = false;
let loading: Promise<void> | null = null;
let saveChain: Promise<void> = Promise.resolve();
let latestSave = Promise.resolve(true);
const journalWrites = new Map<string, { result: Promise<boolean>; failed: boolean }>();
let rand: RandomBytes = (n) => Crypto.getRandomBytes(n);

export function __resetFriendSessionsForTests(r?: RandomBytes): void {
  data = empty();
  journalWrites.clear();
  latestSave = Promise.resolve(true);
  loaded = true;
  loading = null;
  if (r) rand = r;
}
export function __exportFriendSessions(): Persisted {
  return JSON.parse(JSON.stringify(data)) as Persisted;
}
export function __importFriendSessions(p: Persisted): void {
  data = { ...empty(), ...(JSON.parse(JSON.stringify(p)) as Persisted) };
  journalWrites.clear();
  latestSave = Promise.resolve(true);
  loaded = true;
}

export function friendSessionsLoaded(): boolean {
  return loaded;
}

export async function ensureFriendSessions(): Promise<void> {
  if (loaded) return;
  if (!loading) {
    loading = (async () => {
      try {
        const raw = await secureGetItem(STORE_KEY);
        if (raw) {
          const p = JSON.parse(raw) as Persisted;
          if (p && p.v === 1) {
            data = { ...empty(), ...p };
            if (!data.eks || typeof data.eks !== 'object') data.eks = {};
            for (const [k, st] of Object.entries(data.sessions)) if (!isRatchetState(st)) delete data.sessions[k];
          }
        }
      } catch {
        data = empty();
      }
      loaded = true;
    })();
  }
  await loading;
}

function save(): Promise<boolean> {
  const snapshot = JSON.stringify(data);
  const result = saveChain.then(() => secureSetItem(STORE_KEY,snapshot)).then(() => true, () => false);
  latestSave = result;
  saveChain = result.then(() => undefined);
  return result;
}

/** Returns false while a ratchet snapshot cannot be committed. Never put new ciphertext on the air in that case. */
export async function ensureFriendSessionCheckpoint(): Promise<boolean> {
  const writing = latestSave;
  if (await writing) return true;
  return latestSave === writing ? save() : latestSave;
}

function journalCheckpoint(key: string, initial?: Promise<boolean>): Promise<boolean> {
  const previous = journalWrites.get(key);
  if (!initial && !previous) return Promise.resolve(true); // loaded from disk, or an earlier successful write
  if (!initial && previous && !previous.failed) return previous.result;
  for (const tracked of journalWrites.keys()) if (!data.receiveJournal[tracked]) journalWrites.delete(tracked);
  const write = { result:initial ?? save(), failed:false };
  journalWrites.set(key,write);
  void write.result.then(ok => {
    if (journalWrites.get(key) !== write) return;
    if (ok) journalWrites.delete(key);
    else write.failed = true;
  });
  return write.result;
}

export function finishFriendReceive(key: string): void {
  if (completeJournalText(data.receiveJournal,key)) void save();
}

/**
 * Resolves when every change made so far is on disk (or its write failed). Port of RoamMesh 5.1 F6 (write-ahead): a v3
 * frame or a receipt is put on the air only after this resolved, so a crash can never bring back a sending chain that
 * already produced a frame (the cause of "stale state" without any restore).
 */
export function flushFriendSessions(): Promise<void> {
  return saveChain;
}

function rotateIfNeeded(now: number): void {
  if (data.spk && now - data.spk.at < SPK_ROTATE_MS) return;
  const priv = rand(32);
  const next: Spk = { id: ((data.spk?.id ?? 0) + 1) % 1_000_000, priv: toBase64(priv), pub: toBase64(x25519.getPublicKey(priv)), at: now };
  data.prevSpk = data.spk;
  data.spk = next;
  save();
}

/** Our capability advert (sealed by the caller into `cs`). Null until loaded. */
export function myCapAdvert(now: number = Date.now()): CapAdvert | null {
  if (!loaded) return null;
  rotateIfNeeded(now);
  return { cap: FDM_CAP, spk: data.spk!.pub, sid: data.spk!.id, carry: 1, fcall: 1 };
}

export function parseCapAdvert(raw: string | null): CapAdvert | null {
  if (!raw) return null;
  try {
    const c = JSON.parse(raw) as CapAdvert;
    if (!c || typeof c.cap !== 'number' || c.cap < 3 || typeof c.spk !== 'string' || !Number.isInteger(c.sid)) return null;
    if (fromBase64(c.spk).length !== 32) return null;
    return { cap: Math.floor(c.cap), spk: c.spk, sid: c.sid, ...(c.fcall === 1 ? { fcall: 1 as const } : {}), ...(c.carry === 1 ? { carry: 1 as const } : {}) };
  } catch {
    return null;
  }
}

export function peerCap(userId: string): PeerCap | undefined {
  return data.caps[userId];
}

/** Sealed advert from a friend: they run 1.3.0 / 11.8.0 or newer. */
export function notePeerCap(userId: string, adv: CapAdvert, now: number): void {
  const cur = data.caps[userId];
  if (cur && cur.spk === adv.spk && cur.sid === adv.sid && cur.cap === adv.cap && cur.carry === adv.carry && cur.fcall === adv.fcall) return;
  data.caps[userId] = { ...adv, at: now };
  save();
}

/** A genuine sealed legacy DM/receipt WITHOUT an advert: the friend runs an old build. Returns true if it changed. */
export function notePeerLegacy(userId: string): boolean {
  const had = Boolean(data.caps[userId] || data.sessions[userId]);
  delete data.caps[userId];
  delete data.sessions[userId];
  delete data.opened[userId];
  if (had) save();
  return had;
}

export function dropSession(userId: string): void {
  if (!data.sessions[userId]) return;
  delete data.sessions[userId];
  delete data.opened[userId];
  save();
}

export function forgetFriend(userId: string): void {
  const hadEks = Boolean(data.eks[userId]);
  delete data.eks[userId];
  if (!notePeerLegacy(userId) && hadEks) save();
}

function rememberEk(userId: string, ek: string): void {
  const list = [...(data.eks[userId] ?? []).filter((e) => e !== ek), ek];
  data.eks[userId] = list.length > USED_EK_MAX ? list.slice(list.length - USED_EK_MAX) : list;
}

export function hasSession(userId: string): boolean {
  return Boolean(data.sessions[userId]);
}

/** The friend with the lower userId starts the session. */
export function isInitiator(myUserId: string, theirUserId: string): boolean {
  return myUserId < theirUserId;
}

/**
 * Seals `plaintext` in v3 when possible. Null = use the legacy format (old friend, no session yet and we are not the
 * initiator, or keys missing). Starts a session when we are the initiator and know their prekey.
 */
export function sealV3(me: PartyIdentity, myPriv: Uint8Array | null, peer: PartyIdentity, plaintext: string, now: number): Fdm3Envelope | null {
  if (!loaded || !myPriv) return null;
  const cap = data.caps[peer.userId];
  if (!cap || cap.cap < FDM_CAP) return null;
  let st = data.sessions[peer.userId];
  try {
    if (!st) {
      if (!isInitiator(me.userId, peer.userId)) return null;
      st = initInitiator(me, myPriv, peer, cap.spk, cap.sid, rand, now);
    }
    if (!canSend(st)) return null;
    const out = ratchetEncrypt(st, plaintext, rand);
    data.sessions[peer.userId] = out.state;
    save();
    return out.env;
  } catch {
    return null;
  }
}

export type OpenV3Result = { ok: true; text: string; delivery?: ReceiveDelivery; recovered?: true } | { ok: false; replay: boolean; deferred?: true; receiptScope?: string };

/** Opens a v3 envelope from a friend. Commits the session only when the AEAD tag verified. */
export function openV3(me: PartyIdentity, myPriv: Uint8Array | null, peer: PartyIdentity, env: Fdm3Envelope, now: number, incoming?: ReceiveContext): OpenV3Result {
  if (!loaded || !myPriv) return { ok: false, replay: false };
  const address = incoming && receiveJournalAddress(me,peer,env);
  const saved = address && data.receiveJournal[address.key];
  if (saved && address && incoming) {
    if (saved.id !== incoming.id || saved.sentAt !== incoming.sentAt) return {ok:false,replay:true,deferred:true};
    if (!saved.sealed) return {ok:false,replay:true,receiptScope:saved.scope};
    const text = readJournalText(myPriv,address.key,saved);
    if (text === null) return {ok:false,replay:true,deferred:true};
    return {ok:true,text,recovered:true,delivery:{
      key:address.key,scope:saved.scope,receivedAt:saved.receivedAt,durable:journalCheckpoint(address.key),
    }};
  }
  const digest = envelopeDigest(env);
  const isBoundReplay = () => !!address && hasJournaledDigest(data.receiveJournal,address.scope,digest);
  if ((data.opened[peer.userId] ?? []).includes(digest)) {
    return isBoundReplay() ? {ok:false,replay:true,deferred:true} : {ok:false,replay:true};
  }
  const tryWith = (st: RatchetState | undefined) => (st ? ratchetDecrypt(st, env, rand) : null);
  let res = null as ReturnType<typeof ratchetDecrypt>;
  const cur = data.sessions[peer.userId];
  // Same session (or a responder session made from this very X3DH header).
  if (cur && (!env.x || cur.ek === env.x.ek || cur.role === 'i')) res = tryWith(cur);
  let builtFrom: string | null = null;
  // Port of RoamMesh 5.1 F5: an ephemeral key builds a session ONCE. An old first message (its digest aged out of
  // `opened`, or `opened` was cleared by a reset) can never rebuild that session, replace the current one and bring
  // back its message keys. A genuinely new session from the friend always carries a fresh ephemeral key.
  const ekKnown = env.x ? (data.eks[peer.userId] ?? []).includes(env.x.ek) || cur?.ek === env.x.ek : false;
  if (!res && env.x && !ekKnown) {
    // A (new) session started by the friend: build it from our current or previous prekey.
    for (const spk of [data.spk, data.prevSpk]) {
      if (!spk || spk.id !== env.x.sid) continue;
      try {
        res = tryWith(initResponder(me, myPriv, fromBase64(spk.priv), peer, env.x.ek, now));
      } catch {
        res = null;
      }
      if (res) {
        builtFrom = env.x.ek;
        break;
      }
    }
  }
  if (!res) return isBoundReplay() ? {ok:false,replay:true,deferred:true} : {ok:false,replay:false};
  const retain = address && incoming && incoming.keep(res.text);
  if (retain && !reserveJournalText(data.receiveJournal,myPriv,address.key,address.scope,digest,incoming,res.text,now,rand)) {
    return {ok:false,replay:false,deferred:true};
  }
  if (builtFrom) rememberEk(peer.userId, builtFrom);
  data.sessions[peer.userId] = res.state;
  const list = [...(data.opened[peer.userId] ?? []), digest];
  data.opened[peer.userId] = list.length > 300 ? list.slice(list.length - 300) : list;
  // A v3 message proves they run 1.3.0+ even if we never saw their advert.
  const checkpoint = save();
  const delivery = retain ? {key:address.key,scope:address.scope,receivedAt:now,durable:journalCheckpoint(address.key,checkpoint)} : undefined;
  return {ok:true,text:res.text,...(delivery ? {delivery} : {})};
}

/** v3 plaintext payloads (only ever read by 1.3.0 / 11.8.0+). */
export type Fdm3Payload =
  | { k: 'read'; ids: string[] }
  | { k: 'm'; t: string; rr?: 1; n?: string; re?: { id: string; s: string } }
  | { k: 'react'; id: string; e: string }
  | { k: 'edit'; id: string; t: string }
  | { k: 'del'; id: string }
  | { k: 'call'; cid: string; key: string; at: number }
  | { k: 'hello'; n?: string };

export function parseFdm3Payload(raw: string): Fdm3Payload | null {
  try {
    const p = JSON.parse(raw) as Fdm3Payload;
    if (!p || typeof p !== 'object') return null;
    const str = (v: unknown, max: number) => typeof v === 'string' && v.length <= max;
    switch (p.k) {
      case 'm':
        if (!str(p.t, 4000)) return null;
        if (p.n !== undefined && !str(p.n, 80)) return null;
        if (p.re !== undefined && !(p.re && str(p.re.id, 64) && str(p.re.s, 200))) return null;
        return p;
      case 'read':
        // No unsolicited message, read range, or unbounded receipt list.
        return Array.isArray(p.ids) && p.ids.length > 0 && p.ids.length <= 8 &&
          p.ids.every(id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id)) &&
          new Set(p.ids).size === p.ids.length ? { k: 'read', ids: p.ids } : null;
      case 'react':
        return str(p.id, 64) && str(p.e, 16) ? p : null;
      case 'edit':
        return str(p.id, 64) && str(p.t, 4000) && p.t.trim() ? p : null;
      case 'del':
        return str(p.id, 64) ? p : null;
      case 'call':
        return typeof p.cid === 'string' && /^[a-z0-9]{4,40}$/i.test(p.cid) && str(p.key,64) && Number.isFinite(p.at) ? p : null;
      case 'hello':
        return p.n === undefined || str(p.n, 80) ? p : null;
      default:
        return null;
    }
  } catch {
    return null;
  }
}
