/** v11.4.1 — linked-network contact request state machine (accept/decline/block, rate-limit, SOS bypass, relay-safe). */
import {
  ingestForeignMessage, setStatus, appendOutgoing, createOutgoing, fingerprintOf, looksLikeForeignSos,
  contactKey, pendingIncoming, acceptedContacts, deleteMessage, deleteThread, DEFAULT_FOREIGN_LIMITS,
  type ForeignContactsState, type ForeignMessageInput,
} from '@/interop/contacts/foreignContacts';

const EMPTY: ForeignContactsState = { contacts: {}, messages: {}, blocked: {}, sosAlerts: [], reqStamps: {}, reports: [] };
const NOW = 1_800_000_000_000;
const msg = (over: Partial<ForeignMessageInput> = {}): ForeignMessageInput => ({
  network: 'bitchat', senderId: 'aabbccddeeff0011', displayName: 'Omar', text: 'Assalamu alaikum', timestampMs: NOW, verified: true, label: 'via BitChat', ...over,
});

describe('fingerprint + sos heuristic', () => {
  it('fingerprint is stable, grouped, upper-case hex', () => {
    expect(fingerprintOf('aabbccddeeff0011')).toBe('AABB CCDD EEFF 0011');
    expect(fingerprintOf('aabbccddeeff0011')).toBe(fingerprintOf('aabbccddeeff0011'));
  });
  it('detects emergency words (multilingual) but not normal chat', () => {
    expect(looksLikeForeignSos('SOS need help at gate 79')).toBe(true);
    expect(looksLikeForeignSos('استغاثة')).toBe(true);
    expect(looksLikeForeignSos('🆘')).toBe(true);
    expect(looksLikeForeignSos('see you at hotel')).toBe(false);
  });
});

describe('request creation + dedup (no flood)', () => {
  it('first message creates ONE pending incoming request with a preview', () => {
    const r = ingestForeignMessage(EMPTY, msg(), NOW);
    expect(r.effect).toBe('request_created');
    const c = r.state.contacts[contactKey('bitchat', 'aabbccddeeff0011')]!;
    expect(c.status).toBe('pending');
    expect(c.direction).toBe('incoming');
    expect(c.preview).toBe('Assalamu alaikum');
    expect(c.fingerprint).toBe('AABB CCDD EEFF 0011');
    expect(pendingIncoming(r.state)).toHaveLength(1);
  });
  it('further messages before accept update the SAME request, never a second (no chat flood)', () => {
    let s = ingestForeignMessage(EMPTY, msg(), NOW).state;
    const r2 = ingestForeignMessage(s, msg({ text: 'anyone near Marwa?', timestampMs: NOW + 1000 }), NOW + 1000);
    expect(r2.effect).toBe('request_updated');
    expect(pendingIncoming(r2.state)).toHaveLength(1);
    expect(r2.state.contacts[contactKey('bitchat', 'aabbccddeeff0011')]!.preview).toBe('anyone near Marwa?');
    expect(r2.state.messages[contactKey('bitchat', 'aabbccddeeff0011')]).toBeUndefined(); // nothing in Chats yet
  });
});

describe('accept / decline / block', () => {
  const key = contactKey('bitchat', 'aabbccddeeff0011');
  it('accept opens a 1:1 thread; later messages append there', () => {
    let s = ingestForeignMessage(EMPTY, msg(), NOW).state;
    s = setStatus(s, key, 'accepted');
    const r = ingestForeignMessage(s, msg({ text: 'jazakallah', timestampMs: NOW + 5000 }), NOW + 5000);
    expect(r.effect).toBe('appended_chat');
    expect(r.state.messages[key]).toHaveLength(1);
    expect(r.state.messages[key]![0]!.text).toBe('jazakallah');
    expect(acceptedContacts(r.state)).toHaveLength(1);
  });
  it('decline silently drops future messages and keeps nothing in Chats', () => {
    let s = ingestForeignMessage(EMPTY, msg(), NOW).state;
    s = setStatus(s, key, 'declined');
    const r = ingestForeignMessage(s, msg({ text: 'hello again', timestampMs: NOW + 9000 }), NOW + 9000);
    expect(r.effect).toBe('dropped_declined');
    expect(r.state.messages[key]).toBeUndefined();
    expect(pendingIncoming(r.state)).toHaveLength(0);
  });
  it('block persists and drops everything, including a brand-new message', () => {
    let s = ingestForeignMessage(EMPTY, msg(), NOW).state;
    s = setStatus(s, key, 'blocked');
    expect(s.blocked[key]).toBe(true);
    expect(s.contacts[key]).toBeUndefined();
    const r = ingestForeignMessage(s, msg({ text: 'let me in', timestampMs: NOW + 1 }), NOW + 1);
    expect(r.effect).toBe('dropped_blocked');
  });
});

describe('rate limiting + cap', () => {
  it('caps repeated NEW identities at maxPendingRequests', () => {
    let s = EMPTY;
    for (let i = 0; i < DEFAULT_FOREIGN_LIMITS.maxPendingRequests; i++) {
      s = ingestForeignMessage(s, msg({ senderId: `id${i.toString(16).padStart(14, '0')}` }), NOW).state;
    }
    const r = ingestForeignMessage(s, msg({ senderId: 'ffffffffffffffff' }), NOW);
    expect(r.effect).toBe('request_capped');
    expect(pendingIncoming(r.state).length).toBe(DEFAULT_FOREIGN_LIMITS.maxPendingRequests);
  });
  it('rate-limits a flapping identity (decline then re-request) within the window', () => {
    const key = contactKey('bitchat', 'aabbccddeeff0011');
    let s = ingestForeignMessage(EMPTY, msg(), NOW).state; // stamp 1
    s = setStatus(s, key, 'declined');
    // remove the declined tombstone to simulate re-request, stamps remain
    const contacts = { ...s.contacts }; delete contacts[key]; s = { ...s, contacts };
    s = ingestForeignMessage(s, msg({ timestampMs: NOW + 1000 }), NOW + 1000).state; // stamp 2
    delete (s.contacts as Record<string, unknown>)[key];
    s = ingestForeignMessage(s, msg({ timestampMs: NOW + 2000 }), NOW + 2000).state; // stamp 3
    delete (s.contacts as Record<string, unknown>)[key];
    const r = ingestForeignMessage(s, msg({ timestampMs: NOW + 3000 }), NOW + 3000); // 4th within window
    expect(r.effect).toBe('request_rate_limited');
  });
});

describe('foreign SOS bypasses the request gate', () => {
  it('a never-seen identity SOS surfaces an alert without any accept', () => {
    const r = ingestForeignMessage(EMPTY, msg({ text: 'SOS trapped near gate 1', senderId: '1122334455667788' }), NOW);
    expect(r.effect).toBe('sos');
    expect(r.state.sosAlerts).toHaveLength(1);
    expect(r.state.sosAlerts[0]!.label).toBe('via BitChat');
    expect(pendingIncoming(r.state)).toHaveLength(0); // not a chat request
  });
  it('a blocked identity SOS is still dropped', () => {
    let s = setStatus(ingestForeignMessage(EMPTY, msg(), NOW).state, contactKey('bitchat', 'aabbccddeeff0011'), 'blocked');
    const r = ingestForeignMessage(s, msg({ text: 'SOS' }), NOW);
    expect(r.effect).toBe('dropped_blocked');
  });
  it('rate-limits SOS spam from one identity', () => {
    let s = EMPTY;
    for (let i = 0; i < DEFAULT_FOREIGN_LIMITS.maxSosPerIdentity; i++) s = ingestForeignMessage(s, msg({ text: 'SOS', timestampMs: NOW + i }), NOW + i).state;
    const r = ingestForeignMessage(s, msg({ text: 'SOS again', timestampMs: NOW + 99 }), NOW + 99);
    expect(r.effect).toBe('sos_rate_limited');
  });
});

describe('outgoing + relay independence', () => {
  it('createOutgoing shows "Request sent" (pending outgoing) and can hold our messages', () => {
    let s = createOutgoing(EMPTY, { network: 'bitchat', senderId: 'deadbeefdeadbeef', displayName: 'Bilal', verified: false, label: 'via BitChat' }, NOW);
    const key = contactKey('bitchat', 'deadbeefdeadbeef');
    expect(s.contacts[key]!.direction).toBe('outgoing');
    expect(s.contacts[key]!.status).toBe('pending');
    s = appendOutgoing(s, key, 'salam', NOW + 10, 'via BitChat');
    expect(s.messages[key]![0]!.mine).toBe(true);
    expect(acceptedContacts(s)).toHaveLength(1); // outgoing shows in the thread list
  });
  it('the reducer never carries or mutates any relay/forward state (pure over the given fields)', () => {
    const before = JSON.stringify(EMPTY);
    const r = ingestForeignMessage(EMPTY, msg(), NOW);
    expect(JSON.stringify(EMPTY)).toBe(before); // input state untouched (immutable)
    expect(Object.keys(r.state)).toEqual(['contacts', 'messages', 'blocked', 'sosAlerts', 'reqStamps', 'reports']);
  });
});

describe('message + thread management (view/delete)', () => {
  const key = contactKey('bitchat', 'aabbccddeeff0011');
  const accepted = () => {
    let s = ingestForeignMessage(EMPTY, msg(), NOW).state;
    s = setStatus(s, key, 'accepted');
    s = ingestForeignMessage(s, msg({ text: 'one', timestampMs: NOW + 1 }), NOW + 1).state;
    s = ingestForeignMessage(s, msg({ text: 'two', timestampMs: NOW + 2 }), NOW + 2).state;
    return s;
  };
  it('deletes a single message and refreshes the preview to the new last message', () => {
    let s = accepted();
    const second = s.messages[key]![1]!;
    s = deleteMessage(s, key, second.id);
    expect(s.messages[key]).toHaveLength(1);
    expect(s.contacts[key]!.preview).toBe('one');
  });
  it('deletes a whole thread (contact + messages)', () => {
    let s = accepted();
    s = deleteThread(s, key);
    expect(s.contacts[key]).toBeUndefined();
    expect(s.messages[key]).toBeUndefined();
  });
});
