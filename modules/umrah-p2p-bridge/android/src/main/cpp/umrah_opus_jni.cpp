#include <jni.h>
#include <OpusCodecCore.h>
#include <cstdint>
#include <vector>

namespace {
jbyteArray toJavaBytes(JNIEnv* env, const std::vector<uint8_t>& bytes) {
  if (bytes.empty() || bytes.size() > static_cast<size_t>(INT32_MAX)) return nullptr;
  jbyteArray result = env->NewByteArray(static_cast<jsize>(bytes.size()));
  if (!result) return nullptr;
  env->SetByteArrayRegion(result, 0, static_cast<jsize>(bytes.size()), reinterpret_cast<const jbyte*>(bytes.data()));
  return result;
}
}

extern "C" JNIEXPORT jbyteArray JNICALL
Java_com_smartpathapps_umrahp2p_OpusNativeCodec_nativeEncodePcm16(
    JNIEnv* env, jobject, jbyteArray pcmBytes, jint sampleRate, jint bitrate) {
  if (!pcmBytes) return nullptr;
  const jsize size = env->GetArrayLength(pcmBytes);
  if (size < 0) return nullptr;
  jbyte* raw = env->GetByteArrayElements(pcmBytes, nullptr);
  if (!raw) return nullptr;
  std::vector<uint8_t> encoded;
  const bool ok = roammesh::opus::encodePcm16(
      reinterpret_cast<const uint8_t*>(raw), static_cast<size_t>(size), sampleRate, bitrate, encoded);
  env->ReleaseByteArrayElements(pcmBytes, raw, JNI_ABORT);
  return ok ? toJavaBytes(env, encoded) : nullptr;
}

extern "C" JNIEXPORT jbyteArray JNICALL
Java_com_smartpathapps_umrahp2p_OpusNativeCodec_nativeDecodeOpus(
    JNIEnv* env, jobject, jbyteArray opusBytes, jint sampleRate) {
  if (!opusBytes) return nullptr;
  const jsize size = env->GetArrayLength(opusBytes);
  if (size < 0) return nullptr;
  jbyte* raw = env->GetByteArrayElements(opusBytes, nullptr);
  if (!raw) return nullptr;
  std::vector<uint8_t> decoded;
  const bool ok = roammesh::opus::decodeOpus(
      reinterpret_cast<const uint8_t*>(raw), static_cast<size_t>(size), sampleRate, decoded);
  env->ReleaseByteArrayElements(opusBytes, raw, JNI_ABORT);
  return ok ? toJavaBytes(env, decoded) : nullptr;
}
