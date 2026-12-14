package com.smartpath.astrashare

import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import java.io.File
import java.security.MessageDigest

/** Defense in depth: signed release catalog SHA256 remains the authoritative byte-level trust. */
class AndroidApkInspector(private val context: Context) : PackageInspector {
    @Suppress("DEPRECATION")
    override fun assertMatches(file: File, record: ReleaseRecord) {
        val pm = context.packageManager
        val flag: Int = if (Build.VERSION.SDK_INT >= 28)
            PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
        val info: PackageInfo = (if (Build.VERSION.SDK_INT >= 33)
            pm.getPackageArchiveInfo(file.absolutePath, PackageManager.PackageInfoFlags.of(flag.toLong()))
        else pm.getPackageArchiveInfo(file.absolutePath, flag))
            ?: error("Invalid APK package archive")
        require(info.packageName == record.packageId) { "Wrong application package" }
        val code = if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()
        require(code == record.versionCode) { "Unexpected APK version" }
        require(info.splitNames.isNullOrEmpty()) { "A split APK is not a universal installable artifact" }
        val signatures = if (Build.VERSION.SDK_INT >= 28)
            info.signingInfo?.apkContentsSigners else info.signatures
        require(signatures != null && signatures.size == 1) { "Unsupported missing/multiple signers" }
        val fingerprint = MessageDigest.getInstance("SHA-256").digest(signatures[0].toByteArray())
            .joinToString("") { "%02x".format(it.toInt() and 0xff) }
        require(MessageDigest.isEqual(fingerprint.toByteArray(), record.signingCertSha256.toByteArray())) {
            "Unexpected APK signing certificate"
        }
        // API 36+ has additional getVerifiedSigningInfo(path, scheme) verification.
        // The trusted SHA-256 catalog is still required on all Android versions.
    }
}
