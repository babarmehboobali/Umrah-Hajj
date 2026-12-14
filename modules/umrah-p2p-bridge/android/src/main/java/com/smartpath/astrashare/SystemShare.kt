package com.smartpath.astrashare

import android.content.ClipData
import android.content.Context
import android.content.Intent
import androidx.core.content.FileProvider
import java.io.File

/**
 * Delegates an explicitly approved, already-verified APK to the OS Sharesheet.
 * This does not bypass receiver approval or guarantee Quick Share/Bluetooth exists.
 * Requires FileProvider manifest entry and cache-path XML in the consumer project.
 */
object SystemShare {
    fun openChooser(context: Context, staged: File) {
        require(staged.isFile && staged.canonicalPath.startsWith(
            File(context.cacheDir, "astra-approved").canonicalPath + File.separator
        )) { "Only previously verified private APK exports may be shared" }
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.astra.offlinefiles", staged)
        val outgoing = Intent(Intent.ACTION_SEND).apply {
            type = "application/vnd.android.package-archive"
            putExtra(Intent.EXTRA_STREAM, uri)
            clipData = ClipData.newRawUri("Verified installer", uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(outgoing, "Share app installer").apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        })
    }
}

class AstraOfflineFileProvider : FileProvider()
