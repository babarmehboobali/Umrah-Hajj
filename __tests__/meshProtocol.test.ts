import {
  AckLimiter,
  DEFAULT_TTL,
  IN_RANGE_MS,
  OUTBOX_RULES,
  SeenCache,
  addLateMember,
  applyAck,
  decideIncoming,
  deliveryState,
  dueItems,
  encodeFrame,
  enqueue,
  hopsTravelled,
  isFullyAcked,
  makeAckBody,
  makeFrame,
  makeOutboxItem,
  markSent,
  membersInRange,
  mergeSosAlert,
  parseFrame,
  pendingRecipients,
  pruneOutbox,
  retryIntervalMs,
  sosNextDelayMs,
  upsertMember,
  type OutboxItem,
  type SosPayload,
  type WireFrame,
} from '@/mesh/MeshProtocol';

const NOW = 1_700_000_000_000;
const fid = (n: number) => `frame${String(n).padStart(8, '0')}`;

describe('wire v2 frames', () => {
  test('round-trip and validation', () => {
    const f = makeFrame(fid(1), 1200, 'chat', { nonceHex: 'x' });
    expect(parseFrame(encodeFrame(f))).toEqual(f);
    expect(parseFrame('not json')).toBeNull();
    expect(parseFrame({ ...f, v: 1 })).toBeNull();
    expect(parseFrame({ ...f, ch: 'evil' })).toBeNull();
    expect(parseFrame({ ...f, o: 0 })).toBeNull();
    expect(parseFrame({ ...f, id: 'short' })).toBeNull();
    // A malicious TTL is clamped to the 4-hop maximum.
    expect(parseFrame({ ...f, ttl: 99 })?.ttl).toBe(4);
  });
});

describe('TTL 4-hop flood relay with de-dup', () => {
  test('new frame is delivered and relayed with ttl-1; duplicates and own echoes are dropped', () => {
    const seen = new SeenCache();
    const f = makeFrame(fid(2), 1500, 'chat', {});
    const d1 = decideIncoming(f, 2000, seen, NOW);
    expect(d1.action).toBe('deliver');
    expect(d1.relay?.ttl).toBe(DEFAULT_TTL - 1);
    expect(d1.relay?.id).toBe(f.id);
    expect(decideIncoming(f, 2000, seen, NOW + 10).action).toBe('duplicate');
    expect(decideIncoming({ ...f, ttl: 1 }, 2000, seen, NOW + 20).action).toBe('duplicate');
    expect(decideIncoming(makeFrame(fid(3), 2000, 'chat', {}), 2000, seen, NOW).action).toBe('drop_own');
  });

  test('ttl 0 is delivered but not relayed', () => {
    const d = decideIncoming(makeFrame(fid(4), 1500, 'chat', {}, 0), 2000, new SeenCache(), NOW);
    expect(d.action).toBe('deliver');
    expect(d.relay).toBeNull();
    expect(hopsTravelled({ ttl: DEFAULT_TTL })).toBe(1);
    expect(hopsTravelled({ ttl: 0 })).toBe(5);
  });

  test('seen cache is bounded and expires', () => {
    const seen = new SeenCache(3, 1000);
    ['a', 'b', 'c', 'd'].forEach((k) => seen.add(k, NOW));
    expect(seen.size).toBe(3);
    expect(seen.has('a', NOW)).toBe(false);
    expect(seen.has('d', NOW)).toBe(true);
    expect(seen.has('d', NOW + 5000)).toBe(false);
  });

  test('line of 6 phones: message reaches 4 relays away and stops there; ACK flows back', () => {
    // Phones 1..6 in a line; each hears only its neighbours.
    const ids = [1001, 1002, 1003, 1004, 1005, 1006];
    const caches = new Map(ids.map((i) => [i, new SeenCache()]));
    const delivered = new Set<number>();
    const queue: Array<{ to: number; frame: WireFrame }> = [];
    const send = (from: number, frame: WireFrame) => {
      const i = ids.indexOf(from);
      for (const n of [ids[i - 1], ids[i + 1]]) if (n) queue.push({ to: n, frame });
    };
    const ackSeenBy1001: number[] = [];
    send(1001, makeFrame(fid(10), 1001, 'chat', {}));
    let guard = 0;
    while (queue.length && guard++ < 500) {
      const { to, frame } = queue.shift()!;
      const d = decideIncoming(frame, to, caches.get(to)!, NOW);
      if (d.action !== 'deliver') continue;
      if (frame.ch === 'chat') {
        delivered.add(to);
        send(to, makeFrame(fid(100 + to), to, 'ack', makeAckBody([fid(10)], to, `M${to}`)));
      }
      if (frame.ch === 'ack' && to === 1001) ackSeenBy1001.push(frame.o);
      if (d.relay) send(to, d.relay);
    }
    // ttl 4 → heard directly by 1002 (ttl 4), then relayed 4 more times: 1003, 1004, 1005, 1006.
    expect([...delivered].sort()).toEqual([1002, 1003, 1004, 1005, 1006]);
    expect(ackSeenBy1001.sort()).toEqual([1002, 1003, 1004, 1005, 1006]);
  });
});

describe('ACKs, per-member ticks and the outbox', () => {
  const base = () => makeOutboxItem('m_1', 'chat', '{"id":"m_1"}', [2001, 2002, 2003], NOW);

  test('acks are tracked per member; fully acked items leave the queue', () => {
    let items: OutboxItem[] = [base()];
    items = applyAck(items, 'm_1', 2001).items;
    expect(pendingRecipients(items[0]!)).toEqual([2002, 2003]);
    expect(applyAck(items, 'm_1', 2001).changed).toBe(false);
    items = applyAck(items, 'm_1', 2002).items;
    items = applyAck(items, 'm_1', 2003).items;
    expect(isFullyAcked(items[0]!)).toBe(true);
    expect(pruneOutbox(items, NOW)).toHaveLength(0);
  });

  test('retry schedule: first send now, then every 15 s; a new link forces a resend after 2 s', () => {
    let items = [base()];
    expect(dueItems(items, NOW)).toHaveLength(1);
    items = markSent(items, 'm_1', NOW, 0);
    expect(dueItems(items, NOW + 5000)).toHaveLength(0);
    expect(dueItems(items, NOW + OUTBOX_RULES.retryMs)).toHaveLength(1);
    expect(dueItems(items, NOW + 1000, true)).toHaveLength(0);
    expect(dueItems(items, NOW + 2500, true)).toHaveLength(1);
  });

  test('expiry: chat 4 h, voice 10 min; SOS never expires on its own', () => {
    const chat = base();
    const voice = makeOutboxItem('v_1', 'voice', '{}', [2001], NOW);
    const sos = makeOutboxItem('s_1', 'sos', '{}', [2001], NOW);
    expect(chat.expiresMs - NOW).toBe(4 * 3600_000);
    expect(voice.expiresMs - NOW).toBe(10 * 60_000);
    expect(sos.expiresMs).toBe(0);
    const later = NOW + 4 * 3600_000 + 60_000;
    expect(pruneOutbox([chat, voice, sos], later).map((i) => i.msgId)).toEqual(['s_1']);
    expect(dueItems([chat], later)).toHaveLength(0);
  });

  test('queue is bounded; SOS is never evicted; only 3 voice clips kept', () => {
    let items: OutboxItem[] = [makeOutboxItem('s_1', 'sos', '{}', [], NOW)];
    for (let i = 0; i < OUTBOX_RULES.maxItems + 20; i++) items = enqueue(items, makeOutboxItem(`m_${i}`, 'chat', '{}', [1], NOW + i));
    expect(items.length).toBe(OUTBOX_RULES.maxItems);
    expect(items.some((i) => i.msgId === 's_1')).toBe(true);
    expect(items.some((i) => i.msgId === `m_${OUTBOX_RULES.maxItems + 19}`)).toBe(true);
    let v: OutboxItem[] = [];
    for (let i = 0; i < 5; i++) v = enqueue(v, makeOutboxItem(`v_${i}`, 'voice', '{}', [1], NOW + i));
    expect(v.map((i) => i.msgId)).toEqual(['v_2', 'v_3', 'v_4']);
  });

  test('store-and-forward: sent with nobody around, a member heard later becomes a recipient', () => {
    let items = [makeOutboxItem('m_late', 'chat', '{}', [], NOW)];
    expect(items[0]!.openRecipients).toBe(true);
    expect(isFullyAcked(items[0]!)).toBe(false);
    items = addLateMember(items, 3001);
    expect(items[0]!.recipients).toEqual([3001]);
    items = applyAck(items, 'm_late', 3001).items;
    expect(isFullyAcked(items[0]!)).toBe(true);
  });

  test('honest delivery state for the chat ticks', () => {
    const r = { msgId: 'm', recipients: [1, 2], ackedBy: [] as number[], attempts: 0, lastLinks: 0, expired: false };
    expect(deliveryState(r)).toBe('not_sent');
    expect(deliveryState({ ...r, attempts: 2, lastLinks: 0 })).toBe('not_sent');
    expect(deliveryState({ ...r, attempts: 1, lastLinks: 1 })).toBe('sent_waiting');
    expect(deliveryState({ ...r, attempts: 1, lastLinks: 1, ackedBy: [1] })).toBe('partial');
    expect(deliveryState({ ...r, attempts: 1, lastLinks: 1, ackedBy: [1, 2] })).toBe('delivered');
    expect(deliveryState({ ...r, attempts: 3, lastLinks: 1, expired: true })).toBe('expired');
  });

  test('re-ACK limiter', () => {
    const l = new AckLimiter(3000);
    expect(l.shouldAck('m', NOW)).toBe(true);
    expect(l.shouldAck('m', NOW + 1000)).toBe(false);
    expect(l.shouldAck('m', NOW + 3500)).toBe(true);
    expect(makeAckBody(['a', 'a', 'b'], 1, 'x').for).toEqual(['a', 'b']);
  });
});

describe('SOS "I am lost" repeat logic', () => {
  test('repeats every 10 s until every member acks, then every 60 s while active', () => {
    expect(sosNextDelayMs(2)).toBe(10_000);
    expect(sosNextDelayMs(0)).toBe(60_000);
    let items = [makeOutboxItem('sos_1', 'sos', '{}', [4001, 4002], NOW)];
    items = markSent(items, 'sos_1', NOW, 1);
    expect(retryIntervalMs(items[0]!)).toBe(10_000);
    expect(dueItems(items, NOW + 10_000)).toHaveLength(1);
    items = applyAck(items, 'sos_1', 4001).items;
    expect(retryIntervalMs(items[0]!)).toBe(10_000);
    items = applyAck(items, 'sos_1', 4002).items;
    expect(retryIntervalMs(items[0]!)).toBe(60_000);
    expect(dueItems(items, NOW + 30_000)).toHaveLength(0);
    expect(dueItems(items, NOW + 60_000)).toHaveLength(1);
    // Still in the queue after everyone acked (keeps repeating while active).
    expect(pruneOutbox(items, NOW + 3_600_000)).toHaveLength(1);
  });

  test('SOS with no known members repeats every 10 s', () => {
    const items = markSent([makeOutboxItem('sos_2', 'sos', '{}', [], NOW)], 'sos_2', NOW, 0);
    expect(retryIntervalMs(items[0]!)).toBe(10_000);
  });

  test('receivers keep the newest repeat of one SOS', () => {
    const a: SosPayload = { id: 's', name: 'Ali', memberId: 5, seq: 1, startedMs: NOW, battery: 50 };
    expect(mergeSosAlert(undefined, a)).toBe(a);
    const b = { ...a, seq: 2, battery: 48, landmark: 'Gate 79' };
    expect(mergeSosAlert(a, b)).toBe(b);
    expect(mergeSosAlert(b, a)).toBe(b);
  });
});

describe('members / presence', () => {
  test('in range = heard within 45 s; names kept', () => {
    let m = upsertMember({}, { memberId: 7, name: 'Sara', lastHeardMs: NOW });
    m = upsertMember(m, { memberId: 8, lastHeardMs: NOW - IN_RANGE_MS - 1 });
    m = upsertMember(m, { memberId: 7, lastHeardMs: NOW - 5000 });
    expect(m[7]!.name).toBe('Sara');
    expect(m[7]!.lastHeardMs).toBe(NOW);
    expect(m[8]!.name).toBe('Member #8');
    expect(membersInRange(m, NOW, 99).map((x) => x.memberId)).toEqual([7]);
    expect(membersInRange(m, NOW, 7)).toHaveLength(0);
  });
});
