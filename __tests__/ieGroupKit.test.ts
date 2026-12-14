/**
 * T-R1 (SmartPath SDK SECURE_TRANSPORT_ADAPTER.md, section 13.2): the section 5.7 known-answer vector through
 * nobleGroupCrypto (real @noble), and the vendored kit files match the hashes VENDOR.txt records. Hajj (stage H1,
 * receive-only) vendors the same kit as RoamMesh: the group kit file hashes are pinned below against RoamMesh's
 * VENDOR.txt (sdk_commit 17034a5), so both apps open the same `_ie` bytes. Since the P8 re-vendor (sdk_commit 1675c5f)
 * the engine wrapper, its contract and the native files are pinned separately to that SDK commit.
 */
import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import {
  aeadAad,
  createGroupTransport,
  deriveGroupRootKey,
  groupSid,
  IE_ADVERT_V1_BIT,
  IE_BODY_KEY,
  IE_REPLAY_KV_KEY,
  mx1AssociatedData,
  newEpoch,
  nonceFor,
  ReplayStore,
  SessionKeyCache,
} from '@modules/smartpath-infoengine/src/group';
import { nobleGroupCrypto } from '@/features/smartpath/ieGroupCrypto';
import { IE_ADVERT_KEY as POLICY_ADVERT_KEY, IE_BODY_KEY as POLICY_BODY_KEY, IE_GROUP_PROFILE_V1_APPROVED } from '@/mesh/EngineFramePolicy';
import { hex, KAT, unhex } from './helpers/ieStandIn';

const MODULE = path.join(__dirname, '..', 'modules', 'smartpath-infoengine');
/**
 * RoamMesh bc8c0ed modules/smartpath-infoengine/VENDOR.txt (sdk_commit 17034a5): the TypeScript side of the kit. b4effeb
 * changed only comments against a72c43b (caps.ts, infoengine.d.ts) and 17034a5 only comments against b4effeb
 * (infoengine.d.ts), so the kit code both apps run is unchanged. 1675c5f (P8) leaves every file below byte-identical.
 */
const ROAMMESH_KIT_SHA256: Record<string, string> = {
  'index.ts': '6465025bfcbddc58adc80776e4c7b9e096cbfffed2227f7fa07e160cb250c133',
  'src/group/bytes.ts': '0348082c3ce195e0970fbcae3f155ec71753b2afbbeeb634378bf2bc56d1e4df',
  'src/group/caps.ts': 'b085cb626f1bae4b9c674b43d36462455a65afcbafe35c5fe1011da28e167446',
  'src/group/constants.ts': 'fa695b9931259b69b4493280e9650237c2b40e216bb83b314e90576033911106',
  'src/group/crypto.ts': '2f1ecc01e376ae8984a4b954218bfe704673f86835466cacb848a0c492b5d45f',
  'src/group/field.ts': 'bb023967b060454ebecaedb0c2f9c4f4fdc245dce4df94fda8687114ab565942',
  'src/group/groupText.ts': '8efc5af2226132cb673fefde8a4a1512f2c5aa183aae27df1835ef6c8a6d4433',
  'src/group/index.ts': '14eb0001ccd1d2b1b6a849c7181887070c16c5206900b7997762990eb2c1bf2f',
  'src/group/keys.ts': 'c117f2947f795f0a349b01303c36cfccd466166d332f602a312d2ae1e89fa315',
  'src/group/loopback.ts': 'fddbda8b924f32775f52eca41278efb1be7c4488332867a5358fc9d460cdaade',
  'src/group/mx1.ts': '0855e8e17e83b40e1056a2cd7ce64b25625b8d424443742e7873b2285cb825de',
  'src/group/replay.ts': '89fd532b74b009fa31fe45eb1724549b6f15b0faf1b86f10f0ed5ac233048347',
  'src/group/sid.ts': 'dc40c25748efc2213ea08e2fad8ed3d6cff67aeb672657f1abb250f7aaee34ae',
  'src/group/transport.ts': '7af8592ca4b06e792667793a036a04fcad5c955700768d877c5b1ab5146131e4',
};

/**
 * SDK 1675c5f (P8 re-vendor) files that differ from RoamMesh's 17034a5 copy. SDK 8f37525 ("whole-engine memory
 * accounting") only added the optional C ABI 4 addendum diagnostics: engineMemory()/resetMemoryPeak() and
 * session.memoryBytes() in engine.ts and infoengine.d.ts, the bridge cases "engineMemory"/"resetMemoryPeak"/"memoryBytes"
 * in InfoEngineBridgeCore.kt, InformationEngine.memoryStats()/resetMemoryPeak()/Session.memoryBytes in
 * InformationEngine.kt, and libraries with the accounting (build/android-records/libs/zlib_zstd at 1675c5f). No group
 * kit file changed, so the `_ie` bytes are still the ones RoamMesh opens. Was (17034a5): engine.ts 75fadff4…,
 * infoengine.d.ts dddc36e3…, InformationEngine.kt 56b6cb3a…, InfoEngineBridgeCore.kt 42c9e116…, arm64-v8a .so 7ecb9734…,
 * x86_64 .so fda928d5….
 */
const SDK_COMMIT = '1675c5f737951a94ed564ee3a3307e442a67b2a2';
const SDK_1675C5F_SHA256: Record<string, string> = {
  'src/engine.ts': 'b571718901f98aa10f1678304a570c87950fe4a48b8e9c7af0f72079d6d78177',
  'src/infoengine.d.ts': '17fdfafd8791717a7d22299d8e5d3c9afcb19573acaf81fd9348ccff79331086',
  'android/src/main/java/com/smartpathapps/sdk/infoengine/InformationEngine.kt': '8244dac4ae67121035bfb568978bb084dd2b7dcd99b32b7b0e53e6a0050758be',
  'android/src/main/java/com/smartpathapps/sdk/infoengine/rn/InfoEngineBridgeCore.kt': '355eef3a0f8350f70cf90f52383e2c230b56fe3ce201d7c19c1567b08a45bf81',
  'android/src/main/java/com/smartpathapps/sdk/infoengine/rn/SmartPathInfoEngineModule.kt': 'fd8fb655b13cec5648670c7d70599364bb806328d3059b810f9a77573ee5b115',
  'android/src/main/jniLibs/arm64-v8a/libinfoengine.so': 'ceada565f2edfb8cf8ab9047b195ee885b3f6d2e74c50a697c20f339042ffe14',
  'android/src/main/jniLibs/x86_64/libinfoengine.so': '28ee64359eb2eaf92eb8206183cd93c4b0aa575f524053b77e4faf27a599f928',
};

describe('T-R1 rm-ie-v1 kit through nobleGroupCrypto', () => {
  it('section 5.7 known-answer vector, byte for byte', () => {
    const c = nobleGroupCrypto;
    const root = deriveGroupRootKey(c, KAT.groupKeyBase64, () => false);
    expect(hex(root.root)).toBe(KAT.root);
    expect(root.groupTag).toBe(KAT.groupTag);
    const epoch = newEpoch(KAT.epochMs, () => unhex(KAT.rand));
    expect(Buffer.from(epoch).toString('base64')).toBe(KAT.eB64);
    const sid = groupSid(KAT.memberId, epoch);
    expect(hex(sid.bytes)).toBe(KAT.sid);
    const ad = mx1AssociatedData(sid.bytes, 0, 1n);
    expect(hex(ad)).toBe(KAT.mx1AD);
    const kS = new SessionKeyCache(c, root).get(sid);
    expect(hex(kS)).toBe(KAT.kS);
    expect(hex(nonceFor(0, 1n))).toBe(KAT.nonce);
    const aad = aeadAad(new TextEncoder().encode('chat|' + KAT.bodyId), ad);
    expect(hex(aad)).toBe(KAT.aad);
    const wire = c.chacha20poly1305Seal(kS, nonceFor(0, 1n), aad, unhex(KAT.plaintext));
    expect(hex(wire)).toBe(KAT.wire);
    expect(Buffer.from(wire).toString('base64')).toBe(KAT.w);
    expect(hex(c.chacha20poly1305Open(kS, nonceFor(0, 1n), aad, wire) ?? new Uint8Array())).toBe(KAT.plaintext);
    const bad = wire.slice();
    bad[0] = (bad[0] ?? 0) ^ 1;
    expect(c.chacha20poly1305Open(kS, nonceFor(0, 1n), aad, bad)).toBeNull();
  });

  it('the one-shot sealer reproduces the vector and the opener accepts it once', () => {
    const c = nobleGroupCrypto;
    const root = deriveGroupRootKey(c, KAT.groupKeyBase64, () => false);
    const replay = ReplayStore.fromJSON('{"v":1,"F":0,"g":{}}', KAT.epochMs)!;
    const t = createGroupTransport({ crypto: c, root, replay, now: () => KAT.epochMs });
    const ad = unhex(KAT.mx1AD);
    const wire = t.sealer(KAT.memberId, 'chat|' + KAT.bodyId).seal(ad, 1n, unhex(KAT.plaintext));
    expect(hex(wire)).toBe(KAT.wire);
    const o1 = t.opener(KAT.memberId, 'chat|' + KAT.bodyId);
    expect(hex(o1.open(ad, 1n, wire) ?? new Uint8Array())).toBe(KAT.plaintext);
    const o2 = t.opener(KAT.memberId, 'chat|' + KAT.bodyId);
    expect(o2.open(ad, 1n, wire)).toBeNull();
    expect(o2.failure).toBe('replay');
  });

  it('randomBytes is the synchronous expo-crypto CSPRNG with exact lengths', () => {
    expect(nobleGroupCrypto.randomBytes(9)).toHaveLength(9);
    expect(hex(nobleGroupCrypto.randomBytes(16))).not.toBe(hex(nobleGroupCrypto.randomBytes(16)));
  });

  it('vendored kit files match VENDOR.txt (sdk commit and hashes)', () => {
    const vendor = fs.readFileSync(path.join(MODULE, 'VENDOR.txt'), 'utf8');
    expect(vendor).toMatch(/^sdk_commit=[0-9a-f]{40}$/m);
    const recorded = new Map<string, string>();
    for (const line of vendor.split('\n')) {
      const m = /^([0-9a-f]{64}) {2}\.\/(.+)$/.exec(line);
      if (m) recorded.set(m[2]!, m[1]!);
    }
    const groupDir = path.join(MODULE, 'src', 'group');
    const files = fs.readdirSync(groupDir).filter((f) => f.endsWith('.ts')).sort();
    expect(files).toEqual(expect.arrayContaining(['caps.ts', 'constants.ts', 'crypto.ts', 'field.ts', 'groupText.ts', 'index.ts', 'keys.ts', 'loopback.ts', 'mx1.ts', 'replay.ts', 'sid.ts', 'transport.ts']));
    for (const f of [...files.map((x) => `src/group/${x}`), 'src/engine.ts', 'src/infoengine.d.ts', 'index.ts']) {
      const digest = createHash('sha256').update(fs.readFileSync(path.join(MODULE, f))).digest('hex');
      expect({ f, digest }).toEqual({ f, digest: recorded.get(f) });
    }
    // The vendoring script rewrote the kit's type import to the module's own copy of the contract.
    for (const f of files) expect(fs.readFileSync(path.join(groupDir, f), 'utf8')).not.toMatch(/from '\.\.\/\.\.\/\.\.\/infoengine'/);
  });

  it('the vendored group kit is byte-identical to the one RoamMesh ships (same kit sources as 17034a5)', () => {
    const vendor = fs.readFileSync(path.join(MODULE, 'VENDOR.txt'), 'utf8');
    for (const [f, digest] of Object.entries(ROAMMESH_KIT_SHA256)) {
      expect({ f, digest: createHash('sha256').update(fs.readFileSync(path.join(MODULE, f))).digest('hex') }).toEqual({ f, digest });
      expect(vendor).toContain(`${digest}  ./${f}`);
    }
    const groupFiles = fs.readdirSync(path.join(MODULE, 'src', 'group')).filter((x) => x.endsWith('.ts')).map((x) => `src/group/${x}`);
    expect(groupFiles.every((f) => f in ROAMMESH_KIT_SHA256)).toBe(true);
  });

  it('VENDOR.txt names SDK 1675c5f and the wrapper, contract, bridge and libraries match that commit', () => {
    const vendor = fs.readFileSync(path.join(MODULE, 'VENDOR.txt'), 'utf8');
    expect(vendor).toMatch(new RegExp(`^sdk_commit=${SDK_COMMIT}$`, 'm'));
    expect(vendor).toMatch(/^codec_configuration=zlib_zstd$/m);
    for (const [f, digest] of Object.entries(SDK_1675C5F_SHA256)) {
      expect({ f, digest: createHash('sha256').update(fs.readFileSync(path.join(MODULE, f))).digest('hex') }).toEqual({ f, digest });
      expect(vendor).toContain(`${digest}  ./${f}`);
    }
    // Exactly these two ABIs ship (S1), and every vendored file is either a kit file or pinned here.
    expect(fs.readdirSync(path.join(MODULE, 'android', 'src', 'main', 'jniLibs')).sort()).toEqual(['arm64-v8a', 'x86_64']);
    const listed = vendor.split('\n').map((l) => /^[0-9a-f]{64} {2}\.\/(.+)$/.exec(l)?.[1]).filter((x): x is string => !!x);
    const unpinned = listed.filter((f) => !(f in ROAMMESH_KIT_SHA256) && !(f in SDK_1675C5F_SHA256));
    expect(unpinned.sort()).toEqual(['android/build.gradle', 'android/consumer-rules.pro', 'android/src/main/AndroidManifest.xml',
      'expo-module.config.json', 'licenses/Unishox2-LICENSE', 'licenses/Zstandard-LICENSE'].sort());
  });

  it('the wrapper exposes the optional memory diagnostics added in 1675c5f', () => {
    const contract = fs.readFileSync(path.join(MODULE, 'src', 'infoengine.d.ts'), 'utf8');
    expect(contract).toContain('engineMemory?(): EngineMemoryStats | null;');
    expect(contract).toContain('memoryBytes?(): bigint | null;');
    const bridge = fs.readFileSync(path.join(MODULE, 'android', 'src', 'main', 'java', 'com', 'smartpathapps', 'sdk', 'infoengine', 'rn', 'InfoEngineBridgeCore.kt'), 'utf8');
    expect(bridge).toContain('"engineMemory" -> InformationEngine.memoryStats()');
  });

  it('constants: the bridge literals equal the kit, and the policy stays off', () => {
    expect(IE_BODY_KEY).toBe('_ie');
    expect(POLICY_BODY_KEY).toBe(IE_BODY_KEY);
    expect(POLICY_ADVERT_KEY).toBe('ief');
    expect(IE_REPLAY_KV_KEY).toBe('smartpath-ie-replay-v1');
    expect(IE_GROUP_PROFILE_V1_APPROVED).toBe(false);
    const bridge = fs.readFileSync(path.join(__dirname, '..', 'src', 'engines', 'P2PMeshBridge.ts'), 'utf8');
    expect(bridge).toContain(`export const IE_BODY_KEY_LITERAL = '${IE_BODY_KEY}';`);
    // H1 has no send gate, so the advert-bit literal RoamMesh's send gate uses is not ported.
    expect(IE_ADVERT_V1_BIT).toBe(1);
    expect(bridge).not.toContain('IE_ADVERT_V1_BIT_LITERAL');
    // The bridge never imports kit or runtime values statically (type-only imports and one lazy require).
    expect(bridge).not.toMatch(/^import (?!type )[^;]*from '@modules\/smartpath-infoengine/m);
    expect(bridge).not.toMatch(/^import (?!type )[^;]*from '@\/features\/smartpath\//m);
    expect(bridge).not.toMatch(/^import (?!type )[^;]*from '@\/mesh\/EngineFramePolicy'/m);
  });
});
