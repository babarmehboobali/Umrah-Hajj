/** A connection proof is carried inside the existing friend's authenticated encryption. The
 * native binding is SHA-256 of Nearby's raw UKEY2 authentication token on this connection.
 * A relay's two connections have different bindings. Never substitute advertised names or digits. */
export interface DirectProof {
  protocol: 'smartpath-nearby-bytes-v1';
  op: 'probe' | 'reply';
  from: string;
  to: string;
  nonce: string;
  binding: string;
  ts: number;
  attachments?: 1 | 2;
  typedAttachments?: 1;
}
export interface DirectRoute { token: string; binding: string; attachments?: 1 | 2; typedAttachments?: 1 }
interface Entry extends DirectRoute { peer: string; key: string; nonce: string; at: number; order: number; verified: boolean; deferredOffer?: object; retry?: { nonce: string; at: number } }
const PROOF_MS = 15_000, ROUTE_MS = 120_000, LIMIT = 64;
const digest = /^[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export class FriendDirectLinks {
  private routes = new Map<string, Entry>();
  private candidates = new Map<string, Entry>();
  private nextOrder = 0;
  private answered = new Map<string, number>();

  private prune(now: number): void {
    for (const [peer, entry] of this.routes) {
      if (now < entry.at || now - entry.at >= (entry.verified ? ROUTE_MS : PROOF_MS)) this.routes.delete(peer);
    }
    for (const [peer, candidate] of this.candidates) {
      if (now < candidate.at || now - candidate.at >= PROOF_MS) this.candidates.delete(peer);
    }
    for (const [id, expiry] of this.answered) if (now > expiry) this.answered.delete(id);
  }

  begin(me: string, peer: string, key: string, route: DirectRoute, newNonce: () => string, now: number, refresh: boolean | 'reconnect' = false): DirectProof | null {
    this.prune(now);
    if (!key || !route.token || !digest.test(route.binding)) return null;
    const current = this.routes.get(peer);
    const candidateId = JSON.stringify([peer, route.token]);
    if (this.candidates.has(candidateId) || this.candidates.size >= LIMIT) return null;
    if ([...this.candidates.values()].filter(candidate => candidate.peer === peer).length >= 4) return null;
    if (current?.key === key && current.token === route.token && current.binding === route.binding &&
        (!refresh || (refresh !== 'reconnect' && now - current.at < 30_000))) return null;
    if (!current && this.routes.size >= LIMIT) return null;
    const nonce = newNonce();
    if (!uuid.test(nonce)) return null;
    this.candidates.set(candidateId, {...route, peer, key, nonce, verified: false, at: now, order:++this.nextOrder});
    return {protocol:'smartpath-nearby-bytes-v1', op:'probe', from:me, to:peer, binding:route.binding, nonce, ts:now};
  }

  receive(me: string, peer: string, key: string, route: DirectRoute, plain: string, now: number): DirectProof | null {
    this.prune(now);
    if (!key || !route.token || !digest.test(route.binding) || plain.length > 600) return null;
    let p: DirectProof;
    try { p = JSON.parse(plain); } catch { return null; }
    if (!p || p.protocol !== 'smartpath-nearby-bytes-v1' || p.from !== peer || p.to !== me ||
        typeof p.nonce !== 'string' || !uuid.test(p.nonce) || p.binding !== route.binding ||
        !Number.isSafeInteger(p.ts) || Math.abs(now - p.ts) > PROOF_MS) return null;
    if (p.op === 'probe') {
      const id = JSON.stringify([key, route.token, p.nonce]);
      if (this.answered.has(id) || this.answered.size >= LIMIT) return null;
      this.answered.set(id, p.ts + PROOF_MS);
      return {...p, from:me, to:peer, op:'reply'};
    }
    const candidateId = JSON.stringify([peer, route.token]);
    const e = this.candidates.get(candidateId);
    const matchingNonce = e && ((e.nonce === p.nonce && e.at === p.ts) ||
      (e.retry?.nonce === p.nonce && e.retry.at === p.ts));
    if (p.op === 'reply' && e && !e.verified && e.key === key && e.token === route.token &&
        e.binding === route.binding && matchingNonce) {
      e.verified = true;
      e.attachments = p.attachments === 1 || p.attachments === 2 ? p.attachments : undefined;
      e.typedAttachments = e.attachments && p.typedAttachments === 1 ? 1 : undefined;
      e.at = now;
      this.candidates.delete(candidateId);
      const current = this.routes.get(peer);
      if ((!current && this.routes.size < LIMIT) || (current && current.order < e.order)) {
        this.routes.set(peer,e);
        for (const [id, candidate] of this.candidates) {
          if (candidate.peer === peer && candidate.order < e.order) this.candidates.delete(id);
        }
      }
    }
    return null;
  }

  pendingBinding(peer: string, key: string, token: string, now: number): string | undefined {
    this.prune(now);
    const candidate = this.candidates.get(JSON.stringify([peer, token]));
    return candidate?.key === key ? candidate.binding : undefined;
  }

  deferOffer(peer: string, key: string, route: DirectRoute, offer: object, now: number): 'stored' | 'occupied' | 'unavailable' {
    if (this.pendingBinding(peer, key, route.token, now) !== route.binding) return 'unavailable';
    const candidate = this.candidates.get(JSON.stringify([peer, route.token]));
    if (!candidate) return 'unavailable';
    // Keep one offer per pending proof. Later arrivals cannot change the retained offer or its expiry.
    if (candidate.deferredOffer) return 'occupied';
    candidate.deferredOffer = offer;
    return 'stored';
  }

  retryPendingProof(me: string, peer: string, key: string, route: DirectRoute, newNonce: () => string, now: number): DirectProof | null {
    if (this.pendingBinding(peer,key,route.token,now) !== route.binding) return null;
    const candidate = this.candidates.get(JSON.stringify([peer,route.token]));
    if (!candidate || candidate.retry) return null;
    const nonce = newNonce();
    if (nonce === candidate.nonce || !uuid.test(nonce)) return null;
    // Keep both replies eligible on this binding, without extending the original proof lifetime.
    candidate.retry = {nonce,at:now};
    return {protocol:'smartpath-nearby-bytes-v1',op:'probe',from:me,to:peer,binding:route.binding,nonce,ts:now};
  }

  takeDeferredOffer(peer: string, key: string, route: DirectRoute, now: number): object | undefined {
    this.prune(now);
    const entry = this.routes.get(peer);
    if (!entry?.verified || entry.key !== key || entry.token !== route.token || entry.binding !== route.binding) return;
    const offer = entry.deferredOffer;
    entry.deferredOffer = undefined;
    return offer;
  }

  discard(peer: string, route: DirectRoute, nonce: string): void {
    const id = JSON.stringify([peer, route.token]);
    const current = this.candidates.get(id);
    if (current?.nonce === nonce && current.binding === route.binding) this.candidates.delete(id);
  }

  invalidate(token: string): void {
    for (const [peer, route] of this.routes) {
      if (route.token === token) this.routes.delete(peer);
    }
    for (const [peer, candidate] of this.candidates) {
      if (candidate.token === token) this.candidates.delete(peer);
    }
  }

  verified(peer: string, key: string, now: number): DirectRoute | null {
    this.prune(now);
    const e = this.routes.get(peer);
    return e?.verified && e.key === key ? {token:e.token,binding:e.binding,...(e.attachments ? {attachments:e.attachments} : {}),...(e.typedAttachments ? {typedAttachments:e.typedAttachments} : {})} : null;
  }
}
