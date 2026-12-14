package com.smartpathapps.umrahp2p

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.util.Base64
import android.util.Log
import com.google.android.gms.nearby.connection.ConnectionsClient
import com.google.android.gms.nearby.connection.Payload
import com.google.android.gms.nearby.connection.PayloadTransferUpdate
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/** One staged outgoing and one awaited incoming ciphertext window. State and route checks run on the main looper. */
internal class NearbyFileTransfers(
  private val context: () -> Context?,
  private val client: () -> ConnectionsClient?,
  private val endpointFor: (String, String) -> String?,
  private val emit: (String, Map<String, Any>) -> Unit
) {
  private data class Route(val endpoint: String, val token: String, val binding: String)
  private class Outgoing(val route: Route) {
    var file: File? = null
    var payload: Payload? = null
    var length = 0
    var submitted = false
    var result: ((Boolean) -> Unit)? = null
    var reserve: ((String?) -> Unit)? = null
    var timeout: Runnable? = null
  }
  private class Incoming(val route: Route, val id: Long, val length: Int) {
    var payload: Payload? = null
    var file: File? = null
    var completed = false
    var copying = false
    var reading = false
    var consumer: ((String?) -> Unit)? = null
    var timeout: Runnable? = null
  }

  // Separate from the radio handler because the radio removes all its callbacks on shutdown.
  private val main = Handler(Looper.getMainLooper())
  private var outgoing: Outgoing? = null
  private var incoming: Incoming? = null

  private companion object {
    const val LIFETIME_MS = 120_000L
    const val SUBMISSION_MS = 5_000L
    const val NAME_PREFIX = "smartpath-nearby-file-"
    const val TAG = "SmartPathNearbyFile"
    // Shared across module instances. All disk operations, including restart cleanup, are serialized.
    val disk = ThreadPoolExecutor(1, 1, 20, TimeUnit.SECONDS, ArrayBlockingQueue(2)).apply {
      allowCoreThreadTimeOut(true)
    }
    var cacheReady = false
  }

  private fun onMain(action: () -> Unit) {
    if (Looper.myLooper() === main.looper) action() else main.post { action() }
  }

  private fun enqueue(action: () -> Unit, rejected: () -> Unit) {
    try { disk.execute { action() } } catch (_: RejectedExecutionException) { rejected() }
  }

  private fun route(token: String, binding: String): Route? =
    endpointFor(token, binding)?.let { Route(it, token, binding) }

  private fun Route.isCurrent(): Boolean = endpointFor(token, binding) == endpoint

  private fun Route.matches(endpoint: String, token: String): Boolean =
    this.endpoint == endpoint && this.token == token && isCurrent()

  fun prepare(app: Context) = enqueue({
    try { prepareCache(app.cacheDir) } catch (_: Exception) { Log.w(TAG, "Private FILE cache unavailable") }
  }, {})

  private fun prepareCache(dir: File) {
    if (!cacheReady) {
      // After process death no previous native reservation can still own these app-private ciphertext files.
      dir.listFiles { _, name -> name.startsWith(NAME_PREFIX) && name.endsWith(".bin") }?.forEach(::removeFile)
      cacheReady = true
    }
  }

  private fun scratch(context: Context): File {
    val dir = context.cacheDir
    prepareCache(dir)
    return File.createTempFile(NAME_PREFIX, ".bin", dir)
  }

  private fun removeFile(file: File?) {
    if (file != null && !file.delete() && file.exists()) Log.w(TAG, "Private FILE cleanup did not complete")
  }

  private fun closePayload(payload: Payload?, deleteIncoming: Boolean) {
    if (payload == null) return
    try {
      val uri = if (deleteIncoming) payload.asFile()?.asUri() else null
      try { payload.close() } finally {
        if (uri?.scheme == "content") context()?.contentResolver?.delete(uri, null, null)
      }
    } catch (_: Exception) {
      Log.w(TAG, "Nearby SDK FILE cleanup unavailable")
    }
  }

  private fun stopPayload(id: Long) {
    try { client()?.cancelPayload(id) } catch (_: Exception) { /* Native endpoint may already be gone. */ }
  }

  private fun event(name: String, route: Route, id: Long, length: Int, detail: Map<String, Any> = emptyMap()) {
    if (!route.isCurrent()) return
    try {
      emit(name, mapOf("token" to route.token, "binding" to route.binding,
        "payloadId" to id.toString(), "length" to length) + detail)
    } catch (_: Exception) {
      Log.w(TAG, "Nearby FILE event unavailable")
    }
  }

  private fun expireOutgoing(slot: Outgoing, stop: Boolean, reason: String?) {
    if (outgoing !== slot) return
    outgoing = null
    slot.timeout?.let(main::removeCallbacks)
    val payload = slot.payload
    if (stop && slot.submitted && payload != null) stopPayload(payload.id)
    closePayload(payload, false)
    removeFile(slot.file)
    slot.reserve?.invoke(null)
    slot.result?.invoke(reason == null)
    if (reason != null && payload != null) {
      event("onNearbyFileFailed", slot.route, payload.id, slot.length, mapOf("direction" to "outgoing", "reason" to reason))
    }
  }

  private fun expireIncoming(slot: Incoming, stop: Boolean, reason: String?) {
    if (incoming !== slot) return
    incoming = null
    slot.timeout?.let(main::removeCallbacks)
    // Cancellation is safe only while this incoming ID has not reached terminal success.
    if (stop && !slot.completed) stopPayload(slot.id)
    closePayload(slot.payload, true)
    removeFile(slot.file)
    slot.consumer?.invoke(null)
    if (reason != null) {
      event("onNearbyFileFailed", slot.route, slot.id, slot.length, mapOf("direction" to "incoming", "reason" to reason))
    }
  }

  fun stage(token: String, binding: String, encoded: String, resolve: (String?) -> Unit) = onMain {
    val route = route(token, binding)
    val app = context()?.applicationContext
    if (route == null || app == null || outgoing != null || encoded.length !in 4..NearbyFileBounds.MAX_BASE64) {
      resolve(null)
      return@onMain
    }
    val slot = Outgoing(route).apply { reserve = resolve }
    outgoing = slot
    val timeout = Runnable { expireOutgoing(slot, true, "expired") }
    slot.timeout = timeout
    main.postDelayed(timeout, LIFETIME_MS)
    enqueue({
      var file: File? = null
      var payload: Payload? = null
      var length = 0
      try {
        val data = Base64.decode(encoded, Base64.NO_WRAP)
        if (!NearbyFileBounds.validLength(data.size) || Base64.encodeToString(data, Base64.NO_WRAP) != encoded) {
          throw IOException("Invalid Nearby FILE ciphertext")
        }
        file = scratch(app)
        FileOutputStream(file).use { it.write(data) }
        val descriptor = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
        val prepared = try { Payload.fromFile(descriptor) } catch (error: Exception) {
          descriptor.close()
          throw error
        }
        payload = prepared
        prepared.setSensitive(true)
        length = data.size
      } catch (_: Exception) {
        closePayload(payload, false)
        removeFile(file)
        file = null
        payload = null
      }
      main.post {
        val staged = payload
        if (outgoing !== slot || !slot.route.isCurrent() || staged == null || incoming?.id == staged.id) {
          closePayload(staged, false)
          removeFile(file)
          expireOutgoing(slot, false, "staging")
        } else {
          slot.payload = staged
          slot.file = file
          slot.length = length
          slot.reserve = null
          resolve(staged.id.toString())
        }
      }
    }, { expireOutgoing(slot, false, "busy") })
  }

  fun expect(token: String, binding: String, idText: String, length: Int, resolve: (Boolean) -> Unit) = onMain {
    val route = route(token, binding)
    val id = NearbyFileBounds.parseId(idText)
    if (route == null || id == null || incoming != null || outgoing?.payload?.id == id || !NearbyFileBounds.validLength(length)) {
      resolve(false)
      return@onMain
    }
    val slot = Incoming(route, id, length)
    incoming = slot
    val timeout = Runnable { expireIncoming(slot, true, "expired") }
    slot.timeout = timeout
    main.postDelayed(timeout, LIFETIME_MS)
    resolve(true)
  }

  fun submit(token: String, binding: String, idText: String, resolve: (Boolean) -> Unit) = onMain {
    val slot = outgoing
    val payload = slot?.payload
    val radio = client()
    if (slot == null || payload == null || radio == null || slot.submitted ||
      payload.id != NearbyFileBounds.parseId(idText) || slot.route != route(token, binding)) {
      resolve(false)
      return@onMain
    }
    slot.submitted = true
    slot.result = resolve
    main.postDelayed({
      if (outgoing === slot && slot.result != null) expireOutgoing(slot, true, "submission_timeout")
    }, SUBMISSION_MS)
    try {
      radio.sendPayload(slot.route.endpoint, payload).addOnCompleteListener { task ->
        onMain {
          if (outgoing === slot) {
            if (!task.isSuccessful || !slot.route.isCurrent()) {
              expireOutgoing(slot, true, "submission")
            } else {
              slot.result?.let { done -> slot.result = null; done(true) }
            }
          }
        }
      }
    } catch (_: Exception) {
      expireOutgoing(slot, true, "submission")
    }
  }

  fun received(endpoint: String, token: String, payload: Payload) = onMain {
    val slot = incoming
    val id = payload.id
    if (slot == null || slot.id != id || !slot.route.matches(endpoint, token) || slot.payload != null || slot.copying) {
      // cancelPayload is client-wide. An unsolicited callback must not cancel a matching numeric ID on another link.
      val ownedId = incoming?.id == id || outgoing?.payload?.id == id
      if (!ownedId) stopPayload(id)
      if (slot?.payload !== payload) closePayload(payload, !ownedId)
      return@onMain
    }
    slot.payload = payload
    val size = payload.asFile()?.size
    if (size == null || size > slot.length.toLong()) expireIncoming(slot, true, "length")
    else if (slot.completed) copyIncoming(slot)
  }

  fun updated(endpoint: String, token: String, update: PayloadTransferUpdate) = onMain {
    val out = outgoing
    if (out?.submitted == true && out.payload?.id == update.payloadId && out.route.matches(endpoint, token)) {
      when (update.status) {
        PayloadTransferUpdate.Status.SUCCESS -> expireOutgoing(out, false, null)
        PayloadTransferUpdate.Status.FAILURE, PayloadTransferUpdate.Status.CANCELED -> expireOutgoing(out, false, "transport")
      }
      return@onMain
    }
    val slot = incoming
    if (slot == null || slot.id != update.payloadId || !slot.route.matches(endpoint, token) || slot.completed) return@onMain
    if (update.bytesTransferred > slot.length || (update.totalBytes > 0 && update.totalBytes != slot.length.toLong())) {
      expireIncoming(slot, true, "length")
      return@onMain
    }
    when (update.status) {
      PayloadTransferUpdate.Status.SUCCESS -> {
        slot.completed = true
        if (update.bytesTransferred != slot.length.toLong()) expireIncoming(slot, false, "length")
        else if (slot.payload != null) copyIncoming(slot)
      }
      PayloadTransferUpdate.Status.FAILURE, PayloadTransferUpdate.Status.CANCELED -> expireIncoming(slot, false, "transport")
    }
  }

  private fun fileSource(app: Context, payload: Payload): InputStream {
    val file = payload.asFile() ?: throw IOException("Missing Nearby FILE")
    val descriptor = runCatching { file.asParcelFileDescriptor() }.getOrNull()
    if (descriptor != null) {
      return ParcelFileDescriptor.AutoCloseInputStream(ParcelFileDescriptor.dup(descriptor.fileDescriptor))
    }
    val uri = file.asUri() ?: throw IOException("Missing Nearby FILE source")
    if (uri.scheme != "content") throw IOException("Unexpected Nearby FILE source")
    return app.contentResolver.openInputStream(uri) ?: throw IOException("Unreadable Nearby FILE")
  }

  private fun copyIncoming(slot: Incoming) {
    val payload = slot.payload ?: return
    if (slot.copying) return
    val app = context()?.applicationContext
    if (app == null) { expireIncoming(slot, false, "storage"); return }
    slot.copying = true
    enqueue({
      var staged: File? = null
      try {
        val target = scratch(app)
        staged = target
        fileSource(app, payload).use { source ->
          FileOutputStream(target).use { NearbyFileBounds.copyExact(source, it, slot.length) }
        }
      } catch (_: Exception) {
        removeFile(staged)
        staged = null
      }
      main.post {
        if (incoming !== slot || !slot.route.isCurrent() || staged == null) {
          removeFile(staged)
          expireIncoming(slot, false, "storage")
        } else {
          slot.file = staged
          slot.payload = null
          closePayload(payload, true)
          event("onNearbyFileReceived", slot.route, slot.id, slot.length)
        }
      }
    }, { expireIncoming(slot, false, "busy") })
  }

  fun consume(token: String, binding: String, idText: String, resolve: (String?) -> Unit) = onMain {
    val slot = incoming
    val staged = slot?.file
    if (slot == null || staged == null || slot.reading || slot.id != NearbyFileBounds.parseId(idText) ||
      slot.route != route(token, binding)) {
      resolve(null)
      return@onMain
    }
    slot.reading = true
    slot.consumer = resolve
    enqueue({
      val encoded = try {
        val out = ByteArrayOutputStream(slot.length)
        FileInputStream(staged).use { NearbyFileBounds.copyExact(it, out, slot.length) }
        Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
      } catch (_: Exception) { null }
      main.post {
        if (incoming === slot) {
          slot.consumer = null
          val data = if (slot.route.isCurrent()) encoded else null
          expireIncoming(slot, false, if (data == null) "storage" else null)
          resolve(data)
        }
      }
    }, { expireIncoming(slot, false, "busy") })
  }

  fun cancel(token: String, binding: String, idText: String, resolve: (Boolean) -> Unit) = onMain {
    val route = route(token, binding)
    val id = NearbyFileBounds.parseId(idText)
    val out = outgoing
    val inc = incoming
    when {
      route == null || id == null -> resolve(false)
      out?.route == route && out.payload?.id == id -> { expireOutgoing(out, true, "canceled"); resolve(true) }
      inc?.route == route && inc.id == id -> { expireIncoming(inc, true, "canceled"); resolve(true) }
      else -> resolve(false)
    }
  }

  fun disconnect(token: String) = onMain {
    outgoing?.takeIf { it.route.token == token }?.let { expireOutgoing(it, true, "disconnected") }
    incoming?.takeIf { it.route.token == token }?.let { expireIncoming(it, true, "disconnected") }
  }

  fun clear() = onMain {
    outgoing?.let { expireOutgoing(it, true, "stopped") }
    incoming?.let { expireIncoming(it, true, "stopped") }
  }
}
