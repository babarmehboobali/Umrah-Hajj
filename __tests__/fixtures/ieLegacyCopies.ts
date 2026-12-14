/**
 * Frozen receive paths of phones that know nothing about `_ie` (T-R4, SmartPath SDK SECURE_TRANSPORT_ADAPTER.md 13.2).
 *
 * The two `case 'chat'` blocks below are VERBATIM copies (only wrapped in a function whose parameters carry the free
 * variables of the original method):
 *  - RoamMesh 5.1 release, commit f44a26b, application/RoamMesh-5.0/src/engines/P2PMeshBridge.ts lines 2686-2717.
 *  - Hajj & Umrah 11.9.1, SmartPath-Unified-Mesh-Infrastructure/reference/hajj-app/src/engines/P2PMeshBridge.ts
 *    lines 2599-2630 (identical except for the `isChatLocked` condition on the elderly announcer line).
 * `hajjDecorateIncomingKeys` is the body-key dispatch of Hajj RichChatEngine.decorateIncoming (src/engines/
 * RichChatEngine.ts lines 444-473): poll, stk, live, vo, bulk; any other body returns the message unchanged.
 *
 * parseChatMeta, parseFrame and isValidForeignEnvelopeShape are imported from this tree: on 2026-12-01 the Hajj
 * 11.9.1 reference files src/mesh/ChatControl.ts and src/mesh/MeshProtocol.ts were byte-identical to RoamMesh's
 * (sha256 44b79804…b507f and 4c688359…a1244886), and the function texts below hash to the recorded values, which the
 * test re-checks so that a later change in this tree cannot silently stand in for the legacy behaviour.
 */
import type { MeshMessage } from '@/types';
import type { parseChatMeta as ParseChatMeta } from '@/mesh/ChatControl';

export const LEGACY_FUNCTION_SHA256 = {
  /** `export function parseChatMeta … }` in Hajj 11.9.1 src/mesh/ChatControl.ts (also RoamMesh f44a26b). */
  parseChatMeta: '0a0de3394d32b2e242d7e8ac7d71763c255d7a0b5ebf98779d4e041b5acc2514',
  /** `export function parseFrame … }` in Hajj 11.9.1 src/mesh/MeshProtocol.ts (also RoamMesh f44a26b). */
  parseFrame: '7aab951c838cd706e2d423f6f0aac7259ea457346ee4bc483b6da22ac81555e9',
  /** `export function isValidForeignEnvelopeShape … }` in Hajj 11.9.1 src/mesh/RelayPolicy.ts. */
  isValidForeignEnvelopeShape: '3a5a3fa15546d0c3b038d9a59b13463fc903bd5218f02ee51c19bbdf867bd8ad',
} as const;

/** Body keys the Hajj 11.9.1 bridge reads (`body.<key>` in src/engines/P2PMeshBridge.ts, collected 2026-12-01). */
export const HAJJ_BRIDGE_BODY_KEYS = [
  'anchor', 'av', 'b', 'batt', 'battery', 'cap', 'capFor', 'day', 'durationSec', 'e', 'events', 'for', 'from', 'gate', 'gateId', 'gid', 'gw', 'h',
  'id', 'jat', 'jm', 'jpg', 'landmark', 'lat', 'liveSid', 'lng', 'med', 'mediaQuality', 'name', 'opusBase64', 'opusBytes', 'origBytes', 'ph', 'pk',
  're', 'role', 'rpk', 'rver', 'senderName', 'sentMs', 'smazB64', 'to', 'ts', 'w',
] as const;

/** Body keys either app interprets in chat bodies (SECURE_TRANSPORT_ADAPTER.md section 4.3, the Hajj list). */
export const HAJJ_INTERPRETED_CHAT_KEYS = [
  'id', 'to', 'e2e', 're', 'sentMs', 'smazB64', 'origBytes', 'capFor', 'senderName', 'name', 'fwd', 'mentions', 'expSec', 'loc', 'contact', 'file',
  'poll', 'stk', 'live', 'vo', 'bulk', 'mediaQuality', 'ts', 'jpg', 'opusBase64', '_wb',
] as const;

/** Hajj RichChatEngine.decorateIncoming dispatch keys (lines 444-473). */
export const hajjDecorateIncomingKeys = ['poll', 'stk', 'live', 'vo', 'bulk'] as const;

type Body = Record<string, unknown> & { id?: string };

export interface LegacyChatDeps {
  parseChatMeta: typeof ParseChatMeta;
  smazDecompress: (b: Uint8Array) => string;
  base64ToBytes: (s: string) => Uint8Array;
  name: string | undefined;
  from: number;
  msgId: string;
  ts: number;
  hops: number;
  thread: string;
  common: Partial<MeshMessage>;
  useMeshStore: { getState(): { setCaption(id: string, text: string): void } };
  richChatEngine: { decorateIncoming(body: Body, msg: MeshMessage): Promise<MeshMessage> };
  notificationEngine: { onIncoming(n: Record<string, unknown>): Promise<void> | void };
  elderlyAnnouncer: { offerText(t: Record<string, unknown>): void };
  isChatLocked: (thread: string) => boolean;
}

export interface LegacyThis {
  callbacks?: { onMessageReceived(m: MeshMessage): void };
}

/** Hajj decorateIncoming without media side effects: a body with none of the dispatch keys returns msg unchanged. */
export function hajjDecorateIncoming(body: Body, msg: MeshMessage): Promise<MeshMessage> {
  if (hajjDecorateIncomingKeys.some((k) => body[k] !== undefined)) throw new Error('fixture: rich body not modelled');
  return Promise.resolve(msg);
}

export async function roamMesh51DeliverChat(this: LegacyThis, ch: string, body: Body, d: LegacyChatDeps): Promise<void> {
  const { parseChatMeta, smazDecompress, base64ToBytes, name, from, msgId, ts, hops, thread, common, useMeshStore, richChatEngine, notificationEngine, elderlyAnnouncer, isChatLocked } = d;
  switch (ch) {
    // ---- verbatim: RoamMesh 5.1 (f44a26b) src/engines/P2PMeshBridge.ts:2686-2717 ----
      case 'chat': {
        const meta = parseChatMeta(body);
        const decompressed = smazDecompress(base64ToBytes(String(body.smazB64 ?? '')));
        const senderName = name ?? `Member #${from}`;
        // A caption for a voice message (on-device speech-to-text or typed): attach, no extra bubble.
        if (typeof body.capFor === 'string') {
          useMeshStore.getState().setCaption(body.capFor, decompressed);
          return;
        }
        const fallback =
          meta.loc ? `📍 ${meta.loc.label ?? `${meta.loc.lat.toFixed(5)}, ${meta.loc.lng.toFixed(5)}`}` :
          meta.contact ? `👤 ${meta.contact.name}` :
          meta.file ? `📎 ${meta.file.name}` :
          '';
        const text = decompressed || fallback;
        const incoming = await richChatEngine.decorateIncoming(body, {
          id: msgId, senderId: from, senderName, type: 'text', text,
          compressedBytes: base64ToBytes(String(body.smazB64 ?? '')).length, originalBytes: Number(body.origBytes) || undefined,
          timestampMs: ts, hopCount: hops, verifiedSignature: true, ...common,
          forwarded: meta.fwd,
          mentions: meta.mentions,
          expiresAtMs: meta.expSec ? ts + meta.expSec * 1000 : undefined,
          location: meta.loc,
          contact: meta.contact,
          file: meta.file,
        });
        this.callbacks?.onMessageReceived(incoming);
        void notificationEngine.onIncoming({ thread, isMine: false, kind: incoming.viewOnce ? 'photo' : 'text', senderName, text: incoming.viewOnce ? '📷 ×1' : text });
        // v11.2.0 elderly: read the message aloud in the user's language (queued, quiet-mode aware).
        if (decompressed && !meta.file && !meta.contact && !incoming.viewOnce && !incoming.bulk && !isChatLocked(thread)) elderlyAnnouncer.offerText({ kind: 'text', id: msgId, senderName, text: decompressed });
        return;
      }
    // ---- end verbatim ----
  }
}

export async function hajj1191DeliverChat(this: LegacyThis, ch: string, body: Body, d: Omit<LegacyChatDeps, 'isChatLocked'>): Promise<void> {
  const { parseChatMeta, smazDecompress, base64ToBytes, name, from, msgId, ts, hops, thread, common, useMeshStore, richChatEngine, notificationEngine, elderlyAnnouncer } = d;
  switch (ch) {
    // ---- verbatim: Hajj 11.9.1 reference/hajj-app/src/engines/P2PMeshBridge.ts:2599-2630 ----
      case 'chat': {
        const meta = parseChatMeta(body);
        const decompressed = smazDecompress(base64ToBytes(String(body.smazB64 ?? '')));
        const senderName = name ?? `Member #${from}`;
        // A caption for a voice message (on-device speech-to-text or typed): attach, no extra bubble.
        if (typeof body.capFor === 'string') {
          useMeshStore.getState().setCaption(body.capFor, decompressed);
          return;
        }
        const fallback =
          meta.loc ? `📍 ${meta.loc.label ?? `${meta.loc.lat.toFixed(5)}, ${meta.loc.lng.toFixed(5)}`}` :
          meta.contact ? `👤 ${meta.contact.name}` :
          meta.file ? `📎 ${meta.file.name}` :
          '';
        const text = decompressed || fallback;
        const incoming = await richChatEngine.decorateIncoming(body, {
          id: msgId, senderId: from, senderName, type: 'text', text,
          compressedBytes: base64ToBytes(String(body.smazB64 ?? '')).length, originalBytes: Number(body.origBytes) || undefined,
          timestampMs: ts, hopCount: hops, verifiedSignature: true, ...common,
          forwarded: meta.fwd,
          mentions: meta.mentions,
          expiresAtMs: meta.expSec ? ts + meta.expSec * 1000 : undefined,
          location: meta.loc,
          contact: meta.contact,
          file: meta.file,
        });
        this.callbacks?.onMessageReceived(incoming);
        void notificationEngine.onIncoming({ thread, isMine: false, kind: incoming.viewOnce ? 'photo' : 'text', senderName, text: incoming.viewOnce ? '📷 ×1' : text });
        // v11.2.0 elderly: read the message aloud in the user's language (queued, quiet-mode aware).
        if (decompressed && !meta.file && !meta.contact && !incoming.viewOnce && !incoming.bulk) elderlyAnnouncer.offerText({ kind: 'text', id: msgId, senderName, text: decompressed });
        return;
      }
    // ---- end verbatim ----
  }
}
