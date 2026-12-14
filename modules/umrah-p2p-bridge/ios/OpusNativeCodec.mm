#import "OpusNativeCodec.h"
#include <cstdint>
#include <vector>
#if __has_include(<opus/opus.h>)
  #include "../shared/OpusCodecCore.h"
  #define UMRAH_HAS_LIBOPUS 1
#elif __has_include("opus.h")
  #include "../shared/OpusCodecCore.h"
  #define UMRAH_HAS_LIBOPUS 1
#else
  #define UMRAH_HAS_LIBOPUS 0
#endif

@implementation OpusNativeCodec
+ (BOOL)isLibOpusLinked { return UMRAH_HAS_LIBOPUS ? YES : NO; }
+ (NSString *)encodePcm16Base64:(NSString *)pcm16Base64 sampleRate:(NSInteger)sampleRate bitrate:(NSInteger)bitrate {
#if UMRAH_HAS_LIBOPUS
  NSData *pcmData = [[NSData alloc] initWithBase64EncodedString:pcm16Base64 options:0];
  if (!pcmData) return nil;
  std::vector<uint8_t> encoded;
  if (!roammesh::opus::encodePcm16(static_cast<const uint8_t *>(pcmData.bytes), pcmData.length, (int)sampleRate, (int)bitrate, encoded)) return nil;
  return [[NSData dataWithBytes:encoded.data() length:encoded.size()] base64EncodedStringWithOptions:0];
#else
  return nil;
#endif
}
+ (NSString *)decodeOpusBase64:(NSString *)opusBase64 sampleRate:(NSInteger)sampleRate {
#if UMRAH_HAS_LIBOPUS
  NSData *opusData = [[NSData alloc] initWithBase64EncodedString:opusBase64 options:0];
  if (!opusData) return nil;
  std::vector<uint8_t> decoded;
  if (!roammesh::opus::decodeOpus(static_cast<const uint8_t *>(opusData.bytes), opusData.length, (int)sampleRate, decoded)) return nil;
  return [[NSData dataWithBytes:decoded.data() length:decoded.size()] base64EncodedStringWithOptions:0];
#else
  return nil;
#endif
}
@end
