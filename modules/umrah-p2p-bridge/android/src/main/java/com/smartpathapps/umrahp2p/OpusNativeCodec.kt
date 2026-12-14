package com.smartpathapps.umrahp2p

import android.util.Base64

object OpusNativeCodec {
  @Volatile private var nativeLoaded = false
  init {
    try { System.loadLibrary("umrah_opus_jni"); nativeLoaded = true } catch (_: UnsatisfiedLinkError) { nativeLoaded = false }
  }
  val isLoaded: Boolean get() = nativeLoaded
  fun encodePcm16Base64(pcm16Base64: String, sampleRate: Int = 16000, bitrate: Int = 20000): String {
    check(nativeLoaded) { "Opus codec is unavailable" }
    val encoded = nativeEncodePcm16(Base64.decode(pcm16Base64, Base64.DEFAULT), sampleRate, bitrate)
      ?: throw IllegalArgumentException("Invalid PCM input or Opus encoding failed")
    return Base64.encodeToString(encoded, Base64.NO_WRAP)
  }
  fun decodeOpusBase64(opusBase64: String, sampleRate: Int = 16000): String {
    check(nativeLoaded) { "Opus codec is unavailable" }
    val decoded = nativeDecodeOpus(Base64.decode(opusBase64, Base64.DEFAULT), sampleRate)
      ?: throw IllegalArgumentException("Invalid or unsupported Opus stream")
    return Base64.encodeToString(decoded, Base64.NO_WRAP)
  }
  private external fun nativeEncodePcm16(pcmBytes: ByteArray, sampleRate: Int, bitrate: Int): ByteArray?
  private external fun nativeDecodeOpus(opusBytes: ByteArray, sampleRate: Int): ByteArray?
}
