// SmartPath Apps — confidential. One-shot SecureTransports for rm-ie-v1 group text (section 5.6).
// ChaCha20-Poly1305 under kS (per sid), nonce from the sequence, AAD binding the body context and the MX1 associated data.
import type { SecureTransport } from '../infoengine';
import { isMemberId, utf8Encode } from './bytes';
import { IE_MAX_SEQUENCE, IE_SID_BYTES } from './constants';
import type { GroupCrypto } from './crypto';
import { aeadAad, nonceFor, SessionKeyCache, type GroupRootKey } from './keys';
import { constantTimeEqual, mx1AssociatedData, parseMx1AssociatedData } from './mx1';
import type { ReplayStore } from './replay';
import { parseGroupSid, type GroupSid } from './sid';

export type GroupOpenFailure = 'used' | 'ad' | 'sender' | 'not-ready' | 'session-age' | 'replay' | 'too-old' | 'auth';

export interface OpenerTransport extends SecureTransport {
  readonly failure: GroupOpenFailure | null;
}

export interface GroupTransport {
  sealer(selfMemberId: number, ctx: string): SecureTransport; // one-shot; throws on misuse (section 5.6)
  opener(senderId: number, ctx: string): OpenerTransport; // one-shot; never throws
}

const MAX_SEQ = BigInt(IE_MAX_SEQUENCE);

/** Steps 2 to 4 of section 5.6: the AD parses, matches the sequence, names a version-1 sid and equals the TS layout. */
function checkAd(ad: Uint8Array, sequence: bigint): GroupSid | null {
  if (typeof sequence !== 'bigint' || sequence < 1n || sequence > MAX_SEQ) return null;
  const p = parseMx1AssociatedData(ad);
  if (!p || p.direction !== 0 || p.sequence !== sequence || p.sessionId.length !== IE_SID_BYTES) return null;
  const s = parseGroupSid(p.sessionId);
  if (!s || s.version !== 1) return null;
  if (!constantTimeEqual(ad, mx1AssociatedData(s.bytes, 0, sequence))) return null;
  return s;
}

/** Throws when a sequence is not strictly above the last one sealed for the same sid (this process only). */
class GroupSealGuard {
  private readonly last = new Map<string, bigint>();
  advance(s: GroupSid, sequence: bigint): void {
    const prev = this.last.get(s.hex);
    if (prev !== undefined && sequence <= prev) throw new Error('group transport: sequence not increasing for this session');
    this.last.set(s.hex, sequence);
  }
}

export function createGroupTransport(o: { crypto: GroupCrypto; root: GroupRootKey; replay: ReplayStore; now: () => number }): GroupTransport {
  const { crypto, root, replay, now } = o;
  const keys = new SessionKeyCache(crypto, root);
  const guard = new GroupSealGuard();

  return {
    sealer(selfMemberId: number, ctx: string): SecureTransport {
      let used = false;
      const ctxBytes = typeof ctx === 'string' ? utf8Encode(ctx) : new Uint8Array(0);
      return {
        seal(ad: Uint8Array, sequence: bigint, plaintext: Uint8Array): Uint8Array {
          if (used) throw new Error('group transport: sealer already used');
          used = true;
          if (!isMemberId(selfMemberId)) throw new Error('group transport: invalid member id');
          const s = checkAd(ad, sequence);
          if (!s) throw new Error('group transport: associated data mismatch');
          if (s.memberId !== selfMemberId) throw new Error('group transport: session belongs to another member');
          const aad = aeadAad(ctxBytes, ad); // throws on a context outside 1..255 bytes, before the guard advances
          guard.advance(s, sequence);
          const wire = crypto.chacha20poly1305Seal(keys.get(s), nonceFor(0, sequence), aad, plaintext);
          if (!(wire instanceof Uint8Array) || wire.length !== plaintext.length + 16) throw new Error('group transport: cipher returned a wrong length');
          return wire;
        },
        open(): Uint8Array | null {
          throw new Error('group transport: a sealer cannot open');
        },
      };
    },

    opener(senderId: number, ctx: string): OpenerTransport {
      let used = false;
      let failure: GroupOpenFailure | null = null;
      const fail = (f: GroupOpenFailure): null => {
        failure = f;
        return null;
      };
      return {
        get failure() {
          return failure;
        },
        seal(): Uint8Array {
          throw new Error('group transport: an opener cannot seal');
        },
        open(ad: Uint8Array, sequence: bigint, wire: Uint8Array): Uint8Array | null {
          try {
            if (used) return fail('used');
            used = true;
            let s: GroupSid | null;
            let aad: Uint8Array;
            try {
              s = checkAd(ad, sequence);
              if (!s || typeof ctx !== 'string') return fail('ad');
              aad = aeadAad(utf8Encode(ctx), ad);
            } catch {
              return fail('ad');
            }
            if (!isMemberId(senderId) || s.memberId !== senderId) return fail('sender');
            if (!replay.ready) return fail('not-ready');
            const seq = Number(sequence);
            const t = now();
            const v = replay.check(root.groupTag, s, seq, t);
            if (v !== 'ok') return fail(v);
            if (!(wire instanceof Uint8Array) || wire.length < 16) return fail('auth');
            let pt: Uint8Array | null;
            try {
              pt = crypto.chacha20poly1305Open(keys.get(s), nonceFor(0, sequence), aad, wire);
            } catch {
              pt = null;
            }
            if (!(pt instanceof Uint8Array)) return fail('auth');
            replay.mark(root.groupTag, s, seq, t); // only after the tag verified: a forgery cannot burn a slot
            return pt;
          } catch {
            return fail(failure ?? 'auth');
          }
        },
      };
    },
  };
}
