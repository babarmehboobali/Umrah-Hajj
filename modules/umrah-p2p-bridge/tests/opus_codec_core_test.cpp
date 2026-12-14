#include "OpusCodecCore.h"

#include <cmath>
#include <cstdint>
#include <iostream>
#include <string>
#include <vector>

namespace {
int checks = 0;
int failures = 0;

void expect(bool condition, const std::string& name) {
  checks++;
  if (!condition) {
    failures++;
    std::cerr << "FAIL: " << name << '\n';
  }
}

std::vector<uint8_t> sinePcm(int sampleRate, int milliseconds) {
  const size_t samples = static_cast<size_t>(sampleRate) * static_cast<size_t>(milliseconds) / 1000;
  std::vector<uint8_t> pcm(samples * sizeof(int16_t));
  for (size_t i = 0; i < samples; i++) {
    const int16_t sample = static_cast<int16_t>(12000.0 * std::sin(2.0 * 3.14159265358979323846 * 440.0 * static_cast<double>(i) / sampleRate));
    std::memcpy(pcm.data() + i * sizeof(sample), &sample, sizeof(sample));
  }
  return pcm;
}
}  // namespace

int main() {
  using roammesh::opus::decodeOpus;
  using roammesh::opus::encodePcm16;
  constexpr int rate = 16000;
  const auto pcm = sinePcm(rate, 2000);
  std::vector<uint8_t> encoded;
  std::vector<uint8_t> decoded;

  for (const int bitrate : {6000, 16000, 24000}) {
    const bool ok = encodePcm16(pcm.data(), pcm.size(), rate, bitrate, encoded);
    expect(ok, "encode real two-second PCM at " + std::to_string(bitrate) + " bps");
    expect(ok && decodeOpus(encoded.data(), encoded.size(), rate, decoded), "decode real vector at " + std::to_string(bitrate) + " bps");
    expect(decoded.size() == pcm.size(), "preserve exact PCM frame count at " + std::to_string(bitrate) + " bps");
  }

  const std::vector<uint8_t> valid = encoded;
  for (const size_t length : {size_t{0}, size_t{1}, size_t{2}, valid.size() / 2, valid.size() - 1}) {
    expect(!decodeOpus(valid.data(), length, rate, decoded) && decoded.empty(), "reject truncated stream at byte " + std::to_string(length));
  }
  auto trailing = valid;
  trailing.push_back(0);
  expect(!decodeOpus(trailing.data(), trailing.size(), rate, decoded) && decoded.empty(), "reject trailing bytes");
  auto badLength = valid;
  badLength[0] = 0xff;
  badLength[1] = 0xff;
  expect(!decodeOpus(badLength.data(), badLength.size(), rate, decoded) && decoded.empty(), "reject impossible packet length");
  expect(!decodeOpus(valid.data(), roammesh::opus::kMaxEncodedStreamBytes + 1, rate, decoded), "reject oversized encoded input before parsing");

  const size_t firstPacketBytes = 2 + ((static_cast<size_t>(valid[0]) << 8) | valid[1]);
  std::vector<uint8_t> bomb;
  for (size_t i = 0; i < 3001; i++) bomb.insert(bomb.end(), valid.begin(), valid.begin() + static_cast<std::ptrdiff_t>(firstPacketBytes));
  expect(bomb.size() <= roammesh::opus::kMaxEncodedStreamBytes, "decoded-output fixture fits encoded input cap");
  expect(!decodeOpus(bomb.data(), bomb.size(), rate, decoded) && decoded.empty(), "reject more than sixty seconds of decoded output");

  expect(!encodePcm16(pcm.data(), pcm.size(), 44100, 16000, encoded), "reject unsupported sample rate");
  expect(!encodePcm16(pcm.data(), pcm.size(), rate, 5999, encoded), "reject bitrate below voice envelope");
  expect(!encodePcm16(pcm.data(), pcm.size(), rate, 64001, encoded), "reject bitrate above voice envelope");
  expect(!encodePcm16(pcm.data(), pcm.size() - 1, rate, 16000, encoded), "reject odd PCM byte count");
  const auto excessivePcm = sinePcm(rate, 60020);
  expect(!encodePcm16(excessivePcm.data(), excessivePcm.size(), rate, 16000, encoded), "reject PCM longer than sixty seconds");

  const auto longestValid = sinePcm(rate, 60000);
  const bool longEncoded = encodePcm16(longestValid.data(), longestValid.size(), rate, 24000, encoded);
  expect(longEncoded && encoded.size() <= roammesh::opus::kMaxEncodedStreamBytes, "encode valid sixty-second 24 kbps legacy envelope");
  expect(longEncoded && decodeOpus(encoded.data(), encoded.size(), rate, decoded), "decode valid sixty-second legacy envelope");
  expect(longEncoded && decoded.size() == longestValid.size(), "sixty-second decode stays within exact output budget");

  if (failures) {
    std::cerr << "Opus codec core: " << failures << " of " << checks << " checks failed\n";
    return 1;
  }
  std::cout << "Opus codec core: " << checks << " checks passed\n";
  return 0;
}
