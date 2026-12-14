package com.smartpath.astrashare

import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.MessageDigest

/**
 * QA ONLY: Export the running application's own complete, signed, SINGLE APK.
 * Never merge this feature into a Google Play production flavor without formal
 * policy review. Split / dynamic-feature / unknown-variant installs fail closed.
 * No externally supplied APK path is accepted. No REQUEST_INSTALL_PACKAGES.
 */
object SelfApkExporter {
    private const val maxBytes = 500L * 1024L * 1024L

    @Suppress("DEPRECATION")
    fun stageCurrentSingleApk(context: Context, target: File): Pair<File, ReleaseRecord> {
        require(QaInstallerTrust.enabled(context)) { "Self-APK export not allowed in this build" }
        val app = context.applicationInfo
        require(app.splitSourceDirs.isNullOrEmpty()) { "Split APK installation: use signed universal QA APK import" }
        val source = File(app.sourceDir)
        require(source.isFile && source.length() in 1L..maxBytes) { "Unusable installed base APK" }
        val id = context.packageName
        val pm = context.packageManager
        val flag = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
        val info: PackageInfo = (if (Build.VERSION.SDK_INT >= 33)
            pm.getPackageInfo(id, PackageManager.PackageInfoFlags.of(flag.toLong()))
        else pm.getPackageInfo(id, flag))
        val code = if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()
        val sigs = if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners else info.signatures
        require(sigs != null && sigs.size == 1) { "Unrecognized installed APK signer" }
        val cert = MessageDigest.getInstance("SHA-256").digest(sigs[0].toByteArray())
            .joinToString("") { "%02x".format(it.toInt() and 255) }
        require(cert == QaInstallerTrust.signer) { "Unrecognized Friends QA signing certificate" }
        require(target.isDirectory || target.mkdirs()) { "No private staging directory" }
        require(target.usableSpace >= source.length()) { "Insufficient space to stage the installer" }
        val temp = File.createTempFile("astra-qa-", ".partial", target)
        val finalFile = File(target, "astra-qa-${ReleaseTrust.secureToken()}.apk")
        try {
            val digest = MessageDigest.getInstance("SHA-256")
            var total = 0L
            FileInputStream(source).buffered(128 * 1024).use { input ->
                FileOutputStream(temp).buffered(128 * 1024).use { output ->
                    val buf = ByteArray(128 * 1024)
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        if (n == 0) continue
                        total += n
                        require(total <= maxBytes)
                        output.write(buf, 0, n)
                        digest.update(buf, 0, n)
                    }
                }
            }
            require(total == source.length()) { "Installed APK changed during export" }
            val sha = digest.digest().joinToString("") { "%02x".format(it.toInt() and 255) }
            val record = ReleaseRecord(id, code, total, sha, cert, if (id == "com.smartpathapps.mesh.qa") "RoamMesh-Friends-QA.apk" else "Hajj-Umrah-Friends-QA.apk")
            AndroidApkInspector(context).assertMatches(temp, record)
            require(temp.renameTo(finalFile)) { "Cannot finalize APK" }
            require(finalFile.setReadOnly()) { "Cannot make APK read-only" }
            return finalFile to record
        } finally { if (temp.exists()) temp.delete() }
    }
}

internal object QaInstallerTrust {
    const val signer = "96eff44891cb3270883978750d5c3710f6629b973100fe25dfda4adf413429f1"
    @Suppress("DEPRECATION")
    fun enabled(context: Context): Boolean =
        context.packageName in setOf("com.smartpathapps.mesh.qa", "com.smartpathapps.umrahoffline.qa") &&
            context.packageManager.getApplicationInfo(context.packageName, PackageManager.GET_META_DATA)
                .metaData?.getBoolean("com.smartpathapps.friends.SHARE_OFFLINE", false) == true
}
