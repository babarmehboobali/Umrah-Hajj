package com.smartpathapps.umrahp2p

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.AutomaticGainControl
import android.media.audiofx.NoiseSuppressor
import android.os.Build
import android.util.Base64

/**
 * QA18: call microphone with the platform voice-call processing. The generic stream recorder used
 * AudioSource.MIC, which has no echo cancellation: once playout became continuous, the far end's
 * voice leaving this phone's speaker was captured and sent back ("my voice comes back twice").
 * VOICE_COMMUNICATION plus AcousticEchoCanceler / NoiseSuppressor / AutomaticGainControl (where the
 * device offers them) removes that echo and background noise. Audio is only delivered to the app's
 * call pipeline in memory; nothing is written to storage. The call stays in MODE_IN_COMMUNICATION,
 * with speaker or earpiece chosen as the communication device, so echo cancellation stays active on
 * speakerphone too.
 */
object CallCapture {
  private val lock = Object()
  private var record: AudioRecord? = null
  private var worker: Thread? = null
  private val effects = mutableListOf<android.media.audiofx.AudioEffect>()
  @Volatile private var generation = 0

  /** Returns the platform effects attached (e.g. "aec,ns,agc"), or null if capture could not start. */
  @SuppressLint("MissingPermission")
  fun start(context: Context, rate: Int, emit: (String) -> Unit): String? {
    stop(context)
    if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return null
    if (rate !in 8000..48000) return null
    val minBuf = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    if (minBuf <= 0) return null
    val r = try {
      AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, rate, AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT, maxOf(minBuf, rate / 5 * 2))
    } catch (_: Exception) { return null }
    if (r.state != AudioRecord.STATE_INITIALIZED) { r.release(); return null }
    val names = mutableListOf<String>()
    val session = r.audioSessionId
    fun <T : android.media.audiofx.AudioEffect> attach(name: String, available: Boolean, make: () -> T?) {
      if (!available) return
      try { make()?.let { it.enabled = true; synchronized(lock) { effects.add(it) }; names.add(name) } } catch (_: Exception) {}
    }
    attach("aec", AcousticEchoCanceler.isAvailable()) { AcousticEchoCanceler.create(session) }
    attach("ns", NoiseSuppressor.isAvailable()) { NoiseSuppressor.create(session) }
    attach("agc", AutomaticGainControl.isAvailable()) { AutomaticGainControl.create(session) }
    try { r.startRecording() } catch (_: Exception) { r.release(); releaseEffects(); return null }
    if (r.recordingState != AudioRecord.RECORDSTATE_RECORDING) { r.release(); releaseEffects(); return null }
    val gen: Int
    synchronized(lock) { generation++; gen = generation; record = r }
    val chunk = ShortArray(rate / 10) // 100 ms
    val bytes = ByteArray(chunk.size * 2)
    val th = Thread({
      while (gen == generation) {
        val n = try { r.read(chunk, 0, chunk.size) } catch (_: Exception) { -1 }
        if (n <= 0) { if (gen != generation) break; Thread.sleep(10); continue }
        for (i in 0 until n) { val v = chunk[i].toInt(); bytes[2 * i] = (v and 0xff).toByte(); bytes[2 * i + 1] = (v shr 8 and 0xff).toByte() }
        if (gen != generation) break
        try { emit(Base64.encodeToString(bytes, 0, n * 2, Base64.NO_WRAP)) } catch (_: Exception) {}
      }
    }, "CallCapture")
    th.priority = Thread.MAX_PRIORITY
    synchronized(lock) { worker = th }
    th.start()
    return names.joinToString(",")
  }

  @Suppress("DEPRECATION")
  fun route(context: Context, speaker: Boolean) {
    val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    try { am.mode = AudioManager.MODE_IN_COMMUNICATION } catch (_: Exception) {}
    if (Build.VERSION.SDK_INT >= 31) {
      val want = if (speaker) AudioDeviceInfo.TYPE_BUILTIN_SPEAKER else AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
      val device = am.availableCommunicationDevices.firstOrNull { it.type == want }
      if (device != null && am.setCommunicationDevice(device)) return
    }
    try { am.isSpeakerphoneOn = speaker } catch (_: Exception) {}
  }

  fun active(): Boolean = synchronized(lock) { record != null }

  fun stop(context: Context?) {
    val r: AudioRecord?
    val th: Thread?
    synchronized(lock) { generation++; r = record; record = null; th = worker; worker = null }
    try { r?.stop() } catch (_: Exception) {}
    try { th?.join(300) } catch (_: Exception) {}
    try { r?.release() } catch (_: Exception) {}
    releaseEffects()
    if (r != null && context != null && Build.VERSION.SDK_INT >= 31) {
      try { (context.getSystemService(Context.AUDIO_SERVICE) as AudioManager).clearCommunicationDevice() } catch (_: Exception) {}
    }
  }

  private fun releaseEffects() {
    val list = synchronized(lock) { effects.toList().also { effects.clear() } }
    list.forEach { try { it.release() } catch (_: Exception) {} }
  }
}
