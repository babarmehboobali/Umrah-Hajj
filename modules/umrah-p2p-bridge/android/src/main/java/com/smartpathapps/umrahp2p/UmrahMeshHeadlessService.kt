package com.smartpathapps.umrahp2p

import android.content.Intent
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Review C05: started by [UmrahMeshForegroundService] after Android recreated the process. Runs the JS task
 * "UmrahMeshResume" (registered in index.js), which restarts the mesh engine without any UI.
 */
class UmrahMeshHeadlessService : HeadlessJsTaskService() {
  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? =
    HeadlessJsTaskConfig("UmrahMeshResume", Arguments.createMap(), 60_000L, true)
}
