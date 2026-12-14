package com.smartpathapps.umrahp2p

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat

/**
 * Mesh foreground service (connectedDevice).
 * Review C05 (11.5.0 / 1.1.0): the service owns the mesh lifecycle across a process kill.
 *  - The last start (group name + localized texts) is saved, so a sticky restart can show the same notification.
 *  - On a sticky restart (null intent = Android recreated the process) it starts the headless JS task
 *    [UmrahMeshHeadlessService] that restarts the real mesh engine, then waits for the engine to report back
 *    ([engineAlive], set from JS through the module). If it does not come back in time, the service removes its
 *    "on" notification, posts a plain "tap to reopen" notice and stops: no zombie "running" service.
 *  - The notification opens the app; nothing private beyond the group name is shown.
 * §99 step 3, A9 (U010), ported from RoamMesh 01B:
 *  - [ACTION_RESUME]: the boot / app-update receiver ([UmrahMeshBootReceiver]) resumes an ARMED mesh like a sticky
 *    restart (headless engine, same watchdog). Never after an explicit force-stop (Android delivers nothing then).
 *  - Every automatic restart is counted with its reason (diagnostics only; no message content).
 */
class UmrahMeshForegroundService : Service() {
  companion object {
    const val CHANNEL_ID = "umrah_offline_radar_mesh"
    const val NOTIFICATION_ID = 1447
    const val PAUSED_NOTIFICATION_ID = 1448
    const val ACTION_START = "com.smartpathapps.umrahp2p.START_MESH"
    const val ACTION_STOP = "com.smartpathapps.umrahp2p.STOP_MESH"
    const val ACTION_RESUME = "com.smartpathapps.umrahp2p.RESUME_MESH"
    private const val PREFS = "umrah_mesh_fgs"
    private const val ENGINE_WAIT_MS = 45_000L
    @Volatile var isRunning = false
    @Volatile var lastError: String? = null
    /** Set by the JS mesh engine (module noteEngineRunning). */
    @Volatile var engineAlive = false

    fun restartCount(context: Context?): Int = try { context?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)?.getInt("restarts", 0) ?: 0 } catch (_: Exception) { 0 }
    fun lastRestartReason(context: Context?): String = try { context?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)?.getString("lastRestart", "") ?: "" } catch (_: Exception) { "" }
    fun isArmed(context: Context): Boolean = try { context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("armed", false) } catch (_: Exception) { false }

    /** Boot / package-replaced: resume the mesh only if the user had left it on. */
    fun resume(context: Context, reason: String): Boolean {
      if (!isArmed(context)) return false
      val intent = Intent(context, UmrahMeshForegroundService::class.java).apply { action = ACTION_RESUME; putExtra("reason", reason) }
      return try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
        true
      } catch (e: Exception) {
        lastError = e.message ?: e.javaClass.simpleName
        false
      }
    }

    fun start(context: Context, groupName: String, title: String? = null, text: String? = null, channelName: String? = null, pausedText: String? = null) {
      try {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
          .putBoolean("armed", true)
          .putString("groupName", groupName)
          .putString("fgsTitle", title)
          .putString("fgsText", text)
          .putString("fgsChannelName", channelName)
          .putString("fgsPausedText", pausedText)
          .apply()
      } catch (_: Exception) {}
      val intent = Intent(context, UmrahMeshForegroundService::class.java).apply {
        action = ACTION_START
        putExtra("groupName", groupName)
        if (title != null) putExtra("fgsTitle", title)
        if (text != null) putExtra("fgsText", text)
        if (channelName != null) putExtra("fgsChannelName", channelName)
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent)
      else context.startService(intent)
    }

    fun stop(context: Context) {
      isRunning = false
      try { context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("armed", false).apply() } catch (_: Exception) {}
      context.stopService(Intent(context, UmrahMeshForegroundService::class.java).apply { action = ACTION_STOP })
    }
  }

  private val main = Handler(Looper.getMainLooper())
  private val engineWatchdog = Runnable { if (!engineAlive) pauseNoZombie() }

  override fun onCreate() {
    super.onCreate()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      mgr.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Family radar", NotificationManager.IMPORTANCE_LOW).apply {
          description = "Keeps cross-OS offline family radar and separation guard active in pocket mode."
          setShowBadge(false)
        }
      )
    }
  }

  private fun openAppIntent(): PendingIntent? = try {
    packageManager.getLaunchIntentForPackage(packageName)?.let { launch ->
      launch.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED
      PendingIntent.getActivity(this, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
  } catch (_: Exception) { null }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      isRunning = false
      main.removeCallbacks(engineWatchdog)
      stopForeground(STOP_FOREGROUND_REMOVE)
      stopSelf()
      return START_NOT_STICKY
    }
    val prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    // null intent = Android recreated the service after killing the process (START_STICKY);
    // ACTION_RESUME = the boot / app-update receiver resumes an armed mesh. Both restart the engine headless.
    val restarted = intent == null || intent.action == ACTION_RESUME
    if (restarted) {
      try {
        prefs.edit().putInt("restarts", prefs.getInt("restarts", 0) + 1)
          .putString("lastRestart", "${intent?.getStringExtra("reason") ?: "sticky"}@${System.currentTimeMillis()}").apply()
      } catch (_: Exception) {}
    }
    if (restarted && !prefs.getBoolean("armed", false)) {
      stopSelf()
      return START_NOT_STICKY
    }
    isRunning = true
    val appLabel = applicationInfo.loadLabel(packageManager).toString()
    val groupName = (intent?.getStringExtra("groupName") ?: prefs.getString("groupName", null))?.takeIf { it.isNotBlank() } ?: appLabel
    // Copy comes from JS in the user's chosen app language (not the phone locale); English only as a fallback.
    val titleTpl = intent?.getStringExtra("fgsTitle") ?: prefs.getString("fgsTitle", null) ?: "{app} is on"
    val textTpl = intent?.getStringExtra("fgsText") ?: prefs.getString("fgsText", null) ?: "Keeping {group} connected offline • SOS ready"
    (intent?.getStringExtra("fgsChannelName") ?: prefs.getString("fgsChannelName", null))?.let { name ->
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        try {
          val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
          mgr.getNotificationChannel(CHANNEL_ID)?.let { ch -> ch.name = name; mgr.createNotificationChannel(ch) }
        } catch (_: Exception) {}
      }
    }
    val builder = NotificationCompat.Builder(this, CHANNEL_ID)
      .setContentTitle(titleTpl.replace("{app}", appLabel).replace("{group}", groupName))
      .setContentText(textTpl.replace("{app}", appLabel).replace("{group}", groupName))
      .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
      .setOngoing(true)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setPriority(NotificationCompat.PRIORITY_LOW)
    openAppIntent()?.let { builder.setContentIntent(it) }
    val notification: Notification = builder.build()

    // v10.1: never crash the app if Android refuses the foreground service (missing permission,
    // background-start limits on Android 12+); the mesh still runs while the app is open.
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
    } catch (e: Exception) {
      isRunning = false
      lastError = e.message ?: e.javaClass.simpleName
      stopSelf()
      return START_NOT_STICKY
    }
    lastError = null
    if (restarted) {
      engineAlive = false
      try {
        startService(Intent(this, UmrahMeshHeadlessService::class.java))
      } catch (e: Exception) {
        lastError = e.message ?: e.javaClass.simpleName
      }
      main.removeCallbacks(engineWatchdog)
      main.postDelayed(engineWatchdog, ENGINE_WAIT_MS)
    }
    return START_STICKY
  }

  /** The engine did not come back: say so honestly and stop (the user reopens the app to resume). */
  private fun pauseNoZombie() {
    isRunning = false
    try {
      val prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      val appLabel = applicationInfo.loadLabel(packageManager).toString()
      val text = prefs.getString("fgsPausedText", null) ?: "Offline mesh paused. Tap to reopen {app}."
      val b = NotificationCompat.Builder(this, CHANNEL_ID)
        .setContentTitle(appLabel)
        .setContentText(text.replace("{app}", appLabel))
        .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
        .setAutoCancel(true)
        .setPriority(NotificationCompat.PRIORITY_LOW)
      openAppIntent()?.let { b.setContentIntent(it) }
      (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(PAUSED_NOTIFICATION_ID, b.build())
    } catch (_: Exception) {}
    try { stopForeground(STOP_FOREGROUND_REMOVE) } catch (_: Exception) {}
    stopSelf()
  }

  override fun onDestroy() {
    isRunning = false
    main.removeCallbacks(engineWatchdog)
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null
}
