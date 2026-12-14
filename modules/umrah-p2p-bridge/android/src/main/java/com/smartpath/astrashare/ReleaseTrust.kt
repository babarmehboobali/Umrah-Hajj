package com.smartpath.astrashare

import java.io.File
import java.io.InputStream
import java.nio.charset.StandardCharsets
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.PublicKey
import java.security.SecureRandom
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.util.Base64

/** Signed by the trusted release pipeline, never by a nearby phone. */
data class ReleaseRecord(
    val packageId: String,
    val versionCode: Long,
    val sizeBytes: Long,
    val sha256: String,
    val signingCertSha256: String,
    val fileName: String
) {
    init {
        require(packageId in setOf("com.smartpathapps.mesh", "com.smartpathapps.umrahoffline",
            "com.smartpathapps.mesh.qa", "com.smartpathapps.umrahoffline.qa"))
        require(versionCode > 0)
        require(sizeBytes in 1L..(500L * 1024L * 1024L))
        require(sha256.matches(Regex("[a-f0-9]{64}")))
        require(signingCertSha256.matches(Regex("[a-f0-9]{64}")))
        require(fileName.matches(Regex("[a-zA-Z0-9._-]{1,96}\\.apk")))
        require(!fileName.contains(".."))
    }

    /** Canonical, unambiguous signed payload; reject unknown fields in parse. */
    fun canonical(): ByteArray = ("ASTRA-INSTALL-02\n" +
        "packageId=$packageId\n" +
        "versionCode=$versionCode\n" +
        "sizeBytes=$sizeBytes\n" +
        "sha256=$sha256\n" +
        "signingCertSha256=$signingCertSha256\n" +
        "fileName=$fileName\n").toByteArray(StandardCharsets.US_ASCII)

    companion object {
        fun parse(payload: String): ReleaseRecord {
            require(payload.length in 150..1024) { "Invalid catalog size" }
            val lines = payload.split('\n').filter { it.isNotEmpty() }
            require(lines.size == 7 && lines.first() == "ASTRA-INSTALL-02") { "Invalid schema" }
            val keys = listOf("packageId", "versionCode", "sizeBytes", "sha256", "signingCertSha256", "fileName")
            val vals = lines.drop(1).mapIndexed { i, l ->
                val prefix = keys[i] + "="
                require(l.startsWith(prefix)) { "Unexpected catalog field" }
                l.removePrefix(prefix)
            }
            val record = ReleaseRecord(vals[0], vals[1].toLong(), vals[2].toLong(), vals[3], vals[4], vals[5])
            require(payload.toByteArray(StandardCharsets.US_ASCII).contentEquals(record.canonical())) { "Non-canonical catalog" }
            return record
        }
    }
}

object ReleaseTrust {
    fun publicKeyFromDerBase64(encoded: String): PublicKey {
        require(encoded.length > 100) { "No trusted release key configured" }
        val der = Base64.getDecoder().decode(encoded)
        return KeyFactory.getInstance("RSA").generatePublic(X509EncodedKeySpec(der))
    }

    fun verify(record: ReleaseRecord, detachedSignatureBase64: String, publicKeys: List<PublicKey>) {
        require(publicKeys.isNotEmpty()) { "No trusted release keys" }
        val sigBytes = Base64.getDecoder().decode(detachedSignatureBase64)
        require(publicKeys.any { key ->
            runCatching {
                Signature.getInstance("SHA256withRSA").run {
                    initVerify(key)
                    update(record.canonical())
                    verify(sigBytes)
                }
            }.getOrDefault(false)
        }) { "Invalid trusted release signature" }
    }

    fun sha256(stream: InputStream): Pair<String, Long> {
        val d = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(128 * 1024)
        var nbytes = 0L
        while (true) {
            val n = stream.read(buffer)
            if (n < 0) break
            if (n == 0) continue
            d.update(buffer, 0, n)
            nbytes += n
            if (nbytes > 500L * 1024L * 1024L) error("Artifact above maximum size")
        }
        return d.digest().joinToString("") { "%02x".format(it.toInt() and 0xff) } to nbytes
    }

    fun secureToken(): String {
        val bytes = ByteArray(32)
        SecureRandom().nextBytes(bytes)
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
    }
}

/** Inspector must validate parsed Android package identity and current signer certificates.
 * Package inspection is additional defense; trusted signed SHA-256 binds complete APK bytes. */
interface PackageInspector {
    fun assertMatches(file: File, record: ReleaseRecord)
}

/** Stages the complete verified artifact in private storage (no untrusted path is ever served). */
object ArtifactStager {
    fun stage(
        source: InputStream,
        dir: File,
        record: ReleaseRecord,
        signatureB64: String,
        releaseKeys: List<PublicKey>,
        inspector: PackageInspector
    ): File {
        ReleaseTrust.verify(record, signatureB64, releaseKeys)
        require(dir.exists() || dir.mkdirs()) { "Cannot create private staging directory" }
        require(dir.isDirectory)
        val tmp = File.createTempFile("astra-stage-", ".partial", dir)
        val finalFile = File(dir, "astra-approved-${ReleaseTrust.secureToken()}.apk")
        try {
            val digest = MessageDigest.getInstance("SHA-256")
            var total = 0L
            tmp.outputStream().buffered(128 * 1024).use { output ->
                source.use { input ->
                    val buf = ByteArray(128 * 1024)
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        if (n == 0) continue
                        total += n
                        require(total <= record.sizeBytes) { "Oversized artifact" }
                        output.write(buf, 0, n)
                        digest.update(buf, 0, n)
                    }
                }
            }
            val hex = digest.digest().joinToString("") { "%02x".format(it.toInt() and 0xff) }
            require(total == record.sizeBytes && MessageDigest.isEqual(hex.toByteArray(), record.sha256.toByteArray())) {
                "Artifact digest or size mismatch"
            }
            inspector.assertMatches(tmp, record)
            require(tmp.renameTo(finalFile)) { "Could not atomically move staged APK" }
            require(finalFile.setReadOnly()) { "Failed to lock staged APK" }
            return finalFile
        } finally {
            if (tmp.exists()) tmp.delete()
        }
    }
}
