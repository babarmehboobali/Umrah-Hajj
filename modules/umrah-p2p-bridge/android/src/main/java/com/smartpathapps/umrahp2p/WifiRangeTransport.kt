package com.smartpathapps.umrahp2p

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiManager
import android.net.wifi.WifiNetworkSpecifier
import android.net.wifi.aware.AttachCallback
import android.net.wifi.aware.DiscoverySessionCallback
import android.net.wifi.aware.PeerHandle
import android.net.wifi.aware.PublishConfig
import android.net.wifi.aware.PublishDiscoverySession
import android.net.wifi.aware.SubscribeConfig
import android.net.wifi.aware.SubscribeDiscoverySession
import android.net.wifi.aware.WifiAwareManager
import android.net.wifi.aware.WifiAwareSession
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat

/**
 * v11.2 range (reviewed from the Gemini draft) — Android-only Wi-Fi range helpers:
 *  1. LocalOnlyHotspot: the leader starts an offline Wi-Fi bubble; others join by scanning a WIFI: QR code
 *     (iPhone Camera natively) or in-app on Android 10+ (WifiNetworkSpecifier). The mesh then rides the existing
 *     LAN UDP 41447 transport — no new wire format.
 *  2. Wi-Fi Aware (NAN): in max_range only, publishes the same 16-byte MAC-protected beacon as BLE (service-specific
 *     info) and passively subscribes, so Aware-capable phones see each other further away. Beacon-only, no data path.
 *
 * Rejected from the draft: Wi-Fi Direct auto-connect (it invited ANY nearby phone whose device type was "smartphone"
 * — strangers included), the full module rewrite, and the Wi-Fi Direct/NAN data messaging.
 */
class WifiRangeTransport(
  private val context: Context,
  private val onInterfacesChanged: () -> Unit,
  private val onAwareBeacon: (peerKey: String, beacon: ByteArray) -> Unit,
  private val onError: (String, String) -> Unit,
  private val onClear: (String) -> Unit
) {
  private val main = Handler(Looper.getMainLooper())
  private val wifiManager: WifiManager? = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
  private val connectivity: ConnectivityManager? = context.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
  private val awareManager: WifiAwareManager? =
    if (context.packageManager.hasSystemFeature(PackageManager.FEATURE_WIFI_AWARE)) context.getSystemService(Context.WIFI_AWARE_SERVICE) as? WifiAwareManager else null

  // ---- LocalOnlyHotspot
  @Volatile private var reservation: WifiManager.LocalOnlyHotspotReservation? = null
  @Volatile var hotspotActive = false
    private set
  @Volatile private var hotspotSsid: String? = null
  @Volatile private var hotspotPass: String? = null
  @Volatile private var joinCallback: ConnectivityManager.NetworkCallback? = null
  @Volatile private var joinedNetwork: Network? = null
  val hotspotJoined: Boolean get() = joinedNetwork != null
  /** Review H02: the offline hotspot network mesh sockets bind to (null = default routing). */
  fun meshNetwork(): Network? = joinedNetwork

  // ---- Wi-Fi Aware
  @Volatile private var awareSession: WifiAwareSession? = null
  @Volatile private var publishSession: PublishDiscoverySession? = null
  @Volatile private var subscribeSession: SubscribeDiscoverySession? = null
  @Volatile private var awareServiceName: String = AWARE_SERVICE_PREFIX
  @Volatile private var awareWanted = false
  @Volatile var wifiAwareActive = false
    private set

  fun isLocalOnlyHotspotSupported(): Boolean = wifiManager != null && context.packageManager.hasSystemFeature(PackageManager.FEATURE_WIFI)
  fun isHotspotJoinSupported(): Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && connectivity != null
  fun isWifiAwareSupported(): Boolean = awareManager != null

  private fun hasPerm(p: String) = ContextCompat.checkSelfPermission(context, p) == PackageManager.PERMISSION_GRANTED
  /** LOHS and Wi-Fi Aware: NEARBY_WIFI_DEVICES on 13+, fine location before that. */
  private fun hasWifiPermission(): Boolean =
    if (Build.VERSION.SDK_INT >= 33) hasPerm(Manifest.permission.NEARBY_WIFI_DEVICES) else hasPerm(Manifest.permission.ACCESS_FINE_LOCATION)
  private fun missingWifiPermissionName(): String = if (Build.VERSION.SDK_INT >= 33) "NEARBY_WIFI_DEVICES" else "ACCESS_FINE_LOCATION"

  // =============================================================== 1. LocalOnlyHotspot (leader)
  data class HotspotResult(val ok: Boolean, val ssid: String? = null, val passphrase: String? = null, val qrPayload: String? = null, val error: String? = null) {
    fun toMap(): Map<String, Any?> = mapOf("ok" to ok, "ssid" to ssid, "passphrase" to passphrase, "qrPayload" to qrPayload, "error" to error)
  }

  @SuppressLint("MissingPermission")
  fun startLocalHotspot(callback: (HotspotResult) -> Unit) {
    val wm = wifiManager
    if (wm == null || !isLocalOnlyHotspotSupported()) { callback(HotspotResult(false, error = "unsupported")); return }
    if (!hasWifiPermission()) { callback(HotspotResult(false, error = "permission:${missingWifiPermissionName()}")); return }
    val s = hotspotSsid; val p = hotspotPass
    if (hotspotActive && s != null && p != null) { callback(HotspotResult(true, s, p, wifiQrPayload(s, p))); return }
    // One Wi-Fi radio: Aware and a SoftAP often cannot run together; the hotspot wins while it is on.
    stopWifiAware()
    var settled = false
    try {
      wm.startLocalOnlyHotspot(object : WifiManager.LocalOnlyHotspotCallback() {
        override fun onStarted(res: WifiManager.LocalOnlyHotspotReservation) {
          val creds = credentialsOf(res)
          if (creds == null) {
            try { res.close() } catch (_: Throwable) {}
            if (!settled) { settled = true; callback(HotspotResult(false, error = "no_credentials")) }
            return
          }
          reservation = res
          hotspotActive = true
          hotspotSsid = creds.first
          hotspotPass = creds.second
          onClear("hotspot")
          main.postDelayed({ onInterfacesChanged() }, 400L)
          if (!settled) { settled = true; callback(HotspotResult(true, creds.first, creds.second, wifiQrPayload(creds.first, creds.second))) }
        }
        override fun onStopped() {
          clearHotspotState()
          onInterfacesChanged()
          if (awareWanted) main.postDelayed({ restartAwareIfWanted() }, 500L)
        }
        override fun onFailed(reason: Int) {
          clearHotspotState()
          val why = when (reason) {
            WifiManager.LocalOnlyHotspotCallback.ERROR_NO_CHANNEL -> "no_channel"
            WifiManager.LocalOnlyHotspotCallback.ERROR_INCOMPATIBLE_MODE -> "incompatible_mode"
            WifiManager.LocalOnlyHotspotCallback.ERROR_TETHERING_DISALLOWED -> "tethering_disallowed"
            else -> "generic_$reason"
          }
          onError("hotspot", "Group Wi-Fi could not start ($why)")
          if (!settled) { settled = true; callback(HotspotResult(false, error = why)) }
        }
      }, main)
    } catch (t: Throwable) {
      if (!settled) { settled = true; callback(HotspotResult(false, error = t.message ?: t.javaClass.simpleName)) }
    }
  }

  private fun clearHotspotState() {
    reservation = null
    hotspotActive = false
    hotspotSsid = null
    hotspotPass = null
  }

  @Suppress("DEPRECATION")
  private fun credentialsOf(res: WifiManager.LocalOnlyHotspotReservation): Pair<String, String>? {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val cfg = res.softApConfiguration
      val ssid = (if (Build.VERSION.SDK_INT >= 33) cfg.wifiSsid?.toString() else cfg.ssid)?.trim('"') ?: return null
      ssid to (cfg.passphrase ?: "")
    } else {
      val cfg = res.wifiConfiguration ?: return null
      val ssid = cfg.SSID?.trim('"') ?: return null
      ssid to (cfg.preSharedKey ?: "")
    }
  }

  fun stopLocalHotspot(): Boolean {
    val had = reservation != null
    try { reservation?.close() } catch (_: Throwable) {}
    clearHotspotState()
    onInterfacesChanged()
    if (awareWanted) main.postDelayed({ restartAwareIfWanted() }, 500L)
    return had
  }

  // =============================================================== 1b. Join the leader's hotspot (Android 10+)
  /** state: joined | pending | unsupported | failed. The system shows its own confirmation dialog. */
  fun joinLocalHotspot(ssid: String, passphrase: String, callback: (String, String?) -> Unit) {
    if (!isHotspotJoinSupported()) { callback("unsupported", "android_9_or_older"); return }
    val cm = connectivity ?: run { callback("unsupported", "no_connectivity"); return }
    if (ssid.isBlank()) { callback("failed", "empty_ssid"); return }
    leaveLocalHotspot()
    try {
      val spec = WifiNetworkSpecifier.Builder().setSsid(ssid).apply {
        if (passphrase.isNotEmpty()) setWpa2Passphrase(passphrase)
      }.build()
      val request = NetworkRequest.Builder()
        .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
        .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        .setNetworkSpecifier(spec)
        .build()
      var settled = false
      val cb = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
          joinedNetwork = network
          // Review H02: NO process-wide binding (that pushed the internet bridge onto the offline hotspot). Only the
          // mesh UDP sockets are bound to this network (see meshNetwork()); mobile data keeps serving the internet.
          // The UDP listener is reopened by the module on onInterfacesChanged().
          onClear("hotspot_join")
          main.postDelayed({ onInterfacesChanged() }, 300L)
          if (!settled) { settled = true; main.post { callback("joined", null) } }
        }
        override fun onUnavailable() {
          joinCallback = null
          if (!settled) { settled = true; main.post { callback("failed", "unavailable_or_cancelled") } }
        }
        override fun onLost(network: Network) {
          if (joinedNetwork == network) {
            joinedNetwork = null
            main.postDelayed({ onInterfacesChanged() }, 300L)
          }
        }
      }
      joinCallback = cb
      cm.requestNetwork(request, cb, 60_000)
      // The dialog is on screen; JS shows "confirm on the system dialog" until the callback fires.
      main.postDelayed({ if (!settled) { settled = true; callback("pending", null) } }, 1_500L)
    } catch (t: Throwable) {
      callback("failed", t.message ?: t.javaClass.simpleName)
    }
  }

  fun leaveLocalHotspot(): Boolean {
    val cm = connectivity ?: return false
    val had = joinCallback != null || joinedNetwork != null
    joinCallback?.let { try { cm.unregisterNetworkCallback(it) } catch (_: Throwable) {} }
    joinCallback = null
    if (joinedNetwork != null) {
      joinedNetwork = null
      onInterfacesChanged()
    }
    return had
  }

  // =============================================================== 2. Wi-Fi Aware beacons (max_range only)
  @Volatile private var awareBeacon: ByteArray = ByteArray(16)

  /** Start/stop to match the duty cycle: Aware only runs in max_range and never while hosting a hotspot. */
  fun setAwareWanted(wanted: Boolean, groupHashHex: String, beacon: ByteArray) {
    awareWanted = wanted
    awareBeacon = beacon.copyOf(16)
    awareServiceName = AWARE_SERVICE_PREFIX + groupHashHex.lowercase().filter { it in '0'..'9' || it in 'a'..'f' }.take(8)
    if (wanted) restartAwareIfWanted() else stopWifiAware()
  }

  @SuppressLint("MissingPermission")
  private fun restartAwareIfWanted() {
    if (!awareWanted || hotspotActive || awareSession != null) return
    val am = awareManager ?: return
    if (!hasWifiPermission()) return
    if (!am.isAvailable) return
    try {
      am.attach(object : AttachCallback() {
        override fun onAttached(session: WifiAwareSession) {
          if (!awareWanted || hotspotActive) { try { session.close() } catch (_: Throwable) {}; return }
          awareSession = session
          wifiAwareActive = true
          onClear("wifi_aware")
          publishAndSubscribe(session)
        }
        override fun onAttachFailed() {
          wifiAwareActive = false
          awareSession = null
        }
      }, main)
    } catch (t: Throwable) {
      onError("wifi_aware", "Wi-Fi Aware unavailable: ${t.message ?: t.javaClass.simpleName}")
    }
  }

  private fun publishConfig(): PublishConfig = PublishConfig.Builder()
    .setServiceName(awareServiceName) // required on every config, also for updatePublish (the draft omitted it)
    .setServiceSpecificInfo(awareBeacon.copyOf(16))
    .setPublishType(PublishConfig.PUBLISH_TYPE_UNSOLICITED)
    .build()

  @SuppressLint("MissingPermission")
  private fun publishAndSubscribe(session: WifiAwareSession) {
    try {
      session.publish(publishConfig(), object : DiscoverySessionCallback() {
        override fun onPublishStarted(s: PublishDiscoverySession) { publishSession = s }
        override fun onSessionTerminated() { publishSession = null }
      }, main)
      session.subscribe(SubscribeConfig.Builder()
        .setServiceName(awareServiceName)
        .setSubscribeType(SubscribeConfig.SUBSCRIBE_TYPE_PASSIVE)
        .build(), object : DiscoverySessionCallback() {
        override fun onSubscribeStarted(s: SubscribeDiscoverySession) { subscribeSession = s }
        override fun onSessionTerminated() { subscribeSession = null }
        override fun onServiceDiscovered(peerHandle: PeerHandle, serviceSpecificInfo: ByteArray?, matchFilter: MutableList<ByteArray>?) {
          if (serviceSpecificInfo != null && serviceSpecificInfo.size >= 16) {
            onAwareBeacon("aware:${peerHandle.hashCode()}", serviceSpecificInfo.copyOf(16))
          }
        }
      }, main)
    } catch (t: Throwable) {
      onError("wifi_aware", "Wi-Fi Aware discovery failed: ${t.message ?: t.javaClass.simpleName}")
    }
  }

  fun updateAwareBeacon(beacon: ByteArray) {
    awareBeacon = beacon.copyOf(16)
    val pub = publishSession ?: return
    try { pub.updatePublish(publishConfig()) } catch (_: Throwable) {}
  }

  fun stopWifiAware() {
    try { publishSession?.close() } catch (_: Throwable) {}
    try { subscribeSession?.close() } catch (_: Throwable) {}
    try { awareSession?.close() } catch (_: Throwable) {}
    publishSession = null
    subscribeSession = null
    awareSession = null
    wifiAwareActive = false
  }

  fun stopAll() {
    awareWanted = false
    stopWifiAware()
    leaveLocalHotspot()
    stopLocalHotspot()
  }

  companion object {
    private const val AWARE_SERVICE_PREFIX = "umrahmesh"

    /** Camera-scannable WPA QR text (same escaping as src/engines/HotspotQr.ts). */
    fun wifiQrPayload(ssid: String, passphrase: String): String {
      fun esc(v: String) = v.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace(":", "\\:").replace("\"", "\\\"")
      return "WIFI:T:WPA;S:${esc(ssid)};P:${esc(passphrase)};;"
    }
  }
}
