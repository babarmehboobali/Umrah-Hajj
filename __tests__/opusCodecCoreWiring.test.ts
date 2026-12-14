/**
 * GAP_ANALYSIS P4: Hajj's native Opus wrappers now share RoamMesh 5.1's bounded, all-or-nothing `OpusCodecCore.h`
 * (the codec itself is proven by the host suite `modules/umrah-p2p-bridge/scripts/test-opus-codec-core.sh`, 27 checks,
 * ASan/UBSan). Jest cannot run JNI or Objective-C++, so this suite pins the wiring and checks that every Hajj voice
 * envelope fits inside the core's bounds (a cap that is too tight would silently refuse real voice notes).
 */
import * as fs from 'fs';
import * as path from 'path';
import { HD_VOICE_FAST_BITRATE, HD_VOICE_FAST_SEC, HD_VOICE_NORMAL_BITRATE, HD_VOICE_NORMAL_SEC } from '@/mesh/hdMedia';

const mod = path.join(__dirname, '..', 'modules', 'umrah-p2p-bridge');
const read = (rel: string) => fs.readFileSync(path.join(mod, rel), 'utf8');
const core = read('shared/OpusCodecCore.h');
const num = (name: string): number => {
  const m = core.match(new RegExp(`constexpr (?:int|size_t) ${name} = (\\d+);`));
  if (!m) throw new Error(`missing ${name}`);
  return Number(m[1]);
};

describe('bounded Opus core (port of RoamMesh 5.1 OpusCodecCore.h)', () => {
  it('Android JNI uses the shared core only (no hand-rolled, unbounded framing)', () => {
    const jni = read('android/src/main/cpp/umrah_opus_jni.cpp');
    expect(jni).toMatch(/#include <OpusCodecCore\.h>/);
    expect(jni).toMatch(/roammesh::opus::encodePcm16\(/);
    expect(jni).toMatch(/roammesh::opus::decodeOpus\(/);
    expect(jni).not.toMatch(/opus_encoder_create|opus_decoder_create|opus_decode\(/);
    expect(read('android/src/main/cpp/CMakeLists.txt')).toMatch(/\$\{CMAKE_CURRENT_SOURCE_DIR\}\/\.\.\/\.\.\/\.\.\/\.\.\/shared/);
  });

  it('iOS wrapper uses the shared core and reports a missing libopus honestly', () => {
    const mm = read('ios/OpusNativeCodec.mm');
    expect(mm).toMatch(/#include "\.\.\/shared\/OpusCodecCore\.h"/);
    expect(mm).toMatch(/roammesh::opus::encodePcm16\(/);
    expect(mm).toMatch(/roammesh::opus::decodeOpus\(/);
    expect(mm).not.toMatch(/opus_encoder_create|opus_decoder_create/);
    expect(mm).not.toMatch(/return (pcm16Base64|opusBase64);/);
    const swift = read('ios/UmrahP2PBridgeModule.swift');
    expect(swift).toMatch(/Function\("isOpusAvailable"\) \{ \(\) -> Bool in OpusNativeCodec\.isLibOpusLinked\(\) \}/);
    expect(swift).toMatch(/AsyncFunction\("encodeOpusFrame"\)[^\n]*-> String\? in/);
    expect(swift).toMatch(/AsyncFunction\("decodeOpusFrame"\)[^\n]*-> String\? in/);
  });

  it('Kotlin never returns the input as if it were the output (PCM labelled as Opus, Opus played as PCM)', () => {
    const kt = read('android/src/main/java/com/smartpathapps/umrahp2p/OpusNativeCodec.kt');
    expect(kt).not.toMatch(/return pcm16Base64|return opusBase64/);
    expect(kt).toMatch(/throw IllegalArgumentException\("Invalid PCM input or Opus encoding failed"\)/);
    expect(kt).toMatch(/throw IllegalArgumentException\("Invalid or unsupported Opus stream"\)/);
  });

  it('decoding is all-or-nothing and bounded before parsing', () => {
    expect(core).toMatch(/size > kMaxEncodedStreamBytes\) return false;/);
    expect(core).toMatch(/packetLength > kMaxPacketBytes \|\| packetLength > size - cursor\) return false;/);
    expect(core).toMatch(/if \(cursor != size \|\| result\.empty\(\)\) return false;/);
    expect(core).toMatch(/kMaxOpusFrameDurationMs = 120/);
  });

  it('every Hajj voice envelope fits inside the core bounds', () => {
    const minBitrate = num('kMinBitrate');
    const maxBitrate = num('kMaxBitrate');
    const maxSec = num('kMaxStreamSeconds');
    const maxEncoded = num('kMaxEncodedStreamBytes');
    const audioSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'engines', 'AudioVoiceEngine.ts'), 'utf8');
    const rate = Number(audioSrc.match(/export const OPUS_SAMPLE_RATE = (\d+);/)![1]);
    const pttSec = Number(audioSrc.match(/export const MAX_PTT_SECONDS = (\d+);/)![1]);
    expect(core).toMatch(new RegExp(`case ${rate}:`));
    for (const sec of [pttSec, HD_VOICE_NORMAL_SEC, HD_VOICE_FAST_SEC]) expect(sec).toBeLessThanOrEqual(maxSec);
    // Every bitrate a Hajj sender uses (voice note default 16 kbps, live PTT and calls 16 kbps, HD 16 / 24 kbps).
    for (const bps of [16_000, HD_VOICE_NORMAL_BITRATE, HD_VOICE_FAST_BITRATE]) {
      expect(bps).toBeGreaterThanOrEqual(minBitrate);
      expect(bps).toBeLessThanOrEqual(maxBitrate);
    }
    // The longest HD note at its bitrate (plus the 2-byte framing per 20 ms packet) stays under the encoded cap.
    const worstBytes = (HD_VOICE_FAST_SEC * HD_VOICE_FAST_BITRATE) / 8 + (HD_VOICE_FAST_SEC * 1000 / 20) * 2;
    expect(worstBytes).toBeLessThan(maxEncoded);
  });

  it('the host test script and its 27-check suite ship with the Hajj copy', () => {
    expect(read('scripts/test-opus-codec-core.sh')).toMatch(/tests\/opus_codec_core_test\.cpp/);
    const t = read('tests/opus_codec_core_test.cpp');
    for (const name of ['reject truncated stream', 'reject trailing bytes', 'reject impossible packet length', 'reject more than sixty seconds of decoded output', 'reject unsupported sample rate', 'decode valid sixty-second legacy envelope']) {
      expect(t).toContain(name);
    }
  });
});
