package com.smartpathapps.umrahp2p

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.le.AdvertiseData
import android.bluetooth.le.AdvertisingSet
import android.bluetooth.le.AdvertisingSetCallback
import android.bluetooth.le.AdvertisingSetParameters
import android.bluetooth.le.BluetoothLeAdvertiser
import android.bluetooth.le.BluetoothLeScanner
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanSettings
import android.os.ParcelUuid
import com.google.android.gms.nearby.connection.AdvertisingOptions
import com.google.android.gms.nearby.connection.ConnectionType
import com.google.android.gms.nearby.connection.DiscoveryOptions
import com.google.android.gms.nearby.connection.Strategy

/** t411u: at or above this many live radio neighbours the crowd is dense, so GATT links prefer 1M over Coded S=8. */
internal const val DENSE_NEIGHBOURS = 8

/**
 * v11.2 range (reviewed from the Gemini draft): BLE 5 LE Coded PHY (long range, S=8) extended advertising and
 * multi-PHY scanning, used ONLY in "max_range" and ONLY when the chipset reports support. The legacy 1M beacon
 * keeps running in every mode, so iPhones and older Android phones still see this phone.
 *
 * Changes vs. the draft: no reflection for TX power, scan filters come from the module (the draft called a
 * missing buildScanFilters()), coded scanning is limited to max_range (other modes keep the v11.1 scan exactly),
 * an async SCAN_FAILED_FEATURE_UNSUPPORTED disables coded scanning for the session, and Nearby never uses
 * DISRUPTIVE (it would drop the user's Wi-Fi).
 */
class BleLongRangeHelper(
  private val serviceUuid: ParcelUuid,
  private val manufacturerId: Int,
  private val onError: (String, String) -> Unit,
  private val onClear: (String) -> Unit
) {
  @Volatile var codedAdvertisingActive: Boolean = false
    private set
  @Volatile var codedScanActive: Boolean = false
    private set
  /** Set after the controller rejected an extended/coded scan; stays legacy until the mesh restarts. */
  @Volatile private var codedScanBroken = false
  private var advertisingSetCallback: AdvertisingSetCallback? = null

  fun isCodedPhySupported(adapter: BluetoothAdapter?): Boolean =
    try { adapter?.isLeCodedPhySupported == true } catch (_: Throwable) { false }

  fun isExtendedAdvertisingSupported(adapter: BluetoothAdapter?): Boolean =
    try { adapter?.isLeExtendedAdvertisingSupported == true } catch (_: Throwable) { false }

  fun maxAdvertisingDataLength(adapter: BluetoothAdapter?): Int =
    try { adapter?.leMaximumAdvertisingDataLength ?: 31 } catch (_: Throwable) { 31 }

  fun resetSession() { codedScanBroken = false }

  /** Adds a connectable, non-scannable Coded-PHY advertising set next to the legacy one (max_range only). */
  @Suppress("DEPRECATION") // TX_POWER_MAX: deprecated on API 37 only; still the right constant for API 26-36
  @SuppressLint("MissingPermission")
  fun startCodedAdvertisingIfEligible(
    adapter: BluetoothAdapter?,
    advertiser: BluetoothLeAdvertiser?,
    dutyCycleMode: String,
    beaconBytes: ByteArray
  ) {
    stopCodedAdvertising(advertiser)
    if (dutyCycleMode != "max_range") { onClear("ble_coded"); return }
    if (adapter == null || advertiser == null) return
    // Not an error: the phone simply has no BLE 5 long range. Capabilities show it; legacy 1M keeps running.
    if (!isCodedPhySupported(adapter) || !isExtendedAdvertisingSupported(adapter)) return

    val maxLen = maxAdvertisingDataLength(adapter)
    val data = AdvertiseData.Builder()
      .setIncludeDeviceName(false)
      .setIncludeTxPowerLevel(false)
      .addManufacturerData(manufacturerId, beaconBytes.copyOf(16))
      .apply { if (maxLen >= 41) addServiceUuid(serviceUuid) }
      .build()

    fun params(power: Int): AdvertisingSetParameters = AdvertisingSetParameters.Builder()
      .setLegacyMode(false)
      .setConnectable(true)
      .setScannable(false)
      .setPrimaryPhy(BluetoothDevice.PHY_LE_CODED)
      .setSecondaryPhy(BluetoothDevice.PHY_LE_CODED)
      .setInterval(AdvertisingSetParameters.INTERVAL_LOW)
      .setTxPowerLevel(power)
      .build()

    val callback = object : AdvertisingSetCallback() {
      override fun onAdvertisingSetStarted(advertisingSet: AdvertisingSet?, txPower: Int, status: Int) {
        if (status == ADVERTISE_SUCCESS) {
          codedAdvertisingActive = true
          onClear("ble_coded")
        } else {
          codedAdvertisingActive = false
          val why = when (status) {
            ADVERTISE_FAILED_TOO_MANY_ADVERTISERS -> "too many advertisers"
            ADVERTISE_FAILED_FEATURE_UNSUPPORTED -> "not supported on this phone"
            ADVERTISE_FAILED_DATA_TOO_LARGE -> "data too large (max $maxLen)"
            else -> "code $status"
          }
          onError("ble_coded", "BLE long-range advertising failed: $why (standard Bluetooth still on)")
        }
      }
      override fun onAdvertisingSetStopped(advertisingSet: AdvertisingSet?) { codedAdvertisingActive = false }
    }
    advertisingSetCallback = callback
    try {
      advertiser.startAdvertisingSet(params(AdvertisingSetParameters.TX_POWER_MAX), data, null, null, null, callback)
    } catch (_: IllegalArgumentException) {
      try {
        advertiser.startAdvertisingSet(params(AdvertisingSetParameters.TX_POWER_HIGH), data, null, null, null, callback)
      } catch (t: Throwable) {
        advertisingSetCallback = null
        onError("ble_coded", "BLE long-range advertising rejected: ${t.message ?: t.javaClass.simpleName}")
      }
    } catch (t: Throwable) {
      advertisingSetCallback = null
      onError("ble_coded", "BLE long-range advertising error: ${t.message ?: t.javaClass.simpleName}")
    }
  }

  @SuppressLint("MissingPermission")
  fun stopCodedAdvertising(advertiser: BluetoothLeAdvertiser?) {
    val cb = advertisingSetCallback
    advertisingSetCallback = null
    codedAdvertisingActive = false
    if (advertiser != null && cb != null) {
      try { advertiser.stopAdvertisingSet(cb) } catch (_: Throwable) {}
    }
  }

  /**
   * Starts the scan. max_range + Coded PHY support: extended scan on all PHYs (still receives legacy 1M adverts);
   * any other case or a synchronous rejection: the exact v11.1 legacy scan.
   */
  @SuppressLint("MissingPermission")
  fun startScan(
    adapter: BluetoothAdapter?,
    scanner: BluetoothLeScanner,
    dutyCycleMode: String,
    filters: List<ScanFilter>,
    callback: ScanCallback
  ) {
    codedScanActive = false
    if (dutyCycleMode == "max_range" && !codedScanBroken && isCodedPhySupported(adapter)) {
      try {
        val settings = ScanSettings.Builder()
          .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
          .setLegacy(false)
          .setPhy(ScanSettings.PHY_LE_ALL_SUPPORTED)
          .build()
        scanner.startScan(filters, settings, callback)
        codedScanActive = true
        return
      } catch (_: Throwable) {
        codedScanBroken = true
      }
    }
    val mode = if (dutyCycleMode == "eco_4s") ScanSettings.SCAN_MODE_LOW_POWER else ScanSettings.SCAN_MODE_LOW_LATENCY
    scanner.startScan(filters, ScanSettings.Builder().setScanMode(mode).build(), callback)
  }

  /** Called from ScanCallback.onScanFailed: true = the coded scan was the problem, caller should retry legacy. */
  fun onScanFailed(errorCode: Int): Boolean {
    if (codedScanActive && (errorCode == ScanCallback.SCAN_FAILED_FEATURE_UNSUPPORTED || errorCode == ScanCallback.SCAN_FAILED_INTERNAL_ERROR)) {
      codedScanActive = false
      codedScanBroken = true
      return true
    }
    return false
  }

  /**
   * Density-aware PHY (t411u): in a sparse neighbourhood ask a ready GATT link for Coded PHY S=8 (long range);
   * in a dense one (>= DENSE_NEIGHBOURS live links) prefer 1M, which is ~8x faster on air and reduces congestion.
   * max_range only, and only on phones that report Coded PHY support; the controller may refuse, which is fine.
   */
  @SuppressLint("MissingPermission")
  fun requestPreferredCodedPhy(gatt: BluetoothGatt?, adapter: BluetoothAdapter?, dutyCycleMode: String, neighbourCount: Int = 0) {
    if (gatt == null || dutyCycleMode != "max_range" || !isCodedPhySupported(adapter)) return
    try {
      if (isDense(neighbourCount)) {
        gatt.setPreferredPhy(BluetoothDevice.PHY_LE_1M_MASK, BluetoothDevice.PHY_LE_1M_MASK, BluetoothDevice.PHY_OPTION_NO_PREFERRED)
      } else {
        gatt.setPreferredPhy(BluetoothDevice.PHY_LE_CODED_MASK, BluetoothDevice.PHY_LE_CODED_MASK, BluetoothDevice.PHY_OPTION_S8)
      }
    } catch (_: Throwable) {}
  }

  fun isDense(neighbourCount: Int): Boolean = neighbourCount >= DENSE_NEIGHBOURS

  /** Explicit P2P_CLUSTER options (same behaviour as the v11.1 defaults, BALANCED — never DISRUPTIVE). */
  fun nearbyAdvertisingOptions(): AdvertisingOptions = AdvertisingOptions.Builder()
    .setStrategy(Strategy.P2P_CLUSTER)
    .setLowPower(false)
    .setConnectionType(ConnectionType.BALANCED)
    .build()

  fun nearbyDiscoveryOptions(): DiscoveryOptions = DiscoveryOptions.Builder()
    .setStrategy(Strategy.P2P_CLUSTER)
    .setLowPower(false)
    .build()
}
