// QA18 transfer cost benchmark. Deterministic host measurement of the real DirectAttachments
// protocol over a simulated authenticated link: acknowledged round trips and encrypted-storage
// traffic for a 5,000,000-byte file on each carrier. No timing of real radios is implied.
import { DirectAttachments, type Context, type Control, type TransferIo } from '../src/features/nearby/directAttachments';

const epoch = 1_700_000_000_000;
const id = '9eff3d36-4871-4e73-885f-3fdba3ef89d6';
type Carrier = 'bytes' | 'lan' | 'files';
type Metrics = { restarted?: boolean; roundTrips: number; ranges: number; senderRead: number; receiverRead: number; journalWrite: number; blobWrite: number; maxJournal: number };

function pathFor(carrier: Carrier, side: number): Context['path'] {
  const base = { binding: 'binding-1', token: side + '/token', typedAttachments: 1 as const };
  if (carrier === 'files') return { ...base, files: true };
  if (carrier === 'lan') return { ...base, local: true, bulk: true, via: 'lan_udp', address: '192.168.1.' + (10 + side) } as Context['path'];
  return base;
}

export async function measure(carrier: Carrier, size = 5_000_000, rttMs = 20, crashAfterMerge = false, window = 1, dropData = -1): Promise<Metrics> {
  let crashed = false;
  let clock = epoch;
  const m: Metrics = { roundTrips: 0, ranges: 0, senderRead: 0, receiverRead: 0, journalWrite: 0, blobWrite: 0, maxJournal: 0 };
  const staged = new Map<string, Control>();
  let serial = 1;
  type Packet = { to: number; message: Control; file?: string };
  const mailbox: Packet[] = [];
  const ctx = (side: number): Context => ({ peer: side === 0 ? 'receiver' : 'sender', scope: side === 0 ? 'a,b' : 'b,a', path: pathFor(carrier, side) });
  const stores = [new Map<string, string>(), new Map<string, string>()];
  function make(side: number, store = stores[side]!) {
    const io: TransferIo = {
      now: () => clock,
      get: async k => {
        const v = store.get(k) ?? null;
        if (v && !k.endsWith('-v1')) side === 0 ? (m.senderRead += v.length) : (m.receiverRead += v.length);
        return v;
      },
      set: async (k, v) => {
        // Simulated power loss: the first journal save after a block merge never lands.
        if (crashAfterMerge && !crashed && side === 1 && k.endsWith('-v1') && v.includes('"length":131072,"files":true')) {
          crashed = true;
          throw new Error('simulated interruption');
        }
        if (k.endsWith('-v1')) { m.journalWrite += v.length; m.maxJournal = Math.max(m.maxJournal, v.length); }
        else m.blobWrite += v.length;
        store.set(k, v);
      },
      remove: async k => { store.delete(k); },
      path: () => ctx(side),
      lanPath: () => (carrier === 'lan' ? ctx(side) : null),
      allowed: () => true,
      window: () => window,
      send: async (_c, message) => { mailbox.push({ to: 1 - side, message }); return true; },
      stage: async (_c, message) => { const p = String(serial++); staged.set(p, message); return { payload: p, length: JSON.stringify(message).length }; },
      expect: async () => true,
      submit: async (_c, payload) => { const d = staged.get(payload); if (!d) return false; mailbox.push({ to: 1, message: d, file: payload }); return true; },
      cancel: async (_c, payload) => { staged.delete(payload); },
    };
    return new DirectAttachments(io);
  }
  const nodes = [make(0), make(1)];
  const bytes = Uint8Array.from({ length: size }, (_, i) => (i * 131 + (i >> 9)) % 251);
  await nodes[0]!.queue(ctx(0), id, 'fixture.bin', bytes);
  const before = { s: m.senderRead, j: m.journalWrite, b: m.blobWrite };
  // Exclude queue-time storage from transfer costs.
  m.senderRead -= before.s; m.journalWrite -= before.j; m.blobWrite -= before.b;
  for (let round = 0; round < 20_000; round++) {
    await nodes[0]!.tick();
    await nodes[1]!.tick();
    let moved = 0;
    while (mailbox.length) {
      const p = mailbox.shift()!;
      if (p.message.k === 'data' && m.ranges++ === dropData) continue; // simulated radio loss
      await nodes[p.to]!.receive(ctx(p.to), p.message, p.file).catch(() => undefined);
      moved++;
    }
    if (moved) m.roundTrips++;
    if (crashed && round === 0) throw new Error('unexpected');
    if (crashed && !m.restarted) { m.restarted = true; nodes[0] = make(0, stores[0]); nodes[1] = make(1, stores[1]); clock += 7_000; }
    clock += rttMs;
    const sent = (await nodes[0]!.list(ctx(0)))[0];
    if (sent?.complete) {
      const done = await nodes[1]!.completed(ctx(1), id, false);
      expect(done?.data).toEqual(bytes);
      return m;
    }
  }
  throw new Error('transfer did not complete');
}

const table: Record<string, Metrics> = {};
afterAll(() => {
  // Printed for the QA18 PERFORMANCE_RESULTS record.
  console.log('QA18 transfer cost\n' + JSON.stringify(table, null, 1));
});

describe.each(['files', 'lan', 'bytes'] as Carrier[])('5,000,000-byte transfer over %s', carrier => {
  it('reconstructs the exact file', async () => {
    const r = await measure(carrier);
    table[carrier] = r;
    const encoded = 4 * Math.ceil(5_000_000 / 3);
    // QA18 limits (failed before): each outgoing block is decoded once, and the receiver journal
    // no longer grows with every 4 KiB range.
    expect(r.senderRead).toBeLessThanOrEqual(encoded * 1.01);
    expect(r.maxJournal).toBeLessThan(16_384);
    expect(r.journalWrite).toBeLessThan(12_000_000);
  }, 600_000);
});

it('recovers exactly after an interruption between a block merge and its journal save', async () => {
  const r = await measure('bytes', 400_000, 20, true);
  expect(r.restarted).toBe(true);
}, 600_000);

describe.each(['lan', 'bytes'] as Carrier[])('window of 4 over %s', carrier => {
  it('cuts acknowledged round trips and still reconstructs the exact file', async () => {
    const one = table[carrier] ?? await measure(carrier);
    const four = await measure(carrier, 5_000_000, 20, false, 4);
    table[carrier + '-w4'] = four;
    expect(four.roundTrips).toBeLessThan(one.roundTrips / 2.5);
  }, 600_000);
  it('recovers from a range lost mid-window', async () => {
    const r = await measure(carrier, 600_000, 20, false, 4, 6);
    table[carrier + '-w4-loss'] = r;
  }, 600_000);
});
