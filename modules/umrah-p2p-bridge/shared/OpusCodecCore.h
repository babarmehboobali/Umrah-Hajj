#pragma once

#if __has_include(<opus/opus.h>)
#include <opus/opus.h>
#elif __has_include("opus.h")
#include "opus.h"
#else
#error "libopus headers are required"
#endif

#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <memory>
#include <utility>
#include <vector>

/** Platform-independent, all-or-nothing PCM16/Opus framing used by Android and iOS. */
namespace roammesh::opus {

constexpr int kChannels = 1;
constexpr int kFrameDurationMs = 20;
constexpr int kMaxOpusFrameDurationMs = 120;
constexpr int kMaxPacketBytes = 1276;
constexpr int kMinBitrate = 6000;
constexpr int kMaxBitrate = 64000;
constexpr size_t kMaxStreamSeconds = 60;
/** Matches the existing 400,000-character Base64 HD transport ceiling. */
constexpr size_t kMaxEncodedStreamBytes = 300000;

inline bool validSampleRate(int sampleRate) {
  switch (sampleRate) {
    case 8000:
    case 12000:
    case 16000:
    case 24000:
    case 48000:
      return true;
    default:
      return false;
  }
}

inline bool encodePcm16(const uint8_t* pcm, size_t size, int sampleRate, int bitrate, std::vector<uint8_t>& out) {
  out.clear();
  if (!pcm || !validSampleRate(sampleRate) || bitrate < kMinBitrate || bitrate > kMaxBitrate) return false;
  if (size < 2 || size % 2 != 0 || size > static_cast<size_t>(sampleRate) * kMaxStreamSeconds * sizeof(opus_int16)) return false;

  try {
    int err = OPUS_OK;
    using Encoder = std::unique_ptr<OpusEncoder, decltype(&opus_encoder_destroy)>;
    Encoder encoder(opus_encoder_create(sampleRate, kChannels, OPUS_APPLICATION_VOIP, &err), &opus_encoder_destroy);
    if (err != OPUS_OK || !encoder) return false;
    if (opus_encoder_ctl(encoder.get(), OPUS_SET_BITRATE(bitrate)) != OPUS_OK) return false;
    if (opus_encoder_ctl(encoder.get(), OPUS_SET_SIGNAL(OPUS_SIGNAL_VOICE)) != OPUS_OK) return false;
    if (opus_encoder_ctl(encoder.get(), OPUS_SET_INBAND_FEC(1)) != OPUS_OK) return false;
    if (opus_encoder_ctl(encoder.get(), OPUS_SET_PACKET_LOSS_PERC(15)) != OPUS_OK) return false;
    if (opus_encoder_ctl(encoder.get(), OPUS_SET_DTX(1)) != OPUS_OK) return false;

    const int frameSamples = (sampleRate * kFrameDurationMs) / 1000;
    const size_t totalSamples = size / sizeof(opus_int16);
    std::vector<opus_int16> frame(static_cast<size_t>(frameSamples), 0);
    std::vector<uint8_t> result;
    uint8_t packet[kMaxPacketBytes];

    for (size_t offset = 0; offset < totalSamples; offset += static_cast<size_t>(frameSamples)) {
      const size_t remaining = totalSamples - offset;
      const size_t take = std::min(remaining, static_cast<size_t>(frameSamples));
      std::memcpy(frame.data(), pcm + offset * sizeof(opus_int16), take * sizeof(opus_int16));
      if (take < static_cast<size_t>(frameSamples)) {
        std::fill(frame.begin() + static_cast<std::ptrdiff_t>(take), frame.end(), 0);
      }
      const int length = opus_encode(encoder.get(), frame.data(), frameSamples, packet, kMaxPacketBytes);
      if (length <= 0 || length > kMaxPacketBytes) return false;
      const size_t needed = static_cast<size_t>(length) + 2;
      if (needed > kMaxEncodedStreamBytes || result.size() > kMaxEncodedStreamBytes - needed) return false;
      result.push_back(static_cast<uint8_t>((length >> 8) & 0xff));
      result.push_back(static_cast<uint8_t>(length & 0xff));
      result.insert(result.end(), packet, packet + length);
    }
    if (result.empty()) return false;
    out = std::move(result);
    return true;
  } catch (...) {
    out.clear();
    return false;
  }
}

inline bool decodeOpus(const uint8_t* encoded, size_t size, int sampleRate, std::vector<uint8_t>& out) {
  out.clear();
  if (!encoded || !validSampleRate(sampleRate) || size < 3 || size > kMaxEncodedStreamBytes) return false;

  try {
    int err = OPUS_OK;
    using Decoder = std::unique_ptr<OpusDecoder, decltype(&opus_decoder_destroy)>;
    Decoder decoder(opus_decoder_create(sampleRate, kChannels, &err), &opus_decoder_destroy);
    if (err != OPUS_OK || !decoder) return false;

    const int maxFrameSamples = (sampleRate * kMaxOpusFrameDurationMs) / 1000;
    const size_t maxOutputBytes = static_cast<size_t>(sampleRate) * kMaxStreamSeconds * sizeof(opus_int16);
    std::vector<opus_int16> decoded(static_cast<size_t>(maxFrameSamples));
    std::vector<uint8_t> result;
    size_t cursor = 0;

    while (cursor < size) {
      if (size - cursor < 2) return false;
      const size_t packetLength = (static_cast<size_t>(encoded[cursor]) << 8) | static_cast<size_t>(encoded[cursor + 1]);
      cursor += 2;
      if (packetLength == 0 || packetLength > kMaxPacketBytes || packetLength > size - cursor) return false;
      const int samples = opus_decode(decoder.get(), encoded + cursor, static_cast<opus_int32>(packetLength), decoded.data(), maxFrameSamples, 0);
      if (samples <= 0) return false;
      cursor += packetLength;
      const size_t bytes = static_cast<size_t>(samples) * sizeof(opus_int16);
      if (bytes > maxOutputBytes || result.size() > maxOutputBytes - bytes) return false;
      const auto* raw = reinterpret_cast<const uint8_t*>(decoded.data());
      result.insert(result.end(), raw, raw + bytes);
    }
    if (cursor != size || result.empty()) return false;
    out = std::move(result);
    return true;
  } catch (...) {
    out.clear();
    return false;
  }
}

}  // namespace roammesh::opus
