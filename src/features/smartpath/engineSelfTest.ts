/**
 * Local self-test of the SmartPath Information Delivery Engine (EXPERIMENTAL; QA builds only).
 *
 * Two in-memory engine sessions exchange capabilities and a multilingual message through a test-only
 * ChaCha20-Poly1305 transport with fixed keys, then check structured records. Nothing leaves the device and no
 * RoamMesh message, key, setting or stored data is used. The real message path is untouched.
 *
 * "Group sidecar" (T-E1, rm-ie-v1): native associated data equals the TypeScript layout, the section 5.7 known-answer
 * vector holds with @noble, and the group adapter runs end to end in process with the real engine (sender seal ->
 * `_ie` body field -> receiver open; replay, tampering, wrong context and wrong sender refused; a body without `_ie`
 * untouched). It uses a throwaway group key and an in-memory replay store: no group key or stored data is touched.
 *
 * "Engine memory" (P8, C ABI 4 addendum): the engine's own process-wide accounting (engineMemory()) before the first
 * session, its peak during the test, and the total once every self-test session and runtime is closed. The test FAILS if
 * that total is above the starting one (a leak); with a library or bridge that predates the accounting it reports
 * "memory accounting unavailable" and does not fail.
 */
import { chacha20poly1305 } from '@noble/ciphers/chacha';
import { SMARTPATH_ENGINE_BUILD_MARK, SMARTPATH_ENGINE_SEND_BUILD_MARK } from '@/config/featureFlags';
import type { InfoEngine, InfoEngineSession, RecordField, SecureTransport } from '@modules/smartpath-infoengine/src/infoengine';
import { fromBase64, toBase64 } from '@modules/smartpath-infoengine/src/engine';
import {
  aeadAad,
  createGroupTransport,
  deriveGroupRootKey,
  GroupTextSender,
  groupSid,
  IE_BODY_KEY,
  mx1AssociatedData,
  newEpoch,
  nonceFor,
  ReplayStore,
  SessionKeyCache,
} from '@modules/smartpath-infoengine/src/group';
import { bytesToBase64 } from '@/engines/BeaconProtocol';
import { smazCompress } from '@/engines/SmazCodec';
import { nobleGroupCrypto } from './ieGroupCrypto';
import { buildGroupIeRuntime, type GroupIeRuntime } from './ieGroupRuntime';

export type SelfTestStatus = 'PASS' | 'FAIL' | 'UNAVAILABLE';
export interface SelfTestResult {
  status: SelfTestStatus;
  lines: string[];
  error?: string;
}

const EXPECTED_ABI = 4;
const SESSION_ID = new Uint8Array(16).fill(7);
const RECORD_KIND_LOCATION = 1;

/** Test-only seal: fixed per-direction key, nonce from the sequence number, sequence numbers accepted once. */
export function testTransport(keyByte: number): SecureTransport {
  const key = new Uint8Array(32).fill(keyByte);
  const seen = new Set<bigint>();
  const nonce = (sequence: bigint) => {
    const n = new Uint8Array(12);
    new DataView(n.buffer).setBigUint64(4, sequence);
    return n;
  };
  return {
    seal: (ad, sequence, plaintext) => chacha20poly1305(key, nonce(sequence), ad).encrypt(plaintext),
    open: (ad, sequence, wire) => {
      if (seen.has(sequence)) return null;
      try {
        const plain = chacha20poly1305(key, nonce(sequence), ad).decrypt(wire);
        seen.add(sequence);
        return plain;
      } catch {
        return null;
      }
    },
  };
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function check(condition: boolean, what: string): void {
  if (!condition) throw new Error(what);
}

function errorStatus(fn: () => unknown): number | undefined {
  try {
    fn();
    return undefined;
  } catch (e) {
    return typeof (e as { status?: unknown }).status === 'number' ? (e as { status: number }).status : -1;
  }
}

/** Engine memory as the self-test reports it; null when the library or bridge predates the accounting. */
function readEngineMemory(engine: InfoEngine): { total: bigint; peak: bigint } | null {
  const m = engine.engineMemory?.() ?? null;
  return m === null ? null : { total: m.totalBytes, peak: m.peakTotalBytes };
}

/**
 * The engine-memory line and, when the total after closing is above the starting total, the failure. `start` is read
 * before the first session (with the peak reset there), `end` after every self-test session and runtime is closed.
 */
export function engineMemoryCheck(
  start: { total: bigint; peak: bigint } | null,
  end: { total: bigint; peak: bigint } | null,
  peakReset = true,
): { line: string; error?: string } {
  if (start === null || end === null) return { line: 'Engine memory: memory accounting unavailable (library or bridge predates it)' };
  const peak = end.peak > start.total ? end.peak : start.total;
  const head = `Engine memory: start ${start.total} B · peak ${peak} B ${peakReset ? 'during the test' : 'since start-up'} · after closing ${end.total} B`;
  if (end.total > start.total) {
    return { line: `${head} (${end.total - start.total} B not returned)`, error: `engine memory after closing ${end.total} B is above the starting total ${start.total} B` };
  }
  return { line: `${head} (back to start)` };
}

export async function runEngineSelfTest(engine: InfoEngine, now: () => number = Date.now): Promise<SelfTestResult> {
  const lines: string[] = [];
  if (!engine.isAvailable()) {
    return { status: 'UNAVAILABLE', lines: ['Engine module not linked or no library for this ABI. App behaviour is unchanged.'] };
  }
  const start = now();
  let memStart: { total: bigint; peak: bigint } | null = null;
  let peakReset = false;
  const closing: Promise<unknown>[] = [];
  let a: InfoEngineSession | undefined;
  let b: InfoEngineSession | undefined;
  let error: string | undefined;
  try {
    memStart = readEngineMemory(engine);
    // The peak then covers this test only (process-wide; other readers see it restart here).
    if (memStart !== null && engine.resetMemoryPeak?.() === true) {
      peakReset = true;
      memStart = readEngineMemory(engine);
    }

    const abi = engine.abiVersion();
    check(abi === EXPECTED_ABI, `ABI ${abi}, expected ${EXPECTED_ABI}`);
    lines.push(`ABI ${abi} · codecs 0x${engine.compiledCodecMask().toString(16)} · ${engine.codecLibraryVersions()}`);

    a = engine.createSession();
    b = engine.createSession();
    a.configurePractical();
    b.configurePractical();
    const ab = testTransport(0x41);
    const ba = testTransport(0x42);
    let seqAB = 0n;
    let seqBA = 0n;

    // capability exchange inside the sealed session
    const capsAB = b.openAndDecode(ab, SESSION_ID, 0, ++seqAB, a.newPacket().localCapabilities().seal(ab, SESSION_ID, 0, seqAB));
    const capsBA = a.openAndDecode(ba, SESSION_ID, 1, ++seqBA, b.newPacket().localCapabilities().seal(ba, SESSION_ID, 1, seqBA));
    const ca = capsAB[0];
    const cb = capsBA[0];
    if (ca?.kind !== 'control' || ca.caps === undefined || cb?.kind !== 'control' || cb.caps === undefined) throw new Error('capability frames');
    b.applyPeerCapabilities(ca.caps);
    a.applyPeerCapabilities(cb.caps);
    lines.push(`Capabilities exchanged · peer codecs 0x${a.peerCodecs().toString(16)}`);

    // exact multilingual text through the practical configuration
    const text = new TextEncoder().encode('Hajj · حج و عمرہ · 你好 · नमस्ते 👋 é · '.repeat(6));
    const wire = a.newPacket().dataPractical(text, 0, 0, 0).seal(ab, SESSION_ID, 0, ++seqAB);
    const frames = b.openAndDecode(ab, SESSION_ID, 0, seqAB, wire);
    const data = frames[0];
    if (frames.length !== 1 || data?.kind !== 'data' || !bytesEqual(data.payload, text)) throw new Error('text round trip not exact');
    lines.push(`Text ${text.length} B → ${wire.length} B sealed · codec ${data.codec} · exact`);

    // A tampered packet fails authentication; a replayed sequence number is refused. Both are the transport's
    // duty by contract (SecureTransport.open returns null), surfaced by the engine wrapper as status 18.
    const nextSeq = seqAB + 1n;
    const goodNext = a.newPacket().dataPractical(text, 0, 0, 0).seal(ab, SESSION_ID, 0, nextSeq);
    const badNext = goodNext.slice();
    badNext[0] = (badNext[0] ?? 0) ^ 1;
    check(errorStatus(() => b!.openAndDecode(ab, SESSION_ID, 0, nextSeq, badNext)) === 18, 'tampered packet accepted');
    check(errorStatus(() => b!.openAndDecode(ab, SESSION_ID, 0, seqAB, wire)) === 18, 'replayed packet accepted');
    lines.push('Tampered packet refused (AEAD) · replay refused by the test transport');

    // SR1 structured record: exact decimals, NOT_APPLICABLE as null
    const location: RecordField[] = [
      { id: 0, type: 'bytes', value: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]) },
      { id: 1, type: 'time', value: 1790000000n },
      { id: 2, type: 'decimal', mantissa: 21422487n, scale: 6 },
      { id: 3, type: 'decimal', mantissa: 39826206n, scale: 6 },
    ];
    const rec = engine.encodeRecord(RECORD_KIND_LOCATION, location);
    if (rec === null) throw new Error('location record not representable');
    const back = engine.decodeRecord(rec);
    const lat = back.fields[2];
    check(back.kind === RECORD_KIND_LOCATION && back.fields.length === 4 && lat?.type === 'decimal' && lat.mantissa === 21422487n && lat.scale === 6,
      'location record not exact');
    check(engine.encodeRecord(RECORD_KIND_LOCATION, [{ id: 1, type: 'time', value: 1000n }]) === null, 'pre-2020 time must be NOT_APPLICABLE');
    lines.push(`Location record ${rec.length} B · exact`);

    lines.push(...testGroupSidecar(engine, now, closing));
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  } finally {
    a?.close();
    b?.close();
  }
  // Group runtimes close asynchronously (they flush their replay store first): measure once all of them are closed.
  await Promise.allSettled(closing);
  try {
    const mem = engineMemoryCheck(memStart, readEngineMemory(engine), peakReset);
    lines.push(mem.line);
    error ??= mem.error;
  } catch (e) {
    error ??= `engine memory: ${e instanceof Error ? e.message : String(e)}`;
  }
  if (error !== undefined) return { status: 'FAIL', lines, error };
  lines.push(`${now() - start} ms · local only, nothing transmitted · ${SMARTPATH_ENGINE_BUILD_MARK} · ${SMARTPATH_ENGINE_SEND_BUILD_MARK}`);
  return { status: 'PASS', lines };
}

// ------------------------------------------------------------------ Group sidecar (T-E1)

const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const EMPTY_REPLAY = '{"v":1,"F":0,"g":{}}';
const SIDECAR_TEXT = 'Hajj group · حج و عمرہ · 你好 · नमस्ते 👋';
const SENDER_ID = 4821;
const RECEIVER_ID = 4822;
const KAT = {
  groupKeyBase64: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
  root: '2fd6b7c4e5b9e091fc60584e5bb2e85bb8d97bf0ba16e9f50c16a6704bd0c392',
  groupTag: 'eb4aeb73a3463df9',
  e: 'AaDEUGwAoKGio6Slpqeo',
  sid: '0112d501a0c4506c00a0a1a2a3a4a5a6a7a8',
  mx1AD: '4d583100000000000000000001120112d501a0c4506c00a0a1a2a3a4a5a6a7a8',
  kS: '5f210a59cdb15305d451b22dcd320be45fd1e943cbb69deffa7a91d14229fcce',
  nonce: '000000000000000000000001',
  aad: '726d2d69652d7631000f636861747c6d5f74657374303030314d583100000000000000000001120112d501a0c4506c00a0a1a2a3a4a5a6a7a8',
  wire: '818d169db468a875a31edf25f35cbfaa3ef5816029',
  w: 'gY0WnbRoqHWjHt8l81y/qj71gWAp',
} as const;

/** Records the associated data the native library hands to SecureTransport.seal, and seals nothing. */
function captureAd(session: InfoEngineSession, sid: Uint8Array, direction: 0 | 1, sequence: bigint): Uint8Array {
  let ad: Uint8Array | null = null;
  const capture: SecureTransport = {
    seal: (a, _s, p) => {
      ad = a.slice();
      return Uint8Array.of(...p, ...new Uint8Array(16));
    },
    open: () => null,
  };
  session.newPacket().dataPractical(Uint8Array.of(0x68, 0x69), 0, 0, 0).seal(capture, sid, direction, sequence);
  if (!ad) throw new Error('associated data not captured');
  return ad;
}

/** Section 5.7 known-answer vector through nobleGroupCrypto and the kit (also the one-shot sealer). */
function checkKnownAnswer(): void {
  const crypto = nobleGroupCrypto;
  const root = deriveGroupRootKey(crypto, KAT.groupKeyBase64, () => false);
  check(hex(root.root) === KAT.root && root.groupTag === KAT.groupTag, 'KAT root / groupTag');
  const epoch = newEpoch(1790000000000, () => Uint8Array.of(0xa0, 0xa1, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8));
  check(toBase64(epoch) === KAT.e, 'KAT e');
  const sid = groupSid(4821, epoch);
  check(hex(sid.bytes) === KAT.sid, 'KAT sid');
  const ad = mx1AssociatedData(sid.bytes, 0, 1n);
  check(hex(ad) === KAT.mx1AD, 'KAT mx1AD');
  const kS = new SessionKeyCache(crypto, root).get(sid);
  check(hex(kS) === KAT.kS, 'KAT kS');
  check(hex(nonceFor(0, 1n)) === KAT.nonce, 'KAT nonce');
  const aad = aeadAad(new TextEncoder().encode('chat|m_test0001'), ad);
  check(hex(aad) === KAT.aad, 'KAT aad');
  const pt = Uint8Array.of(1, 2, 3, 4, 5);
  const replay = ReplayStore.fromJSON(EMPTY_REPLAY, 1790000000000);
  if (!replay) throw new Error('KAT replay store');
  const wire = createGroupTransport({ crypto, root, replay, now: () => 1790000000000 }).sealer(4821, 'chat|m_test0001').seal(ad, 1n, pt);
  check(hex(wire) === KAT.wire && toBase64(wire) === KAT.w, 'KAT wire');
}

function memoryRuntime(engine: InfoEngine, groupKeyBase64: string, memberId: number, replayJson: string, t: number): GroupIeRuntime {
  const replay = ReplayStore.fromJSON(replayJson, t);
  if (!replay) throw new Error('in-memory replay store');
  const rt = buildGroupIeRuntime({ engine, crypto: nobleGroupCrypto, replay, groupKeyBase64, memberId, now: () => t, baseMask: 0, defer: (fn) => fn() });
  if (!rt) throw new Error('group runtime not built');
  return rt;
}

/**
 * T-E1, in process with the given (real) engine. Throws on the first failure; returns the PASS lines otherwise.
 * Nothing is written: both runtimes use in-memory replay stores and a throwaway group key.
 */
export function testGroupSidecar(engine: InfoEngine, now: () => number = Date.now, closing?: Promise<unknown>[]): string[] {
  const out: string[] = [];
  const crypto = nobleGroupCrypto;
  /** Closes a runtime; the caller can await `closing` to know every session is gone. */
  const closeRuntime = (rt: GroupIeRuntime): void => {
    const p = rt.close().catch(() => undefined);
    closing?.push(p);
  };

  // 1. native associatedData equals the TS layout (64 random sids of 1..255 bytes, both directions, four sequences)
  const session = engine.createSession();
  try {
    session.configurePractical();
    const seqs = [0n, 1n, 2n ** 32n, 2n ** 53n - 1n];
    for (let i = 0; i < 64; i++) {
      const len = 1 + (crypto.randomBytes(1)[0]! % 255);
      const sid = crypto.randomBytes(len);
      for (const dir of [0, 1] as const) {
        for (const q of seqs) {
          const ad = captureAd(session, sid, dir, q);
          check(bytesEqual(ad, mx1AssociatedData(sid, dir, q)), `associated data differs (sid ${len} B, dir ${dir}, seq ${q})`);
        }
      }
    }
    check(errorStatus(() => captureAd(session, crypto.randomBytes(18), 0, 2n ** 53n)) === 14, 'sequence 2^53 not refused with status 14');
  } finally {
    session.close();
  }
  out.push('PASS Group sidecar: native associated data = TS layout (64 sids × 2 directions × 4 sequences) · seq 2^53 refused (14)');

  // 2. known-answer vector (section 5.7) with @noble on this runtime
  checkKnownAnswer();
  out.push('PASS Group sidecar: section 5.7 known-answer vector exact (@noble)');

  // 3. sender seal -> `_ie` body field -> JSON -> receiver open, with a throwaway key and in-memory stores
  const t = now();
  const key = toBase64(crypto.randomBytes(32));
  const a = memoryRuntime(engine, key, SENDER_ID, EMPTY_REPLAY, t);
  const b = memoryRuntime(engine, key, RECEIVER_ID, EMPTY_REPLAY, t);
  try {
    const id = 'm_selftest_' + hex(crypto.randomBytes(3));
    const utf8 = new TextEncoder().encode(SIDECAR_TEXT);
    const body: Record<string, unknown> = { id, senderName: 'QA', sentMs: t, smazB64: bytesToBase64(smazCompress(SIDECAR_TEXT)), origBytes: utf8.length };
    const field = a.sealGroupText(id, SIDECAR_TEXT, body);
    if (!field) throw new Error('seal skipped: ' + JSON.stringify(a.counters()));
    body[IE_BODY_KEY] = field;
    const onAir = (): Record<string, unknown> => JSON.parse(JSON.stringify(body)) as Record<string, unknown>;

    const received = onAir();
    const inbound = b.takeInbound(received, true);
    check(inbound !== undefined && !(IE_BODY_KEY in received), 'takeInbound did not take the field');
    const ie = inbound!;
    check(received.smazB64 === body.smazB64 && received.origBytes === body.origBytes, 'smazB64 / origBytes changed');

    // refusals first: a forged or misdirected copy must not burn the sequence
    const w = fromBase64(field.w);
    w[Math.floor(w.length / 2)] = (w[Math.floor(w.length / 2)] ?? 0) ^ 1;
    const tampered = b.openNow({ field: { ...field, w: toBase64(w) }, senderId: SENDER_ID, bodyId: id });
    check(!tampered.ok && tampered.reason === 'auth', `tampered w: ${tampered.ok ? 'opened' : tampered.reason}`);
    const wrongBody = b.openNow({ ...ie, senderId: SENDER_ID, bodyId: id + 'x' });
    check(!wrongBody.ok && wrongBody.reason === 'auth', `wrong body id: ${wrongBody.ok ? 'opened' : wrongBody.reason}`);
    const wrongSender = b.openNow({ ...ie, senderId: SENDER_ID + 7, bodyId: id });
    check(!wrongSender.ok, 'wrong sender opened');

    const opened = b.openNow({ ...ie, senderId: SENDER_ID, bodyId: id });
    check(opened.ok && opened.text === SIDECAR_TEXT, `open: ${opened.ok ? 'text differs' : opened.reason}`);
    out.push(`PASS Group sidecar: seal → _ie → open exact (${utf8.length} B text, w ${field.w.length} chars, q ${field.q})`);
    out.push('PASS Group sidecar: tampered w, wrong body id and wrong sender refused (sequence not burned)');

    const again = b.openNow({ ...ie, senderId: SENDER_ID, bodyId: id });
    check(!again.ok && again.reason === 'replay', `replay: ${again.ok ? 'opened' : again.reason}`);
    const reloaded = memoryRuntime(engine, key, RECEIVER_ID, b.replayJSON(), t);
    try {
      const afterReload = reloaded.openNow({ ...ie, senderId: SENDER_ID, bodyId: id });
      check(!afterReload.ok && afterReload.reason === 'replay', `replay after store reload: ${afterReload.ok ? 'opened' : afterReload.reason}`);
    } finally {
      closeRuntime(reloaded);
    }
    out.push('PASS Group sidecar: replay of the same field refused (also after re-creating the store from its JSON)');

    const plain: Record<string, unknown> = { id: id + 'p', senderName: 'QA', sentMs: t, smazB64: body.smazB64, origBytes: body.origBytes };
    const before = JSON.stringify(plain);
    check(b.takeInbound(plain, true) === undefined && JSON.stringify(plain) === before, 'a body without _ie was changed');
    out.push('PASS Group sidecar: body without _ie unaffected');
  } finally {
    closeRuntime(a);
    closeRuntime(b);
  }

  // 4. rotation at 12 h uses the real CSPRNG: a new epoch, and q restarts at 1
  let clock = t;
  const replay = ReplayStore.fromJSON(EMPTY_REPLAY, t);
  if (!replay) throw new Error('rotation replay store');
  const root = deriveGroupRootKey(crypto, toBase64(crypto.randomBytes(32)), () => false);
  const sender = new GroupTextSender({ engine, transport: createGroupTransport({ crypto, root, replay, now: () => clock }), selfMemberId: SENDER_ID,
    randomBytes: (n) => crypto.randomBytes(n), now: () => clock, profileApproved: false });
  try {
    const f1 = sender.seal('m_rot_1', 'one');
    const f2 = sender.seal('m_rot_2', 'two');
    clock = t + 12 * 3600_000;
    const f3 = sender.seal('m_rot_3', 'three');
    check(!!f1 && !!f2 && !!f3 && f1.e === f2.e && f2.q === 2 && f3.e !== f2.e && f3.q === 1, 'rotation at 12 h');
  } finally {
    sender.close();
  }
  out.push('PASS Group sidecar: rotation at 12 h gives a new epoch (real getRandomBytes) and q restarts at 1');
  return out;
}
