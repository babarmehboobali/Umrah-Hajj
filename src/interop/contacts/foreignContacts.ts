/**
 * v11.4.1 — "Linked contacts": messages from linked networks arrive as a WhatsApp-style contact/friend request, not a
 * flood in Chats. The first message from a foreign identity opens ONE pending request (name, network, short verified
 * fingerprint, first-message preview). Accept → a labelled 1:1 thread. Decline → silently dropped. Block → persisted
 * blocklist by foreign identity key. Public broadcasts stay in the Linked networks panel and never flood Chats.
 *
 * IMPORTANT: this store only governs what the USER SEES. Background relay/tunnel of other people's traffic is done by
 * the mesh/gateway and is unaffected by accept/decline/block. Foreign SOS is surfaced as an alert and never gated by a
 * request (but is rate-limited and clearly marked as coming from a linked network).
 */
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from '@/store/persistStorage';

export type ForeignNetworkId = 'bitchat' | 'nipbe' | 'nostr' | 'telegram' | 'matrix' | 'deltachat' | 'briar' | 'meshtastic' | 'meshcore';
export type ForeignContactStatus = 'pending' | 'accepted' | 'declined' | 'blocked';
export type ForeignContactDirection = 'incoming' | 'outgoing';

export interface ForeignContact {
  key: string; // `${network}:${senderId}` — stable identity
  network: ForeignNetworkId;
  senderId: string; // foreign identity (hex)
  displayName: string;
  fingerprint: string; // short, human-verifiable
  status: ForeignContactStatus;
  direction: ForeignContactDirection;
  verified: boolean; // foreign signature verified against a key we learned
  firstSeenMs: number;
  lastMessageMs: number;
  preview: string;
  unread: number;
}

export interface ForeignChatMessage {
  id: string;
  key: string;
  text: string;
  mine: boolean;
  timestampMs: number;
  via: string; // label, e.g. "via BitChat"
  verified: boolean;
}

export interface ForeignSosAlert {
  id: string;
  network: ForeignNetworkId;
  senderId: string;
  displayName: string;
  text: string;
  timestampMs: number;
  label: string;
}

export interface ForeignRequestReport {
  id: string;
  key: string;
  network: ForeignNetworkId;
  senderId: string;
  displayName: string;
  fingerprint: string;
  preview: string;
  reportedAtMs: number;
}

export const MAX_FOREIGN_REPORTS = 100;
export const MAX_REQ_STAMP_IDENTITIES = 500;

export interface ForeignContactLimits {
  /** Max new incoming requests from ONE identity within windowMs (anti-spam). */
  maxRequestsPerIdentity: number;
  windowMs: number;
  /** Cap on simultaneously pending incoming requests. */
  maxPendingRequests: number;
  /** Max foreign SOS alerts surfaced from one identity within windowMs. */
  maxSosPerIdentity: number;
  chatHistoryPerContact: number;
}

export const DEFAULT_FOREIGN_LIMITS: ForeignContactLimits = {
  maxRequestsPerIdentity: 3,
  windowMs: 60 * 60_000,
  maxPendingRequests: 50,
  maxSosPerIdentity: 3,
  chatHistoryPerContact: 200,
};

export interface ForeignContactsState {
  contacts: Record<string, ForeignContact>;
  messages: Record<string, ForeignChatMessage[]>;
  blocked: Record<string, true>; // key -> blocked (persists even if the contact is removed)
  sosAlerts: ForeignSosAlert[];
  reqStamps: Record<string, number[]>; // key -> recent request/sos timestamps (rate limiting)
  reports: ForeignRequestReport[];
}

export interface ForeignMessageInput {
  network: ForeignNetworkId;
  senderId: string;
  displayName: string;
  text: string;
  timestampMs: number;
  verified: boolean;
  label: string; // "via BitChat"
  isSos?: boolean;
}

export type IngestEffect =
  | 'sos'
  | 'sos_rate_limited'
  | 'request_created'
  | 'request_updated'
  | 'appended_chat'
  | 'dropped_blocked'
  | 'dropped_declined'
  | 'request_capped'
  | 'request_rate_limited';

export const contactKey = (network: ForeignNetworkId, senderId: string): string => `${network}:${senderId}`;

/** Short, stable, human-verifiable fingerprint of a foreign identity (groups of 4 hex, upper-case). */
export function fingerprintOf(senderId: string): string {
  const hex = (senderId || '').replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  const take = (hex.length >= 16 ? hex.slice(0, 16) : hex.padEnd(16, '0')).slice(0, 16);
  return (take.match(/.{1,4}/g) || [take]).join(' ');
}

// Latin keywords use word boundaries; Arabic/Urdu scripts don't work with \b in JS regex, so match them directly.
const SOS_RE_LATIN = /\b(sos|help\s*me|emergency|mayday)\b/i;
const SOS_RE_INTL = /(نجدة|استغاثة|مدد|بچاؤ|ایمرجنسی|مدد گار)|🆘|🚨/;

/** Heuristic: does a foreign public message read as an emergency? (BitChat has no SOS type; keyword-based.) */
export function looksLikeForeignSos(text: string): boolean {
  if (!text) return false;
  return SOS_RE_LATIN.test(text) || SOS_RE_INTL.test(text);
}

function pushStamp(stamps: number[] | undefined, now: number, windowMs: number): number[] {
  const arr = (stamps || []).filter((t) => now - t <= windowMs);
  arr.push(now);
  return arr;
}

function countStamps(stamps: number[] | undefined, now: number, windowMs: number): number {
  return (stamps || []).filter((t) => now - t <= windowMs).length;
}

/** Keep at most maxKeys identities and drop stamps outside the window. */
export function boundReqStamps(
  stamps: Record<string, number[]>,
  now: number,
  windowMs: number,
  maxKeys = MAX_REQ_STAMP_IDENTITIES,
): Record<string, number[]> {
  const entries: Array<[string, number[]]> = [];
  for (const [key, arr] of Object.entries(stamps)) {
    const kept = (arr || []).filter((t) => now - t <= windowMs);
    if (kept.length) entries.push([key, kept]);
  }
  entries.sort((a, b) => Math.max(...b[1]!) - Math.max(...a[1]!));
  const next: Record<string, number[]> = {};
  for (const [key, arr] of entries.slice(0, maxKeys)) next[key] = arr;
  return next;
}

export function addForeignReport(state: ForeignContactsState, key: string, now: number): ForeignContactsState {
  const c = state.contacts[key];
  if (!c) return state;
  if ((state.reports ?? []).some((r) => r.key === key && now - r.reportedAtMs < 60_000)) return state;
  const report: ForeignRequestReport = {
    id: `${key}:${now}`,
    key,
    network: c.network,
    senderId: c.senderId,
    displayName: c.displayName,
    fingerprint: c.fingerprint,
    preview: c.preview,
    reportedAtMs: now,
  };
  return { ...state, reports: [report, ...(state.reports ?? [])].slice(0, MAX_FOREIGN_REPORTS) };
}

export function formatReportsForExport(reports: ForeignRequestReport[]): string {
  if (!reports.length) return '';
  const lines = ['Hajj & Umrah Offline Chat — linked-network reports', ''];
  for (const r of reports) {
    lines.push(
      `${new Date(r.reportedAtMs).toISOString()}  ${r.network}  ${r.displayName}  id=${r.fingerprint}`,
      r.preview ? `  preview: ${r.preview}` : '  preview: (none)',
      '',
    );
  }
  return lines.join('\n').trim() + '\n';
}

/** PURE reducer — all request/accept/block logic, unit-tested without React. Never touches relay. */
export function ingestForeignMessage(
  state: ForeignContactsState,
  input: ForeignMessageInput,
  now: number,
  limits: ForeignContactLimits = DEFAULT_FOREIGN_LIMITS,
): { state: ForeignContactsState; effect: IngestEffect } {
  const key = contactKey(input.network, input.senderId);
  const isSos = input.isSos ?? looksLikeForeignSos(input.text);

  // SOS is NEVER gated by a request. Rate-limited per identity and clearly labelled.
  if (isSos) {
    if (state.blocked[key]) return { state, effect: 'dropped_blocked' };
    if (countStamps(state.reqStamps[key], now, limits.windowMs) >= limits.maxSosPerIdentity) {
      return { state, effect: 'sos_rate_limited' };
    }
    const alert: ForeignSosAlert = {
      id: `${key}:${input.timestampMs}`,
      network: input.network,
      senderId: input.senderId,
      displayName: input.displayName,
      text: input.text,
      timestampMs: input.timestampMs,
      label: input.label,
    };
    return {
      state: {
        ...state,
        sosAlerts: [alert, ...state.sosAlerts].slice(0, 100),
        reqStamps: boundReqStamps(
          { ...state.reqStamps, [key]: pushStamp(state.reqStamps[key], now, limits.windowMs) },
          now,
          limits.windowMs,
        ),
      },
      effect: 'sos',
    };
  }

  if (state.blocked[key]) return { state, effect: 'dropped_blocked' };
  const existing = state.contacts[key];

  // Accepted → flows into the 1:1 thread.
  if (existing && existing.status === 'accepted') {
    const msg: ForeignChatMessage = { id: `${key}:${input.timestampMs}:${(state.messages[key]?.length ?? 0)}`, key, text: input.text, mine: false, timestampMs: input.timestampMs, via: input.label, verified: input.verified };
    const log = [...(state.messages[key] ?? []), msg].slice(-limits.chatHistoryPerContact);
    return {
      state: {
        ...state,
        messages: { ...state.messages, [key]: log },
        contacts: { ...state.contacts, [key]: { ...existing, lastMessageMs: input.timestampMs, preview: input.text, unread: existing.unread + 1 } },
      },
      effect: 'appended_chat',
    };
  }

  // Declined → silently dropped (relay still happens elsewhere).
  if (existing && existing.status === 'declined') return { state, effect: 'dropped_declined' };

  // Pending already → just refresh preview (don't create a second request; don't flood).
  if (existing && existing.status === 'pending') {
    return {
      state: { ...state, contacts: { ...state.contacts, [key]: { ...existing, lastMessageMs: input.timestampMs, preview: input.text, displayName: input.displayName || existing.displayName } } },
      effect: 'request_updated',
    };
  }

  // No contact yet → create ONE pending incoming request (rate-limited + capped).
  const pendingCount = Object.values(state.contacts).filter((c) => c.status === 'pending' && c.direction === 'incoming').length;
  if (pendingCount >= limits.maxPendingRequests) return { state, effect: 'request_capped' };
  if (countStamps(state.reqStamps[key], now, limits.windowMs) >= limits.maxRequestsPerIdentity) return { state, effect: 'request_rate_limited' };

  const contact: ForeignContact = {
    key,
    network: input.network,
    senderId: input.senderId,
    displayName: input.displayName || input.senderId.slice(0, 8),
    fingerprint: fingerprintOf(input.senderId),
    status: 'pending',
    direction: 'incoming',
    verified: input.verified,
    firstSeenMs: input.timestampMs,
    lastMessageMs: input.timestampMs,
    preview: input.text,
    unread: 1,
  };
  return {
    state: {
      ...state,
      contacts: { ...state.contacts, [key]: contact },
      reqStamps: boundReqStamps(
        { ...state.reqStamps, [key]: pushStamp(state.reqStamps[key], now, limits.windowMs) },
        now,
        limits.windowMs,
      ),
    },
    effect: 'request_created',
  };
}

export function setStatus(state: ForeignContactsState, key: string, status: ForeignContactStatus): ForeignContactsState {
  const c = state.contacts[key];
  if (!c) return state;
  if (status === 'blocked') {
    const contacts = { ...state.contacts };
    delete contacts[key];
    const messages = { ...state.messages };
    delete messages[key];
    return { ...state, contacts, messages, blocked: { ...state.blocked, [key]: true } };
  }
  if (status === 'declined') {
    // Keep a tombstone so future messages are silently dropped, but clear any thread.
    const messages = { ...state.messages };
    delete messages[key];
    return { ...state, contacts: { ...state.contacts, [key]: { ...c, status: 'declined', unread: 0 } }, messages };
  }
  return { ...state, contacts: { ...state.contacts, [key]: { ...c, status, unread: status === 'accepted' ? c.unread : c.unread } } };
}

/** Append a message WE send to an accepted foreign contact (shown in the 1:1 thread; actual send is done by the caller). */
export function appendOutgoing(state: ForeignContactsState, key: string, text: string, now: number, label: string, limits: ForeignContactLimits = DEFAULT_FOREIGN_LIMITS): ForeignContactsState {
  const c = state.contacts[key];
  if (!c) return state;
  const msg: ForeignChatMessage = { id: `${key}:out:${now}:${(state.messages[key]?.length ?? 0)}`, key, text, mine: true, timestampMs: now, via: label, verified: true };
  const log = [...(state.messages[key] ?? []), msg].slice(-limits.chatHistoryPerContact);
  return { ...state, messages: { ...state.messages, [key]: log }, contacts: { ...state.contacts, [key]: { ...c, lastMessageMs: now, preview: text } } };
}

/** Create an OUTGOING request to a foreign peer we chose (from the Linked networks panel). Shown as "Request sent". */
export function createOutgoing(state: ForeignContactsState, input: Omit<ForeignMessageInput, 'text' | 'isSos' | 'timestampMs'>, now: number): ForeignContactsState {
  const key = contactKey(input.network, input.senderId);
  if (state.blocked[key] || state.contacts[key]) return state;
  const contact: ForeignContact = {
    key, network: input.network, senderId: input.senderId,
    displayName: input.displayName || input.senderId.slice(0, 8),
    fingerprint: fingerprintOf(input.senderId),
    status: 'pending', direction: 'outgoing', verified: input.verified,
    firstSeenMs: now, lastMessageMs: now, preview: '', unread: 0,
  };
  return { ...state, contacts: { ...state.contacts, [key]: contact } };
}

export function deleteMessage(state: ForeignContactsState, key: string, id: string): ForeignContactsState {
  const log = state.messages[key];
  if (!log) return state;
  const next = log.filter((m) => m.id !== id);
  const last = next[next.length - 1];
  const c = state.contacts[key];
  return {
    ...state,
    messages: { ...state.messages, [key]: next },
    contacts: c ? { ...state.contacts, [key]: { ...c, preview: last ? last.text : '', lastMessageMs: last ? last.timestampMs : c.firstSeenMs } } : state.contacts,
  };
}

export function deleteThread(state: ForeignContactsState, key: string): ForeignContactsState {
  const contacts = { ...state.contacts };
  delete contacts[key];
  const messages = { ...state.messages };
  delete messages[key];
  return { ...state, contacts, messages };
}

const EMPTY: ForeignContactsState = { contacts: {}, messages: {}, blocked: {}, sosAlerts: [], reqStamps: {}, reports: [] };

interface ForeignContactsStore extends ForeignContactsState {
  ingest: (input: ForeignMessageInput, now?: number) => IngestEffect;
  accept: (key: string) => void;
  decline: (key: string) => void;
  block: (key: string) => void;
  markRead: (key: string) => void;
  sendOutgoing: (key: string, text: string, label: string, now?: number) => void;
  addOutgoing: (input: Omit<ForeignMessageInput, 'text' | 'isSos' | 'timestampMs'>, now?: number) => void;
  clearSos: (id: string) => void;
  deleteMessage: (key: string, id: string) => void;
  deleteThread: (key: string) => void;
  report: (key: string, now?: number) => void;
  reset: () => void;
}

export const useForeignContactsStore = create<ForeignContactsStore>()(
  persist(
    (set, get) => ({
      ...EMPTY,
      ingest: (input, now = Date.now()) => {
        const { state, effect } = ingestForeignMessage(get(), input, now);
        set(state);
        return effect;
      },
      accept: (key) => set(setStatus(get(), key, 'accepted')),
      decline: (key) => set(setStatus(get(), key, 'declined')),
      block: (key) => set(setStatus(get(), key, 'blocked')),
      markRead: (key) => {
        const c = get().contacts[key];
        if (c) set({ contacts: { ...get().contacts, [key]: { ...c, unread: 0 } } });
      },
      sendOutgoing: (key, text, label, now = Date.now()) => set(appendOutgoing(get(), key, text, now, label)),
      addOutgoing: (input, now = Date.now()) => set(createOutgoing(get(), input, now)),
      clearSos: (id) => set({ sosAlerts: get().sosAlerts.filter((a) => a.id !== id) }),
      deleteMessage: (key, id) => set(deleteMessage(get(), key, id)),
      deleteThread: (key) => set(deleteThread(get(), key)),
      report: (key, now = Date.now()) => set(addForeignReport(get(), key, now)),
      reset: () => set(EMPTY),
    }),
    {
      name: 'umrah-foreign-contacts-v1',
      storage: createJSONStorage(() => persistStateStorage),
      partialize: (s) => ({ contacts: s.contacts, messages: s.messages, blocked: s.blocked, sosAlerts: s.sosAlerts, reports: s.reports }),
      merge: (persisted, current) => ({ ...current, ...(persisted as object), sosAlerts: [], reqStamps: {} }),
    },
  ),
);

/**
 * 1.4.0 / 11.9.0 (t601u): the bridge's own diagnostic probe ("@hajj-umrah-offline-bridge:… Inbound round-trip test") is a
 * developer row, not a person: it is never listed in Requests or counted in the badge. Real contacts are never affected.
 */
export function isDeveloperTestContact(c: Pick<ForeignContact, 'senderId' | 'displayName' | 'preview'>): boolean {
  const id = `${c.senderId} ${c.displayName}`.toLowerCase();
  return id.includes('-offline-bridge') || /^inbound round-?trip test\b/i.test((c.preview || '').trim());
}

/** Selectors (pure, for components). */
export const pendingIncoming = (s: ForeignContactsState): ForeignContact[] =>
  Object.values(s.contacts).filter((c) => !isDeveloperTestContact(c) && c.status === 'pending' && c.direction === 'incoming').sort((a, b) => b.lastMessageMs - a.lastMessageMs);
export const acceptedContacts = (s: ForeignContactsState): ForeignContact[] =>
  Object.values(s.contacts).filter((c) => !isDeveloperTestContact(c) && (c.status === 'accepted' || (c.status === 'pending' && c.direction === 'outgoing'))).sort((a, b) => b.lastMessageMs - a.lastMessageMs);
export const totalPending = (s: ForeignContactsState): number => pendingIncoming(s).length;

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useForeignContactsStore);
