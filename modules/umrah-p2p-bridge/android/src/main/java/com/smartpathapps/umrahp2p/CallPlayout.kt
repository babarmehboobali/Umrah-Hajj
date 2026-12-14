package com.smartpathapps.umrahp2p

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.util.Base64
import java.util.ArrayDeque

/**
 * QA18: continuous call playout. One AudioTrack in MODE_STREAM replaces a new media player per
 * 600 ms clip, whose start-up time made each cycle longer than the audio it played (growing delay,
 * then trimmed gaps). Decoded PCM16 mono is queued and written by one thread.
 *
 * Latency is bounded: when more than [maxQueuedMs] is waiting, the oldest audio is discarded,
 * so delay can never accumulate. Each start increments a generation; writes from an older
 * generation (a previous or cancelled call) are ignored. Nothing is recorded or stored.
 */
object CallPlayout {
  private val lock = Object()
  private var track: AudioTrack? = null
  private var worker: Thread? = null
  private val queue = ArrayDeque<ShortArray>()
  private var queuedSamples = 0
  private var sampleRate = 16000
  private var generation = 0
  private var maxQueuedMs = 300
  @Volatile private var dropped = 0

  fun start(rate: Int, maxQueueMs: Int): Int {
    stop()
    if (rate !in 8000..48000) return 0
    val minBuf = AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
    if (minBuf <= 0) return 0
    val t = try {
      AudioTrack.Builder()
        .setAudioAttributes(AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
          .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
        .setAudioFormat(AudioFormat.Builder().setSampleRate(rate)
          .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
        .setTransferMode(AudioTrack.MODE_STREAM)
        .setBufferSizeInBytes(maxOf(minBuf, rate / 5 * 2)) // >= 200 ms device buffer
        .build()
    } catch (_: Exception) { return 0 }
    if (t.state != AudioTrack.STATE_INITIALIZED) { t.release(); return 0 }
    val gen: Int
    synchronized(lock) {
      generation++
      gen = generation
      sampleRate = rate
      maxQueuedMs = maxQueueMs.coerceIn(120, 1000)
      queue.clear(); queuedSamples = 0; dropped = 0
      track = t
    }
    try { t.play() } catch (_: Exception) { stop(); return 0 }
    val th = Thread({ drain(gen, t) }, "CallPlayout")
    th.priority = Thread.MAX_PRIORITY
    synchronized(lock) { worker = th }
    th.start()
    return gen
  }

  /** Queue base64 PCM16LE. Returns the milliseconds now waiting, or -1 if not accepted. */
  fun write(gen: Int, pcmBase64: String): Int {
    val bytes = try { Base64.decode(pcmBase64, Base64.DEFAULT) } catch (_: Exception) { return -1 }
    if (bytes.size < 2 || bytes.size > 192_000) return -1
    val samples = ShortArray(bytes.size / 2)
    for (i in samples.indices) samples[i] = ((bytes[2 * i].toInt() and 0xff) or (bytes[2 * i + 1].toInt() shl 8)).toShort()
    synchronized(lock) {
      if (gen != generation || track == null) return -1
      queue.addLast(samples); queuedSamples += samples.size
      val limit = sampleRate * maxQueuedMs / 1000
      while (queuedSamples > limit && queue.size > 1) {
        queuedSamples -= queue.removeFirst().size; dropped++
      }
      lock.notifyAll()
      return queuedSamples * 1000 / sampleRate
    }
  }

  fun queuedMs(): Int = synchronized(lock) { queuedSamples * 1000 / sampleRate }
  fun droppedSegments(): Int = dropped

  fun stop() {
    val t: AudioTrack?
    val th: Thread?
    synchronized(lock) {
      generation++
      t = track; track = null
      th = worker; worker = null
      queue.clear(); queuedSamples = 0
      lock.notifyAll()
    }
    th?.interrupt()
    try { t?.pause(); t?.flush() } catch (_: Exception) {}
    try { t?.stop() } catch (_: Exception) {}
    try { t?.release() } catch (_: Exception) {}
  }

  private fun drain(gen: Int, t: AudioTrack) {
    while (true) {
      val chunk: ShortArray
      synchronized(lock) {
        while (gen == generation && queue.isEmpty()) {
          try { lock.wait(200) } catch (_: InterruptedException) { return }
        }
        if (gen != generation) return
        chunk = queue.removeFirst(); queuedSamples -= chunk.size
      }
      var off = 0
      while (off < chunk.size) {
        if (gen != generation) return
        val n = try { t.write(chunk, off, chunk.size - off, AudioTrack.WRITE_BLOCKING) } catch (_: Exception) { -1 }
        if (n <= 0) return
        off += n
      }
    }
  }
}
