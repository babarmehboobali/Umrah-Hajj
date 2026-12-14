/**
 * B3.3 item 12: third-party carriage (BitChat interop relay and tunnel) obeys Stop All, withdrawn consent and the
 * battery minimum through the ledger's radio gate, per packet, not only when a switch changes. Radio carriage is gated
 * but not counted against the data allowance. The user's own public post and what the user sees are unaffected.
 */
import * as fs from 'fs';
import * as path from 'path';
import { BitchatService, useBitchatLinkStore } from '@/interop/bitchatService';
import { BitchatAdapter } from '@/interop/bitchat/adapter';
import { identityFromSeeds } from '@/interop/bitchat/identity';
import { ALL_OFF_INTEROP_FLAGS, withNetwork, type InteropFlags } from '@/interop/flags';
import { type ForeignBleLink } from '@/interop/nativeLink';

const NOW = 1_780_000_000_000;
const seed = (n: number) => new Uint8Array(32).fill(n);
const on: InteropFlags = { ...withNetwork(ALL_OFF_INTEROP_FLAGS as InteropFlags, 'bitchat', true), enabled: true };

function mkLink() {
  const written: Uint8Array[] = [];
  let onFrame: ((peer: string, raw: Uint8Array) => void) | null = null;
  const link: ForeignBleLink & { written: Uint8Array[]; feed: (raw: Uint8Array) => void } = {
    available: true,
    written,
    feed: (raw) => onFrame?.('AA:BB', raw),
    async start(_p, cb) { onFrame = cb; return { ok: true }; },
    async write(_id, raw) { written.push(raw); return 1; },
    async stop() { onFrame = null; },
    async status() { return { supported: true, profiles: [] }; },
  };
  return link;
}
function mkMesh() {
  const sent: object[] = [];
  let handler: ((b: unknown, now: number) => void) | null = null;
  return {
    sent,
    get handler() { return handler; },
    async sendInterop(b: object) { sent.push(b); return 1; },
    setInteropHandler(fn: ((b: unknown, now: number) => void) | null) { handler = fn; },
  };
}

describe('B3.3 item 12: BitChat carriage asks the volunteer gate per packet', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    useBitchatLinkStore.setState({ running: false, error: null, messages: [], status: null, nick: null, peerIdHex: null });
  });
  afterEach(() => jest.useRealTimers());

  it('gate closed (Stop All, withdrawn, battery below the minimum): no tunnel onto our mesh, no relay; the user still sees the post', async () => {
    let allowed = true;
    const link = mkLink();
    const mesh = mkMesh();
    const s = new BitchatService({ link, mesh, memberId: () => 1001, loadIdentity: async () => identityFromSeeds(seed(1), seed(9)), now: () => NOW, carryAllowed: () => allowed });
    await s.apply(on);
    const alice = new BitchatAdapter(identityFromSeeds(seed(3), seed(4)), undefined, (n) => new Uint8Array(n).fill(5));
    for (const f of alice.buildAnnounce('alice', NOW)) link.feed(f);
    allowed = false; // e.g. Stop All pressed after the switches were applied
    const writtenBefore = link.written.length;
    const tunnelsBefore = mesh.sent.length;
    const msg = alice.buildPublicMessage('hello from a stranger', NOW)!;
    for (const f of msg.frames) link.feed(f);
    expect(mesh.sent.length).toBe(tunnelsBefore);
    expect(link.written.length).toBe(writtenBefore); // nothing relayed on the BitChat radio
    expect(useBitchatLinkStore.getState().messages[0]?.text).toBe('hello from a stranger');

    allowed = true;
    const msg2 = alice.buildPublicMessage('second message', NOW + 1000)!;
    for (const f of msg2.frames) link.feed(f);
    expect(mesh.sent.length).toBeGreaterThan(tunnelsBefore);
  });

  it('a far gateway tunnel is not written onto the BitChat radio while the gate is closed', async () => {
    const alice = new BitchatAdapter(identityFromSeeds(seed(1), seed(2)), undefined, (n) => new Uint8Array(n).fill(3));
    const linkA = mkLink();
    const meshA = mkMesh();
    const gwA = new BitchatService({ link: linkA, mesh: meshA, memberId: () => 1001, loadIdentity: async () => identityFromSeeds(seed(11), seed(9)), now: () => NOW, carryAllowed: () => true });
    await gwA.apply(on);
    for (const f of alice.buildAnnounce('alice', NOW)) linkA.feed(f);
    for (const f of alice.buildPublicMessage('tunnel me', NOW)!.frames) linkA.feed(f);
    const tunnels = meshA.sent.filter((b) => (b as { k?: string }).k === 'ftun');
    expect(tunnels.length).toBeGreaterThanOrEqual(1);

    const linkB = mkLink();
    const meshB = mkMesh();
    const gwB = new BitchatService({ link: linkB, mesh: meshB, memberId: () => 2002, loadIdentity: async () => identityFromSeeds(seed(22), seed(9)), now: () => NOW, carryAllowed: () => false });
    await gwB.apply(on);
    const before = linkB.written.length;
    for (const t of tunnels) meshB.handler!(t, NOW);
    expect(linkB.written.length).toBe(before);
  });

  it('without a gate the service carries nothing for others (fail closed)', async () => {
    const link = mkLink();
    const mesh = mkMesh();
    const s = new BitchatService({ link, mesh, memberId: () => 1001, loadIdentity: async () => identityFromSeeds(seed(1), seed(9)), now: () => NOW });
    await s.apply(on);
    const alice = new BitchatAdapter(identityFromSeeds(seed(3), seed(4)), undefined, (n) => new Uint8Array(n).fill(5));
    for (const f of alice.buildAnnounce('alice', NOW)) link.feed(f);
    for (const f of alice.buildPublicMessage('hi', NOW)!.frames) link.feed(f);
    expect(mesh.sent).toHaveLength(0);
  });

  it('the user\'s own public post is not volunteer carriage', async () => {
    const link = mkLink();
    const mesh = mkMesh();
    const s = new BitchatService({ link, mesh, memberId: () => 1001, loadIdentity: async () => identityFromSeeds(seed(1), seed(9)), now: () => NOW, carryAllowed: () => false });
    await s.apply(on);
    expect(await s.postPublic('my own post')).toBe(true);
  });

  it('the app wires the ledger radio gate as carryAllowed, and the mesh does not pass on interop frames without it', () => {
    const root = path.join(__dirname, '..');
    const svc = fs.readFileSync(path.join(root, 'src/interop/bitchatService.ts'), 'utf8');
    expect(svc).toMatch(/carryAllowed: tunnelAllowed/);
    // B3.4: BitChat relaying is under the Internet gateway control plus the ledger gate (relayControls.bitchatRelayAllowed).
    expect(fs.readFileSync(path.join(root, 'app/_layout.tsx'), 'utf8')).toMatch(/memberId, bitchatRelayAllowed, \(reapply\) => \{\s*const offLedger = subscribeVolunteer/);
    expect(fs.readFileSync(path.join(root, 'src/mesh/relayControls.ts'), 'utf8')).toMatch(/export function bitchatRelayAllowed\(\): boolean \{\s*return relayControlAllowed\('internetGateway'\);/);
    const eng = fs.readFileSync(path.join(root, 'src/engines/P2PMeshBridge.ts'), 'utf8');
    expect(eng).toMatch(/return ch !== 'interop' \|\| \(volunteerRadioAllowed\(\) && relayControlAllowed\('internetGateway'\)\);/);
    expect((eng.match(/thirdPartyRadioCarriageAllowed\(/g) ?? []).length).toBeGreaterThanOrEqual(4);
  });
});
