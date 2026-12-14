package com.smartpathapps.umrahp2p

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * §99 step 3, A9 (U010), ported from RoamMesh 01B: after a reboot or an app update Android does not restart a sticky
 * service, so an armed mesh stayed off until the user opened the app. This receiver resumes it ONLY when the user had
 * left the radio on ("armed" is cleared by stopMesh / turning the radio off). Android never delivers these broadcasts
 * to a force-stopped app, so a user's force-stop is respected until they open the app again.
 * §99 step 3 round 2 (P0 consent): the resume never turns a radio on. It reaches the radios only through the headless
 * engine's startMesh, where Play-services discovery waits until Bluetooth AND Wi-Fi are already on (startNearby in the
 * bridge module), BLE needs the adapter on and Wi-Fi Aware needs Wi-Fi on; nothing here prompts or enables anything.
 */
class UmrahMeshBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    val reason = when (intent?.action) {
      Intent.ACTION_BOOT_COMPLETED -> "boot"
      Intent.ACTION_MY_PACKAGE_REPLACED -> "update"
      else -> return
    }
    UmrahMeshForegroundService.resume(context.applicationContext, reason)
  }
}
