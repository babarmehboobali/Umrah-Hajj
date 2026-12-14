#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
@interface OpusNativeCodec : NSObject
+ (BOOL)isLibOpusLinked;
+ (NSString * _Nullable)encodePcm16Base64:(NSString *)pcm16Base64 sampleRate:(NSInteger)sampleRate bitrate:(NSInteger)bitrate;
+ (NSString * _Nullable)decodeOpusBase64:(NSString *)opusBase64 sampleRate:(NSInteger)sampleRate;
@end
NS_ASSUME_NONNULL_END
