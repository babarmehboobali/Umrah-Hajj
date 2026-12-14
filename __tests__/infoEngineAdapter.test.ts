/**
 * SmartPath engine adapter (EXPERIMENTAL, default off). Covers the vendored TypeScript wrapper's marshaling with a
 * stand-in native module, the lazy Expo loader, the self-test runner's unavailable/failure paths, and that the
 * build-time flag is off unless EXPO_PUBLIC_SMARTPATH_ENGINE=1. No native engine runs in Jest.
 */
import { createInfoEngine, fromBase64, InfoEngineError, toBase64 } from '@modules/smartpath-infoengine/src/engine';
import type { NativeInvoker } from '@modules/smartpath-infoengine/src/engine';
import type { InfoEngine } from '@modules/smartpath-infoengine/src/infoengine';
import { runEngineSelfTest, testTransport } from '@/features/smartpath/engineSelfTest';

const mockRequireOptional = jest.fn();
jest.mock('expo-modules-core', () => ({ requireOptionalNativeModule: (name: string) => mockRequireOptional(name) }));

type Handler = (args: Record<string, unknown>) => unknown;
function mockNative(handlers: Record<string, Handler>): NativeInvoker & { calls: { method: string; args: Record<string, unknown> }[] } {
  const calls: { method: string; args: Record<string, unknown> }[] = [];
  return {
    calls,
    invoke(method: string, argsJson: string): string {
      const args = JSON.parse(argsJson) as Record<string, unknown>;
      calls.push({ method, args });
      const h = handlers[method];
      if (!h) return JSON.stringify({ ok: false, status: 14, name: 'INVALID_ARGUMENT' });
      const v = h(args) as { __error?: number; name?: string } | undefined;
      if (v && typeof v === 'object' && v.__error) return JSON.stringify({ ok: false, status: v.__error, name: v.name });
      return JSON.stringify({ ok: true, v: v === undefined ? null : v });
    },
  };
}

describe('SmartPath engine adapter', () => {
  it('base64 matches Buffer for lengths 0..200 and rejects malformed input', () => {
    for (let n = 0; n <= 200; n++) {
      const b = Uint8Array.from({ length: n }, (_, i) => (i * 131 + n) & 255);
      expect(toBase64(b)).toBe(Buffer.from(b).toString('base64'));
      expect(Array.from(fromBase64(Buffer.from(b).toString('base64')))).toEqual(Array.from(b));
    }
    expect(() => fromBase64('abc')).toThrow(InfoEngineError);
    expect(() => fromBase64('ab!d')).toThrow(InfoEngineError);
  });

  it('without a native module: isAvailable false and calls throw status 6', () => {
    const e = createInfoEngine(undefined);
    expect(e.isAvailable()).toBe(false);
    expect(() => e.abiVersion()).toThrow(expect.objectContaining({ status: 6 }));
  });

  it('records cross with 64-bit values as decimal strings; NOT_APPLICABLE is null', () => {
    let seen: Record<string, unknown> | undefined;
    const e = createInfoEngine(mockNative({
      encodeRecord: (a) => { seen = a; return a.kind === 1 ? 'EQID' : null; },
      decodeRecord: () => ({ kind: 15, fields: [{ id: 0, type: 'uint', value: '18446744073709551615' }, { id: 1, type: 'decimal', mantissa: '-150', scale: 2 }] }),
    }));
    expect(Array.from(e.encodeRecord(1, [{ id: 0, type: 'uint', value: 2n ** 64n - 1n }]) ?? [])).toEqual([0x11, 0x02, 0x03]);
    expect(seen?.fields).toEqual([{ id: 0, type: 'uint', value: '18446744073709551615' }]);
    expect(e.encodeRecord(2, [])).toBeNull();
    expect(e.decodeRecord(new Uint8Array([0x1f])).fields).toEqual([
      { id: 0, type: 'uint', value: 2n ** 64n - 1n },
      { id: 1, type: 'decimal', mantissa: -150n, scale: 2 },
    ]);
  });

  it('seal hands unsealed frames only to the transport, bound to associated data and sequence', () => {
    const plaintext = new Uint8Array([7, 7, 7]);
    const m = mockNative({
      sessionCreate: () => 5,
      associatedData: () => toBase64(new Uint8Array([0xad])),
      buildPacket: (a) => {
        expect((a.ops as { op: string }[]).map((o) => o.op)).toEqual(['caps', 'practical']);
        return toBase64(plaintext);
      },
      decodeFrames: () => [{ kind: 'data', type: '0', codec: 2, payload: 'aGk=', fromBatch: false }],
      sessionClose: () => undefined,
    });
    const s = createInfoEngine(m).createSession();
    const sealed: Uint8Array[] = [];
    const transport = {
      seal: (ad: Uint8Array, seq: bigint, p: Uint8Array) => { expect(Array.from(ad)).toEqual([0xad]); expect(seq).toBe(9n); sealed.push(p); return Uint8Array.of(0xee, ...p); },
      open: (_ad: Uint8Array, _seq: bigint, w: Uint8Array) => w.subarray(1),
    };
    const wire = s.newPacket().localCapabilities().dataPractical(new Uint8Array([104, 105]), 0, 0, 0).seal(transport, new Uint8Array(16), 0, 9n);
    expect(Array.from(wire)).toEqual([0xee, 7, 7, 7]);
    const frames = s.openAndDecode(transport, new Uint8Array(16), 0, 9n, wire);
    expect(frames[0]?.kind).toBe('data');
    expect(() => s.openAndDecode({ ...transport, open: () => null }, new Uint8Array(16), 0, 10n, wire)).toThrow(expect.objectContaining({ status: 18 }));
    s.close();
    s.close();
    expect(m.calls.filter((c) => c.method === 'sessionClose')).toHaveLength(1);
  });

  it('lazy loader: nothing is looked up until getInfoEngine is called', () => {
    mockRequireOptional.mockReset();
    mockRequireOptional.mockReturnValue(null);
    jest.isolateModules(() => {
      const mod = require('@modules/smartpath-infoengine') as typeof import('@modules/smartpath-infoengine');
      expect(mockRequireOptional).not.toHaveBeenCalled();
      expect(mod.getInfoEngine().isAvailable()).toBe(false);
      expect(mockRequireOptional).toHaveBeenCalledWith('SmartPathInfoEngine');
      expect(mod.isInfoEngineModuleLinked()).toBe(false);
    });
  });

  it('self-test reports UNAVAILABLE without the module and FAIL on a wrong ABI', async () => {
    expect((await runEngineSelfTest(createInfoEngine(undefined))).status).toBe('UNAVAILABLE');
    const wrongAbi = { isAvailable: () => true, abiVersion: () => 3 } as unknown as InfoEngine;
    const r = await runEngineSelfTest(wrongAbi);
    expect(r.status).toBe('FAIL');
    expect(r.error).toMatch(/ABI 3/);
  });

  it('test transport authenticates associated data and refuses replays', () => {
    const t = testTransport(1);
    const ad = new Uint8Array([1, 2]);
    const wire = t.seal(ad, 1n, new Uint8Array([9]));
    expect(t.open(new Uint8Array([1, 3]), 1n, wire)).toBeNull();
    expect(Array.from(t.open(ad, 1n, wire) ?? [])).toEqual([9]);
    expect(t.open(ad, 1n, wire)).toBeNull();
  });

  it('feature flag is off unless EXPO_PUBLIC_SMARTPATH_ENGINE=1', () => {
    const before = process.env.EXPO_PUBLIC_SMARTPATH_ENGINE;
    delete process.env.EXPO_PUBLIC_SMARTPATH_ENGINE;
    jest.isolateModules(() => {
      const f = require('@/config/featureFlags') as typeof import('@/config/featureFlags');
      expect(f.SMARTPATH_ENGINE_ENABLED).toBe(false);
      expect(f.SMARTPATH_ENGINE_BUILD_MARK).toBe('smartpath-engine-build:off');
    });
    process.env.EXPO_PUBLIC_SMARTPATH_ENGINE = '1';
    jest.isolateModules(() => {
      const f = require('@/config/featureFlags') as typeof import('@/config/featureFlags');
      expect(f.SMARTPATH_ENGINE_ENABLED).toBe(true);
      expect(f.SMARTPATH_ENGINE_BUILD_MARK).toBe('smartpath-engine-build:on');
    });
    if (before === undefined) delete process.env.EXPO_PUBLIC_SMARTPATH_ENGINE;
    else process.env.EXPO_PUBLIC_SMARTPATH_ENGINE = before;
  });
});
