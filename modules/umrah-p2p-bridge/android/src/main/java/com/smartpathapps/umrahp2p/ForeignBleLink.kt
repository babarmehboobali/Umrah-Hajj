package com.smartpathapps.umrahp2p

import android.annotation.SuppressLint
import android.bluetooth.*
import android.bluetooth.le.*
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.Executors
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit

/**
 * Second, fully separate BLE profile for OPEN foreign meshes (BitChat-protocol apps first; NIP-BE experimental).
 * Interop branch feat/ble-interop — see docs/interop/INTEROP_DESIGN.md §7.
 *
 * Isolation from our own mesh:
 *  - nothing here runs until JS calls startForeignProfile (all linked-network flags default OFF);
 *  - its own GATT server instance, advertiser callback, scan callback, executor and link tables;
 *  - it never touches our UMRAH service/characteristic, beacon, Nearby, UDP or Wi-Fi code paths;
 *  - stopForeignProfile / stopAll tears everything down.
 *
 * Bytes are passed through verbatim (one BLE value = one foreign packet). All protocol parsing, signature checks,
 * fragmentation and rate limiting happen in TypeScript (src/interop). Oversized values are dropped here.
 */

private val FOREIGN_CCCD = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
private const val FOREIGN_TARGET_MTU = 517
private const val FOREIGN_MAX_VALUE = 512
private const val FOREIGN_SCAN_RESTART_MS = 60_000L
private const val FOREIGN_CONNECT_TIMEOUT_MS = 12_000L
private const val FOREIGN_FAIL_BACKOFF_MS = 30_000L

data class ForeignProfileConfig(
  val id: String,                 // "bitchat" | "nipbe"
  val service: UUID,
  val writeChar: UUID,            // centrals write here (BitChat: the single data characteristic)
  val notifyChar: UUID,           // peripheral notifies here (BitChat: same as writeChar)
  val mode: String,               // "notify" (BitChat) | "read_queue" (NIP-BE: empty notify → client reads)
  val advertise: Boolean,
  val scan: Boolean,
  val serviceData: ByteArray?,    // NIP-BE: 16-byte device id advertised as service data
  val roleByServiceData: Boolean, // NIP-BE: only connect as client when peer id > own id
  val maxClients: Int,
)

class ForeignBleLink(
  private val ctx: () -> Context?,
  private val manager: () -> BluetoothManager?,
  private val canScan: () -> Boolean,
  private val canAdvertise: () -> Boolean,
  private val canConnect: () -> Boolean,
  private val emit: (event: String, body: Map<String, Any?>) -> Unit,
) {
  private class Client(val address: String, val gatt: BluetoothGatt) {
    @Volatile var ready = false
    @Volatile var mtu = 23
    var writeChar: BluetoothGattCharacteristic? = null
    var notifyChar: BluetoothGattCharacteristic? = null
    val opSem = Semaphore(1)
    val since = System.currentTimeMillis()
  }

  private inner class Profile(val cfg: ForeignProfileConfig) {
    var server: BluetoothGattServer? = null
    var serverNotifyChar: BluetoothGattCharacteristic? = null
    val subscribers = ConcurrentHashMap<String, BluetoothDevice>()
    val serverMtu = ConcurrentHashMap<String, Int>()
    val readQueues = ConcurrentHashMap<String, ConcurrentLinkedQueue<ByteArray>>()
    val clients = ConcurrentHashMap<String, Client>()
    val failedUntil = ConcurrentHashMap<String, Long>()
    val notifySem = Semaphore(1)
    var advertiseCb: AdvertiseCallback? = null
    var scanCb: ScanCallback? = null
    var lastScanStart = 0L
    @Volatile var advertising = false
    @Volatile var scanning = false
    @Volatile var rxCount = 0L
    @Volatile var txCount = 0L
    @Volatile var lastError: String? = null
  }

  private val profiles = ConcurrentHashMap<String, Profile>()
  private val tx = Executors.newSingleThreadExecutor()
  private val main = Handler(Looper.getMainLooper())
  private val tickRunnable = object : Runnable {
    override fun run() {
      try { tick() } catch (_: Exception) {}
      if (profiles.isNotEmpty()) main.postDelayed(this, 20_000L)
    }
  }

  fun isSupported(): Boolean {
    val a = try { manager()?.adapter } catch (_: Exception) { null } ?: return false
    return try { a.bluetoothLeScanner != null || a.isEnabled } catch (_: Exception) { false }
  }

  private fun fail(p: Profile, msg: String) {
    p.lastError = msg
    try { emit("onForeignError", mapOf("profile" to p.cfg.id, "message" to msg)) } catch (_: Exception) {}
  }

  private fun peerState(p: Profile, address: String, state: String, role: String) {
    try { emit("onForeignPeer", mapOf("profile" to p.cfg.id, "peer" to address, "state" to state, "role" to role)) } catch (_: Exception) {}
  }

  private fun deliver(p: Profile, address: String, value: ByteArray?) {
    if (value == null || value.isEmpty() || value.size > FOREIGN_MAX_VALUE) return
    p.rxCount++
    try {
      emit("onForeignData", mapOf("profile" to p.cfg.id, "peer" to address, "dataBase64" to android.util.Base64.encodeToString(value, android.util.Base64.NO_WRAP)))
    } catch (_: Exception) {}
  }

  // ---------------------------------------------------------------- lifecycle
  @SuppressLint("MissingPermission")
  fun start(cfg: ForeignProfileConfig): Map<String, Any?> {
    stop(cfg.id)
    val c = ctx() ?: return mapOf("ok" to false, "error" to "no_context")
    val adapter = manager()?.adapter ?: return mapOf("ok" to false, "error" to "no_bluetooth")
    if (!adapter.isEnabled) return mapOf("ok" to false, "error" to "bluetooth_off")
    val p = Profile(cfg)
    profiles[cfg.id] = p
    if (canConnect()) openServer(c, p) else fail(p, "Bluetooth connect permission missing")
    if (cfg.advertise) { if (canAdvertise()) startAdvertising(adapter, p) else fail(p, "Bluetooth advertise permission missing") }
    if (cfg.scan) { if (canScan()) startScan(adapter, p) else fail(p, "Bluetooth scan permission missing") }
    main.removeCallbacks(tickRunnable)
    main.postDelayed(tickRunnable, 20_000L)
    return mapOf("ok" to true, "advertising" to p.advertising, "scanning" to p.scanning, "server" to (p.server != null))
  }

  @SuppressLint("MissingPermission")
  fun stop(id: String) {
    val p = profiles.remove(id) ?: return
    val adapter = try { manager()?.adapter } catch (_: Exception) { null }
    try { p.advertiseCb?.let { adapter?.bluetoothLeAdvertiser?.stopAdvertising(it) } } catch (_: Exception) {}
    try { p.scanCb?.let { adapter?.bluetoothLeScanner?.stopScan(it) } } catch (_: Exception) {}
    for (cl in p.clients.values) { try { cl.gatt.disconnect() } catch (_: Exception) {}; try { cl.gatt.close() } catch (_: Exception) {} }
    p.clients.clear()
    try { p.server?.clearServices() } catch (_: Exception) {}
    try { p.server?.close() } catch (_: Exception) {}
    p.server = null
    p.subscribers.clear()
  }

  fun stopAll() { for (id in profiles.keys.toList()) stop(id) }

  /** Periodic maintenance (own 20 s timer while a profile runs): restart a stale scan, drop stuck connects. */
  @SuppressLint("MissingPermission")
  fun tick() {
    val adapter = try { manager()?.adapter } catch (_: Exception) { null } ?: return
    val now = System.currentTimeMillis()
    for (p in profiles.values) {
      for (cl in p.clients.values) {
        if (!cl.ready && now - cl.since > FOREIGN_CONNECT_TIMEOUT_MS) dropClient(p, cl.address, true)
      }
      if (p.cfg.scan && canScan() && now - p.lastScanStart > FOREIGN_SCAN_RESTART_MS) {
        try { p.scanCb?.let { adapter.bluetoothLeScanner?.stopScan(it) } } catch (_: Exception) {}
        startScan(adapter, p)
      }
    }
  }

  fun snapshot(): Map<String, Any?> = mapOf(
    "supported" to isSupported(),
    "profiles" to profiles.values.map { p ->
      mapOf(
        "id" to p.cfg.id,
        "advertising" to p.advertising,
        "scanning" to p.scanning,
        "server" to (p.server != null),
        "subscribers" to p.subscribers.size,
        "clients" to p.clients.values.count { it.ready },
        "rx" to p.rxCount,
        "tx" to p.txCount,
        "lastError" to p.lastError,
      )
    },
  )

  // ---------------------------------------------------------------- peripheral (GATT server + advertising)
  @SuppressLint("MissingPermission")
  private fun openServer(c: Context, p: Profile) {
    val cb = object : BluetoothGattServerCallback() {
      override fun onConnectionStateChange(device: BluetoothDevice, status: Int, newState: Int) {
        if (newState == BluetoothProfile.STATE_DISCONNECTED) {
          if (p.subscribers.remove(device.address) != null) peerState(p, device.address, "disconnected", "central")
          p.serverMtu.remove(device.address)
          p.readQueues.remove(device.address)
        }
      }
      override fun onMtuChanged(device: BluetoothDevice, mtu: Int) { p.serverMtu[device.address] = mtu }
      override fun onNotificationSent(device: BluetoothDevice, status: Int) { p.notifySem.release() }
      override fun onCharacteristicReadRequest(device: BluetoothDevice, requestId: Int, offset: Int, characteristic: BluetoothGattCharacteristic) {
        // read_queue mode: each read pops the next queued value for that central (empty = nothing pending).
        val value = if (p.cfg.mode == "read_queue" && offset == 0) p.readQueues[device.address]?.poll() ?: ByteArray(0) else ByteArray(0)
        try { p.server?.sendResponse(device, requestId, BluetoothGatt.GATT_SUCCESS, 0, value) } catch (_: Exception) {}
        if (value.isNotEmpty()) p.txCount++
      }
      override fun onDescriptorWriteRequest(device: BluetoothDevice, requestId: Int, descriptor: BluetoothGattDescriptor, preparedWrite: Boolean, responseNeeded: Boolean, offset: Int, value: ByteArray?) {
        if (descriptor.uuid == FOREIGN_CCCD) {
          val on = value != null && (value.contentEquals(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE) || value.contentEquals(BluetoothGattDescriptor.ENABLE_INDICATION_VALUE))
          if (on) { if (p.subscribers.put(device.address, device) == null) peerState(p, device.address, "connected", "central") }
          else if (p.subscribers.remove(device.address) != null) peerState(p, device.address, "disconnected", "central")
        }
        try { if (responseNeeded) p.server?.sendResponse(device, requestId, BluetoothGatt.GATT_SUCCESS, offset, value) } catch (_: Exception) {}
      }
      override fun onCharacteristicWriteRequest(device: BluetoothDevice, requestId: Int, characteristic: BluetoothGattCharacteristic, preparedWrite: Boolean, responseNeeded: Boolean, offset: Int, value: ByteArray?) {
        try { if (responseNeeded) p.server?.sendResponse(device, requestId, BluetoothGatt.GATT_SUCCESS, offset, null) } catch (_: Exception) {}
        if (characteristic.uuid == p.cfg.writeChar && !preparedWrite && offset == 0) deliver(p, device.address, value)
      }
    }
    try {
      val server = manager()?.openGattServer(c, cb) ?: run { fail(p, "GATT server unavailable"); return }
      val service = BluetoothGattService(p.cfg.service, BluetoothGattService.SERVICE_TYPE_PRIMARY)
      if (p.cfg.writeChar == p.cfg.notifyChar) {
        val ch = BluetoothGattCharacteristic(
          p.cfg.writeChar,
          BluetoothGattCharacteristic.PROPERTY_READ or BluetoothGattCharacteristic.PROPERTY_WRITE or
            BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE or BluetoothGattCharacteristic.PROPERTY_NOTIFY,
          BluetoothGattCharacteristic.PERMISSION_READ or BluetoothGattCharacteristic.PERMISSION_WRITE,
        )
        ch.addDescriptor(BluetoothGattDescriptor(FOREIGN_CCCD, BluetoothGattDescriptor.PERMISSION_READ or BluetoothGattDescriptor.PERMISSION_WRITE))
        service.addCharacteristic(ch)
        p.serverNotifyChar = ch
      } else {
        val w = BluetoothGattCharacteristic(p.cfg.writeChar, BluetoothGattCharacteristic.PROPERTY_WRITE, BluetoothGattCharacteristic.PERMISSION_WRITE)
        val r = BluetoothGattCharacteristic(
          p.cfg.notifyChar,
          BluetoothGattCharacteristic.PROPERTY_READ or BluetoothGattCharacteristic.PROPERTY_NOTIFY,
          BluetoothGattCharacteristic.PERMISSION_READ,
        )
        r.addDescriptor(BluetoothGattDescriptor(FOREIGN_CCCD, BluetoothGattDescriptor.PERMISSION_READ or BluetoothGattDescriptor.PERMISSION_WRITE))
        service.addCharacteristic(w)
        service.addCharacteristic(r)
        p.serverNotifyChar = r
      }
      server.addService(service)
      p.server = server
    } catch (e: Exception) {
      fail(p, "GATT server failed: ${e.message ?: e.javaClass.simpleName}")
    }
  }

  @SuppressLint("MissingPermission")
  private fun startAdvertising(adapter: BluetoothAdapter, p: Profile) {
    val adv = adapter.bluetoothLeAdvertiser ?: run { fail(p, "BLE advertiser unavailable"); return }
    if (!adapter.isMultipleAdvertisementSupported) { fail(p, "Phone cannot run a second BLE advertisement; foreign link is client-only"); return }
    val cb = object : AdvertiseCallback() {
      override fun onStartSuccess(settingsInEffect: AdvertiseSettings) { p.advertising = true }
      override fun onStartFailure(errorCode: Int) { p.advertising = false; fail(p, "Foreign advertising failed ($errorCode)") }
    }
    p.advertiseCb = cb
    try {
      val settings = AdvertiseSettings.Builder().setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_BALANCED)
        .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_MEDIUM).setConnectable(true).build()
      val uuid = ParcelUuid(p.cfg.service)
      val data = AdvertiseData.Builder().setIncludeDeviceName(false).setIncludeTxPowerLevel(false).addServiceUuid(uuid)
      p.cfg.serviceData?.let { data.addServiceData(uuid, it) }
      adv.startAdvertising(settings, data.build(), cb)
    } catch (e: Exception) {
      fail(p, "Foreign advertising error: ${e.message ?: e.javaClass.simpleName}")
    }
  }

  // ---------------------------------------------------------------- central (scan + GATT client)
  @SuppressLint("MissingPermission")
  private fun startScan(adapter: BluetoothAdapter, p: Profile) {
    val scanner = adapter.bluetoothLeScanner ?: run { fail(p, "BLE scanner unavailable"); return }
    val cb = p.scanCb ?: object : ScanCallback() {
      override fun onScanResult(callbackType: Int, result: ScanResult) { onFound(p, result) }
      override fun onBatchScanResults(results: MutableList<ScanResult>) { results.forEach { onFound(p, it) } }
      override fun onScanFailed(errorCode: Int) { p.scanning = false; fail(p, "Foreign scan failed ($errorCode)") }
    }
    p.scanCb = cb
    try {
      val filters = listOf(ScanFilter.Builder().setServiceUuid(ParcelUuid(p.cfg.service)).build())
      val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_BALANCED).build()
      scanner.startScan(filters, settings, cb)
      p.scanning = true
      p.lastScanStart = System.currentTimeMillis()
    } catch (e: Exception) {
      p.scanning = false
      fail(p, "Foreign scan error: ${e.message ?: e.javaClass.simpleName}")
    }
  }

  private fun unsignedCompare(a: ByteArray, b: ByteArray): Int {
    for (i in 0 until minOf(a.size, b.size)) {
      val d = (a[i].toInt() and 0xff) - (b[i].toInt() and 0xff)
      if (d != 0) return d
    }
    return a.size - b.size
  }

  @SuppressLint("MissingPermission")
  private fun onFound(p: Profile, result: ScanResult) {
    val device = result.device ?: return
    val address = device.address
    if (p.clients.containsKey(address) || p.subscribers.containsKey(address)) return
    if ((p.failedUntil[address] ?: 0L) > System.currentTimeMillis()) return
    if (p.clients.size >= p.cfg.maxClients) return
    if (p.cfg.roleByServiceData) {
      val own = p.cfg.serviceData ?: return
      val peer = result.scanRecord?.getServiceData(ParcelUuid(p.cfg.service)) ?: return
      if (unsignedCompare(peer, own) <= 0) return // the peer with the lower id waits to be connected to
    }
    val c = ctx() ?: return
    if (!canConnect()) return
    try {
      val gatt = if (Build.VERSION.SDK_INT >= 23) device.connectGatt(c, false, clientCallback(p), BluetoothDevice.TRANSPORT_LE)
      else device.connectGatt(c, false, clientCallback(p))
      if (gatt != null) p.clients[address] = Client(address, gatt)
    } catch (_: Exception) {
      p.failedUntil[address] = System.currentTimeMillis() + FOREIGN_FAIL_BACKOFF_MS
    }
  }

  @SuppressLint("MissingPermission")
  private fun dropClient(p: Profile, address: String, failed: Boolean) {
    val cl = p.clients.remove(address) ?: return
    try { cl.gatt.disconnect() } catch (_: Exception) {}
    try { cl.gatt.close() } catch (_: Exception) {}
    if (failed) p.failedUntil[address] = System.currentTimeMillis() + FOREIGN_FAIL_BACKOFF_MS
    if (cl.ready) peerState(p, address, "disconnected", "peripheral")
  }

  @SuppressLint("MissingPermission")
  private fun readNext(cl: Client) {
    val ch = cl.notifyChar ?: return
    try { cl.gatt.readCharacteristic(ch) } catch (_: Exception) {}
  }

  private fun clientCallback(p: Profile) = object : BluetoothGattCallback() {
    @SuppressLint("MissingPermission")
    override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
      val address = gatt.device.address
      if (newState == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
        try { if (!gatt.requestMtu(FOREIGN_TARGET_MTU)) gatt.discoverServices() } catch (_: Exception) { dropClient(p, address, true) }
      } else {
        if (p.clients.containsKey(address)) dropClient(p, address, status != BluetoothGatt.GATT_SUCCESS)
        else try { gatt.close() } catch (_: Exception) {}
      }
    }
    @SuppressLint("MissingPermission")
    override fun onMtuChanged(gatt: BluetoothGatt, mtu: Int, status: Int) {
      p.clients[gatt.device.address]?.mtu = if (status == BluetoothGatt.GATT_SUCCESS) mtu else 23
      try { gatt.discoverServices() } catch (_: Exception) { dropClient(p, gatt.device.address, true) }
    }
    @SuppressLint("MissingPermission")
    override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
      val cl = p.clients[gatt.device.address] ?: run { try { gatt.close() } catch (_: Exception) {}; return }
      val svc = gatt.getService(p.cfg.service)
      val w = svc?.getCharacteristic(p.cfg.writeChar)
      val n = svc?.getCharacteristic(p.cfg.notifyChar)
      if (status != BluetoothGatt.GATT_SUCCESS || w == null || n == null) { dropClient(p, cl.address, true); return }
      cl.writeChar = w
      cl.notifyChar = n
      try {
        gatt.setCharacteristicNotification(n, true)
        val cccd = n.getDescriptor(FOREIGN_CCCD)
        if (cccd == null) { markReady(p, cl); return }
        if (Build.VERSION.SDK_INT >= 33) gatt.writeDescriptor(cccd, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE)
        else legacyWriteDescriptor(gatt, cccd, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE)
      } catch (_: Exception) { dropClient(p, cl.address, true) }
    }
    override fun onDescriptorWrite(gatt: BluetoothGatt, descriptor: BluetoothGattDescriptor, status: Int) {
      val cl = p.clients[gatt.device.address] ?: return
      if (descriptor.uuid == FOREIGN_CCCD && !cl.ready) markReady(p, cl)
    }
    override fun onCharacteristicWrite(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, status: Int) {
      p.clients[gatt.device.address]?.opSem?.release()
    }
    private fun onValue(gatt: BluetoothGatt, uuid: UUID, value: ByteArray?, isRead: Boolean) {
      val cl = p.clients[gatt.device.address] ?: return
      if (uuid != p.cfg.notifyChar) return
      if (p.cfg.mode == "read_queue") {
        if (isRead) { if (value != null && value.isNotEmpty()) { deliver(p, cl.address, value); readNext(cl) } }
        else readNext(cl) // empty "data waiting" notification → pull
      } else deliver(p, cl.address, value)
    }
    @Deprecated("API < 33 path")
    override fun onCharacteristicChanged(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
      if (Build.VERSION.SDK_INT >= 33) return
      onValue(gatt, characteristic.uuid, legacyValue(characteristic), false)
    }
    override fun onCharacteristicChanged(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, value: ByteArray) {
      onValue(gatt, characteristic.uuid, value, false)
    }
    @Deprecated("API < 33 path")
    override fun onCharacteristicRead(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, status: Int) {
      if (Build.VERSION.SDK_INT >= 33) return
      onValue(gatt, characteristic.uuid, if (status == BluetoothGatt.GATT_SUCCESS) legacyValue(characteristic) else null, true)
    }
    override fun onCharacteristicRead(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, value: ByteArray, status: Int) {
      onValue(gatt, characteristic.uuid, if (status == BluetoothGatt.GATT_SUCCESS) value else null, true)
    }
  }

  @Suppress("DEPRECATION")
  private fun legacyValue(ch: BluetoothGattCharacteristic): ByteArray? = ch.value

  @Suppress("DEPRECATION")
  @SuppressLint("MissingPermission")
  private fun legacyWriteDescriptor(gatt: BluetoothGatt, d: BluetoothGattDescriptor, v: ByteArray): Boolean { d.value = v; return gatt.writeDescriptor(d) }

  @Suppress("DEPRECATION")
  @SuppressLint("MissingPermission")
  private fun legacyWrite(gatt: BluetoothGatt, ch: BluetoothGattCharacteristic, type: Int, v: ByteArray): Boolean {
    ch.writeType = type; ch.value = v; return gatt.writeCharacteristic(ch)
  }

  @Suppress("DEPRECATION")
  @SuppressLint("MissingPermission")
  private fun legacyNotify(server: BluetoothGattServer, dev: BluetoothDevice, ch: BluetoothGattCharacteristic, v: ByteArray): Boolean {
    ch.value = v; return server.notifyCharacteristicChanged(dev, ch, false)
  }

  private fun markReady(p: Profile, cl: Client) {
    cl.ready = true
    p.failedUntil.remove(cl.address)
    peerState(p, cl.address, "connected", "peripheral")
  }

  // ---------------------------------------------------------------- transmit
  /** Sends one value to every link of the profile (or only `peer`). Returns the number of links it was queued to. */
  @SuppressLint("MissingPermission")
  fun write(id: String, value: ByteArray, peer: String?): Int {
    val p = profiles[id] ?: return 0
    if (value.isEmpty() || value.size > FOREIGN_MAX_VALUE) return 0
    val clients = p.clients.values.filter { it.ready && it.writeChar != null && (peer == null || it.address == peer) }
    val subs = p.subscribers.values.filter { peer == null || it.address == peer }
    tx.execute {
      for (cl in clients) {
        if (value.size > cl.mtu - 3) continue // TS fragments to fit; never split a foreign packet here
        val ch = cl.writeChar ?: continue
        try {
          cl.opSem.tryAcquire(2, TimeUnit.SECONDS)
          val noResp = (ch.properties and BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE) != 0 && p.cfg.mode == "notify"
          val type = if (noResp) BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE else BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
          val ok = if (Build.VERSION.SDK_INT >= 33) cl.gatt.writeCharacteristic(ch, value, type) == BluetoothStatusCodes.SUCCESS
          else legacyWrite(cl.gatt, ch, type, value)
          if (!ok) { cl.opSem.release(); Thread.sleep(25) } else p.txCount++
        } catch (_: Exception) { cl.opSem.release() }
      }
      val server = p.server
      val nch = p.serverNotifyChar
      if (server != null && nch != null) {
        for (dev in subs) {
          val mtu = p.serverMtu[dev.address] ?: 23
          val payload = if (p.cfg.mode == "read_queue") {
            p.readQueues.getOrPut(dev.address) { ConcurrentLinkedQueue() }.add(value)
            ByteArray(0) // "data waiting" signal; the central reads the queue
          } else {
            if (value.size > mtu - 3) continue
            value
          }
          try {
            p.notifySem.tryAcquire(400, TimeUnit.MILLISECONDS)
            val ok = if (Build.VERSION.SDK_INT >= 33) server.notifyCharacteristicChanged(dev, nch, false, payload) == BluetoothStatusCodes.SUCCESS
            else legacyNotify(server, dev, nch, payload)
            if (!ok) { p.notifySem.release(); Thread.sleep(20) } else if (p.cfg.mode != "read_queue") p.txCount++
          } catch (_: Exception) { p.notifySem.release() }
        }
      }
    }
    return clients.size + subs.size
  }
}
