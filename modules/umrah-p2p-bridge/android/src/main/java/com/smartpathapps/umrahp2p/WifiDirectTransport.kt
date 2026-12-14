package com.smartpathapps.umrahp2p

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.wifi.p2p.WifiP2pConfig
import android.net.wifi.p2p.WifiP2pDevice
import android.net.wifi.p2p.WifiP2pManager
import android.os.Build
import android.os.Looper
import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

private const val WD_PORT = 41448
private const val WD_MAX_ENVELOPE = 256 * 1024

/**
 * 11.5.0 / 1.1.0 range (EXPERIMENTAL, feature flag, default OFF and hidden from users): Wi-Fi Direct
 * (WifiP2pManager) data transport that needs no Google Play services and no access point. Phones discover each other,
 * form a P2P group and exchange the same mesh envelopes as BLE/Nearby over a length-prefixed TCP socket.
 * It is only constructed when JS explicitly enables it; every call is guarded so an unsupported phone (no Wi-Fi Direct,
 * permission missing, OEM quirks) just reports an error and never crashes or delays mesh start-up.
 */
class WifiDirectTransport(
  private val ctx: Context,
  private val onEnvelope: (peerKey: String, bytes: ByteArray) -> Unit,
  private val onPeer: (peerKey: String, state: String) -> Unit,
  private val onError: (String) -> Unit,
) {
  private var manager: WifiP2pManager? = null
  private var channel: WifiP2pManager.Channel? = null
  private var receiver: BroadcastReceiver? = null
  private var server: ServerSocket? = null
  private val sockets = ConcurrentHashMap<String, Pair<Socket, DataOutputStream>>()
  private val io = Executors.newCachedThreadPool()
  private val tx = Executors.newSingleThreadExecutor()
  @Volatile private var running = false
  @Volatile private var connecting = false

  fun isSupported(): Boolean = try {
    ctx.packageManager.hasSystemFeature(PackageManager.FEATURE_WIFI_DIRECT)
  } catch (_: Throwable) { false }

  private fun hasPermission(): Boolean {
    val perm = if (Build.VERSION.SDK_INT >= 33) Manifest.permission.NEARBY_WIFI_DEVICES else Manifest.permission.ACCESS_FINE_LOCATION
    return ctx.checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED
  }

  @SuppressLint("MissingPermission")
  fun start(): Map<String, Any?> {
    if (running) return mapOf("ok" to true)
    if (!isSupported()) return mapOf("ok" to false, "error" to "unsupported")
    if (!hasPermission()) return mapOf("ok" to false, "error" to "permission")
    return try {
      val m = ctx.getSystemService(Context.WIFI_P2P_SERVICE) as? WifiP2pManager ?: return mapOf("ok" to false, "error" to "no_manager")
      val ch = m.initialize(ctx, Looper.getMainLooper(), null) ?: return mapOf("ok" to false, "error" to "no_channel")
      manager = m
      channel = ch
      val r = object : BroadcastReceiver() {
        override fun onReceive(c: Context?, intent: Intent?) {
          try {
            when (intent?.action) {
              WifiP2pManager.WIFI_P2P_PEERS_CHANGED_ACTION -> requestPeers()
              WifiP2pManager.WIFI_P2P_CONNECTION_CHANGED_ACTION -> requestConnection()
            }
          } catch (t: Throwable) { onError("wifi_direct: ${t.message ?: t.javaClass.simpleName}") }
        }
      }
      val f = IntentFilter().apply {
        addAction(WifiP2pManager.WIFI_P2P_PEERS_CHANGED_ACTION)
        addAction(WifiP2pManager.WIFI_P2P_CONNECTION_CHANGED_ACTION)
      }
      if (Build.VERSION.SDK_INT >= 33) ctx.registerReceiver(r, f, Context.RECEIVER_NOT_EXPORTED) else ctx.registerReceiver(r, f)
      receiver = r
      running = true
      discover()
      mapOf("ok" to true)
    } catch (t: Throwable) {
      stop()
      mapOf("ok" to false, "error" to (t.message ?: t.javaClass.simpleName))
    }
  }

  @SuppressLint("MissingPermission")
  private fun discover() {
    val m = manager ?: return
    val ch = channel ?: return
    try {
      m.discoverPeers(ch, object : WifiP2pManager.ActionListener {
        override fun onSuccess() {}
        override fun onFailure(reason: Int) { onError("wifi_direct: discover failed ($reason)") }
      })
    } catch (t: Throwable) { onError("wifi_direct: ${t.message}") }
  }

  @SuppressLint("MissingPermission")
  private fun requestPeers() {
    val m = manager ?: return
    val ch = channel ?: return
    m.requestPeers(ch) { list ->
      if (!running || connecting || sockets.isNotEmpty()) return@requestPeers
      val peer = list?.deviceList?.firstOrNull { it.status == WifiP2pDevice.AVAILABLE } ?: return@requestPeers
      connecting = true
      val cfg = WifiP2pConfig().apply { deviceAddress = peer.deviceAddress; groupOwnerIntent = (0..15).random() }
      try {
        m.connect(ch, cfg, object : WifiP2pManager.ActionListener {
          override fun onSuccess() {}
          override fun onFailure(reason: Int) { connecting = false }
        })
      } catch (_: Throwable) { connecting = false }
    }
  }

  private fun requestConnection() {
    val m = manager ?: return
    val ch = channel ?: return
    m.requestConnectionInfo(ch) { info ->
      connecting = false
      if (!running || info == null || !info.groupFormed) return@requestConnectionInfo
      if (info.isGroupOwner) startServer()
      else info.groupOwnerAddress?.hostAddress?.let { host -> connectTo(host) }
    }
  }

  private fun startServer() {
    if (server != null) return
    io.execute {
      try {
        val ss = ServerSocket().apply { reuseAddress = true; bind(InetSocketAddress(WD_PORT)) }
        server = ss
        while (running && !ss.isClosed) {
          val s = ss.accept()
          attach(s)
        }
      } catch (_: Throwable) { /* closed */ }
    }
  }

  private fun connectTo(host: String) {
    io.execute {
      try {
        val s = Socket()
        s.connect(InetSocketAddress(host, WD_PORT), 5000)
        attach(s)
      } catch (t: Throwable) { onError("wifi_direct: connect ${t.message ?: t.javaClass.simpleName}") }
    }
  }

  private fun attach(s: Socket) {
    val key = "wd:${s.inetAddress?.hostAddress ?: "peer"}"
    try {
      s.tcpNoDelay = true
      sockets[key]?.first?.let { try { it.close() } catch (_: Throwable) {} }
      sockets[key] = Pair(s, DataOutputStream(s.getOutputStream()))
      onPeer(key, "connected")
      io.execute {
        try {
          val input = DataInputStream(s.getInputStream())
          while (running && !s.isClosed) {
            val len = input.readInt()
            if (len <= 0 || len > WD_MAX_ENVELOPE) break
            val buf = ByteArray(len)
            input.readFully(buf)
            onEnvelope(key, buf)
          }
        } catch (_: Throwable) {
        } finally {
          drop(key, s)
        }
      }
    } catch (_: Throwable) { drop(key, s) }
  }

  private fun drop(key: String, s: Socket) {
    try { s.close() } catch (_: Throwable) {}
    if (sockets[key]?.first === s) {
      sockets.remove(key)
      onPeer(key, "disconnected")
    }
  }

  private fun write(key: String, out: DataOutputStream, bytes: ByteArray) {
    tx.execute {
      try {
        synchronized(out) { out.writeInt(bytes.size); out.write(bytes); out.flush() }
      } catch (_: Throwable) { sockets[key]?.first?.let { drop(key, it) } }
    }
  }

  fun broadcast(bytes: ByteArray): Int {
    if (!running || bytes.size > WD_MAX_ENVELOPE) return 0
    val all = sockets.entries.toList()
    for ((k, v) in all) write(k, v.second, bytes)
    return all.size
  }

  fun sendTo(peerKey: String, bytes: ByteArray): Int {
    if (!running || bytes.size > WD_MAX_ENVELOPE) return 0
    val v = sockets[peerKey] ?: return 0
    write(peerKey, v.second, bytes)
    return 1
  }

  fun linkCount(): Int = sockets.size

  @SuppressLint("MissingPermission")
  fun stop() {
    running = false
    connecting = false
    for ((_, v) in sockets) try { v.first.close() } catch (_: Throwable) {}
    sockets.clear()
    try { server?.close() } catch (_: Throwable) {}
    server = null
    receiver?.let { try { ctx.unregisterReceiver(it) } catch (_: Throwable) {} }
    receiver = null
    val m = manager
    val ch = channel
    if (m != null && ch != null) {
      try { m.stopPeerDiscovery(ch, null) } catch (_: Throwable) {}
      try { m.removeGroup(ch, null) } catch (_: Throwable) {}
    }
    manager = null
    channel = null
  }
}
