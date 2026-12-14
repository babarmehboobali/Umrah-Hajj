package com.smartpath.astrashare

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.wifi.SoftApConfiguration
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

/** Foreground-only, user-started sharing of this exact installed Friends QA APK. */
class AstraOfflineInstallModule : Module() {
    private val main = Handler(Looper.getMainLooper())
    private val staging = AtomicBoolean(false)
    private val context: Context get() = requireNotNull(appContext.reactContext).applicationContext
    @Volatile private var prepared: Pair<File, ReleaseRecord>? = null
    private var server: ShareHttpServer? = null
    private var hotspot: WifiManager.LocalOnlyHotspotReservation? = null
    private var generation = 0L
    private var active = false
    private var monitor: Runnable? = null

    override fun definition() = ModuleDefinition {
        Name("AstraOfflineInstall")
        Events("onOfflineShareEvent")
        Function("enabled") { QaInstallerTrust.enabled(context) }
        AsyncFunction("prepare") { prepare() }
        AsyncFunction("start") { mode: String ->
            try { start(mode) } catch (_: Exception) { stop("error", "Android could not start this local sharing mode.") }
        }.runOnQueue(Queues.MAIN)
        AsyncFunction("systemShare") {
            require(QaInstallerTrust.enabled(context) && !active) { "Stop the active Wi-Fi session first." }
            SystemShare.openChooser(context, requireNotNull(prepared).first)
        }.runOnQueue(Queues.MAIN)
        AsyncFunction("stop") { stop() }.runOnQueue(Queues.MAIN)
        OnActivityEntersBackground { main.post { stop() } }
        OnDestroy { main.post { stop() } }
    }

    private fun prepare(): Map<String, Any> {
        require(QaInstallerTrust.enabled(context)) { "Offline installer sharing is unavailable." }
        require(staging.compareAndSet(false, true)) { "Installer preparation is already running." }
        try {
            val dir = File(context.cacheDir, "astra-approved")
            val retained = prepared?.takeIf { it.first.isFile }
            val (file, record) = retained ?: run {
                // App-private leftovers from a prior process. The OS share grant has no active
                // session in this process and older artifacts are not offered again.
                dir.listFiles()?.filter { it.name.startsWith("astra-qa-") }?.forEach { it.delete() }
                SelfApkExporter.stageCurrentSingleApk(context, dir).also { prepared = it }
            }
            require(file.length() == record.sizeBytes)
            @Suppress("DEPRECATION")
            val version = context.packageManager.getPackageInfo(context.packageName, 0).versionName.orEmpty()
            return mapOf("sizeBytes" to record.sizeBytes, "sha256" to record.sha256,
                "certificate" to record.signingCertSha256, "version" to version)
        } finally {
            staging.set(false)
        }
    }

    private fun start(mode: String) {
        require(QaInstallerTrust.enabled(context) && !active && prepared != null)
        require(mode == "hotspot" || mode == "wifi")
        val addresses = ShareAddresses(requireNotNull(context.getSystemService(ConnectivityManager::class.java)))
        active = true
        val epoch = ++generation
        sendEvent("onOfflineShareEvent", mapOf("state" to "starting"))
        if (mode == "wifi") {
            val chosen = addresses.sameWifi()
            if (chosen == null) stop("error", "Connect both phones to the same Wi-Fi first.")
            else listen(epoch, addresses, chosen, null)
            return
        }
        val permission = if (Build.VERSION.SDK_INT >= 33) Manifest.permission.NEARBY_WIFI_DEVICES
            else Manifest.permission.ACCESS_FINE_LOCATION
        if (context.checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
            stop("error", "Allow the Android Wi-Fi permission to start a hotspot.")
            return
        }
        val prior = addresses.current()
        val manager = requireNotNull(context.getSystemService(WifiManager::class.java))
        manager.startLocalOnlyHotspot(object : WifiManager.LocalOnlyHotspotCallback() {
            override fun onStarted(reservation: WifiManager.LocalOnlyHotspotReservation) {
                if (!active || epoch != generation) { reservation.close(); return }
                hotspot = reservation
                val credentials = runCatching { invitation(reservation) }.getOrNull()
                if (credentials == null) stop("error", "Android did not provide a protected hotspot.")
                else findHotspot(epoch, addresses, prior, credentials, 0)
            }
            override fun onFailed(reason: Int) {
                if (epoch == generation) stop("error", "Android rejected the local hotspot (code $reason).")
            }
            override fun onStopped() {
                if (epoch == generation) stop("error", "Android stopped the local hotspot.")
            }
        }, main)
        val timeout = Runnable {
            if (active && epoch == generation && server == null)
                stop("error", "The hotspot did not become ready. Try the same-Wi-Fi option.")
        }
        monitor = timeout
        main.postDelayed(timeout, 15_000)
    }

    private data class Credentials(val ssid: String, val password: String, val wifiQr: String)

    @Suppress("DEPRECATION")
    private fun invitation(reservation: WifiManager.LocalOnlyHotspotReservation): Credentials {
        val (ssid, password, security) = if (Build.VERSION.SDK_INT >= 30) {
            val config = reservation.softApConfiguration
            val name = if (Build.VERSION.SDK_INT >= 33) config.wifiSsid?.bytes?.decodeToString(throwOnInvalidSequence = true)
                else config.ssid
            val auth = when (config.securityType) {
                SoftApConfiguration.SECURITY_TYPE_WPA2_PSK, SoftApConfiguration.SECURITY_TYPE_WPA3_SAE_TRANSITION -> "WPA"
                SoftApConfiguration.SECURITY_TYPE_WPA3_SAE -> "SAE"
                else -> error("Unsupported hotspot protection")
            }
            Triple(name.orEmpty(), config.passphrase.orEmpty(), auth)
        } else {
            val config = requireNotNull(reservation.wifiConfiguration)
            require(config.allowedKeyManagement.get(android.net.wifi.WifiConfiguration.KeyMgmt.WPA_PSK))
            Triple(config.SSID.orEmpty().removeSurrounding("\""), config.preSharedKey.orEmpty().removeSurrounding("\""), "WPA")
        }
        return Credentials(ssid, password, WifiInvitation.wifiQr(ssid, password, security))
    }

    private fun findHotspot(epoch: Long, addresses: ShareAddresses, before: Set<ShareAddresses.Binding>,
                            credentials: Credentials, attempt: Int) {
        if (!active || epoch != generation) return
        val binding = runCatching { addresses.confirmedHotspot(before) }.getOrNull()
        if (binding != null) listen(epoch, addresses, binding, credentials)
        else if (attempt < 24) main.postDelayed({ findHotspot(epoch, addresses, before, credentials, attempt + 1) }, 350)
        else stop("error", "Android did not expose a verified hotspot address. Try the same-Wi-Fi option.")
    }

    private fun listen(epoch: Long, addresses: ShareAddresses, binding: ShareAddresses.Binding,
                       credentials: Credentials?) {
        val (apk, record) = requireNotNull(prepared)
        val running = try { ShareHttpServer(binding.address, record, apk).start() }
            catch (_: Exception) { stop("error", "The local download page could not start."); return }
        server = running
        monitor?.let(main::removeCallbacks)
        sendEvent("onOfflineShareEvent", mapOf(
            "state" to "ready", "url" to WifiInvitation.portalQr(running.downloadUrl),
            "ssid" to credentials?.ssid, "password" to credentials?.password, "wifiQr" to credentials?.wifiQr
        ))
        val check = object : Runnable {
            override fun run() {
                if (!active || epoch != generation) return
                if (running.isExpired) stop("expired")
                else if (!running.isRunning || !runCatching { binding in addresses.current() }.getOrDefault(false))
                    stop("error", "The private Wi-Fi address is no longer available.")
                else {
                    sendEvent("onOfflineShareEvent", mapOf("state" to "progress", "bytes" to running.transferredBytes))
                    main.postDelayed(this, 1000)
                }
            }
        }
        monitor = check
        main.postDelayed(check, 1000)
    }

    private fun stop(state: String = "stopped", message: String? = null) {
        val wasActive = active
        active = false
        generation++
        monitor?.let(main::removeCallbacks)
        monitor = null
        server?.close()
        server = null
        runCatching { hotspot?.close() }
        hotspot = null
        if (wasActive || state == "error") sendEvent("onOfflineShareEvent", mapOf("state" to state, "message" to message))
    }
}
