/**
 * Bootstrap — how a device learns which hubs exist without trusting any single one of them.
 *
 * The owner signs a small document offline (tools/sign-bootstrap.mjs). Its public key is pinned in the app; hubs
 * merely store and serve the signed blob. A device accepts a document only if the signature verifies under a pinned
 * key, it is not expired, and its sequence number is not lower than the last one accepted (no roll-back). The last
 * good document is cached, so a device keeps working when every bootstrap source is unreachable, and it always has
 * the compiled-in defaults.
 */
import { fromB64u, fromUtf8, utf8 } from './bytes';
import { verify } from './crypto';

export interface HubEndpoint {
  name: string;
  kind: 'cloudflare' | 'oracle' | 'vps' | 'community';
  url: string;
  priority: number;
}

export interface BootstrapDoc {
  seq: number;
  exp: number;
  hubs: HubEndpoint[];
  /** Feature switches the owner may turn OFF remotely. A document can never turn on what the build ships disabled. */
  disable?: string[];
  minAppVersion?: Record<string, string>;
}

export type BootstrapResult = { ok: true; doc: BootstrapDoc } | { ok: false; reason: string };

const KINDS = new Set(['cloudflare', 'oracle', 'vps', 'community']);

export function verifyBootstrap(signed: unknown, pinnedKeys: readonly Uint8Array[], nowMs: number, lastSeq: number): BootstrapResult {
  const s = signed as { v?: unknown; payload?: unknown; sig?: unknown } | null;
  if (!s || s.v !== 1 || typeof s.payload !== 'string' || typeof s.sig !== 'string' || s.payload.length > 16_384) return { ok: false, reason: 'malformed' };
  let sig: Uint8Array;
  let raw: Uint8Array;
  try {
    sig = fromB64u(s.sig);
    raw = fromB64u(s.payload);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  const msg = utf8('umesh-bootstrap-v1|' + s.payload);
  if (!pinnedKeys.some((k) => verify(k, msg, sig))) return { ok: false, reason: 'bad_signature' };
  let doc: BootstrapDoc;
  try {
    doc = JSON.parse(fromUtf8(raw)) as BootstrapDoc;
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (!doc || typeof doc.seq !== 'number' || typeof doc.exp !== 'number' || !Array.isArray(doc.hubs)) return { ok: false, reason: 'malformed' };
  if (nowMs >= doc.exp) return { ok: false, reason: 'expired' };
  if (doc.seq < lastSeq) return { ok: false, reason: 'rollback' };
  const hubs: HubEndpoint[] = [];
  for (const h of doc.hubs.slice(0, 8)) {
    if (!h || typeof h.name !== 'string' || typeof h.url !== 'string' || !KINDS.has(h.kind)) continue;
    if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(h.url)) continue; // https, host only: no paths, no credentials, no IP tricks via userinfo
    hubs.push({ name: h.name.slice(0, 32), kind: h.kind, url: h.url, priority: Number.isFinite(h.priority) ? h.priority : 9 });
  }
  if (hubs.length === 0) return { ok: false, reason: 'no_usable_hub' };
  return { ok: true, doc: { seq: doc.seq, exp: doc.exp, hubs, disable: Array.isArray(doc.disable) ? doc.disable.filter((x) => typeof x === 'string').slice(0, 32) : [] } };
}

/** Picks the endpoints to use: the newest verified document, else the cached one, else the compiled-in defaults. */
export function chooseEndpoints(candidates: unknown[], cached: unknown, defaults: readonly HubEndpoint[], pinnedKeys: readonly Uint8Array[], nowMs: number, lastSeq: number): { hubs: HubEndpoint[]; source: 'fresh' | 'cached' | 'defaults'; seq: number; disable: string[] } {
  let best: BootstrapDoc | null = null;
  for (const c of candidates) {
    const r = verifyBootstrap(c, pinnedKeys, nowMs, lastSeq);
    if (r.ok && (!best || r.doc.seq > best.seq)) best = r.doc;
  }
  if (best) return { hubs: best.hubs, source: 'fresh', seq: best.seq, disable: best.disable ?? [] };
  const r = verifyBootstrap(cached, pinnedKeys, nowMs, lastSeq);
  if (r.ok) return { hubs: r.doc.hubs, source: 'cached', seq: r.doc.seq, disable: r.doc.disable ?? [] };
  return { hubs: defaults.slice(), source: 'defaults', seq: lastSeq, disable: [] };
}
