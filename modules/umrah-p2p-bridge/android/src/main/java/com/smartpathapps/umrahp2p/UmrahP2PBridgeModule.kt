package com.smartpathapps.umrahp2p

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.*
import android.bluetooth.le.*
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.util.Base64
import android.util.Log
import androidx.core.content.ContextCompat
import com.google.android.gms.nearby.Nearby
import com.google.android.gms.nearby.connection.*
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

private val UMRAH_SERVICE_UUID = ParcelUuid(UUID.fromString("7A4F0001-9E12-4D8C-B3A1-55A8E9011447"))
private val UMRAH_GATT_CHAR_UUID = UUID.fromString("7A4F0002-9E12-4D8C-B3A1-55A8E9011447")
private val CCCD_UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
/** v10.1: the 16-byte beacon rides in manufacturer data (0xFFFF = test/unassigned company id): 3 + 20 = 23 bytes <= 31. */
private const val BEACON_MANUFACTURER_ID = 0xFFFF
private const val NEARBY_SERVICE_ID = "com.smartpathapps.umrahoffline.mesh"
private const val LAN_UDP_PORT = 41447
/** v11.2 radio watchdog + stuck-GATT / foreign-slot / Nearby stale tracking. */
private const val WATCHDOG_INTERVAL_MS = 45_000L
// 1.4.0 / 11.9.0 audit fixes: bounded reassembly, advertise back-off, CCCD retry.
private const val MAX_GATT_ASSEMBLIES_TOTAL = 32
private const val MAX_GATT_ASSEMBLIES_PER_LINK = 4
private const val MAX_NEARBY_CHUNKS = 2048
private const val MAX_NEARBY_ASSEMBLIES_TOTAL = 48
private const val MAX_NEARBY_ASSEMBLIES_PER_SOURCE = 6
private const val MAX_NEARBY_ASSEMBLY_BYTES = 4_000_000
private const val ADV_RESTART_FREE_TRIES = 3
private const val ADV_RESTART_SLOW_MS = 300_000L
private const val GATT_HANDSHAKE_TIMEOUT_MS = 15_000L
private const val FOREIGN_CLIENT_IDLE_EVICT_MS = 60_000L
private const val NEARBY_ATTEMPT_STALE_MS = 90_000L
private const val CHUNK_HEADER = 10
// Nearby ConnectionsClient.MAX_BYTES_DATA_SIZE is 32768; UDP payload max is 65507.
private const val NEARBY_MAX_PART = 30000
/** Review H09: below a typical 1,500-byte MTU so datagrams are never IP-fragmented (UMC1 chunking is unchanged). */
private const val UDP_MAX_PART = 1200
private const val GATT_HEADER_BYTES = 6
private const val GATT_TARGET_MTU = 247
private const val GATT_MAX_ENVELOPE = 240_000
private const val MAX_GATT_CLIENT_LINKS = 7
/** v11.2 community relay: cap foreign BLE GATT client links at 3 so >= 4 slots always stay free for our own group. */
private const val MAX_FOREIGN_GATT_CLIENT_LINKS = 3
private const val MAX_TRACKED_BACKOFFS = 512
private const val STALE_CHUNK_TTL_MS = 30_000L
private const val NEARBY_FALLBACK_MS = 8_000L
/** 1.4.0 / 11.9.0: a found phone that is still not connected is retried forever (capped back-off), never given up on. */
private const val NEARBY_RETRY_MAX_MS = 60_000L
private const val NEARBY_PENDING_STALE_MS = 30_000L
private const val NEARBY_START_DEADLINE_MS = 30_000L
/** 1.4.0 / 11.9.0: the designated BLE initiator gets this long; after it the other phone connects too (one-way scans). */
private const val BLE_FALLBACK_INITIATE_MS = 12_000L

/**
 * 1.4.0 / 11.9.0 collision tie-break (mirrors src/mesh/connectPolicy.ts): the lower member id asks first; when an id is
 * unknown (0) or both ids are equal, the endpoint names decide. Equal names: nobody is first, both use the delayed fallback.
 */
internal fun nearbyShouldAskFirst(localId: Int, localName: String, remoteId: Int, remoteName: String): Boolean {
  if (localId != 0 && remoteId != 0 && localId != remoteId) return localId < remoteId
  return localName.compareTo(remoteName) < 0
}
/** v11.2: 4-byte UDP discovery probe (iPhones cannot broadcast without Apple's multicast entitlement, so they
 *  unicast this probe across their /24; we answer so they learn our address). v11.1 phones ignore it (not JSON). */
private val UDP_PROBE_MAGIC = byteArrayOf(0x55, 0x4D, 0x44, 0x31) // "UMD1"
private const val UDP_PEER_TTL_MS = 120_000L
/** B3.4 task A: a LAN peer counts as a link only if heard this recently (two 20 s hello intervals plus slack). */
private const val UDP_LINK_FRESH_MS = 45_000L
/**
 * B3.4 review: a LAN send that has not finished after this long (stuck far beyond any real send: a large envelope to
 * every LAN peer takes a few seconds) counts no link. The count otherwise waits for the send to finish.
 */
private const val UDP_COUNT_MAX_WAIT_MS = 30_000L
private const val MAX_UDP_PEERS = 64

private class ReassemblyBucket(val slots: Array<ByteArray?>, val createdAtMs: Long = System.currentTimeMillis())

/** One outgoing GATT client link (this phone = central, the peer's GATT server = peripheral). */
private class ClientLink(val address: String, val gatt: BluetoothGatt, val traceGeneration: Long) {
  @Volatile var mtu = 23
  @Volatile var char: BluetoothGattCharacteristic? = null
  @Volatile var ready = false
  val writeGate = GattFragmentSubmit.WriteGate()
}

/**
 * v10.1 offline mesh transport (Android). Every transport is isolated: one failing never stops the others,
 * and every failure is reported to JS (getLinks().errors + onRadioError) instead of being swallowed.
 *  - BLE beacon (<= 31 bytes legacy advertising) + scan
 *  - BLE GATT: server (notify) AND client (connectGatt, MTU, CCCD, chunked writes with flow control)
 *  - Nearby Connections P2P_CLUSTER with a tie-breaker (lower member id asks first) and back-off retries
 *  - LAN / hotspot UDP with a MulticastLock and per-subnet broadcast
 */
class UmrahP2PBridgeModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  @Volatile private var running = false
  private var localMemberId = 0
  private var groupHash = ByteArray(4)
  private var localPeerName: String = "Pilgrim"
  @Volatile private var dutyCycleMode = "high_alert_1s"
  @Volatile private var currentBeaconBytes: ByteArray = ByteArray(16)
  private val errors = ConcurrentHashMap<String, String>()

  // BLE
  private var btManager: BluetoothManager? = null
  private var bleScanner: BluetoothLeScanner? = null
  private var bleAdvertiser: BluetoothLeAdvertiser? = null
  @Volatile private var bleAdvertising = false
  @Volatile private var bleScanning = false
  private var gattServer: BluetoothGattServer? = null
  private var gattCharacteristic: BluetoothGattCharacteristic? = null
  private val serverSubscribers = ConcurrentHashMap<String, BluetoothDevice>()
  private val serverMtu = ConcurrentHashMap<String, Int>()
  // Interop (feat/ble-interop): separate foreign BLE profile; inert until JS starts it.
  private val foreignLink by lazy {
    ForeignBleLink(
      ctx = { ctx() },
      manager = { btManager ?: (ctx()?.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager) },
      canScan = { canBleScan() },
      canAdvertise = { canBleAdvertise() },
      canConnect = { canBleConnect() },
      emit = { e, body -> sendEvent(e, body) },
    )
  }
  private val notifySem = Semaphore(1)
  private val clientLinks = ConcurrentHashMap<String, ClientLink>()
  private val p05GattGeneration = AtomicLong()
  private val p05GattJobLock = Any()
  private var p05GattJobs = 0L
  private var p05GattWaiting = 0
  private val p05GattPeerSalt by lazy { java.util.UUID.randomUUID().toString().toByteArray(Charsets.UTF_8) }
  /** t411u: live radio neighbours (GATT clients + GATT subscribers + Nearby endpoints) for density-aware PHY. */
  private fun liveNeighbourCount(): Int = clientLinks.size + serverSubscribers.size + connectedEndpoints.size
  private val clientIsSameGroup = ConcurrentHashMap<String, Boolean>()
  private val clientBackoffUntil = ConcurrentHashMap<String, Long>()
  private val clientFailures = ConcurrentHashMap<String, Int>()
  private val cccdTries = ConcurrentHashMap<String, Int>()
  private var advRestarts = 0
  private var lastAdvRestartMs = 0L
  private val clientConnectingSince = ConcurrentHashMap<String, Long>()
  private val clientLastRxMs = ConcurrentHashMap<String, Long>()
  private val requestAttemptTimestamps = ConcurrentHashMap<String, Long>()
  private var wifiLock: WifiManager.WifiLock? = null
  private val gattReassembly = ConcurrentHashMap<String, ReassemblyBucket>()
  private val msgIdCounter = AtomicInteger(1)
  // Random start: a restarted sender must not reuse ids a receiver has just finished (doneBuckets, 10 s).
  private val bigMsgCounter = AtomicInteger(java.security.SecureRandom().nextInt(0x10000))
  private val bleTxExecutor = Executors.newSingleThreadExecutor()
  private val udpTxExecutor = Executors.newSingleThreadExecutor()
  private var btReceiver: BroadcastReceiver? = null

  // UDP
  private var udpSocket: DatagramSocket? = null
  private var multicastLock: WifiManager.MulticastLock? = null
  @Volatile private var localIps: Set<String> = emptySet()

  // Nearby
  private var connectionsClient: ConnectionsClient? = null
  private val connectedEndpoints = ConcurrentHashMap<String, String>()
  private val nearbyBandwidth = ConcurrentHashMap<String, Int>()
  private val nearbyCompletedPayloads = AtomicLong()
  private val nearbyCompletedBytes = AtomicLong()
  private val nearbyFailedPayloads = AtomicLong()
  private val nearbyCanceledPayloads = AtomicLong()
  private val pendingEndpoints = ConcurrentHashMap<String, String>()
  private val pendingNearbyGeneration = ConcurrentHashMap<String, Long>()
  private val nearbyOutgoingGeneration = ConcurrentHashMap<String, Long>()
  private val nearbyRequestQueue = NearbyIngressSessions.RequestQueue()
  private val nearbyIncoming = NearbyIngressSessions.Incoming()
  private val nearbyAdvertiserGeneration = AtomicLong()
  private val nearbyRetiring = ConcurrentHashMap<String, Long>()
  private val nearbyGeneration = AtomicLong()
  private val retryScheduled: MutableSet<String> = ConcurrentHashMap.newKeySet()
  private val bleFirstSeen = ConcurrentHashMap<String, Long>()
  private val discoveredEndpoints = ConcurrentHashMap<String, String>()
  private val requestAttempts = ConcurrentHashMap<String, Int>()
  private val nearbyAdvertisingStart = NearbyIngressSessions.Start()
  private val nearbyDiscoveryStart = NearbyIngressSessions.Start()
  private val nearbyAdvertising get() = nearbyAdvertisingStart.active()
  private val nearbyDiscovering get() = nearbyDiscoveryStart.active()

  // QA-only. Stages deliberately contain no endpoint IDs, names, payloads, or tokens.
  private fun nearbyTrace(stage: String, attempt: Long = 0, detail: Long = 0) {
    if (BuildConfig.NEARBY_LIFECYCLE_TRACE) {
      // Release shrinking strips the convenience Log.i method.
      Log.println(Log.INFO, "SmartPathNearby", "ms=${SystemClock.elapsedRealtime()} stage=$stage attempt=$attempt detail=$detail")
    }
  }

  private fun resetNearbyStarts() {
    nearbyAdvertisingStart.reset()
    nearbyDiscoveryStart.reset()
    nearbyAdvertiserGeneration.incrementAndGet()
  }
  @Volatile private var nearbyStartFailures = 0
  @Volatile private var nearbyRestartScheduled = false
  @Volatile private var nearbyFailureCountedThisWave = false
  /** P0 consent: true while Nearby is held back because Bluetooth or Wi-Fi is off (resumed when both are on again). */
  @Volatile private var nearbyWaitingForRadios = false
  @Volatile private var appInForeground = true

  // v11.2 range + community relay
  // §99 step 3 (B3.1): off until JS passes the user's consented setting (startMesh / setCommunityRelayEnabled).
  @Volatile private var communityRelayEnabled = false
  private val longRange = BleLongRangeHelper(UMRAH_SERVICE_UUID, BEACON_MANUFACTURER_ID, { t, m -> reportError(t, m) }, { t -> clearError(t) })
  private var wifiRange: WifiRangeTransport? = null
  /** 11.5.0 / 1.1.0: experimental Wi-Fi Direct transport — only created when JS enables the (default OFF) flag. */
  private var wifiDirect: WifiDirectTransport? = null
  private var groupHashHex: String = ""
  /** Unicast UDP peers (source IP -> last heard ms): iPhones on the leader's hotspot only receive unicast. */
  private val udpPeers = ConcurrentHashMap<String, Long>()
  private val udpProbeReplyAt = ConcurrentHashMap<String, Long>()

  private fun wifiRange(): WifiRangeTransport? {
    wifiRange?.let { return it }
    val c = ctx() ?: return null
    return WifiRangeTransport(
      c.applicationContext,
      onInterfacesChanged = { if (running) { refreshLocalIps(); startLanUdpListener() } },
      onAwareBeacon = { peerKey, beacon -> emitBeacon(peerKey, -127, -59, beacon, "wifi_aware") },
      onError = { t, m -> reportError(t, m) },
      onClear = { t -> clearError(t) }
    ).also { wifiRange = it }
  }

  private fun normalizeMode(mode: String?): String = when (mode) {
    "eco_4s" -> "eco_4s"
    "max_range" -> "max_range"
    else -> "high_alert_1s"
  }

  private fun applyWifiAwareForMode() {
    try { wifiRange()?.setAwareWanted(running && dutyCycleMode == "max_range", groupHashHex, currentBeaconBytes) } catch (_: Exception) {}
  }

  private fun ctx(): Context? = appContext.reactContext

  private fun hasPerm(p: String): Boolean {
    val c = ctx() ?: return false
    return ContextCompat.checkSelfPermission(c, p) == PackageManager.PERMISSION_GRANTED
  }
  private fun canBleScan() = Build.VERSION.SDK_INT < 31 || hasPerm(Manifest.permission.BLUETOOTH_SCAN)
  private fun canBleAdvertise() = Build.VERSION.SDK_INT < 31 || hasPerm(Manifest.permission.BLUETOOTH_ADVERTISE)
  private fun canBleConnect() = Build.VERSION.SDK_INT < 31 || hasPerm(Manifest.permission.BLUETOOTH_CONNECT)
  /**
   * Stage 1 (= RoamMesh D4): the permissions Nearby Connections refuses to advertise / discover without. Nearby Wi-Fi
   * devices on Android 13+, the Bluetooth trio on 12+, fine location on 11 and older. While one is missing a restart
   * can only fail again with MISSING_PERMISSION_*, so the watchdog does not try.
   */
  private fun canNearby(): Boolean {
    if (Build.VERSION.SDK_INT >= 33 && !hasPerm(Manifest.permission.NEARBY_WIFI_DEVICES)) return false
    if (Build.VERSION.SDK_INT >= 31) return canBleScan() && canBleAdvertise() && canBleConnect()
    return hasPerm(Manifest.permission.ACCESS_FINE_LOCATION)
  }

  private fun reportError(transport: String, message: String) {
    errors[transport] = message
    try { sendEvent("onRadioError", mapOf("transport" to transport, "message" to message, "timestampMs" to System.currentTimeMillis())) } catch (_: Exception) {}
  }
  private fun clearError(transport: String) {
    errors.remove(transport)
    try { sendEvent("onRadioError", mapOf("transport" to transport, "message" to "", "timestampMs" to System.currentTimeMillis())) } catch (_: Exception) {}
  }

  private fun emitPeerState(peerId: String, state: String, transport: String, ingressToken: String? = null) {
    try { sendEvent("onPeerStateChanged", mapOf("peerId" to peerId, "state" to state, "transport" to transport, "ingressToken" to ingressToken)) } catch (_: Exception) {}
  }

  // ---------------------------------------------------------------- BLE beacon
  private val scanCallback = object : ScanCallback() {
    override fun onScanResult(callbackType: Int, result: ScanResult) { handleScan(result) }
    override fun onBatchScanResults(results: MutableList<ScanResult>) { results.forEach { handleScan(it) } }
    override fun onScanFailed(errorCode: Int) {
      bleScanning = false
      // v11.2: the long-range (coded) scan was refused by this chipset -> fall back to the v11.1 1M scan.
      if (longRange.onScanFailed(errorCode)) { main.post { if (running) restartBleScan() }; return }
      reportError("ble_scan", "BLE scan failed (code $errorCode)")
    }
  }

  private fun handleScan(result: ScanResult) {
    val record = result.scanRecord ?: return
    val frame = record.getManufacturerSpecificData(BEACON_MANUFACTURER_ID)?.takeIf { it.size >= 16 }
      ?: record.getServiceData(UMRAH_SERVICE_UUID)?.takeIf { it.size >= 16 }
      ?: return
    val beacon = frame.copyOf(16)
    val address = result.device?.address ?: "unknown"
    emitBeacon(address, result.rssi, if (result.txPower != ScanResult.TX_POWER_NOT_PRESENT) result.txPower else -59, beacon, "ble")
    // Same group (bytes 2..5) or foreign group when community relay is enabled.
    val sameGroup = beacon.copyOfRange(2, 6).contentEquals(groupHash)
    if (!sameGroup && !communityRelayEnabled) return
    val remoteId = ((beacon[6].toInt() and 0xFF) shl 8) or (beacon[7].toInt() and 0xFF)
    if (sameGroup && remoteId == localMemberId && localMemberId != 0) return
    val now = System.currentTimeMillis()
    val firstSeen = bleFirstSeen.getOrPut(address) { now }
    if (bleFirstSeen.size > 128) bleFirstSeen.entries.removeIf { now - it.value > 10 * 60_000L }
    val designated = if (localMemberId != 0 && remoteId != 0 && localMemberId != remoteId) {
      localMemberId < remoteId
    } else {
      // Unknown or equal ids: break the tie by groupHash bytes, then let both phones try (back-off prevents a storm).
      compareBytes(groupHash, beacon, 2, 4) <= 0
    }
    // 1.4.0 / 11.9.0: when only one phone hears the other (one-way scan) the designated side never connects. After a grace
    // period the other phone initiates too, so a heard peer always becomes a link.
    val shouldInitiate = designated || now - firstSeen > BLE_FALLBACK_INITIATE_MS
    if (shouldInitiate) result.device?.let { maybeConnectGatt(it, sameGroup) }
  }

  private fun compareBytes(a: ByteArray, b: ByteArray, bOffset: Int, len: Int): Int {
    for (i in 0 until minOf(len, a.size, b.size - bOffset)) {
      val diff = (a[i].toInt() and 0xFF) - (b[bOffset + i].toInt() and 0xFF)
      if (diff != 0) return diff
    }
    return 0
  }

  private fun foreignClientCount(): Int = clientIsSameGroup.values.count { !it }

  private fun emitBeacon(peerId: String, rssi: Int, txPower: Int, beacon: ByteArray, transport: String) {
    try {
      sendEvent("onBeaconReceived", mapOf(
        "peerId" to peerId,
        "rssi" to rssi,
        "txPower" to txPower,
        "payloadBase64" to Base64.encodeToString(beacon, Base64.NO_WRAP),
        "transport" to transport,
        "timestampMs" to System.currentTimeMillis()
      ))
    } catch (_: Exception) {}
  }

  private val advertiseCallback = object : AdvertiseCallback() {
    override fun onStartSuccess(settingsInEffect: AdvertiseSettings?) { bleAdvertising = true; clearError("ble_advertise") }
    override fun onStartFailure(errorCode: Int) {
      bleAdvertising = false
      val why = when (errorCode) {
        AdvertiseCallback.ADVERTISE_FAILED_DATA_TOO_LARGE -> "data too large"
        AdvertiseCallback.ADVERTISE_FAILED_TOO_MANY_ADVERTISERS -> "too many advertisers"
        AdvertiseCallback.ADVERTISE_FAILED_ALREADY_STARTED -> "already started"
        AdvertiseCallback.ADVERTISE_FAILED_INTERNAL_ERROR -> "internal error"
        AdvertiseCallback.ADVERTISE_FAILED_FEATURE_UNSUPPORTED -> "not supported on this phone"
        else -> "code $errorCode"
      }
      if (errorCode == AdvertiseCallback.ADVERTISE_FAILED_ALREADY_STARTED) { bleAdvertising = true; return }
      reportError("ble_advertise", "BLE advertising failed: $why")
    }
  }

  @SuppressLint("MissingPermission")
  private fun restartBleScan() {
    val scanner = bleScanner ?: return
    if (!canBleScan()) { reportError("ble_scan", "Nearby devices (Bluetooth scan) permission missing"); return }
    try { scanner.stopScan(scanCallback) } catch (_: Exception) {}
    try {
      val filters = listOf(
        ScanFilter.Builder().setManufacturerData(BEACON_MANUFACTURER_ID, ByteArray(0)).build(),
        ScanFilter.Builder().setServiceUuid(UMRAH_SERVICE_UUID).build()
      )
      // v11.2: max_range adds Coded PHY (long range) when the chipset supports it; otherwise the v11.1 1M scan.
      longRange.startScan(btManager?.adapter, scanner, dutyCycleMode, filters, scanCallback)
      bleScanning = true
      clearError("ble_scan")
    } catch (e: Exception) {
      bleScanning = false
      reportError("ble_scan", "BLE scan could not start: ${e.message ?: e.javaClass.simpleName}")
    }
  }

  @SuppressLint("MissingPermission")
  private fun restartBleAdvertise() {
    val adv = bleAdvertiser ?: return
    if (!canBleAdvertise()) { reportError("ble_advertise", "Nearby devices (Bluetooth advertise) permission missing"); return }
    try { adv.stopAdvertising(advertiseCallback) } catch (_: Exception) {}
    try {
      val advMode = if (dutyCycleMode == "eco_4s") AdvertiseSettings.ADVERTISE_MODE_LOW_POWER else AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY
      // v11.2: max_range also runs a second, long-range (Coded PHY) advertising set; legacy 1M keeps running for iPhones.
      longRange.startCodedAdvertisingIfEligible(btManager?.adapter, adv, dutyCycleMode, currentBeaconBytes)
      val settings = AdvertiseSettings.Builder().setAdvertiseMode(advMode).setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_HIGH).setConnectable(true).build()
      val data = AdvertiseData.Builder().setIncludeDeviceName(false).setIncludeTxPowerLevel(false)
        .addManufacturerData(BEACON_MANUFACTURER_ID, currentBeaconBytes.copyOf(16)).build()
      val scanResponse = AdvertiseData.Builder().setIncludeDeviceName(false).addServiceUuid(UMRAH_SERVICE_UUID).build()
      adv.startAdvertising(settings, data, scanResponse, advertiseCallback)
    } catch (e: Exception) {
      bleAdvertising = false
      reportError("ble_advertise", "BLE advertising could not start: ${e.message ?: e.javaClass.simpleName}")
    }
  }

  // ---------------------------------------------------------------- GATT server (peripheral)
  private val gattServerCallback = object : BluetoothGattServerCallback() {
    override fun onConnectionStateChange(device: BluetoothDevice, status: Int, newState: Int) {
      if (newState == BluetoothProfile.STATE_DISCONNECTED) {
        if (serverSubscribers.remove(device.address) != null) emitPeerState(device.address, "disconnected", "ble")
        serverMtu.remove(device.address)
      }
    }
    override fun onMtuChanged(device: BluetoothDevice, mtu: Int) { serverMtu[device.address] = mtu }
    override fun onNotificationSent(device: BluetoothDevice, status: Int) {
      if (p05Tracing()) Log.i("SmartPathP05Ble", "stage=notify-callback status=$status")
      notifySem.release()
    }
    @SuppressLint("MissingPermission")
    override fun onCharacteristicReadRequest(device: BluetoothDevice, requestId: Int, offset: Int, characteristic: BluetoothGattCharacteristic) {
      val payload = currentBeaconBytes
      val slice = if (offset >= payload.size) ByteArray(0) else payload.copyOfRange(offset, payload.size)
      try { gattServer?.sendResponse(device, requestId, BluetoothGatt.GATT_SUCCESS, offset, slice) } catch (_: Exception) {}
    }
    @SuppressLint("MissingPermission")
    override fun onDescriptorWriteRequest(
      device: BluetoothDevice, requestId: Int, descriptor: BluetoothGattDescriptor,
      preparedWrite: Boolean, responseNeeded: Boolean, offset: Int, value: ByteArray?
    ) {
      if (descriptor.uuid == CCCD_UUID) {
        val enabled = value != null && value.contentEquals(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE)
        if (enabled) {
          if (serverSubscribers.put(device.address, device) == null) emitPeerState(device.address, "connected", "ble")
        } else if (serverSubscribers.remove(device.address) != null) emitPeerState(device.address, "disconnected", "ble")
      }
      try { if (responseNeeded) gattServer?.sendResponse(device, requestId, BluetoothGatt.GATT_SUCCESS, offset, value) } catch (_: Exception) {}
    }
    @SuppressLint("MissingPermission")
    override fun onCharacteristicWriteRequest(
      device: BluetoothDevice, requestId: Int, characteristic: BluetoothGattCharacteristic,
      preparedWrite: Boolean, responseNeeded: Boolean, offset: Int, value: ByteArray?
    ) {
      try { if (responseNeeded) gattServer?.sendResponse(device, requestId, BluetoothGatt.GATT_SUCCESS, offset, null) } catch (_: Exception) {}
      if (value != null && value.size >= GATT_HEADER_BYTES) handleGattChunk("s:${device.address}", device.address, value)
    }
  }

  @SuppressLint("MissingPermission")
  private fun openGattServer() {
    val c = ctx() ?: return
    if (!canBleConnect()) { reportError("ble_gatt", "Nearby devices (Bluetooth connect) permission missing"); return }
    try {
      try { gattServer?.close() } catch (_: Exception) {}
      val server = btManager?.openGattServer(c, gattServerCallback) ?: run { reportError("ble_gatt", "GATT server unavailable"); return }
      val service = BluetoothGattService(UMRAH_SERVICE_UUID.uuid, BluetoothGattService.SERVICE_TYPE_PRIMARY)
      val char = BluetoothGattCharacteristic(
        UMRAH_GATT_CHAR_UUID,
        BluetoothGattCharacteristic.PROPERTY_READ or BluetoothGattCharacteristic.PROPERTY_WRITE or
          BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE or BluetoothGattCharacteristic.PROPERTY_NOTIFY,
        BluetoothGattCharacteristic.PERMISSION_READ or BluetoothGattCharacteristic.PERMISSION_WRITE
      )
      char.addDescriptor(BluetoothGattDescriptor(CCCD_UUID, BluetoothGattDescriptor.PERMISSION_READ or BluetoothGattDescriptor.PERMISSION_WRITE))
      service.addCharacteristic(char)
      server.addService(service)
      gattServer = server
      gattCharacteristic = char
      clearError("ble_gatt")
    } catch (e: Exception) {
      reportError("ble_gatt", "GATT server failed: ${e.message ?: e.javaClass.simpleName}")
    }
  }

  // ---------------------------------------------------------------- GATT client (central)
  @SuppressLint("MissingPermission")
  private fun maybeConnectGatt(device: BluetoothDevice, sameGroup: Boolean) {
    val address = device.address ?: return
    if (!running || !canBleConnect()) return
    if (clientLinks.containsKey(address) || serverSubscribers.containsKey(address)) return
    val now = System.currentTimeMillis()
    if ((clientBackoffUntil[address] ?: 0L) > now) return

    if (!sameGroup && foreignClientCount() >= MAX_FOREIGN_GATT_CLIENT_LINKS) {
      // Evict the oldest foreign client idle for > 60 s so a new nearby group can be bridged.
      val oldestIdleForeign = clientIsSameGroup.entries
        .filter { !it.value }
        .mapNotNull { entry ->
          val addr = entry.key
          val lastRx = clientLastRxMs[addr] ?: clientConnectingSince[addr] ?: 0L
          if (now - lastRx > FOREIGN_CLIENT_IDLE_EVICT_MS) addr to lastRx else null
        }
        .minByOrNull { it.second }
        ?.first
      if (oldestIdleForeign != null) dropClient(oldestIdleForeign, false)
      else return
    }
    if (clientLinks.size >= MAX_GATT_CLIENT_LINKS) {
      if (!sameGroup) return
      // Own-group priority: evict one foreign client link if all 7 slots are full.
      val foreignAddr = clientIsSameGroup.entries.firstOrNull { !it.value }?.key ?: return
      dropClient(foreignAddr, false)
    }
    if (clientBackoffUntil.size > MAX_TRACKED_BACKOFFS) {
      clientBackoffUntil.entries.removeIf { it.value <= now }
      if (clientBackoffUntil.size > MAX_TRACKED_BACKOFFS) {
        clientBackoffUntil.clear()
        clientFailures.clear()
      }
    }
    clientBackoffUntil[address] = now + 15_000L // never two connect attempts in parallel for one address
    val c = ctx() ?: return
    main.post {
      try {
        if (!running || clientLinks.containsKey(address) || clientLinks.size >= MAX_GATT_CLIENT_LINKS) return@post
        val connectTs = System.currentTimeMillis()
        val traceGeneration = if (p05Tracing()) p05GattGeneration.incrementAndGet() else 0L
        val clientCallback = clientCallback(traceGeneration)
        val gatt = if (
          Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
          dutyCycleMode == "max_range" &&
          btManager?.adapter?.isLeCodedPhySupported == true &&
          !longRange.isDense(liveNeighbourCount())
        ) {
          val phyMask = BluetoothDevice.PHY_LE_1M_MASK or BluetoothDevice.PHY_LE_CODED_MASK
          device.connectGatt(c, false, clientCallback, BluetoothDevice.TRANSPORT_LE, phyMask)
        } else {
          device.connectGatt(c, false, clientCallback, BluetoothDevice.TRANSPORT_LE)
        } ?: return@post
        if (clientLinks.putIfAbsent(address, ClientLink(address, gatt, traceGeneration)) == null) {
          if (traceGeneration != 0L) p05GattLink("client-installed", null, traceGeneration, p05GattPeerAlias(address))
          clientIsSameGroup[address] = sameGroup
          clientConnectingSince[address] = connectTs
          clientLastRxMs[address] = connectTs
        }
      } catch (e: Exception) {
        reportError("ble_gatt", "GATT connect failed: ${e.message ?: e.javaClass.simpleName}")
      }
    }
  }

  @SuppressLint("MissingPermission")
  private fun dropClient(address: String, failed: Boolean, expected: ClientLink? = null) {
    val link = if (expected == null) clientLinks.remove(address) else {
      if (!clientLinks.remove(address, expected)) return
      expected
    }
    clientIsSameGroup.remove(address)
    clientConnectingSince.remove(address)
    clientLastRxMs.remove(address)
    if (link != null) closeGattClient(link)
    if (link?.ready == true) emitPeerState(address, "disconnected", "ble")
    val n = if (failed) (clientFailures[address] ?: 0) + 1 else 0
    clientFailures[address] = n
    // Back-off: 3 s, 6 s, 12 s … max 60 s before the next scan result may reconnect.
    clientBackoffUntil[address] = System.currentTimeMillis() + minOf(60_000L, 3_000L shl minOf(n, 5))
  }

  @SuppressLint("MissingPermission")
  private fun closeGattClient(link: ClientLink) {
    p05GattLink("client-close-start", null, link.traceGeneration)
    try { link.gatt.disconnect() } catch (_: Exception) {}
    try { link.gatt.close() } catch (_: Exception) {}
    p05GattLink("client-retired", null, link.traceGeneration)
    link.writeGate.retire()
  }

  private fun noteClientRx(address: String) {
    clientLastRxMs[address] = System.currentTimeMillis()
  }

  private fun clientCallback(traceGeneration: Long) = object : BluetoothGattCallback() {
    @SuppressLint("MissingPermission")
    override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
      // connectGatt is also installed on main. Delayed callbacks may belong to a retired instance.
      main.post {
        val address = gatt.device.address
        val link = clientLinks[address]
        p05GattLink("client-state", null, traceGeneration, "$status:$newState:${link?.gatt === gatt}")
        if (link == null || link.gatt !== gatt) {
          try { gatt.close() } catch (_: Exception) {}
          return@post
        }
        if (newState == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
          try { if (!gatt.requestMtu(GATT_TARGET_MTU)) gatt.discoverServices() } catch (_: Exception) { dropClient(address, true, link) }
        } else {
          dropClient(address, status != BluetoothGatt.GATT_SUCCESS || !link.ready, link)
        }
      }
    }
    @SuppressLint("MissingPermission")
    override fun onMtuChanged(gatt: BluetoothGatt, mtu: Int, status: Int) {
      val link = clientLinks[gatt.device.address] ?: return
      if (link.gatt !== gatt) return
      noteClientRx(gatt.device.address)
      link.mtu = if (status == BluetoothGatt.GATT_SUCCESS) mtu else 23
      try { gatt.discoverServices() } catch (_: Exception) { dropClient(link.address, true, link) }
    }
    @SuppressLint("MissingPermission")
    override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
      val link = clientLinks[gatt.device.address] ?: return
      if (link.gatt !== gatt) return
      val char = gatt.getService(UMRAH_SERVICE_UUID.uuid)?.getCharacteristic(UMRAH_GATT_CHAR_UUID)
      if (status != BluetoothGatt.GATT_SUCCESS || char == null) { try { gatt.disconnect() } catch (_: Exception) {}; dropClient(link.address, true, link); return }
      link.char = char
      try {
        if (!gatt.setCharacteristicNotification(char, true)) { try { gatt.disconnect() } catch (_: Exception) {}; dropClient(link.address, true, link); return }
        val cccd = char.getDescriptor(CCCD_UUID)
        // 1.4.0 / 11.9.0 (audit P0-2): a characteristic that notifies but has no CCCD has no return path: reconnect instead of "ready".
        if (cccd == null && (char.properties and (BluetoothGattCharacteristic.PROPERTY_NOTIFY or BluetoothGattCharacteristic.PROPERTY_INDICATE)) != 0) { try { gatt.disconnect() } catch (_: Exception) {}; dropClient(link.address, true, link); return }
        if (cccd == null) { link.ready = true; clientConnectingSince.remove(link.address); noteClientRx(link.address); clientFailures.remove(link.address); emitPeerState(link.address, "connected", "ble"); longRange.requestPreferredCodedPhy(gatt, btManager?.adapter, dutyCycleMode, liveNeighbourCount()); return }
        if (!writeCccd(gatt, cccd)) { try { gatt.disconnect() } catch (_: Exception) {}; dropClient(link.address, true, link) }
      } catch (_: Exception) { dropClient(link.address, true, link) }
    }
    @SuppressLint("MissingPermission")
    private fun writeCccd(gatt: BluetoothGatt, cccd: BluetoothGattDescriptor): Boolean {
      return if (Build.VERSION.SDK_INT >= 33) {
        gatt.writeDescriptor(cccd, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE) == 0 // BluetoothStatusCodes.SUCCESS
      } else {
        @Suppress("DEPRECATION")
        cccd.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
        @Suppress("DEPRECATION")
        gatt.writeDescriptor(cccd)
      }
    }
    override fun onDescriptorWrite(gatt: BluetoothGatt, descriptor: BluetoothGattDescriptor, status: Int) {
      val link = clientLinks[gatt.device.address] ?: return
      if (link.gatt === gatt && descriptor.uuid == CCCD_UUID && !link.ready) {
        if (status != BluetoothGatt.GATT_SUCCESS) {
          // 1.4.0 / 11.9.0 (audit P0-2): the subscription failed, so notifications (receipts, accepts) would never come back.
          // Write it once more; if that fails too, drop the link so it is rebuilt with back-off.
          val tries = (cccdTries[link.address] ?: 0) + 1
          cccdTries[link.address] = tries
          val retried = tries <= 1 && (try { writeCccd(gatt, descriptor) } catch (_: Exception) { false })
          if (!retried) { cccdTries.remove(link.address); try { gatt.disconnect() } catch (_: Exception) {}; dropClient(link.address, true, link) }
          return
        }
        cccdTries.remove(link.address)
        link.ready = true
        p05GattLink("client-native-ready", null, traceGeneration)
        clientConnectingSince.remove(link.address)
        noteClientRx(link.address)
        clientFailures.remove(link.address)
        emitPeerState(link.address, "connected", "ble")
        longRange.requestPreferredCodedPhy(gatt, btManager?.adapter, dutyCycleMode, liveNeighbourCount())
      }
    }
    override fun onCharacteristicWrite(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, status: Int) {
      val l = clientLinks[gatt.device.address]
      p05GattLink("write-callback", null, traceGeneration, "$status:${l?.gatt === gatt}")
      if (l == null || l.gatt !== gatt) return
      noteClientRx(gatt.device.address)
      l.writeGate.release()
      // 1.4.0 / 11.9.0 (audit P0-3): a failed write is a broken link: rebuild it instead of trusting it.
      if (status != BluetoothGatt.GATT_SUCCESS) {
        val n = (clientFailures[gatt.device.address] ?: 0) + 1
        clientFailures[gatt.device.address] = n
        if (n >= 4) dropClient(l.address, true, l)
      }
    }
    @Deprecated("API < 33 path")
    override fun onCharacteristicChanged(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
      if (Build.VERSION.SDK_INT >= 33) return
      @Suppress("DEPRECATION")
      val v = characteristic.value ?: return
      noteClientRx(gatt.device.address)
      if (v.size >= GATT_HEADER_BYTES) handleGattChunk("c:${gatt.device.address}", gatt.device.address, v, traceGeneration)
    }
    override fun onCharacteristicChanged(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, value: ByteArray) {
      noteClientRx(gatt.device.address)
      if (value.size >= GATT_HEADER_BYTES) handleGattChunk("c:${gatt.device.address}", gatt.device.address, value, traceGeneration)
    }
  }

  // ---------------------------------------------------------------- GATT framing
  private fun gattFrames(envelope: ByteArray, mtu: Int): List<ByteArray> {
    val body = maxOf(14, minOf(509, mtu - 3) - GATT_HEADER_BYTES)
    val total = maxOf(1, (envelope.size + body - 1) / body)
    val msgId = msgIdCounter.incrementAndGet() and 0xFFFF
    return (0 until total).map { seq ->
      val start = seq * body
      val end = minOf(envelope.size, start + body)
      val frame = ByteArray(GATT_HEADER_BYTES + (end - start))
      frame[0] = ((msgId shr 8) and 0xFF).toByte(); frame[1] = (msgId and 0xFF).toByte()
      frame[2] = ((seq shr 8) and 0xFF).toByte(); frame[3] = (seq and 0xFF).toByte()
      frame[4] = ((total shr 8) and 0xFF).toByte(); frame[5] = (total and 0xFF).toByte()
      System.arraycopy(envelope, start, frame, GATT_HEADER_BYTES, end - start)
      frame
    }
  }

  /**
   * Emulator probes can join an actual native fragment across devices without peer
   * addresses or content. The 16-bit GATT message ID alone is not globally unique.
   */
  private fun p05GattLink(stage: String, frameId: String?, generation: Long, detail: String = "-") {
    if (generation != 0L) Log.i("SmartPathP05Ble", "stage=$stage frame=${frameId ?: "-"} gen=$generation detail=$detail")
  }

  private fun p05GattFragment(stage: String, frameId: String?, chunk: ByteArray, detail: String, generation: Long = 0L) {
    if (!p05Tracing()) return
    val msg = ((chunk[0].toInt() and 0xFF) shl 8) or (chunk[1].toInt() and 0xFF)
    val seq = ((chunk[2].toInt() and 0xFF) shl 8) or (chunk[3].toInt() and 0xFF)
    val total = ((chunk[4].toInt() and 0xFF) shl 8) or (chunk[5].toInt() and 0xFF)
    val key = java.security.MessageDigest.getInstance("SHA-256").digest(chunk)
      .take(12).joinToString("") { "%02x".format(it.toInt() and 0xFF) }
    Log.i("SmartPathP05Ble", "stage=$stage frame=${frameId ?: "-"} msg=$msg seq=$seq total=$total key=$key gen=$generation detail=$detail")
  }

  private fun handleGattChunk(linkKey: String, peerAddress: String, chunk: ByteArray, traceGeneration: Long = 0L) {
    p05GattFragment(if (linkKey.startsWith("s:")) "rx-write" else "rx-notify", null, chunk, "-", traceGeneration)
    val now = System.currentTimeMillis()
    gattReassembly.entries.removeIf { now - it.value.createdAtMs > STALE_CHUNK_TTL_MS }
    val msgId = ((chunk[0].toInt() and 0xFF) shl 8) or (chunk[1].toInt() and 0xFF)
    val seq = ((chunk[2].toInt() and 0xFF) shl 8) or (chunk[3].toInt() and 0xFF)
    val total = ((chunk[4].toInt() and 0xFF) shl 8) or (chunk[5].toInt() and 0xFF)
    if (total <= 0 || total > 4096 || seq >= total) return
    // v10.1: keyed by link + msgId (v10 used msgId only, so two phones' messages could mix).
    val key = "$linkKey:$msgId"
    if (!gattReassembly.containsKey(key)) {
      // 1.4.0 / 11.9.0 (audit P0-5): bounded number of unfinished assemblies, per link and in total (oldest dropped first).
      val mine = gattReassembly.keys.count { it.startsWith("$linkKey:") }
      if (mine >= MAX_GATT_ASSEMBLIES_PER_LINK || gattReassembly.size >= MAX_GATT_ASSEMBLIES_TOTAL) {
        val oldest = gattReassembly.entries.filter { mine < MAX_GATT_ASSEMBLIES_PER_LINK || it.key.startsWith("$linkKey:") }.minByOrNull { it.value.createdAtMs }
        if (oldest != null) gattReassembly.remove(oldest.key) else return
      }
    }
    val bucket = gattReassembly.computeIfAbsent(key) { ReassemblyBucket(arrayOfNulls(total)) }
    if (bucket.slots.size != total) { gattReassembly.remove(key); return }
    synchronized(bucket) {
      bucket.slots[seq] = chunk.copyOfRange(GATT_HEADER_BYTES, chunk.size)
      if (!bucket.slots.all { it != null }) return
    }
    gattReassembly.remove(key)
    val out = ByteArrayOutputStream()
    bucket.slots.forEach { part -> if (part != null) out.write(part) }
    emitEnvelope(peerAddress, out.toByteArray(), "ble")
  }

  private fun p05GattPeerAlias(address: String): String {
    val digest = java.security.MessageDigest.getInstance("SHA-256")
    digest.update(p05GattPeerSalt)
    return digest.digest(address.toByteArray(Charsets.UTF_8)).take(8).joinToString("") { "%02x".format(it.toInt() and 0xff) }
  }

  private fun submitGattJob(kind: String, frameId: String?, envelope: ByteArray, task: () -> Unit) {
    if (!p05Tracing()) {
      bleTxExecutor.execute(task)
      return
    }
    val digest = if (frameId == null) "-" else java.security.MessageDigest.getInstance("SHA-256")
      .digest(envelope).joinToString("") { "%02x".format(it.toInt() and 0xff) }
    synchronized(p05GattJobLock) {
      val job = ++p05GattJobs
      val ahead = p05GattWaiting++
      Log.i("SmartPathP05Ble", "stage=worker-queued frame=${frameId ?: "-"} job=$job kind=$kind ahead=$ahead digest=$digest")
      bleTxExecutor.execute {
        synchronized(p05GattJobLock) {
          p05GattWaiting--
          Log.i("SmartPathP05Ble", "stage=worker-acquired frame=${frameId ?: "-"} job=$job kind=$kind waiting=$p05GattWaiting")
        }
        try { task() } finally {
          Log.i("SmartPathP05Ble", "stage=worker-finished frame=${frameId ?: "-"} job=$job kind=$kind")
        }
      }
    }
  }

  @SuppressLint("MissingPermission")
  private fun gattNotifyAll(envelope: ByteArray, only: String? = null, frameId: String? = null): Int {
    val char = gattCharacteristic ?: return 0
    val server = gattServer ?: return 0
    val devices = serverSubscribers.values.filter { only == null || it.address == only }
    p05Wire("ble-notify-targets", frameId, detail = devices.size.toString())
    if (devices.isEmpty() || envelope.size > GATT_MAX_ENVELOPE) return 0
    submitGattJob("notify", frameId, envelope) {
      for (dev in devices) {
        val mtu = serverMtu[dev.address] ?: 23
        for (frame in gattFrames(envelope, mtu)) {
          var acquired = false
          try {
            acquired = notifySem.tryAcquire(400, TimeUnit.MILLISECONDS)
            // A missing callback historically allows a fresh submission after the wait. Only
            // return a semaphore permit on rejection when this worker actually acquired it.
            if (frameId != null) p05GattFragment("notify-try", frameId, frame, if (acquired) "permit" else "timeout")
            val ok = GattFragmentSubmit.withRetry({
              if (serverSubscribers[dev.address] !== dev || gattServer !== server) return@withRetry false
              if (Build.VERSION.SDK_INT >= 33) {
                server.notifyCharacteristicChanged(dev, char, false, frame) == BluetoothStatusCodes.SUCCESS
              } else {
                @Suppress("DEPRECATION")
                char.value = frame
                @Suppress("DEPRECATION")
                server.notifyCharacteristicChanged(dev, char, false)
              }
            }, { Thread.sleep(20) })
            if (frameId != null) p05GattFragment("notify-result", frameId, frame, if (ok) "accepted" else "rejected")
            if (!ok) {
              if (acquired) notifySem.release()
              reportError("ble_gatt", "GATT notify fragment rejected; stopped envelope")
              break
            }
          } catch (e: Exception) {
            if (frameId != null) p05GattFragment("notify-result", frameId, frame, "exception")
            if (acquired) notifySem.release()
            if (e is InterruptedException) Thread.currentThread().interrupt()
            reportError("ble_gatt", "GATT notify fragment failed: ${e.javaClass.simpleName}")
            break
          }
        }
      }
    }
    return devices.size
  }

  @SuppressLint("MissingPermission")
  private fun gattWriteAll(envelope: ByteArray, only: String? = null, frameId: String? = null): Int {
    val links = clientLinks.values.filter { it.ready && !it.writeGate.isExpired && it.char != null && (only == null || it.address == only) }
    p05Wire("ble-write-targets", frameId, detail = links.size.toString())
    if (links.isEmpty() || envelope.size > GATT_MAX_ENVELOPE) return 0
    links.forEach { p05GattLink("write-queued", frameId, it.traceGeneration) }
    submitGattJob("write", frameId, envelope) {
      for (link in links) {
        p05GattLink("write-dequeued", frameId, link.traceGeneration)
        val char = link.char ?: continue
        for (frame in gattFrames(envelope, link.mtu)) {
          if (!link.ready || link.writeGate.isExpired || clientLinks[link.address] !== link) {
            if (link.traceGeneration != 0L) p05GattFragment("write-skipped", frameId, frame,
              "${link.ready}:${link.writeGate.isExpired}:${clientLinks[link.address] === link}", link.traceGeneration)
            break
          }
          var acquired = false
          try {
            acquired = link.writeGate.acquire(2_000)
            if (!acquired) {
              // Close an owned stalled link on this worker before it starts another write.
              // A disconnect may also have retired the gate and woken this acquisition.
              val timedOut = clientLinks[link.address] === link
              if (link.traceGeneration != 0L) p05GattFragment("write-stalled", frameId, frame,
                if (timedOut) "timeout" else "retired", link.traceGeneration)
              if (timedOut) dropClient(link.address, true, link)
              break
            }
            if (link.traceGeneration != 0L) p05GattFragment("write-try", frameId, frame, "permit", link.traceGeneration)
            var sdkAttempt = 0
            val ok = GattFragmentSubmit.withRetry({
              if (!link.ready || link.writeGate.isExpired || clientLinks[link.address] !== link) return@withRetry false
              sdkAttempt++
              if (link.traceGeneration != 0L) p05GattFragment("write-sdk-start", frameId, frame, "attempt:$sdkAttempt", link.traceGeneration)
              if (Build.VERSION.SDK_INT >= 33) {
                val status = link.gatt.writeCharacteristic(char, frame, BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT)
                if (link.traceGeneration != 0L) p05GattFragment("write-sdk-result", frameId, frame, "$sdkAttempt:$status", link.traceGeneration)
                status == BluetoothStatusCodes.SUCCESS
              } else {
                @Suppress("DEPRECATION")
                char.writeType = BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
                @Suppress("DEPRECATION")
                char.value = frame
                @Suppress("DEPRECATION")
                val accepted = link.gatt.writeCharacteristic(char)
                if (link.traceGeneration != 0L) p05GattFragment("write-sdk-result", frameId, frame, "$sdkAttempt:$accepted", link.traceGeneration)
                accepted
              }
            }, { Thread.sleep(30) })
            if (link.traceGeneration != 0L) p05GattFragment("write-result", frameId, frame, if (ok) "accepted" else "rejected", link.traceGeneration)
            if (!ok) {
              if (acquired) link.writeGate.release()
              reportError("ble_gatt", "GATT write fragment rejected; stopped envelope")
              break
            }
          } catch (e: Exception) {
            if (link.traceGeneration != 0L) p05GattFragment("write-result", frameId, frame, "exception", link.traceGeneration)
            if (acquired) link.writeGate.release()
            if (e is InterruptedException) Thread.currentThread().interrupt()
            reportError("ble_gatt", "GATT write fragment failed: ${e.javaClass.simpleName}")
            break
          }
        }
      }
    }
    return links.size
  }

  // ---------------------------------------------------------------- UMC1 big-envelope chunking (Nearby / UDP)
  private class BigBucket(val total: Int, val createdMs: Long) { val parts = arrayOfNulls<ByteArray>(total); var have = 0; var bytes = 0 }
  private val bigBuckets = ConcurrentHashMap<String, BigBucket>()
  // QA18: assemblies finished in the last 10 s. A private range is sent twice (gap repair), so the second
  // copy's parts must not open a new assembly that could never finish and would crowd out real ones.
  private val doneBuckets = ConcurrentHashMap<String, Long>()

  private fun isChunkFrame(b: ByteArray): Boolean =
    b.size > CHUNK_HEADER && b[0] == 0x55.toByte() && b[1] == 0x4D.toByte() && b[2] == 0x43.toByte() && b[3] == 0x31.toByte()

  private fun splitEnvelope(envelope: ByteArray, maxPart: Int): List<ByteArray> {
    if (envelope.size <= maxPart) return listOf(envelope)
    val msgId = bigMsgCounter.incrementAndGet() and 0xFFFF
    val body = maxPart - CHUNK_HEADER
    val total = (envelope.size + body - 1) / body
    return (0 until total).map { seq ->
      val start = seq * body
      val end = minOf(envelope.size, start + body)
      val f = ByteArray(CHUNK_HEADER + (end - start))
      f[0] = 0x55; f[1] = 0x4D; f[2] = 0x43; f[3] = 0x31
      f[4] = ((msgId shr 8) and 0xFF).toByte(); f[5] = (msgId and 0xFF).toByte()
      f[6] = ((seq shr 8) and 0xFF).toByte(); f[7] = (seq and 0xFF).toByte()
      f[8] = ((total shr 8) and 0xFF).toByte(); f[9] = (total and 0xFF).toByte()
      System.arraycopy(envelope, start, f, CHUNK_HEADER, end - start)
      f
    }
  }

  /** Returns the full envelope once all parts arrived, the input itself if not chunked, or null while waiting. */
  private fun reassemble(source: String, b: ByteArray): ByteArray? {
    if (!isChunkFrame(b)) return b
    val now = System.currentTimeMillis()
    bigBuckets.entries.removeIf { now - it.value.createdMs > 60_000 }
    val msgId = ((b[4].toInt() and 0xFF) shl 8) or (b[5].toInt() and 0xFF)
    val seq = ((b[6].toInt() and 0xFF) shl 8) or (b[7].toInt() and 0xFF)
    val total = ((b[8].toInt() and 0xFF) shl 8) or (b[9].toInt() and 0xFF)
    if (total <= 0 || total > MAX_NEARBY_CHUNKS || seq >= total) return null
    val key = "$source:$msgId"
    doneBuckets.entries.removeIf { now - it.value > 10_000 }
    if (doneBuckets.containsKey(key)) return null
    if (!bigBuckets.containsKey(key)) {
      // 1.4.0 / 11.9.0 (audit P0-5): bound unfinished assemblies per source and in total (oldest dropped first).
      val mine = bigBuckets.keys.count { it.startsWith("$source:") }
      if (mine >= MAX_NEARBY_ASSEMBLIES_PER_SOURCE || bigBuckets.size >= MAX_NEARBY_ASSEMBLIES_TOTAL) {
        val oldest = bigBuckets.entries.filter { mine < MAX_NEARBY_ASSEMBLIES_PER_SOURCE || it.key.startsWith("$source:") }.minByOrNull { it.value.createdMs }
        if (oldest != null) bigBuckets.remove(oldest.key) else return null
      }
    }
    val bucket = bigBuckets.getOrPut(key) { BigBucket(total, now) }
    if (bucket.total != total) return null
    synchronized(bucket) {
      if (bucket.parts[seq] == null) {
        bucket.bytes += b.size - CHUNK_HEADER
        if (bucket.bytes > MAX_NEARBY_ASSEMBLY_BYTES) { bigBuckets.remove(key); return null }
        bucket.parts[seq] = b.copyOfRange(CHUNK_HEADER, b.size); bucket.have++
      }
      if (bucket.have < total) return null
    }
    bigBuckets.remove(key)
    if (doneBuckets.size < 256) doneBuckets[key] = now
    val out = ByteArrayOutputStream()
    bucket.parts.forEach { out.write(it!!) }
    return out.toByteArray()
  }

  private fun p05Tracing(): Boolean =
    BuildConfig.P05_FRAME_TRACE && (Build.HARDWARE == "ranchu" || Build.HARDWARE == "goldfish")

  private fun p05FrameId(channel: String, data: String): String? {
    if (!p05Tracing() || channel != "mesh" || data.length !in 1..8192) return null
    return try {
      val id = JSONObject(String(Base64.decode(data, Base64.DEFAULT), Charsets.UTF_8)).optString("id")
      id.takeIf { it.length in listOf(24,48) && it.all { digit -> digit in "0123456789abcdef" } }
    } catch (_: Exception) { null }
  }

  private fun p05Wire(stage: String, frame: String?, payload: Long? = null, detail: String = "-") {
    if (frame != null) Log.i("SmartPathP05Frame", "stage=$stage frame=$frame payload=${payload ?: "-"} detail=$detail")
  }

  private fun emitEnvelope(peerId: String, bytes: ByteArray, transport: String, ingressToken: String? = null) {
    try {
      val json = JSONObject(String(bytes, Charsets.UTF_8))
      val trace = p05FrameId(json.optString("c"), json.optString("d"))
      p05Wire("emit-start", trace, detail = transport)
      sendEvent("onPayloadReceived", mapOf(
        "peerId" to peerId,
        "channel" to json.optString("c", "chat"),
        "ingressToken" to ingressToken,
        "dataBase64" to json.optString("d", ""),
        "transport" to transport,
        "timestampMs" to System.currentTimeMillis()
      ))
      p05Wire("emit-return", trace, detail = transport)
    } catch (_: Exception) {}
  }

  // ---------------------------------------------------------------- Nearby Connections
  private fun memberIdOf(endpointName: String): Int = endpointName.substringAfterLast('#', "").toIntOrNull() ?: 0

  private val nearbyIngress = NearbyIngressSessions()
  private val nearbyFiles = NearbyFileTransfers(
    context = { ctx() },
    client = { connectionsClient },
    endpointFor = { token, binding ->
      if (running && connectionsClient != null) nearbyIngress.endpointFor(token, binding) else null
    },
    emit = { event, body -> sendEvent(event, body) }
  )

  private fun endNearbyIngress(endpoint: String): String? =
    nearbyIngress.end(endpoint)?.also(nearbyFiles::disconnect)

  private fun nearbyPayloadCallback(token: String) = object : PayloadCallback() {
    override fun onPayloadReceived(endpointId: String, payload: Payload) {
      if (payload.type == Payload.Type.FILE) {
        nearbyFiles.received(endpointId, token, payload)
        return
      }
      val owned = nearbyIngress.owns(endpointId, token)
      if (!owned && !p05Tracing()) return
      val bytes = payload.asBytes() ?: return
      if (p05Tracing() && bytes.size in 1..8192 && bytes[0] == '{'.code.toByte()) {
        runCatching {
          val wrapped = JSONObject(String(bytes, Charsets.UTF_8))
          p05Wire(if (owned) "sdk-ingress-owned" else "sdk-ingress-stale",
            p05FrameId(wrapped.optString("c"), wrapped.optString("d")), payload.id)
        }
      }
      if (!owned) return
      val full = reassemble("nb:$token", bytes) ?: return
      emitEnvelope(connectedEndpoints[endpointId] ?: endpointId, full, "nearby", nearbyIngress.liveToken(endpointId, token))
    }
    override fun onPayloadTransferUpdate(endpointId: String, update: PayloadTransferUpdate) {
      if (p05Tracing() && update.status != PayloadTransferUpdate.Status.IN_PROGRESS) {
        Log.i("SmartPathP05Frame", "stage=sdk-transfer-terminal frame=- payload=${update.payloadId} detail=${update.status}")
      }
      nearbyFiles.updated(endpointId, token, update)
      when (update.status) {
        PayloadTransferUpdate.Status.SUCCESS -> {
          nearbyCompletedBytes.addAndGet(update.bytesTransferred.coerceAtLeast(0L))
          nearbyCompletedPayloads.incrementAndGet()
        }
        PayloadTransferUpdate.Status.FAILURE -> nearbyFailedPayloads.incrementAndGet()
        PayloadTransferUpdate.Status.CANCELED -> nearbyCanceledPayloads.incrementAndGet()
      }
    }
  }

  private fun retireUnownedNearby(endpointId: String, reason: String) {
    if (!running || nearbyIngress.activeToken(endpointId) != null) return
    val generation = nearbyGeneration.incrementAndGet()
    if (nearbyRetiring.putIfAbsent(endpointId, generation) != null) return
    pendingNearbyGeneration.remove(endpointId)?.let { releaseNearbyRequest(endpointId, it) }
    nearbyOutgoingGeneration.remove(endpointId)
    nearbyIncoming.expire(endpointId)
    pendingEndpoints.remove(endpointId)
    connectedEndpoints.remove(endpointId)
    nearbyBandwidth.remove(endpointId)
    endNearbyIngress(endpointId)
    nearbyTrace("retire-unowned", generation)
    reportError("nearby", reason)
    // Scope recovery to the failed endpoint. Defer new calls until disconnect callbacks can drain.
    try {
      if (nearbyRadiosReady()) connectionsClient?.disconnectFromEndpoint(endpointId)
    } catch (e: Exception) {
      reportError("nearby", "Endpoint disconnect failed: ${e.message}")
    }
    main.postDelayed({
      if (nearbyRetiring.remove(endpointId, generation)) scheduleNearbyRetry(endpointId)
    }, 750L)
  }

  private fun trackNearbyPending(endpointId: String, name: String, generation: Long) {
    pendingNearbyGeneration[endpointId] = generation
    pendingEndpoints[endpointId] = name
    main.postDelayed({
      if (!pendingNearbyGeneration.remove(endpointId, generation)) return@postDelayed
      releaseNearbyRequest(endpointId, generation)
      nearbyTrace("connection-deadline", generation)
      if (!nearbyIncoming.expire(endpointId)) {
        retireUnownedNearby(endpointId, "Connection attempt expired before a local session was established")
      } else if (nearbyIngress.activeToken(endpointId) == null) {
        // The advertiser listener does not identify individual attempts. Ignore its stale events until
        // the pending attempt terminates or the advertiser is restarted. Outgoing callbacks are separate.
        pendingEndpoints.remove(endpointId)
        endNearbyIngress(endpointId)
        reportError("nearby", "Incoming connection did not finish before its deadline")
        scheduleNearbyRetry(endpointId)
      }
    }, NEARBY_PENDING_STALE_MS)
  }

  private val lifecycleCallback = object : ConnectionLifecycleCallback() {
    override fun onConnectionInitiated(endpointId: String, info: ConnectionInfo) {
      if (!running || !(!nearbyWaitingForRadios && nearbyRadiosReady() && canNearby()) || nearbyRetiring.containsKey(endpointId) ||
        nearbyIngress.activeToken(endpointId) != null) return
      if (info.isIncomingConnection) nearbyOutgoingGeneration.remove(endpointId)
      val generation = nearbyGeneration.incrementAndGet()
      nearbyRequestQueue.initiated(endpointId, generation)
      trackNearbyPending(endpointId, info.endpointName, generation)
      nearbyTrace(if (info.isIncomingConnection) "incoming-initiated" else "outgoing-initiated", generation)
      connectedEndpoints.remove(endpointId)
      endNearbyIngress(endpointId)?.let { emitPeerState(info.endpointName, "disconnected", "nearby", it) }
      val token = nearbyIngress.begin(endpointId, info.rawAuthenticationToken)
      nearbyTrace("accept-start", generation)
      connectionsClient?.acceptConnection(endpointId, nearbyPayloadCallback(token))
        ?.addOnSuccessListener {
          nearbyTrace("accept-submitted", generation)
          releaseNearbyRequest(endpointId, generation)
        }
        ?.addOnFailureListener { e ->
          nearbyTrace("accept-failure", generation, ((e as? com.google.android.gms.common.api.ApiException)?.statusCode ?: 0).toLong())
          if (nearbyIngress.owns(endpointId, token)) {
            reportError("nearby", "Accept failed: ${e.message}")
            retireUnownedNearby(endpointId, "Nearby did not keep the pending acceptance")
          }
        }
    }
    override fun onConnectionResult(endpointId: String, result: ConnectionResolution) {
      if (!running || nearbyRetiring.containsKey(endpointId)) return
      val name = pendingEndpoints.remove(endpointId) ?: discoveredEndpoints[endpointId] ?: endpointId
      val generation = pendingNearbyGeneration.remove(endpointId) ?: 0
      releaseNearbyRequest(endpointId, generation)
      nearbyTrace(if (result.status.isSuccess) "connection-result-ok" else "connection-result-failed",
        generation, result.status.statusCode.toLong())
      if (result.status.isSuccess) {
        val token = nearbyIngress.connected(endpointId)
        if (token == null) {
          retireUnownedNearby(endpointId, "Nearby reported a link without a locally owned session")
          return
        }
        connectedEndpoints[endpointId] = name
        nearbyTrace("link-owned", generation)
        requestAttempts.remove(endpointId)
        clearError("nearby")
        emitPeerState(name, "connected", "nearby", token)
      } else {
        nearbyOutgoingGeneration.remove(endpointId)
        connectedEndpoints.remove(endpointId)
        nearbyBandwidth.remove(endpointId)
        emitPeerState(name, "disconnected", "nearby", endNearbyIngress(endpointId))
        scheduleNearbyRetry(endpointId)
      }
    }
    override fun onBandwidthChanged(endpointId: String, info: BandwidthInfo) {
      if (connectedEndpoints.containsKey(endpointId) || pendingEndpoints.containsKey(endpointId)) {
        nearbyBandwidth[endpointId] = info.quality
        nearbyTrace("bandwidth-changed", detail = info.quality.toLong())
      }
    }
    override fun onDisconnected(endpointId: String) {
      nearbyTrace("disconnected")
      if (nearbyRetiring.containsKey(endpointId)) return
      nearbyOutgoingGeneration.remove(endpointId)
      nearbyBandwidth.remove(endpointId)
      val name = connectedEndpoints.remove(endpointId) ?: endpointId
      pendingEndpoints.remove(endpointId)
      pendingNearbyGeneration.remove(endpointId)?.let { releaseNearbyRequest(endpointId, it) }
      emitPeerState(name, "disconnected", "nearby", endNearbyIngress(endpointId))
      scheduleNearbyRetry(endpointId)
    }
  }

  private fun incomingNearbyCallback(): ConnectionLifecycleCallback {
    val generation = nearbyAdvertiserGeneration.incrementAndGet()
    nearbyTrace("advertiser-listener", generation)
    nearbyIncoming.newAdvertiser()
    return object : ConnectionLifecycleCallback() {
      private fun owns(id: String): Boolean = nearbyIncoming.owns(id, generation)
      override fun onConnectionInitiated(id: String, info: ConnectionInfo) {
        val permitted = running && (!nearbyWaitingForRadios && nearbyRadiosReady() && canNearby()) && info.isIncomingConnection &&
          generation == nearbyAdvertiserGeneration.get() && !nearbyRetiring.containsKey(id) &&
          nearbyIngress.activeToken(id) == null
        if (!nearbyIncoming.begin(id, generation, permitted)) {
          nearbyTrace(if (generation != nearbyAdvertiserGeneration.get()) "incoming-stale-advertiser"
            else if (permitted) "incoming-already-owned" else "incoming-gated", generation)
          return
        }
        nearbyTrace("incoming-owned", generation)
        lifecycleCallback.onConnectionInitiated(id, info)
      }
      override fun onConnectionResult(id: String, result: ConnectionResolution) {
        if (owns(id)) {
          if (!result.status.isSuccess) nearbyIncoming.end(id, generation)
          lifecycleCallback.onConnectionResult(id, result)
        } else if (!result.status.isSuccess) {
          nearbyIncoming.end(id, generation)
        }
      }
      override fun onBandwidthChanged(id: String, info: BandwidthInfo) {
        if (owns(id)) lifecycleCallback.onBandwidthChanged(id, info)
      }
      override fun onDisconnected(id: String) {
        if (nearbyIncoming.end(id, generation)) lifecycleCallback.onDisconnected(id)
      }
    }
  }

  private fun outgoingNearbyCallback(endpointId: String, generation: Long) = object : ConnectionLifecycleCallback() {
    private fun current(id: String): Boolean = id == endpointId && nearbyOutgoingGeneration[id] == generation
    override fun onConnectionInitiated(id: String, info: ConnectionInfo) {
      if (current(id)) lifecycleCallback.onConnectionInitiated(id, info)
    }
    override fun onConnectionResult(id: String, result: ConnectionResolution) {
      if (current(id)) lifecycleCallback.onConnectionResult(id, result)
    }
    override fun onBandwidthChanged(id: String, info: BandwidthInfo) {
      if (current(id)) lifecycleCallback.onBandwidthChanged(id, info)
    }
    override fun onDisconnected(id: String) {
      if (current(id)) lifecycleCallback.onDisconnected(id)
    }
  }

  private fun releaseNearbyRequest(endpointId: String, generation: Long) {
    if (nearbyRequestQueue.release(endpointId, generation)) main.post { drainNearbyRequests() }
  }

  private fun mayRequestNearby(endpointId: String): Boolean =
    discoveredEndpoints.containsKey(endpointId) && !connectedEndpoints.containsKey(endpointId) &&
      !pendingNearbyGeneration.containsKey(endpointId) && !nearbyRetiring.containsKey(endpointId) &&
      !retryScheduled.contains(endpointId)

  private fun requestNearby(endpointId: String) {
    if (!running || !(!nearbyWaitingForRadios && nearbyRadiosReady() && canNearby()) || !mayRequestNearby(endpointId)) return
    if (!nearbyRequestQueue.offer(endpointId)) {
      scheduleNearbyRetry(endpointId)
      return
    }
    drainNearbyRequests()
  }

  private fun drainNearbyRequests() {
    if (!running || !(!nearbyWaitingForRadios && nearbyRadiosReady() && canNearby())) return
    val client = connectionsClient ?: return
    val generation = nearbyGeneration.incrementAndGet()
    val endpointId = nearbyRequestQueue.take(generation) ?: return
    val name = discoveredEndpoints[endpointId]
    if (name == null || !mayRequestNearby(endpointId)) {
      releaseNearbyRequest(endpointId, generation)
      return
    }
    trackNearbyPending(endpointId, name, generation)
    nearbyOutgoingGeneration[endpointId] = generation
    nearbyTrace("request-start", generation)
    client.requestConnection(localPeerName, endpointId, outgoingNearbyCallback(endpointId, generation))
      .addOnSuccessListener { nearbyTrace("request-submitted", generation) }
      .addOnFailureListener { e ->
        nearbyTrace("request-failure", generation, ((e as? com.google.android.gms.common.api.ApiException)?.statusCode ?: 0).toLong())
        if (nearbyOutgoingGeneration[endpointId] != generation ||
          !pendingNearbyGeneration.remove(endpointId, generation)) return@addOnFailureListener
        releaseNearbyRequest(endpointId, generation)
        pendingEndpoints.remove(endpointId)
        val code = (e as? com.google.android.gms.common.api.ApiException)?.statusCode
        if (code == ConnectionsStatusCodes.STATUS_ALREADY_CONNECTED_TO_ENDPOINT) {
          retireUnownedNearby(endpointId, "Nearby reported an existing endpoint without a locally owned session")
        } else {
          nearbyOutgoingGeneration.remove(endpointId, generation)
          scheduleNearbyRetry(endpointId)
        }
      }
  }

  private fun scheduleNearbyRetry(endpointId: String) {
    if (!running || !discoveredEndpoints.containsKey(endpointId)) return
    if (connectedEndpoints.containsKey(endpointId) || !retryScheduled.add(endpointId)) return
    val n = (requestAttempts[endpointId] ?: 0) + 1
    requestAttempts[endpointId] = n
    requestAttemptTimestamps[endpointId] = System.currentTimeMillis()
    // 1.4.0 / 11.9.0: no attempt limit (it gave up after 6 tries and never asked again); capped exponential back-off + jitter.
    val delay = minOf(NEARBY_RETRY_MAX_MS, 1_500L shl minOf(n, 5)) + (0..1_000).random()
    nearbyTrace("request-retry-scheduled", detail = delay)
    main.postDelayed({ retryScheduled.remove(endpointId); requestNearby(endpointId) }, delay)
  }

  private val discoveryCallback = object : EndpointDiscoveryCallback() {
    override fun onEndpointFound(endpointId: String, info: DiscoveredEndpointInfo) {
      if (info.serviceId != NEARBY_SERVICE_ID) return
      discoveredEndpoints[endpointId] = info.endpointName
      requestAttempts.remove(endpointId)
      val remote = memberIdOf(info.endpointName)
      // Tie-breaker: only the lower member id asks first (two phones requesting each other at once is the
      // classic P2P_CLUSTER failure). If two groups happen to share a memberId, break tie by endpoint name.
      val askFirst = nearbyShouldAskFirst(localMemberId, localPeerName, remote, info.endpointName)
      nearbyTrace(if (askFirst) "endpoint-found-preferred" else "endpoint-found-fallback")
      if (askFirst) requestNearby(endpointId)
      else main.postDelayed({ requestNearby(endpointId) }, NEARBY_FALLBACK_MS + (0..3_000).random())
    }
    override fun onEndpointLost(endpointId: String) {
      nearbyTrace("endpoint-lost")
      discoveredEndpoints.remove(endpointId)
      nearbyRequestQueue.lost(endpointId)
      retryScheduled.remove(endpointId)
      requestAttempts.remove(endpointId)
      requestAttemptTimestamps.remove(endpointId)
    }
  }

  // v11.4.2: retry Nearby advertising/discovery on STATUS_RADIO_ERROR (8007) and
  // other transient failures, with a 2s/5s/15s/30s then 60s backoff. Only the
  // Nearby radio is stopped and restarted; BLE / UDP / Wi-Fi are left alone.
  private val nearbyRetryDelaysMs = longArrayOf(2_000L, 5_000L, 15_000L, 30_000L)
  private val nearbyRetrySteadyMs = 60_000L
  private val transientNearbyCodes = setOf(
    ConnectionsStatusCodes.STATUS_RADIO_ERROR, // 8007
    ConnectionsStatusCodes.STATUS_OUT_OF_ORDER_API_CALL,
    8012, // STATUS_ENDPOINT_IO_ERROR
    13, 14, 15, 7,
  )

  private fun nearbyRetryDelayMs(failures: Int): Long {
    val i = (failures - 1).coerceAtLeast(0)
    return if (i < nearbyRetryDelaysMs.size) nearbyRetryDelaysMs[i] else nearbyRetrySteadyMs
  }

  private fun isTransientNearbyFailure(code: Int?, message: String?): Boolean {
    if (code != null && code in transientNearbyCodes) return true
    val msg = message ?: return false
    if (msg.contains("STATUS_RADIO_ERROR") || msg.contains("8007")) return true
    if (msg.contains("STATUS_OUT_OF_ORDER_API_CALL") || msg.contains("STATUS_ENDPOINT_IO_ERROR")) return true
    return false
  }

  private fun nearbyStatusName(message: String?): String {
    val m = Regex("STATUS_[A-Z0-9_]+").find(message ?: "") ?: return ""
    return m.value
  }

  private fun onNearbyStartPartSucceeded() {
    if (nearbyAdvertising && nearbyDiscovering) {
      nearbyStartFailures = 0
      nearbyRestartScheduled = false
      main.removeCallbacks(nearbyRestartRunnable)
      clearError("nearby")
    }
  }

  private fun onNearbyStartPartFailed(part: String, e: Exception) {
    val code = (e as? com.google.android.gms.common.api.ApiException)?.statusCode
    val message = e.message ?: e.javaClass.simpleName
    if (!isTransientNearbyFailure(code, message)) {
      reportError("nearby", "Nearby $part failed: $message")
      return
    }
    recordNearbyStartupRetry(code, nearbyStatusName(message))
  }

  private fun recordNearbyStartupRetry(code: Int?, reason: String) {
    if (!nearbyFailureCountedThisWave) {
      nearbyStartFailures += 1
      nearbyFailureCountedThisWave = true
    }
    reportError("nearby", "nearby_busy_retry:$nearbyStartFailures:${code ?: ""}:$reason")
    scheduleNearbyStartRetry()
  }

  private val nearbyRestartRunnable = Runnable {
    nearbyRestartScheduled = false
    if (!running || !appInForeground) return@Runnable
    retryNearbyStartup()
  }

  private fun scheduleNearbyStartRetry() {
    if (!running || nearbyRestartScheduled) return
    if (!appInForeground) return
    nearbyRestartScheduled = true
    main.postDelayed(nearbyRestartRunnable, nearbyRetryDelayMs(nearbyStartFailures))
  }

  private fun retryNearbyStartup() {
    val c = ctx() ?: return
    nearbyTrace("startup-retry")
    startNearby(c)
  }

  /**
   * §99 step 3 round 2, P0 consent (device run): Google Play services turned Bluetooth AND Wi-Fi ON silently as soon
   * as startAdvertising / startDiscovery ran with either radio off ('[BLUETOOTH_RADIO] Change Bluetooth State to
   * enable', then Wi-Fi), ignoring the user's choice — also from the boot / update resume and on a group switch.
   * play-services-nearby 19.x has no medium restriction in AdvertisingOptions / DiscoveryOptions (only strategy, low
   * power, connection type and disruptive upgrade), so Nearby runs ONLY while both radios are already on. Otherwise it
   * waits; the app shows its honest 'Bluetooth is off' / 'Wi-Fi is off' state, and the only way a radio is turned on is
   * the user's own tap on the system prompt (openBluetoothSettings / openWifiSettings). BLE and LAN are unaffected.
   */
  private fun wifiOn(): Boolean {
    val c = ctx() ?: return false
    return try { (c.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager)?.isWifiEnabled == true } catch (_: Exception) { false }
  }

  private fun nearbyRadiosReady(): Boolean = bluetoothOn() && wifiOn()

  /** A radio was switched off (or was off at start): stop Nearby advertising and discovery so Play services has no
   *  reason to switch it back on. Established links are left alone; they end by themselves with the radio. */
  private fun pauseNearbyForRadios() {
    nearbyWaitingForRadios = true
    nearbyRequestQueue.clear()
    resetNearbyStarts()
    nearbyTrace("radio-park")
    for (id in pendingNearbyGeneration.keys.toList()) {
      if (nearbyIngress.activeToken(id) != null) continue
      pendingNearbyGeneration.remove(id)
      nearbyOutgoingGeneration.remove(id)
      nearbyIncoming.forget(id)
      pendingEndpoints.remove(id)
      endNearbyIngress(id)
    }
    nearbyRestartScheduled = false
    main.removeCallbacks(nearbyRestartRunnable)
    try {
      connectionsClient?.stopAdvertising()
      connectionsClient?.stopDiscovery()
    } catch (_: Exception) {}
    discoveredEndpoints.clear()
    clearError("nearby")
  }

  /** Both radios are on again (the user turned them on): bring back a Nearby start that was held back for them. */
  private fun resumeNearbyIfRadiosReady() {
    if (!running || !nearbyWaitingForRadios || !nearbyRadiosReady() || !canNearby()) return
    val c = ctx() ?: return
    main.postDelayed({ if (running && nearbyWaitingForRadios && nearbyRadiosReady()) startNearby(c) }, 600)
  }

  @Synchronized
  private fun startNearby(c: Context) {
    if (!nearbyRadiosReady()) { pauseNearbyForRadios(); return }
    nearbyWaitingForRadios = false
    if (!running) return
    val client = connectionsClient ?: Nearby.getConnectionsClient(c).also { connectionsClient = it }
    val advertising = nearbyAdvertisingStart.begin()
    val discovery = nearbyDiscoveryStart.begin()
    if (advertising != 0L || discovery != 0L) nearbyFailureCountedThisWave = false
    if (advertising != 0L) {
      nearbyTrace("advertising-start", advertising)
      main.postDelayed({
        if (!nearbyAdvertisingStart.complete(advertising, false)) return@postDelayed
        nearbyTrace("advertising-deadline", advertising)
        nearbyAdvertiserGeneration.incrementAndGet()
        try { client.stopAdvertising() } catch (e: Exception) {
          reportError("nearby", "Unable to stop expired advertising: ${e.message}")
        }
        recordNearbyStartupRetry(null, "advertising-deadline")
      }, NEARBY_START_DEADLINE_MS)
      try {
        client.startAdvertising(localPeerName, NEARBY_SERVICE_ID, incomingNearbyCallback(), longRange.nearbyAdvertisingOptions())
          .addOnCompleteListener { task ->
            if (!nearbyAdvertisingStart.complete(advertising, task.isSuccessful)) return@addOnCompleteListener
            if (!nearbyRadiosReady()) { pauseNearbyForRadios(); return@addOnCompleteListener }
            val e = task.exception
            val code = (e as? com.google.android.gms.common.api.ApiException)?.statusCode ?: 0
            nearbyTrace(if (task.isSuccessful) "advertising-ready" else "advertising-failure", advertising, code.toLong())
            if (task.isSuccessful) {
              onNearbyStartPartSucceeded()
            } else if (code == ConnectionsStatusCodes.STATUS_ALREADY_ADVERTISING) {
              // The SDK has retained a different listener. Restart advertising only to obtain an owned listener.
              nearbyAdvertiserGeneration.incrementAndGet()
              try { client.stopAdvertising() } catch (e: Exception) {
                reportError("nearby", "Unable to clear unowned advertising: ${e.message}")
              }
              recordNearbyStartupRetry(code, "unowned-advertiser")
            } else {
              onNearbyStartPartFailed("advertising", e ?: IllegalStateException("Advertising cancelled"))
            }
          }
      } catch (e: Exception) {
        if (nearbyAdvertisingStart.complete(advertising, false)) onNearbyStartPartFailed("advertising", e)
      }
    }
    if (discovery != 0L) {
      nearbyTrace("discovery-start", discovery)
      main.postDelayed({
        if (!nearbyDiscoveryStart.complete(discovery, false)) return@postDelayed
        nearbyTrace("discovery-deadline", discovery)
        try { client.stopDiscovery() } catch (e: Exception) {
          reportError("nearby", "Unable to stop expired discovery: ${e.message}")
        }
        recordNearbyStartupRetry(null, "discovery-deadline")
      }, NEARBY_START_DEADLINE_MS)
      try {
        client.startDiscovery(NEARBY_SERVICE_ID, discoveryCallback, longRange.nearbyDiscoveryOptions())
          .addOnCompleteListener { task ->
            val e = task.exception
            val code = (e as? com.google.android.gms.common.api.ApiException)?.statusCode ?: 0
            // Discovery always uses the same listener, including an already running discovery.
            val active = task.isSuccessful || code == ConnectionsStatusCodes.STATUS_ALREADY_DISCOVERING
            if (!nearbyDiscoveryStart.complete(discovery, active)) return@addOnCompleteListener
            if (!nearbyRadiosReady()) { pauseNearbyForRadios(); return@addOnCompleteListener }
            nearbyTrace(if (active) "discovery-ready" else "discovery-failure", discovery, code.toLong())
            if (active) onNearbyStartPartSucceeded()
            else onNearbyStartPartFailed("discovery", e ?: IllegalStateException("Discovery cancelled"))
          }
      } catch (e: Exception) {
        if (nearbyDiscoveryStart.complete(discovery, false)) onNearbyStartPartFailed("discovery", e)
      }
    }
  }

  // ---------------------------------------------------------------- LAN / hotspot UDP
  private fun refreshLocalIps(): List<InetAddress> {
    val broadcasts = mutableListOf<InetAddress>()
    val ips = mutableSetOf<String>()
    try {
      val ifaces = NetworkInterface.getNetworkInterfaces()
      while (ifaces != null && ifaces.hasMoreElements()) {
        val ni = ifaces.nextElement()
        if (!ni.isUp || ni.isLoopback) continue
        for (ia in ni.interfaceAddresses) {
          val addr = ia.address
          if (addr is Inet4Address) {
            addr.hostAddress?.let { ips.add(it) }
            ia.broadcast?.let { broadcasts.add(it) }
          }
        }
      }
    } catch (_: Exception) {}
    localIps = ips
    return broadcasts
  }

  private fun currentLocalPeer(peer: InetAddress): Boolean {
    if (peer !is Inet4Address || peer.isMulticastAddress || peer.isLoopbackAddress || peer.isAnyLocalAddress) return false
    return try {
      java.util.Collections.list(NetworkInterface.getNetworkInterfaces()).any { nic ->
        nic.isUp && !nic.isLoopback && nic.interfaceAddresses.any { link ->
          val addr = link.address
          val bits = link.networkPrefixLength.toInt()
          addr is Inet4Address && bits in 1..32 && peer != link.broadcast && peer != addr &&
            (0 until bits).all { i ->
              val mask = 128 shr (i % 8)
              (addr.address[i/8].toInt() and mask) == (peer.address[i/8].toInt() and mask)
            }
        }
      }
    } catch (_: Exception) { false }
  }

  private fun startLanUdpListener() {
    try {
      try { udpSocket?.close() } catch (_: Exception) {}
      val c = ctx()
      if (c != null) {
        try {
          val wifi = c.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
          if (multicastLock == null) multicastLock = wifi?.createMulticastLock("umrah-mesh")?.apply { setReferenceCounted(false) }
          multicastLock?.acquire()
          if (wifiLock == null) {
            val lockMode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
              WifiManager.WIFI_MODE_FULL_LOW_LATENCY
            } else {
              @Suppress("DEPRECATION")
              WifiManager.WIFI_MODE_FULL_HIGH_PERF
            }
            wifiLock = wifi?.createWifiLock(lockMode, "umrah-mesh-wifi")?.apply { setReferenceCounted(false) }
          }
          if (wifiLock?.isHeld == false) wifiLock?.acquire()
        } catch (e: Exception) { reportError("udp", "Wi-Fi lock failed: ${e.message}") }
      }
      refreshLocalIps()
      val sock = DatagramSocket(null as java.net.SocketAddress?).apply {
        reuseAddress = true; broadcast = true
        // A 48 KiB sealed range spans over 130 datagrams. Allow a short receiver scheduling gap.
        runCatching { receiveBufferSize = maxOf(receiveBufferSize, 512 * 1024) }
        bind(InetSocketAddress(LAN_UDP_PORT))
      }
      bindMeshSocket(sock)
      udpSocket = sock
      Thread {
        val buf = ByteArray(65507)
        while (!sock.isClosed) {
          try {
            val pkt = DatagramPacket(buf, buf.size)
            sock.receive(pkt)
            val src = pkt.address?.hostAddress ?: "lan"
            if (src in localIps) continue // our own broadcast echo
            val bytes = pkt.data.copyOfRange(0, pkt.length)
            if (pkt.address is Inet4Address) noteUdpPeer(src)
            if (bytes.size == UDP_PROBE_MAGIC.size && bytes.contentEquals(UDP_PROBE_MAGIC)) { answerUdpProbe(pkt.address); continue }
            val full = reassemble("udp:$src", bytes)
            if (full != null) emitEnvelope(src, full, "lan_udp")
          } catch (_: java.net.SocketException) { break } catch (_: Exception) { /* bad packet: keep listening */ }
        }
      }.apply { isDaemon = true; name = "umrah-udp-rx" }.start()
      clearError("udp")
    } catch (e: Exception) {
      reportError("udp", "LAN listener failed: ${e.message ?: e.javaClass.simpleName}")
    }
  }

  /** Review H02: bind ONLY mesh sockets to the joined offline hotspot (never the whole process). */
  private fun bindMeshSocket(ds: DatagramSocket) {
    try { wifiRange?.meshNetwork()?.bindSocket(ds) } catch (_: Throwable) {}
  }

  private fun noteUdpPeer(ip: String) {
    val now = System.currentTimeMillis()
    udpPeers[ip] = now
    if (udpPeers.size > MAX_UDP_PEERS) {
      udpPeers.entries.sortedBy { it.value }.take(udpPeers.size - MAX_UDP_PEERS).forEach { udpPeers.remove(it.key) }
    }
  }

  private fun answerUdpProbe(addr: InetAddress) {
    val ip = addr.hostAddress ?: return
    val now = System.currentTimeMillis()
    if (now - (udpProbeReplyAt[ip] ?: 0L) < 5_000L) return
    if (udpProbeReplyAt.size >= 128) udpProbeReplyAt.entries.removeIf { now - it.value > 30_000L }
    udpProbeReplyAt[ip] = now
    udpTxExecutor.execute {
      try { DatagramSocket().use { bindMeshSocket(it); it.send(DatagramPacket(UDP_PROBE_MAGIC, UDP_PROBE_MAGIC.size, addr, LAN_UDP_PORT)) } } catch (_: Exception) {}
    }
  }

  private fun liveUdpPeers(): List<InetAddress> {
    val now = System.currentTimeMillis()
    udpPeers.entries.removeIf { now - it.value > UDP_PEER_TTL_MS }
    return udpPeers.keys.mapNotNull { try { InetAddress.getByName(it) } catch (_: Exception) { null } }
  }

  /**
   * Sends the envelope on the LAN. Returns the number of phones heard on LAN UDP lately (they receive it), so the
   * honest link count and the message-info route include a LAN-only link (B3.3 item 14).
   * B3.4 task A (review): a peer counts only when it was heard within UDP_LINK_FRESH_MS and every part of its unicast
   * send succeeded, so a departed peer or a failed send never spends a DTN copy or records 'Sent via nearby phones'.
   * Targets are unchanged.
   * B3.4 review (UmrahP2PBridgeModule.kt:1210): the count is handed to `onCount` when the send has finished. It used to
   * wait at most 1.5 s and count 0 while the datagrams were still being sent, so a large envelope (about 84 parts to
   * about 23 targets, 1 ms apart) or a send queued behind others reported no LAN link and the DTN re-sent it on every
   * flush. Nothing blocks the module queue meanwhile. A send stuck beyond UDP_COUNT_MAX_WAIT_MS counts 0, once (a late
   * result is then ignored).
   */
  private fun udpBroadcast(envelope: ByteArray, frame: String?, onCount: (Int) -> Unit) {
    udpSend(envelope, frame, null, onCount)
  }

  private fun udpSend(envelope: ByteArray, frame: String?, only: String?, onCount: (Int) -> Unit) {
    val now = System.currentTimeMillis()
    val peers = try { liveUdpPeers() } catch (_: Exception) { emptyList() }
    val fresh = HashSet<InetAddress>()
    for (p in peers) {
      val heard = udpPeers[p.hostAddress ?: ""] ?: 0L
      if (now - heard <= UDP_LINK_FRESH_MS) fresh.add(p)
    }
    val settled = AtomicBoolean(false)
    val settle = { n: Int -> if (settled.compareAndSet(false, true)) onCount(n) }
    val stuck = Runnable { p05Wire("udp-deadline", frame); settle(0) }
    main.postDelayed(stuck, UDP_COUNT_MAX_WAIT_MS)
    val task = Runnable {
      var reached = 0
      var localTargets = 0
      try {
        val targets = LinkedHashSet<InetAddress>()
        targets.addAll(refreshLocalIps())
        targets.add(InetAddress.getByName("255.255.255.255"))
        // v11.2: plus unicast to every phone heard on UDP lately (iPhones cannot receive broadcasts).
        targets.addAll(peers)
          if (only != null) {
            // No DNS, broadcast or stale/off-subnet fallback for a private range.
            targets.clear()
            if (udpSocket != null) targets.addAll(fresh.filter { it.hostAddress == only && currentLocalPeer(it) })
          }
        p05Wire("udp-targets", frame, detail = targets.size.toString())
        DatagramSocket().use { ds ->
          bindMeshSocket(ds)
          ds.broadcast = true
          val parts = splitEnvelope(envelope, UDP_MAX_PART)
          val multiPart = parts.size > 1
          for (dst in targets) {
            var allSent = true
            for ((index, part) in parts.withIndex()) {
              try { ds.send(DatagramPacket(part, part.size, dst, LAN_UDP_PORT)) } catch (_: Exception) { allSent = false }
              if (multiPart && (only == null || (index + 1) % 4 == 0)) Thread.sleep(1)
            }
            // QA18 gap repair (private ranges only): resend the same parts once. The receiver keeps the
            // first copy of each part and ignores duplicates, so one lost datagram no longer loses the
            // whole sealed range. Same bytes, same authentication; no new message is created.
            if (only != null && multiPart && allSent) {
              Thread.sleep(8)
              for ((index, part) in parts.withIndex()) {
                try { ds.send(DatagramPacket(part, part.size, dst, LAN_UDP_PORT)) } catch (_: Exception) { break }
                if ((index + 1) % 4 == 0) Thread.sleep(1)
              }
            }
            if (frame != null && allSent) localTargets++
            if (allSent && dst in fresh) reached++
          }
        }
      } catch (_: Exception) {}
      p05Wire("udp-finished", frame, detail = "$localTargets:$reached")
      main.removeCallbacks(stuck)
      settle(reached)
    }
    try {
      udpTxExecutor.execute(task)
    } catch (_: Exception) {
      main.removeCallbacks(stuck)
      settle(0)
    }
  }

  // ---------------------------------------------------------------- Bluetooth on/off
  // Chats requests the initial radio state before startMesh has cached the manager.
  private fun bluetoothOn(): Boolean = try {
    (btManager ?: (ctx()?.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager))?.adapter?.isEnabled == true
  } catch (_: Exception) { false }

  private fun locationOn(): Boolean {
    val c = ctx() ?: return false
    return try {
      val lm = c.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
      if (Build.VERSION.SDK_INT >= 28) lm?.isLocationEnabled == true
      else lm?.isProviderEnabled(LocationManager.GPS_PROVIDER) == true || lm?.isProviderEnabled(LocationManager.NETWORK_PROVIDER) == true
    } catch (_: Exception) { false }
  }

  private val radioWatchdogRunnable = object : Runnable {
    override fun run() {
      if (!running) return
      try {
        val now = System.currentTimeMillis()
        val c = ctx()
        val adapter = btManager?.adapter
        if (adapter != null && adapter.isEnabled) {
          // 1.4.0 / 11.9.0 (audit P0-3): restart only what is down. startBle() reopens the GATT server and drops every phone
          // connected to it, so it runs only when the server itself is gone (Bluetooth was switched off and on).
          if (gattServer == null) startBle()
          else {
            if (!bleScanning) restartBleScan()
            if (!bleAdvertising && bleAdvertiser != null && (advRestarts < ADV_RESTART_FREE_TRIES || now - lastAdvRestartMs > ADV_RESTART_SLOW_MS)) {
              advRestarts++; lastAdvRestartMs = now
              restartBleAdvertise()
            }
            if (bleAdvertising) advRestarts = 0
          }
        }
        for (address in clientLinks.keys.toList()) {
          val link = clientLinks[address] ?: continue
          if (!link.ready) {
            val startedAt = clientConnectingSince[address] ?: now
            if (now - startedAt > GATT_HANDSHAKE_TIMEOUT_MS) dropClient(address, true)
          }
        }
        if (c != null) {
          // Stage 1: not while a Nearby permission is denied (that looped every 45 s); re-checked on every pass.
          // P0 consent: and only while Bluetooth and Wi-Fi are already on (Play services would switch them on).
          if ((!nearbyAdvertising || !nearbyDiscovering) && !nearbyRestartScheduled && appInForeground && canNearby() && nearbyRadiosReady()) startNearby(c)
          if (discoveredEndpoints.isNotEmpty() && nearbyRadiosReady()) {
            // 1.4.0 / 11.9.0: every found-but-unconnected phone is retried (it used to try only the first one).
            for (ep in discoveredEndpoints.keys.toList()) {
              if (connectedEndpoints.containsKey(ep)) continue
              val remote = memberIdOf(discoveredEndpoints[ep] ?: "")
              if (nearbyShouldAskFirst(localMemberId, localPeerName, remote, discoveredEndpoints[ep] ?: "") || (requestAttempts[ep] ?: 0) > 0) requestNearby(ep)
              else scheduleNearbyRetry(ep)
            }
          }
          run {
            val stale = requestAttemptTimestamps.entries.filter { now - it.value > NEARBY_ATTEMPT_STALE_MS }.map { it.key }
            for (ep in stale) {
              requestAttempts.remove(ep)
              requestAttemptTimestamps.remove(ep)
            }
          }
        }
        val sock = udpSocket
        if (sock == null || sock.isClosed) startLanUdpListener()
      } catch (e: Exception) {
        reportError("watchdog", "Radio watchdog check failed: ${e.message ?: e.javaClass.simpleName}")
      } finally {
        if (running) main.postDelayed(this, WATCHDOG_INTERVAL_MS)
      }
    }
  }

  private fun startRadioWatchdog() {
    main.removeCallbacks(radioWatchdogRunnable)
    main.postDelayed(radioWatchdogRunnable, WATCHDOG_INTERVAL_MS)
  }

  private fun startBle() {
    val adapter = btManager?.adapter
    if (adapter == null) { reportError("ble", "This phone has no Bluetooth"); return }
    if (!bluetoothOn()) { reportError("ble", "Bluetooth is off"); return }
    clearError("ble")
    bleScanner = adapter.bluetoothLeScanner
    bleAdvertiser = adapter.bluetoothLeAdvertiser
    if (bleAdvertiser == null) reportError("ble_advertise", "This phone cannot advertise over BLE")
    openGattServer()
    restartBleScan()
    restartBleAdvertise()
  }

  @SuppressLint("MissingPermission")
  private fun stopBle() {
    try { if (canBleScan()) bleScanner?.stopScan(scanCallback) } catch (_: Exception) {}
    try { if (canBleAdvertise()) bleAdvertiser?.stopAdvertising(advertiseCallback) } catch (_: Exception) {}
    try { if (canBleAdvertise()) longRange.stopCodedAdvertising(bleAdvertiser) } catch (_: Exception) {}
    bleScanning = false; bleAdvertising = false
    for (addr in clientLinks.keys.toList()) {
      clientLinks.remove(addr)?.let(::closeGattClient)
    }
    try { gattServer?.close() } catch (_: Exception) {}
    gattServer = null; gattCharacteristic = null
    clientIsSameGroup.clear(); clientConnectingSince.clear(); clientLastRxMs.clear(); serverSubscribers.clear(); serverMtu.clear(); gattReassembly.clear()
  }

  private fun registerBtReceiver(c: Context) {
    if (btReceiver != null) return
    val r = object : BroadcastReceiver() {
      override fun onReceive(context: Context?, intent: Intent?) {
        // P0 consent: Wi-Fi off -> Nearby pauses (never re-enabled by us); Wi-Fi on -> a held-back Nearby resumes.
        if (intent?.action == WifiManager.WIFI_STATE_CHANGED_ACTION) {
          val ws = intent.getIntExtra(WifiManager.EXTRA_WIFI_STATE, WifiManager.WIFI_STATE_UNKNOWN)
          if (ws == WifiManager.WIFI_STATE_DISABLING || ws == WifiManager.WIFI_STATE_DISABLED) { if (running) pauseNearbyForRadios() }
          else if (ws == WifiManager.WIFI_STATE_ENABLED) resumeNearbyIfRadiosReady()
          return
        }
        val state = intent?.getIntExtra(BluetoothAdapter.EXTRA_STATE, BluetoothAdapter.ERROR) ?: return
        if (state == BluetoothAdapter.STATE_ON && running) { main.postDelayed({ if (running) { startBle(); resumeNearbyIfRadiosReady() } }, 600) }
        // P0 consent: stop Nearby while Bluetooth is turning off, so Play services does not switch it back on.
        if ((state == BluetoothAdapter.STATE_TURNING_OFF || state == BluetoothAdapter.STATE_OFF) && running) pauseNearbyForRadios()
        if (state == BluetoothAdapter.STATE_OFF) { stopBle(); reportError("ble", "Bluetooth is off") }
        try { sendEvent("onRadioStateChanged", mapOf("bluetoothOn" to (state == BluetoothAdapter.STATE_ON), "locationOn" to locationOn())) } catch (_: Exception) {}
      }
    }
    try {
      val filter = IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED).apply { addAction(WifiManager.WIFI_STATE_CHANGED_ACTION) }
      ContextCompat.registerReceiver(c, r, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
      btReceiver = r
    } catch (_: Exception) {}
  }

  private fun stopAll() {
    running = false
    try { wifiDirect?.stop() } catch (_: Throwable) {}
    wifiDirect = null
    main.removeCallbacksAndMessages(null)
    ctx()?.let { c ->
      try { UmrahMeshForegroundService.stop(c) } catch (_: Exception) {}
      btReceiver?.let { try { c.unregisterReceiver(it) } catch (_: Exception) {} }
    }
    btReceiver = null
    stopBle()
    try { udpSocket?.close() } catch (_: Exception) {}
    udpSocket = null
    try { if (wifiLock?.isHeld == true) wifiLock?.release() } catch (_: Exception) {}
    wifiLock = null
    try { multicastLock?.let { if (it.isHeld) it.release() } } catch (_: Exception) {}
    multicastLock = null
    resetNearbyStarts()
    nearbyTrace("mesh-stop")
    try { connectionsClient?.stopAdvertising(); connectionsClient?.stopDiscovery(); connectionsClient?.stopAllEndpoints() } catch (_: Exception) {}
    nearbyStartFailures = 0; nearbyRestartScheduled = false; nearbyWaitingForRadios = false
    nearbyBandwidth.clear()
    for ((id, name) in connectedEndpoints) { emitPeerState(name, "disconnected", "nearby", endNearbyIngress(id)) }
    nearbyIngress.clear()
    nearbyFiles.clear()
    connectedEndpoints.clear(); pendingEndpoints.clear(); discoveredEndpoints.clear(); requestAttempts.clear(); requestAttemptTimestamps.clear()
    pendingNearbyGeneration.clear(); nearbyOutgoingGeneration.clear(); nearbyRequestQueue.clear(); nearbyIncoming.clear(); nearbyRetiring.clear(); retryScheduled.clear(); bleFirstSeen.clear()
    clientBackoffUntil.clear(); clientFailures.clear(); clientConnectingSince.clear(); clientLastRxMs.clear()
    // v11.2: Aware stops with the mesh; a leader's hotspot / a joined hotspot is an explicit user action and is
    // stopped only by stopLocalHotspot / leaveLocalHotspot (or when the app process ends).
    try { wifiRange?.setAwareWanted(false, groupHashHex, currentBeaconBytes) } catch (_: Exception) {}
    udpPeers.clear(); udpProbeReplyAt.clear()
  }

  private fun linksSnapshot(): Map<String, Any?> = mapOf(
    "running" to running,
    "nearby" to connectedEndpoints.values.toList(),
    "nearbyBandwidthTiers" to connectedEndpoints.keys.mapNotNull { nearbyBandwidth[it] }.sorted(),
    "nearbyPayloads" to mapOf(
      "completed" to nearbyCompletedPayloads.get(),
      "completedBytes" to nearbyCompletedBytes.get(),
      "failed" to nearbyFailedPayloads.get(),
      "canceled" to nearbyCanceledPayloads.get()
    ),
    "nearbyPending" to pendingEndpoints.size,
    "nearbyDiscovered" to discoveredEndpoints.size,
    "nearbyAdvertising" to nearbyAdvertising,
    "nearbyDiscovering" to nearbyDiscovering,
    "nearbyWaitingForRadios" to nearbyWaitingForRadios,
    "gattServer" to serverSubscribers.keys.toList(),
    "gattClient" to clientLinks.values.filter { it.ready }.map { it.address },
    "bleAdvertising" to bleAdvertising,
    "bleScanning" to bleScanning,
    "udpListening" to (udpSocket?.isClosed == false),
    "multicastLock" to (multicastLock?.isHeld == true),
    "bluetoothOn" to bluetoothOn(),
    "locationOn" to locationOn(),
    "foregroundService" to UmrahMeshForegroundService.isRunning,
    "errors" to HashMap(errors),
    "bleCodedActive" to (longRange.codedAdvertisingActive || longRange.codedScanActive),
    "hotspotActive" to (wifiRange?.hotspotActive == true),
    "hotspotJoined" to (wifiRange?.hotspotJoined == true),
    "wifiAwareActive" to (wifiRange?.wifiAwareActive == true),
    "udpPeers" to udpPeers.size,
    "communityRelayEnabled" to communityRelayEnabled,
    "foreignGattLinks" to foreignClientCount()
  )

  // B3.3 item 10: default-network watch for the volunteer ledger's metered class (read-only, no radio change).
  private var meteredCallback: ConnectivityManager.NetworkCallback? = null
  @Volatile private var meteredSeq = 0L
  @Volatile private var lastMeteredKey: String? = null

  private fun emitNetworkMetered(key: String) {
    if (key == lastMeteredKey) return
    lastMeteredKey = key
    meteredSeq += 1
    try { sendEvent("onNetworkMeteredChanged", mapOf("seq" to meteredSeq)) } catch (_: Exception) {}
  }

  private fun startNetworkMeteredWatch(): Boolean {
    if (meteredCallback != null) return true
    val cm = ctx()?.applicationContext?.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
    val cb = object : ConnectivityManager.NetworkCallback() {
      override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
        // Only the metered capability and the transport matter; signal-strength updates are ignored.
        val transport = when {
          caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
          caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
          caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
          else -> "other"
        }
        emitNetworkMetered("$network|$transport|${caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)}")
      }
      override fun onLost(network: Network) { emitNetworkMetered("lost|$network") }
    }
    return try {
      cm.registerDefaultNetworkCallback(cb)
      meteredCallback = cb
      true
    } catch (_: Exception) {
      false
    }
  }

  private fun stopNetworkMeteredWatch() {
    val cb = meteredCallback ?: return
    meteredCallback = null
    lastMeteredKey = null
    try {
      val cm = ctx()?.applicationContext?.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
      cm?.unregisterNetworkCallback(cb)
    } catch (_: Exception) {}
  }

  // ---------------------------------------------------------------- JS API
  @SuppressLint("MissingPermission")
  override fun definition() = ModuleDefinition {
    Name("UmrahP2PBridge")

    AsyncFunction("offlineChatTranslation") { op: String, from: String, to: String, text: String, promise: Promise ->
      OfflineChatTranslation.run(appContext.reactContext?.packageName, op, from, to, text, promise)
    }

    Function("checkConsentMeshToken") { token: String -> ConsentMeshToken.accepts(token) }
    Events("onBeaconReceived", "onPayloadReceived", "onNearbyFileReceived", "onNearbyFileFailed", "onPeerStateChanged", "onRadioError", "onRadioStateChanged", "onForeignData", "onForeignPeer", "onForeignError", "onNetworkMeteredChanged", "onCallPcm")

    OnDestroy { CallCapture.stop(appContext.reactContext); CallPlayout.stop(); stopNetworkMeteredWatch(); stopAll(); try { wifiRange?.stopAll() } catch (_: Exception) {}; try { foreignLink.stopAll() } catch (_: Exception) {} }

    OnActivityEntersForeground {
      appInForeground = true
      if (running && (!nearbyAdvertising || !nearbyDiscovering) && !nearbyRestartScheduled && nearbyRadiosReady()) {
        scheduleNearbyStartRetry()
      }
    }
    OnActivityEntersBackground {
      appInForeground = false
      nearbyRestartScheduled = false
      main.removeCallbacks(nearbyRestartRunnable)
    }

    // ---- interop: second BLE profile for open foreign meshes (BitChat-protocol, NIP-BE). Inert until started.
    Function("isCommunicationQaEmulator") { Build.HARDWARE == "ranchu" || Build.HARDWARE == "goldfish" }

    Function("logP05Frame") { stage: String, frame: String, detail: String ->
      if (p05Tracing() && stage in setOf("js-frame-parsed", "js-message-submit",
        "rx-enter", "rx-own-check", "rx-own-done", "rx-public-check", "rx-public-pass", "rx-public-reject", "rx-duplicate", "rx-lane", "rx-lane-budget", "rx-lane-known-reject", "rx-courier-budget", "rx-replay-pass", "rx-open-start", "rx-open-done", "rx-dispatch", "rx-v1-start", "rx-v1-first", "rx-v1-done", "rx-v2") &&
        frame.length in listOf(24,48) && frame.all { it in "0123456789abcdef" } &&
        (detail in setOf("nearby", "lan_udp", "ble", "wifi_direct", "wifi_aware", "bt_classic") ||
          (detail.length == 8 && detail.all { it in "0123456789abcdef" }))) {
        p05Wire(stage, frame, detail = detail)
      }
    }

    Function("logCommunicationQa") { stage: String, ref: String, bytes: Int, detail: Int ->
      if (Build.HARDWARE == "ranchu" || Build.HARDWARE == "goldfish") {
        val permitted = setOf("dm_receipt_gap", "p05_retry_due", "p05_retry_actual", "media_offer_submit", "media_direct_ingress", "media_offer_gate", "media_offer_decision", "media_proof_step", "media_proof_ready", "media_seek_step", "media_offer_wake", "dm_queue", "dm_flow", "dm_wire_submit", "dm_wire_received", "dm_courier", "dm_ratchet_wait", "dm_ratchet_ready", "dm_native_start", "dm_public", "dm_public_ack", "dm_received", "dm_persist", "dm_ui_row", "dm_receipt", "media_queue", "media_proof_retry", "media_capture_session", "media_ui_content", "media_offer_deferred","media_offer_verified", "media_route_ready", "media_link_probe", "media_capacity", "media_frame", "media_file", "media_native_bytes", "media_file_submit", "media_ui_open", "media_ui_row", "media_ui_image", "media_persist", "media_receipt", "voice_start", "voice_pcm", "voice_opus", "voice_decode", "photo_encode")
        if (stage in permitted && ref.length == 8 && ref.all { it in "0123456789abcdef" } &&
            bytes in 0..8_388_608 && detail in 0..8_388_608) {
          Log.i("SmartPathCommQA", "stage=$stage ref=$ref bytes=$bytes detail=$detail")
        }
      }
    }

    Function("isForeignBleSupported") { true }
    AsyncFunction("startForeignProfile") { config: Map<String, Any?> ->
      try {
        val id = (config["id"] as? String)?.takeIf { it == "bitchat" || it == "nipbe" } ?: return@AsyncFunction mapOf("ok" to false, "error" to "bad_profile")
        val service = UUID.fromString(config["serviceUuid"] as String)
        val write = UUID.fromString(config["writeCharUuid"] as String)
        val notify = UUID.fromString((config["notifyCharUuid"] as? String) ?: (config["writeCharUuid"] as String))
        val mode = if (config["mode"] == "read_queue") "read_queue" else "notify"
        val sd = (config["serviceDataBase64"] as? String)?.let { Base64.decode(it, Base64.NO_WRAP) }?.takeIf { it.size in 1..20 }
        val maxClients = ((config["maxClients"] as? Number)?.toInt() ?: 4).coerceIn(1, 7)
        foreignLink.start(ForeignProfileConfig(id, service, write, notify, mode, config["advertise"] != false, config["scan"] != false, sd, config["roleByServiceData"] == true, maxClients))
      } catch (e: Exception) {
        mapOf("ok" to false, "error" to (e.message ?: e.javaClass.simpleName))
      }
    }
    AsyncFunction("stopForeignProfile") { id: String -> foreignLink.stop(id) }
    AsyncFunction("writeForeign") { id: String, dataBase64: String, peer: String? ->
      try { foreignLink.write(id, Base64.decode(dataBase64, Base64.NO_WRAP), peer) } catch (_: Exception) { 0 }
    }
    AsyncFunction("getForeignStatus") { foreignLink.snapshot() }

    AsyncFunction("startMesh") { config: Map<String, Any?> ->
      val c = ctx() ?: return@AsyncFunction mapOf("ok" to false, "errors" to mapOf("app" to "No app context"))
      nearbyFiles.prepare(c.applicationContext)
      if (running) stopAll()
      nearbyTrace("mesh-start")
      errors.clear()
      running = true
      nearbyStartFailures = 0
      nearbyRestartScheduled = false
      appInForeground = true
      localPeerName = (config["localPeerId"] as? String) ?: "Pilgrim"
      localMemberId = (config["localMemberId"] as? Number)?.toInt() ?: memberIdOf(localPeerName)
      val hash = ((config["groupHashHex"] as? String) ?: "").padEnd(8, '0')
      groupHashHex = hash.take(8)
      longRange.resetSession()
      groupHash = ByteArray(4) { i -> (hash.substring(i * 2, i * 2 + 2).toIntOrNull(16) ?: 0).toByte() }
      dutyCycleMode = normalizeMode(config["dutyCycleMode"] as? String)
      communityRelayEnabled = (config["communityRelayEnabled"] as? Boolean) ?: false
      (config["beaconPayloadBase64"] as? String)?.let { try { currentBeaconBytes = Base64.decode(it, Base64.DEFAULT) } catch (_: Exception) {} }

      try { UmrahMeshForegroundService.start(c, (config["groupName"] as? String) ?: "", config["fgsTitle"] as? String, config["fgsText"] as? String, config["fgsChannelName"] as? String, config["fgsPausedText"] as? String) }
      catch (e: Exception) { reportError("service", "Background service could not start: ${e.message ?: e.javaClass.simpleName}") }

      btManager = c.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
      registerBtReceiver(c)
      try { startBle() } catch (e: Exception) { reportError("ble", "BLE failed: ${e.message ?: e.javaClass.simpleName}") }
      try { startLanUdpListener() } catch (e: Exception) { reportError("udp", "LAN failed: ${e.message ?: e.javaClass.simpleName}") }
      try { startNearby(c) } catch (e: Exception) { reportError("nearby", "Nearby failed: ${e.message ?: e.javaClass.simpleName}") }
      applyWifiAwareForMode()
      startRadioWatchdog()
      mapOf("ok" to true, "errors" to HashMap(errors))
    }

    AsyncFunction("stopMesh") { stopAll() }
    // v11.5.0 / v1.1.0: relaunch so I18nManager.forceRTL (stored in prefs) takes effect at once.
    AsyncFunction("restartApp") {
      val act = appContext.currentActivity ?: return@AsyncFunction false
      val launch = act.packageManager.getLaunchIntentForPackage(act.packageName) ?: return@AsyncFunction false
      val restart = Intent.makeRestartActivityTask(launch.component)
      act.runOnUiThread {
        act.startActivity(restart)
        Runtime.getRuntime().exit(0)
      }
      true
    }

    // 11.6.0: Play Integrity (classic request). Resolves the token, or null when unavailable (not from Play, no
    // Play services, project not linked yet...). Never throws: the caller treats null as "no attestation".
    AsyncFunction("requestIntegrityToken") { nonce: String, promise: Promise ->
      try {
        val ctx = appContext.reactContext
        if (ctx == null) {
          promise.resolve(null)
        } else {
          com.google.android.play.core.integrity.IntegrityManagerFactory.create(ctx)
            .requestIntegrityToken(
              com.google.android.play.core.integrity.IntegrityTokenRequest.builder().setNonce(nonce).build()
            )
            .addOnSuccessListener { promise.resolve(it.token()) }
            .addOnFailureListener { promise.resolve(null) }
        }
      } catch (_: Throwable) {
        promise.resolve(null)
      }
    }

    AsyncFunction("setDutyCycleMode") { mode: String ->
      dutyCycleMode = normalizeMode(mode)
      if (running && bluetoothOn()) { restartBleScan(); restartBleAdvertise() }
      if (running) applyWifiAwareForMode()
    }

    AsyncFunction("setCommunityRelayEnabled") { enabled: Boolean ->
      communityRelayEnabled = enabled
      if (!enabled) {
        for ((addr, same) in clientIsSameGroup.entries.toList()) {
          if (!same) dropClient(addr, false)
        }
      }
    }

    AsyncFunction("updateBeaconPayload") { payloadBase64: String ->
      try { currentBeaconBytes = Base64.decode(payloadBase64, Base64.DEFAULT) } catch (_: Exception) {}
      if (running && bluetoothOn()) restartBleAdvertise()
      try { wifiRange?.updateAwareBeacon(currentBeaconBytes) } catch (_: Exception) {}
    }

    /** Hands the envelope to every live link. Returns how many phone links it was handed to (UDP not counted). */
    // Discovery uses only tiny opaque probes. Data is unicast to a recently heard, proven endpoint.
    // Only a user-confirmed copy of completed, non-disappearing chat images reaches here.
    AsyncFunction("saveChatPhoto") { data: String, gallery: Boolean ->
      val context = ctx() ?: return@AsyncFunction false
      if (android.os.Build.VERSION.SDK_INT < 29 || data.length !in 4..6_990_508) return@AsyncFunction false
      val resolver = context.contentResolver
      var inserted: android.net.Uri? = null
      try {
        val bytes = android.util.Base64.decode(data, android.util.Base64.NO_WRAP)
        if (bytes.size !in 4..5_242_880 || bytes[0].toInt() != -1 || bytes[1].toInt() != -40 ||
            bytes[bytes.size - 2].toInt() != -1 || bytes.last().toInt() != -39) return@AsyncFunction false
        val bounds = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
        android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outMimeType != "image/jpeg" || bounds.outWidth !in 1..8192 || bounds.outHeight !in 1..8192) return@AsyncFunction false
        val collection = if (gallery) android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI else android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI
        val folder = if (gallery) android.os.Environment.DIRECTORY_PICTURES else android.os.Environment.DIRECTORY_DOWNLOADS
        val values = android.content.ContentValues().apply {
          put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, "Hajj-" + java.util.UUID.randomUUID() + ".jpg")
          put(android.provider.MediaStore.MediaColumns.MIME_TYPE, "image/jpeg")
          put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, folder + "/Hajj")
          put(android.provider.MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val uri = resolver.insert(collection, values) ?: return@AsyncFunction false
        inserted = uri
        val output = resolver.openOutputStream(uri, "w") ?: throw java.io.IOException()
        output.use { it.write(bytes) }
        values.clear()
        values.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 0)
        if (resolver.update(uri, values, null, null) != 1) throw java.io.IOException()
        true
      } catch (_: Exception) {
        inserted?.let { incomplete -> runCatching { resolver.delete(incomplete, null, null) } }
        false
      }
    }


    AsyncFunction("sendPrivateRange") { via: String, target: String, data: String, promise: Promise ->
      val limit = if (target.isEmpty()) 3400 else if (via == "lan_udp") 162000 else 16000
      if (data.length !in 1..limit || target.length > 64) {
        promise.resolve(0)
      } else {
        val bytes = JSONObject().put("c", "private-range-v1").put("d", data).toString().toByteArray(Charsets.UTF_8)
        when (via) {
          "lan_udp" -> udpSend(bytes, null, target.takeIf { it.isNotEmpty() }) { n -> promise.resolve(n) }
          "ble" -> {
            val only = target.takeIf { it.isNotEmpty() }
            val sent = try {
              val count = gattWriteAll(bytes, only)
              if (count != 0 && only != null) count else count + gattNotifyAll(bytes, only)
            } catch (_: Exception) { 0 }
            promise.resolve(sent)
          }
          else -> promise.resolve(0)
        }
      }
    }

    AsyncFunction("broadcastPayload") { channel: String, dataBase64: String, promise: Promise ->
      val envelopeBytes = JSONObject().put("c", channel).put("d", dataBase64).toString().toByteArray(Charsets.UTF_8)
      val p05 = p05FrameId(channel, dataBase64)
      var links = 0
      // B3.4 review: resolves once both the LAN UDP count (when its send has finished) and the other links are known.
      val parts = AtomicInteger(2)
      val total = AtomicInteger(0)
      val finish = { n: Int -> total.addAndGet(n); if (parts.decrementAndGet() == 0) promise.resolve(total.get()) }
      try {
        val ids = connectedEndpoints.keys.toList()
        val client = connectionsClient
        if (ids.isEmpty() || client == null) p05Wire("sdk-unavailable", p05)
        if (ids.isNotEmpty() && client != null) {
          for (part in splitEnvelope(envelopeBytes, NEARBY_MAX_PART)) {
            val payload = Payload.fromBytes(part)
            p05Wire("sdk-submit", p05, payload.id, ids.size.toString())
            val task = client.sendPayload(ids, payload)
            if (p05 != null) task.addOnCompleteListener {
              val status = (it.exception as? com.google.android.gms.common.api.ApiException)?.statusCode ?: -1
              p05Wire(if (it.isSuccessful) "sdk-task-ok" else "sdk-task-failed", p05, payload.id, status.toString())
            }
            task.addOnFailureListener { e -> reportError("nearby", "Send failed: ${e.message}") }
          }
          links += ids.size
        }
      } catch (e: Exception) {
        p05Wire("sdk-submit-exception", p05)
        reportError("nearby", "Send failed: ${e.message ?: e.javaClass.simpleName}")
      }
      try { udpBroadcast(envelopeBytes, p05) { reached -> finish(reached) } } catch (_: Exception) { finish(0) }
      // v11.2.0: live-walkie segments are only useful on fast links; never queue them on the slow BLE GATT path.
      if (channel != "live") {
        try { links += gattNotifyAll(envelopeBytes, frameId = p05) } catch (e: Exception) { reportError("ble_gatt", "Notify failed: ${e.message}") }
        try { links += gattWriteAll(envelopeBytes, frameId = p05) } catch (e: Exception) { reportError("ble_gatt", "Write failed: ${e.message}") }
      }
      try { links += wifiDirect?.broadcast(envelopeBytes) ?: 0 } catch (_: Throwable) {}
      finish(links)
    }

    /** Review H10: hand the envelope to ONE phone (Nearby endpoint name/id, BLE address or Wi-Fi Direct key). */
    AsyncFunction("getNearbyBinding") { token: String -> nearbyIngress.binding(token) }

    // JavaScript authenticates the friend manifest before expectNearbyFile. Native resolves the same live
    // connection on every operation and never treats SDK task/terminal success as an application receipt.
    AsyncFunction("stageNearbyFile") { token: String, binding: String, ciphertext: String, promise: Promise ->
      nearbyFiles.stage(token, binding, ciphertext) { promise.resolve(it) }
    }
    AsyncFunction("expectNearbyFile") { token: String, binding: String, payloadId: String, length: Int, promise: Promise ->
      nearbyFiles.expect(token, binding, payloadId, length) { promise.resolve(it) }
    }
    AsyncFunction("submitNearbyFile") { token: String, binding: String, payloadId: String, promise: Promise ->
      nearbyFiles.submit(token, binding, payloadId) { promise.resolve(it) }
    }
    AsyncFunction("consumeNearbyFile") { token: String, binding: String, payloadId: String, promise: Promise ->
      nearbyFiles.consume(token, binding, payloadId) { promise.resolve(it) }
    }
    AsyncFunction("cancelNearbyFile") { token: String, binding: String, payloadId: String, promise: Promise ->
      nearbyFiles.cancel(token, binding, payloadId) { promise.resolve(it) }
    }

    // Resolve and submit on the same main looper as connection lifecycle callbacks.
    // One BYTES payload only. A successful task signals local handoff.
    AsyncFunction("sendNearbyTokenBytes") { token: String, binding: String, data: String, promise: Promise ->
      main.post {
        val id = nearbyIngress.endpointFor(token, binding)
        val client = connectionsClient
        if (id == null || client == null || !running || data.length !in 1..24000) {
          promise.resolve(0)
        } else {
          val settled = java.util.concurrent.atomic.AtomicBoolean(false)
          val finish = { n: Int -> if (settled.compareAndSet(false, true)) promise.resolve(n) }
          val timeout = Runnable { finish(0) }
          main.postDelayed(timeout, 3000L)
          try {
            val bytes = JSONObject().put("c", "mesh").put("d", data).toString().toByteArray(Charsets.UTF_8)
            client.sendPayload(id, Payload.fromBytes(bytes)).addOnCompleteListener { task ->
              main.removeCallbacks(timeout)
              finish(if (task.isSuccessful) 1 else 0)
            }
          } catch (_: Exception) {
            main.removeCallbacks(timeout)
            finish(0)
          }
        }
      }
      Unit
    }

    AsyncFunction("sendPayloadTo") { peerId: String, channel: String, dataBase64: String ->
      val envelopeBytes = JSONObject().put("c", channel).put("d", dataBase64).toString().toByteArray(Charsets.UTF_8)
      var links = 0
      try {
        val ids = connectedEndpoints.entries.filter { it.value == peerId || it.key == peerId }.map { it.key }
        val client = connectionsClient
        if (ids.isNotEmpty() && client != null) {
          for (part in splitEnvelope(envelopeBytes, NEARBY_MAX_PART)) {
            client.sendPayload(ids, Payload.fromBytes(part)).addOnFailureListener { e -> reportError("nearby", "Send failed: ${e.message}") }
          }
          links += ids.size
        }
      } catch (e: Exception) { reportError("nearby", "Send failed: ${e.message ?: e.javaClass.simpleName}") }
      if (links == 0 && channel != "live") {
        try { links += gattNotifyAll(envelopeBytes, peerId) } catch (_: Exception) {}
        try { links += gattWriteAll(envelopeBytes, peerId) } catch (_: Exception) {}
      }
      if (links == 0) try { links += wifiDirect?.sendTo(peerId, envelopeBytes) ?: 0 } catch (_: Throwable) {}
      links
    }

    /** Review C05: the JS engine reports it is up (cancels the service's no-zombie watchdog). */
    AsyncFunction("noteEngineRunning") { alive: Boolean ->
      UmrahMeshForegroundService.engineAlive = alive
    }

    /** Experimental Wi-Fi Direct (feature flag, default OFF, hidden). Never throws. */
    AsyncFunction("setWifiDirectEnabled") { enabled: Boolean ->
      try {
        if (!enabled) {
          wifiDirect?.stop(); wifiDirect = null
          mapOf("ok" to true)
        } else {
          val c = ctx() ?: return@AsyncFunction mapOf("ok" to false, "error" to "no_context")
          val t = wifiDirect ?: WifiDirectTransport(
            c.applicationContext,
            onEnvelope = { key, bytes -> emitEnvelope(key, bytes, "wifi_direct") },
            onPeer = { key, state -> emitPeerState(key, state, "wifi_direct") },
            onError = { m -> reportError("wifi_direct", m) }
          ).also { wifiDirect = it }
          val r = t.start()
          if (r["ok"] != true) { t.stop(); wifiDirect = null }
          r
        }
      } catch (e: Throwable) {
        wifiDirect = null
        mapOf("ok" to false, "error" to (e.message ?: e.javaClass.simpleName))
      }
    }

    AsyncFunction("getLinks") { linksSnapshot() }

    // ---------------------------------------------------------------- v11.2 range
    AsyncFunction("getRadioCapabilities") {
      val c = ctx()
      val adapter = btManager?.adapter ?: (c?.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
      val w = wifiRange()
      mapOf(
        "platform" to "android",
        "sdkInt" to Build.VERSION.SDK_INT,
        "bleCodedPhy" to longRange.isCodedPhySupported(adapter),
        "bleExtendedAdvertising" to longRange.isExtendedAdvertisingSupported(adapter),
        "bleMaxAdvDataLength" to longRange.maxAdvertisingDataLength(adapter),
        "wifiAware" to (w?.isWifiAwareSupported() == true),
        "localOnlyHotspot" to (w?.isLocalOnlyHotspotSupported() == true),
        "hotspotJoin" to (w?.isHotspotJoinSupported() == true),
        "lanUdp" to true
      )
    }

    AsyncFunction("startLocalHotspot") { promise: Promise ->
      val w = wifiRange()
      if (w == null) { promise.resolve(mapOf("ok" to false, "error" to "no_context")); return@AsyncFunction }
      main.post { w.startLocalHotspot { r -> promise.resolve(r.toMap()) } }
    }

    AsyncFunction("stopLocalHotspot") { wifiRange?.stopLocalHotspot() ?: false }

    AsyncFunction("joinLocalHotspot") { ssid: String, passphrase: String, promise: Promise ->
      val w = wifiRange()
      if (w == null) { promise.resolve(mapOf("ok" to false, "state" to "unsupported")); return@AsyncFunction }
      main.post {
        w.joinLocalHotspot(ssid, passphrase) { state, error ->
          promise.resolve(mapOf("ok" to (state == "joined" || state == "pending"), "state" to state, "error" to error))
        }
      }
    }

    AsyncFunction("leaveLocalHotspot") { wifiRange?.leaveLocalHotspot() ?: false }

    AsyncFunction("getRadioState") {
      val c = ctx()
      val wifi = c?.applicationContext?.getSystemService(Context.WIFI_SERVICE) as? WifiManager
      mapOf(
        "bluetoothOn" to bluetoothOn(),
        "bluetoothPresent" to (btManager?.adapter != null || (c?.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter != null),
        "locationOn" to locationOn(),
        "wifiOn" to (try { wifi?.isWifiEnabled == true } catch (_: Exception) { false }),
        "sdkInt" to Build.VERSION.SDK_INT,
        "manufacturer" to (Build.MANUFACTURER ?: "Android")
      )
    }

    // B3.2 (owner clarification 2026-12-02): metered state for the volunteer relay allowance. Read-only: it never turns
    // a radio on or changes a setting; ACCESS_NETWORK_STATE is already declared. Unknown is reported as metered.
    AsyncFunction("getNetworkMetered") {
      val cm = ctx()?.applicationContext?.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
      if (cm == null) return@AsyncFunction mapOf("known" to false, "metered" to true, "transport" to "unknown")
      try {
        val net = cm.activeNetwork ?: return@AsyncFunction mapOf("known" to false, "metered" to true, "transport" to "none")
        val caps = cm.getNetworkCapabilities(net)
        if (caps == null) {
          mapOf("known" to true, "metered" to cm.isActiveNetworkMetered, "transport" to "unknown")
        } else {
          val transport = when {
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
            else -> "other"
          }
          // Conservative: metered when either the capabilities or the system summary say so.
          val notMetered = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
          mapOf("known" to true, "metered" to (!notMetered || cm.isActiveNetworkMetered), "transport" to transport)
        }
      } catch (_: Exception) {
        mapOf("known" to false, "metered" to true, "transport" to "unknown")
      }
    }

    // B3.3 item 10: re-read the metered state when the default network's capabilities change (a Wi-Fi that becomes
    // metered, a hand-over), not only on expo-network events. Read-only; the JS side re-reads getNetworkMetered.
    AsyncFunction("startNetworkMeteredWatch") { startNetworkMeteredWatch() }
    AsyncFunction("stopNetworkMeteredWatch") { stopNetworkMeteredWatch(); true }

    AsyncFunction("openBluetoothSettings") {
      val c = ctx() ?: return@AsyncFunction false
      try {
        if (canBleConnect()) {
          c.startActivity(Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
          return@AsyncFunction true
        }
      } catch (_: Exception) {}
      try { c.startActivity(Intent(Settings.ACTION_BLUETOOTH_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); true } catch (_: Exception) { false }
    }

    AsyncFunction("openLocationSettings") {
      val c = ctx() ?: return@AsyncFunction false
      try { c.startActivity(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); true } catch (_: Exception) { false }
    }

    AsyncFunction("openWifiSettings") {
      val c = ctx() ?: return@AsyncFunction false
      try { c.startActivity(Intent(Settings.ACTION_WIFI_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); true } catch (_: Exception) { false }
    }

    AsyncFunction("getPocketGuardHealth") {
      val ctx = appContext.reactContext
      val pm = ctx?.getSystemService(Context.POWER_SERVICE) as? PowerManager
      val ignored = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && ctx != null) {
        pm?.isIgnoringBatteryOptimizations(ctx.packageName) ?: false
      } else true
      mapOf(
        "batteryOptimizationIgnored" to ignored,
        "foregroundServiceActive" to UmrahMeshForegroundService.isRunning,
        "dutyCycleMode" to dutyCycleMode,
        "manufacturer" to (Build.MANUFACTURER ?: "Android")
      )
    }

    AsyncFunction("openBatteryOptimizationSettings") {
      val ctx = appContext.reactContext ?: return@AsyncFunction false
      try {
        // t411u: Play policy — no REQUEST_IGNORE_BATTERY_OPTIMIZATIONS permission; open the system list instead.
        ctx.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
      } catch (_: Exception) {
        try {
          ctx.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${ctx.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
          true
        } catch (_: Exception) { false }
      }
    }

    AsyncFunction("openOemAutoStartSettings") {
      val ctx = appContext.reactContext ?: return@AsyncFunction false
      val candidates = listOf(
        ComponentName("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"),
        ComponentName("com.oplus.battery", "com.oplus.powermanager.fuelgaue.PowerUsageModelActivity"),
        ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"),
        ComponentName("com.samsung.android.lool", "com.samsung.android.sm.ui.battery.BatteryActivity")
      )
      for (cn in candidates) {
        try {
          ctx.startActivity(Intent().setComponent(cn).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
          return@AsyncFunction true
        } catch (_: Exception) {}
      }
      false
    }

    Function("isOpusAvailable") { OpusNativeCodec.isLoaded }

    AsyncFunction("encodeOpusFrame") { pcm16Base64: String, sampleRate: Int, bitrate: Int ->
      OpusNativeCodec.encodePcm16Base64(pcm16Base64, sampleRate, bitrate)
    }
    AsyncFunction("decodeOpusFrame") { opusBase64: String, sampleRate: Int ->
      OpusNativeCodec.decodeOpusBase64(opusBase64, sampleRate)
    }
    // QA18: continuous call playout (see CallPlayout). Generation 0 means unavailable.
    Function("startCallPlayout") { sampleRate: Int, maxQueueMs: Int -> CallPlayout.start(sampleRate, maxQueueMs) }
    Function("writeCallPlayout") { generation: Int, pcmBase64: String -> CallPlayout.write(generation, pcmBase64) }
    Function("callPlayoutQueuedMs") { CallPlayout.queuedMs() }
    Function("stopCallPlayout") { CallPlayout.stop() }
    // QA18: echo-cancelled call microphone (see CallCapture). Returns attached effects, or null.
    Function("startCallCapture") { sampleRate: Int ->
      val ctx = appContext.reactContext ?: return@Function null
      CallCapture.start(ctx, sampleRate) { b64 -> try { sendEvent("onCallPcm", mapOf("data" to b64)) } catch (_: Exception) {} }
    }
    Function("stopCallCapture") { CallCapture.stop(appContext.reactContext) }
    Function("routeCallAudio") { speaker: Boolean -> appContext.reactContext?.let { CallCapture.route(it, speaker) }; Unit }
  }
}
