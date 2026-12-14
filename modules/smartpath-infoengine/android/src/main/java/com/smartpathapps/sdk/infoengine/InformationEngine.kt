// SmartPath Apps — confidential. Information Delivery Engine: Kotlin binding (Assignment 02).
//
// Independent of Android UI and of React Native: only kotlin-stdlib and the native library "infoengine".
// The engine produces FRAMES. Frames are not network packets: they may leave the device only after the
// application's approved authenticated encryption sealed them. PacketBuilder.seal() is the only way this
// binding hands out bytes meant for a transport, and it cannot be called without a SecureTransport.
package com.smartpathapps.sdk.infoengine

/** Raw JNI surface. Use [InformationEngineSession] instead of calling these directly. */
object InformationEngineNative {
    @Volatile private var loaded = false

    /** Loads the native library once. Returns false when it is not available (the caller must then send raw). */
    @JvmStatic
    @Synchronized
    fun ensureLoaded(): Boolean {
        if (!loaded) {
            loaded = try {
                System.loadLibrary("infoengine")
                true
            } catch (_: UnsatisfiedLinkError) {
                false
            }
        }
        return loaded
    }

    /** Loads the library from an absolute path (tests, non-standard packaging). */
    @JvmStatic
    @Synchronized
    fun loadFrom(absolutePath: String): Boolean {
        if (!loaded) {
            loaded = try {
                System.load(absolutePath)
                true
            } catch (_: UnsatisfiedLinkError) {
                false
            }
        }
        return loaded
    }

    @JvmStatic external fun nativeAbiVersion(): Int
    @JvmStatic external fun nativeCompiledCodecMask(): Int
    @JvmStatic external fun nativeCodecLibraryVersions(): String
    @JvmStatic external fun nativeStatusName(status: Int): String
    @JvmStatic external fun nativePadmeLength(length: Int): Int
    @JvmStatic external fun nativeSessionCreate(): Long
    @JvmStatic external fun nativeSessionDestroy(session: Long)
    @JvmStatic external fun nativeSessionSetLocalCodecs(session: Long, mask: Int): Int
    @JvmStatic external fun nativeSessionSetLimits(session: Long, maxMessage: Int, maxPacketDecoded: Int, maxFrames: Int, maxAckRanges: Int): Int
    @JvmStatic external fun nativeSessionApplyPeerCaps(session: Long, versions: Long, codecs: Long, maxMessageBytes: Long, flags: Long): Int
    @JvmStatic external fun nativeSessionPeerCodecs(session: Long): Int
    @JvmStatic external fun nativeSessionAddContext(session: Long, slot: Long, raw: ByteArray, zstdDictionary: ByteArray?, dynamic: Boolean): Int
    @JvmStatic external fun nativeSessionRemoveContext(session: Long, slot: Long): Int
    @JvmStatic external fun nativeSessionSetDefaults(session: Long, defaultCtx: Long, defaultCtxUtext: Long, pageKind: Int, pageParam: Int): Int
    @JvmStatic external fun nativeEncodeData(session: Long, payload: ByteArray, type: Long, codec: Int, ctx: Long, checkBytes: Int, more: Boolean, info: IntArray): ByteArray?
    @JvmStatic external fun nativeEncodeAck(session: Long, rangesLoHi: LongArray, more: Boolean, info: IntArray): ByteArray?
    @JvmStatic external fun nativeEncodeControl(session: Long, what: Int, value: Long, more: Boolean, info: IntArray): ByteArray?
    @JvmStatic external fun nativeAssociatedData(sessionId: ByteArray, direction: Int, sequence: Long): ByteArray?
    @JvmStatic external fun nativeDecodePacket(session: Long, packet: ByteArray, info: IntArray): Long
    @JvmStatic external fun nativeDecodedFree(decoded: Long)
    @JvmStatic external fun nativeDecodedInfo(decoded: Long, index: Int): LongArray?
    @JvmStatic external fun nativeDecodedPayload(decoded: Long, index: Int): ByteArray?
    @JvmStatic external fun nativeDecodedAckRanges(decoded: Long, index: Int): LongArray?
    @JvmStatic external fun nativeDecodedCaps(decoded: Long, index: Int): LongArray?

    // ABI version 2. Paths are UTF-8 bytes (String.toByteArray(Charsets.UTF_8)).
    @JvmStatic external fun nativeEncodeDataSelected(session: Long, payload: ByteArray, type: Long, link: DoubleArray?, device: DoubleArray?, more: Boolean, info: IntArray): ByteArray?
    @JvmStatic external fun nativeMeasureDevice(): DoubleArray?
    @JvmStatic external fun nativeDigestProviderName(): String
    @JvmStatic external fun nativeInstallPlatformDigest(): Boolean
    @JvmStatic external fun nativeDigestProviderFailures(): Long
    @JvmStatic external fun nativeContextToken(key: ByteArray, slot: Long, flags: Int, content: ByteArray): ByteArray?
    @JvmStatic external fun nativeSessionAddOfferedContext(session: Long, slot: Long, flags: Int, token: ByteArray, key: ByteArray, content: ByteArray): Int
    @JvmStatic external fun nativeObjectIdFile(pathUtf8: ByteArray, info: LongArray): ByteArray?
    @JvmStatic external fun nativeSyncEncodeFile(targetUtf8: ByteArray, basePathsUtf8: Array<ByteArray>, baseIds: ByteArray, level: Int, patchUtf8: ByteArray, stats: LongArray): Int
    @JvmStatic external fun nativeSyncApplyFile(patchUtf8: ByteArray, basePathsUtf8: Array<ByteArray>, baseIds: ByteArray, outUtf8: ByteArray, maxTargetBytes: Long, stats: LongArray, missingId: ByteArray): Int

    // ---- since ABI 3: the practical configuration (fixed policies over the practical codec set, see practicalCodecMask)
    @JvmStatic external fun nativePracticalConfigVersion(): Int
    @JvmStatic external fun nativePracticalCodecMask(): Int
    @JvmStatic external fun nativePracticalSessionConfigure(session: Long): Int
    @JvmStatic external fun nativePracticalSessionConfigureBudget(session: Long, budgetBytes: Long): Int
    @JvmStatic external fun nativeSessionCodecMemoryBytes(session: Long): Long
    @JvmStatic external fun nativeSessionReleaseCodecMemory(session: Long): Int
    // C ABI 4 addendum: whole-engine memory accounting. Absent from libraries built before it (the ABI version is
    // still 4): use InformationEngine.memoryStats / InformationEngineSession.memoryBytes, which handle that.
    @JvmStatic external fun nativeEngineMemoryStats(): LongArray?
    @JvmStatic external fun nativeEngineMemoryResetPeak(): Int
    @JvmStatic external fun nativeSessionMemoryBytes(session: Long): Long
    @JvmStatic external fun nativePracticalEncode(session: Long, payload: ByteArray, type: Long, family: Int, linkClass: Int, more: Boolean, info: IntArray): ByteArray?

    // ABI 4: compact structured records (SR1)
    @JvmStatic external fun nativeRecordEncode(kind: Int, ids: IntArray, types: IntArray, values: LongArray, scales: IntArray, blob: ByteArray, blobOffsets: IntArray, info: IntArray): ByteArray?
    @JvmStatic external fun nativeRecordDecode(record: ByteArray, info: IntArray): LongArray?
}

object InfoEngineCodec {
    const val RAW = 0
    const val UTEXT = 1
    const val DEFLATE = 2
    const val ZSTD = 3
    const val LZ4 = 4
    const val UTEXT_DEFLATE = 5
    const val UTEXT_ZSTD = 6
    const val QPRED = 7
    const val USX = 8      // Unishox2: first-contact text (unified engine)
    const val BROTLI = 9   // Brotli: documents (optional per build) // exact predictive transform, then an inner codec both sides have (ABI 2)
    const val AUTO = 255
}

object InfoEngineType {
    const val TEXT = 0L
    const val BATCH = 1L
    const val RECEIPT = 2L
    const val PRESENCE = 3L
    const val LOCATION = 4L
    const val SOS = 5L
    const val REACTION = 6L
    const val STREAM = 7L
    const val MEDIA = 8L
    const val SYNC = 9L
    const val APPLICATION = 64L
}

/** Thrown when the native engine reports an error. [status] is the engine's status code. */
/** What the application says about a payload in the practical configuration. A label: the bytes are not inspected. */
object InfoEngineFamily {
    const val TEXT = 0
    const val SOS = 1
    const val LOCATION = 2
    const val RECEIPT = 3
    const val CONTROL = 4
    const val VOICE_NOTE = 5   // already coded speech: sent as it is
    const val IMAGE = 6        // already coded image: sent as it is
    const val DOCUMENT = 7
    const val FILE = 8
    const val COMPRESSED = 9   // anything compressed or encrypted already: sent as it is
}

/** What the application says about the link in the practical configuration. */
object InfoEngineLinkClass {
    const val SLOW = 0     // up to about 512 kbit/s
    const val MEDIUM = 1   // about 1 to 10 Mbit/s
    const val FAST = 2     // above
}

/** What the practical configuration used for the last frame: [codec] is one of the practical codec set ([InformationEngine.practicalCodecMask]); [level] is 0 for RAW. */
class InfoEnginePracticalChoice(val codec: Int, val level: Int)

/**
 * Bytes the engine holds now, by pool (ie_engine_memory_stats, IE_MEMORY_*): the engine's own accounting, process-wide.
 * Each pool returns to 0 when its sessions are closed and its calls have returned. [peakTotalBytes] is the highest
 * total since start-up or [InformationEngine.resetMemoryPeak].
 */
data class InfoEngineMemoryStats(
    val totalBytes: Long,
    val codecWorkspaceBytes: Long,
    val contextBytes: Long,
    val sessionBytes: Long,
    val decodedBytes: Long,
    val reassemblyBytes: Long,
    val syncBytes: Long,
    val queueBytes: Long,
    val callBufferBytes: Long,
    val peakTotalBytes: Long,
)

class InfoEngineException(val status: Int, val statusName: String) : Exception("information engine: $statusName ($status)")

/** The application's approved authenticated encryption. The engine has no cipher of its own. */
interface InfoEngineSecureTransport {
    /** Must encrypt [plaintext] and authenticate [associatedData]; returns the bytes for the wire. */
    fun seal(associatedData: ByteArray, sequence: Long, plaintext: ByteArray): ByteArray

    /**
     * Returns the plaintext, or null when authentication fails or [sequence] was accepted before (a replay). The
     * engine keeps no replay state: rejecting a repeated sequence number for this session and direction is the
     * transport's duty, as in the TypeScript contract (infoengine.d.ts, SecureTransport.open).
     */
    fun open(associatedData: ByteArray, sequence: Long, wire: ByteArray): ByteArray?
}

data class PeerCapabilities(val versions: Long, val codecs: Long, val maxMessageBytes: Long, val flags: Long)

/** What the application knows about the link towards the receiver (ie_c_api.h, IE_LINK_*; the defaults are the engine's). */
data class InfoEngineLink(
    val goodputBps: Double = 1e6,
    val goodputRelSigma: Double = 0.0,
    val loss: Double = 0.0,
    val rttSeconds: Double = 0.05,
    val packetPayloadBytes: Double = 1200.0,
    val packetOverheadBytes: Double = 16.0,
    val contactSeconds: Double = 0.0,
    val gapSeconds: Double = 0.0,
    val slackSeconds: Double = 0.0,
) {
    internal fun toArray() = doubleArrayOf(goodputBps, goodputRelSigma, loss, rttSeconds, packetPayloadBytes, packetOverheadBytes, contactSeconds, gapSeconds, slackSeconds)
}

/** Processing speed of the two devices relative to the calibration host, and their memory budgets (IE_DEVICE_*). */
data class InfoEngineDevice(
    val senderEncodeLz4: Double = 1.0,
    val senderEncodeZstd: Double = 1.0,
    val senderEncodeDeflate: Double = 1.0,
    val receiverDecodeLz4: Double = 1.0,
    val receiverDecodeZstd: Double = 1.0,
    val receiverDecodeDeflate: Double = 1.0,
    val factorRelSigma: Double = 0.15,
    val senderMemoryBytes: Long = 64L shl 20,
    val receiverMemoryBytes: Long = 64L shl 20,
) {
    internal fun toArray() = doubleArrayOf(senderEncodeLz4, senderEncodeZstd, senderEncodeDeflate, receiverDecodeLz4, receiverDecodeZstd,
        receiverDecodeDeflate, factorRelSigma, senderMemoryBytes.toDouble(), receiverMemoryBytes.toDouble())
}

/** What the selecting encoder did (IE_SELECTED_* flags). */
class InfoEngineSelection(val codec: Int, flags: Int) {
    val conservative = flags and 0x01 != 0
    val smallMessagePath = flags and 0x02 != 0
    val quantumPredictExamined = flags and 0x04 != 0
    val bothFormsTried = flags and 0x08 != 0
}

class InfoEngineObjectId(val id: ByteArray, val sha256: ByteArray, val bytes: Long)
class InfoEngineSyncBase(val path: String, val id: ByteArray)
class InfoEngineSyncEncodeResult(val patchBytes: Long, val copiedBytes: Long, val selfCopiedBytes: Long, val newBytes: Long,
                                 val newCodedBytes: Long, val basesDeclared: Int, val workingBytes: Long)
sealed class InfoEngineSyncApplyResult {
    class Done(val targetBytes: Long, val basesUsed: Int, val workingBytes: Long) : InfoEngineSyncApplyResult()
    /** The patch names an object this side does not hold: ask for another patch or for the object itself. */
    class MissingBase(val id: ByteArray, val bytes: Long) : InfoEngineSyncApplyResult()
}

/** Library-level functions of ABI version 2. Nothing here sends anything: a patch is a file. */
object InformationEngine {
    private fun requireLoaded() {
        if (!InformationEngineNative.ensureLoaded()) throw InfoEngineException(6, "native library not available")
    }
    private fun fail(status: Int): Nothing = throw InfoEngineException(status, InformationEngineNative.nativeStatusName(status))
    private fun utf8(path: String) = path.toByteArray(Charsets.UTF_8)
    private fun pack(bases: List<InfoEngineSyncBase>): Pair<Array<ByteArray>, ByteArray> {
        val ids = ByteArray(bases.size * 16)
        bases.forEachIndexed { i, b ->
            require(b.id.size == 16) { "an object id has 16 bytes" }
            b.id.copyInto(ids, i * 16)
        }
        return Pair(Array(bases.size) { utf8(bases[it].path) }, ids)
    }

    /** "java.security.MessageDigest SHA-256" after [installPlatformDigest], else the provider built into the library. */
    val digestProviderName: String get() { requireLoaded(); return InformationEngineNative.nativeDigestProviderName() }

    /**
     * Makes the platform's SHA-256 the engine's digest provider. Call once at start-up, before any other use.
     * The library built for Android otherwise uses a first-party implementation that is not a reviewed library.
     */
    fun installPlatformDigest(): Boolean { requireLoaded(); return InformationEngineNative.nativeInstallPlatformDigest() }

    /** Failures of the platform provider since start-up. A failed hash never yields a value that matches anything. */
    val digestProviderFailures: Long get() { requireLoaded(); return InformationEngineNative.nativeDigestProviderFailures() }

    /** Version of the practical configuration's table (2; ie_practical_config_version, IE_PRACTICAL_CONFIG_VERSION). */
    val practicalConfigVersion: Int get() { requireLoaded(); return InformationEngineNative.nativePracticalConfigVersion() }

    /** RAW, DEFLATE, Zstandard, UTEXT, UTEXT + DEFLATE, Unishox2 (USX) and Brotli, limited to what this library contains: all that the practical configuration uses. */
    val practicalCodecMask: Int get() { requireLoaded(); return InformationEngineNative.nativePracticalCodecMask() }

    /**
     * What the engine holds now, by pool (whole-engine memory accounting). Null when the loaded library was built
     * before the accounting was added; its ABI version is 4 either way.
     */
    fun memoryStats(): InfoEngineMemoryStats? {
        requireLoaded()
        val v = try {
            InformationEngineNative.nativeEngineMemoryStats()
        } catch (_: UnsatisfiedLinkError) {
            null
        } ?: return null
        if (v.size < 10) return null
        return InfoEngineMemoryStats(v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], v[8], v[9])
    }

    /** Starts [InfoEngineMemoryStats.peakTotalBytes] again from the present total. False when the library predates the accounting. */
    fun resetMemoryPeak(): Boolean {
        requireLoaded()
        return try {
            InformationEngineNative.nativeEngineMemoryResetPeak() == 0
        } catch (_: UnsatisfiedLinkError) {
            false
        }
    }

    /** About 0.1 s of work: this device's speed relative to the calibration host, for [InfoEngineDevice]. */
    fun measureDevice(): DoubleArray { requireLoaded(); return InformationEngineNative.nativeMeasureDevice() ?: fail(14) }

    /** token = first 16 bytes of HMAC-SHA-256(key, "MX1-CTX" 00 | slot | flags | length | SHA-256(content)). */
    fun contextToken(key: ByteArray, slot: Long, flags: Int, content: ByteArray): ByteArray {
        requireLoaded()
        return InformationEngineNative.nativeContextToken(key, slot, flags, content) ?: fail(14)
    }

    fun objectIdOfFile(path: String): InfoEngineObjectId {
        requireLoaded()
        val info = LongArray(2)
        val both = InformationEngineNative.nativeObjectIdFile(utf8(path), info) ?: fail(info[0].toInt())
        return InfoEngineObjectId(both.copyOfRange(0, 16), both.copyOfRange(16, 48), info[1])
    }

    /** bases: most likely first. level 1..19 (DEFLATE 1..9 when Zstandard is absent). */
    fun syncEncodeFile(targetPath: String, bases: List<InfoEngineSyncBase>, level: Int, patchPath: String): InfoEngineSyncEncodeResult {
        requireLoaded()
        val (paths, ids) = pack(bases)
        val st = LongArray(7)
        val rc = InformationEngineNative.nativeSyncEncodeFile(utf8(targetPath), paths, ids, level, utf8(patchPath), st)
        if (rc != 0) fail(rc)
        return InfoEngineSyncEncodeResult(st[0], st[1], st[2], st[3], st[4], st[5].toInt(), st[6])
    }

    /** Throws status 11 (CHECK_MISMATCH) when the result is not what the sender stated: discard the output file. */
    fun syncApplyFile(patchPath: String, bases: List<InfoEngineSyncBase>, outPath: String, maxTargetBytes: Long): InfoEngineSyncApplyResult {
        requireLoaded()
        val (paths, ids) = pack(bases)
        val st = LongArray(5)
        val missing = ByteArray(16)
        val rc = InformationEngineNative.nativeSyncApplyFile(utf8(patchPath), paths, ids, utf8(outPath), maxTargetBytes, st, missing)
        if (rc == 8) return InfoEngineSyncApplyResult.MissingBase(missing, st[4])
        if (rc != 0) fail(rc)
        return InfoEngineSyncApplyResult.Done(st[0], st[2].toInt(), st[3])
    }

    /**
     * ABI 4. Encodes a structured record in SR1. Field ids strictly ascending. Returns null when SR1 cannot
     * carry these values (status 16): the application then sends the record in its original form. Throws for
     * invalid input (for example a field the kind's schema does not define, or a text with an unpaired surrogate).
     * The result is an application payload, not a network packet.
     */
    fun encodeRecord(kind: Int, fields: List<InfoEngineRecordField>): ByteArray? {
        requireLoaded()
        val n = fields.size
        val ids = IntArray(n); val types = IntArray(n); val values = LongArray(n); val scales = IntArray(n)
        val offsets = IntArray(n + 1)
        val blob = java.io.ByteArrayOutputStream()
        fields.forEachIndexed { i, f ->
            ids[i] = f.id
            offsets[i] = blob.size()
            when (f) {
                is InfoEngineRecordField.UInt -> { types[i] = 0; values[i] = f.value }
                is InfoEngineRecordField.SInt -> { types[i] = 1; values[i] = f.value }
                is InfoEngineRecordField.Decimal -> { types[i] = 2; values[i] = f.mantissa; scales[i] = f.scale }
                is InfoEngineRecordField.Bytes -> { types[i] = 3; blob.write(f.value) }
                is InfoEngineRecordField.Text -> { types[i] = 4; blob.write(strictUtf8(f.value)) }
                is InfoEngineRecordField.Bool -> { types[i] = 5; values[i] = if (f.value) 1 else 0 }
                is InfoEngineRecordField.Time -> { types[i] = 6; values[i] = f.unixSeconds }
            }
        }
        offsets[n] = blob.size()
        val info = IntArray(2)
        val out = InformationEngineNative.nativeRecordEncode(kind, ids, types, values, scales, blob.toByteArray(), offsets, info)
        if (out != null) return out
        if (info[0] == 16) return null
        fail(info[0])
    }

    /** ABI 4. Decodes a canonical SR1 record; throws for anything else, including text that is not valid UTF-8. */
    fun decodeRecord(record: ByteArray): InfoEngineRecord {
        requireLoaded()
        val info = IntArray(2)
        val v = InformationEngineNative.nativeRecordDecode(record, info) ?: fail(info[0])
        val count = v[1].toInt()
        val fields = ArrayList<InfoEngineRecordField>(count)
        for (i in 0 until count) {
            val b = 2 + i * 6
            val id = v[b].toInt(); val value = v[b + 2]
            fun bytes() = record.copyOfRange(v[b + 4].toInt(), v[b + 4].toInt() + v[b + 5].toInt())
            fields += when (v[b + 1].toInt()) {
                0 -> InfoEngineRecordField.UInt(id, value)
                1 -> InfoEngineRecordField.SInt(id, value)
                2 -> InfoEngineRecordField.Decimal(id, value, v[b + 3].toInt())
                3 -> InfoEngineRecordField.Bytes(id, bytes())
                4 -> InfoEngineRecordField.Text(id, strictString(bytes()) ?: fail(2))
                5 -> InfoEngineRecordField.Bool(id, value != 0L)
                6 -> InfoEngineRecordField.Time(id, value)
                else -> fail(2)
            }
        }
        return InfoEngineRecord(v[0].toInt(), fields)
    }

    private fun strictUtf8(text: String): ByteArray {
        val enc = Charsets.UTF_8.newEncoder()
            .onMalformedInput(java.nio.charset.CodingErrorAction.REPORT)
            .onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT)
        val buf = try { enc.encode(java.nio.CharBuffer.wrap(text)) } catch (e: java.nio.charset.CharacterCodingException) { fail(14) }
        return ByteArray(buf.remaining()).also { buf.get(it) }
    }

    private fun strictString(bytes: ByteArray): String? {
        val dec = Charsets.UTF_8.newDecoder()
            .onMalformedInput(java.nio.charset.CodingErrorAction.REPORT)
            .onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT)
        return try { dec.decode(java.nio.ByteBuffer.wrap(bytes)).toString() } catch (e: java.nio.charset.CharacterCodingException) { null }
    }
}

/** ABI 4. Kinds of a compact structured record (SR1, STRUCTURED_RECORD_SPEC.md). */
object InfoEngineRecordKind {
    const val LOCATION = 1
    const val SOS = 2
    const val RECEIPT = 3
    const val CONTROL = 4
    const val CAPABILITIES = 5
    const val NUMERIC = 6
    const val GENERIC = 15
}

/**
 * ABI 4. One field of a structured record. Every value is exact: decimals are a mantissa and a number of
 * fractional digits ("1.50" is mantissa 150, scale 2), never floating point. [UInt] carries the unsigned 64-bit
 * value in a Long's bits. [Time] is Unix seconds, not earlier than 2020-01-01T00:00:00Z.
 */
sealed class InfoEngineRecordField {
    abstract val id: Int
    data class UInt(override val id: Int, val value: Long) : InfoEngineRecordField()
    data class SInt(override val id: Int, val value: Long) : InfoEngineRecordField()
    data class Decimal(override val id: Int, val mantissa: Long, val scale: Int) : InfoEngineRecordField()
    class Bytes(override val id: Int, val value: ByteArray) : InfoEngineRecordField() {
        override fun equals(other: Any?) = other is Bytes && other.id == id && other.value.contentEquals(value)
        override fun hashCode() = 31 * id + value.contentHashCode()
        override fun toString() = "Bytes(id=$id, ${value.size} bytes)"
    }
    data class Text(override val id: Int, val value: String) : InfoEngineRecordField()
    data class Bool(override val id: Int, val value: Boolean) : InfoEngineRecordField()
    data class Time(override val id: Int, val unixSeconds: Long) : InfoEngineRecordField()
}

data class InfoEngineRecord(val kind: Int, val fields: List<InfoEngineRecordField>)

sealed class InfoEngineFrame {
    class Data(val type: Long, val codec: Int, val payload: ByteArray, val fromBatch: Boolean) : InfoEngineFrame()
    class Ack(val ranges: List<LongRange>) : InfoEngineFrame()
    class Ping(val token: Long, val isPong: Boolean) : InfoEngineFrame()
    class Capabilities(val caps: PeerCapabilities) : InfoEngineFrame()
    class Padding : InfoEngineFrame()
    class OtherControl(val subtype: Int) : InfoEngineFrame()
}

/**
 * One authenticated session epoch. Not thread-safe by contract; the native layer still serialises calls so
 * that misuse cannot corrupt memory. Always [close] it.
 */
class InformationEngineSession : AutoCloseable {
    private var handle: Long

    init {
        if (!InformationEngineNative.ensureLoaded()) throw InfoEngineException(6, "native library not available")
        handle = InformationEngineNative.nativeSessionCreate()
        if (handle == 0L) throw InfoEngineException(9, "LIMIT_EXCEEDED")
    }

    private fun check(status: Int) {
        if (status != 0) throw InfoEngineException(status, InformationEngineNative.nativeStatusName(status))
    }

    val localCodecMask: Int get() = InformationEngineNative.nativeCompiledCodecMask()
    val peerCodecMask: Int get() = InformationEngineNative.nativeSessionPeerCodecs(handle)

    fun setLocalCodecs(mask: Int) = check(InformationEngineNative.nativeSessionSetLocalCodecs(handle, mask))

    fun setLimits(maxMessageBytes: Int, maxPacketDecodedBytes: Int, maxFramesPerPacket: Int, maxAckRanges: Int) =
        check(InformationEngineNative.nativeSessionSetLimits(handle, maxMessageBytes, maxPacketDecodedBytes, maxFramesPerPacket, maxAckRanges))

    /** Apply the capabilities the peer sent inside the authenticated session. */
    fun applyPeerCapabilities(caps: PeerCapabilities) =
        check(InformationEngineNative.nativeSessionApplyPeerCaps(handle, caps.versions, caps.codecs, caps.maxMessageBytes, caps.flags))

    fun addContext(slot: Long, content: ByteArray, zstdDictionary: ByteArray? = null, dynamic: Boolean = false) =
        check(InformationEngineNative.nativeSessionAddContext(handle, slot, content, zstdDictionary, dynamic))

    fun removeContext(slot: Long) = check(InformationEngineNative.nativeSessionRemoveContext(handle, slot))

    /** Defaults are fixed for a session epoch and must be covered by the handshake on both sides. */
    fun setDefaults(defaultCtx: Long = 0, defaultCtxUtext: Long = 0, utextPageKind: Int = 0, utextPageParam: Int = 0) =
        check(InformationEngineNative.nativeSessionSetDefaults(handle, defaultCtx, defaultCtxUtext, utextPageKind, utextPageParam))

    internal fun encodeDataFrame(payload: ByteArray, type: Long, codec: Int, ctx: Long, checkBytes: Int, more: Boolean): ByteArray {
        val info = IntArray(2)
        val frame = InformationEngineNative.nativeEncodeData(handle, payload, type, codec, ctx, checkBytes, more, info)
        check(info[0])
        return frame ?: throw InfoEngineException(9, "LIMIT_EXCEEDED")
    }

    /**
     * Switches this session to the practical configuration: it advertises and accepts the practical codec set only
     * (RAW, DEFLATE, UTEXT and UTEXT + DEFLATE, plus Zstandard, Unishox2 (USX) and Brotli where compiled in; see
     * [InformationEngine.practicalCodecMask]). Frames coded with LZ4, UTEXT + Zstandard or QuantumPredict are refused
     * from then on (status 7), and [PacketBuilder.dataPractical] produces none. Call before the capability exchange.
     */
    fun configurePractical() = check(InformationEngineNative.nativePracticalSessionConfigure(handle))

    /**
     * The practical configuration with the codec working memory this side allows itself (at least 2 MiB; the
     * default is 64 MiB). The Zstandard level is lowered until its encoder fits half of the budget.
     */
    fun configurePractical(memoryBudgetBytes: Long) = check(InformationEngineNative.nativePracticalSessionConfigureBudget(handle, memoryBudgetBytes))

    /** Bytes the codec workspace of this session holds now. */
    val codecMemoryBytes: Long get() = InformationEngineNative.nativeSessionCodecMemoryBytes(handle)

    /**
     * What this session holds now: its codec workspace, the context content it copied and its own state. Null when
     * the session is closed or the loaded library predates the whole-engine accounting.
     */
    val memoryBytes: Long?
        get() = try {
            InformationEngineNative.nativeSessionMemoryBytes(handle).takeIf { it >= 0 }
        } catch (_: UnsatisfiedLinkError) {
            null
        }

    /** Codecs both sides may use, after [applyPeerCapabilities]. */
    val peerCodecs: Int get() = InformationEngineNative.nativeSessionPeerCodecs(handle)

    /**
     * Frees the codec workspace of this session; the next frame rebuilds what it needs. Workspaces are per
     * session and are otherwise kept until [close]: call this after a large transfer on a session that stays open.
     */
    fun releaseCodecMemory() = check(InformationEngineNative.nativeSessionReleaseCodecMemory(handle))

    /** What the last [PacketBuilder.dataPractical] frame of this session used. */
    var lastPractical: InfoEnginePracticalChoice? = null
        private set

    internal fun encodePracticalFrame(payload: ByteArray, type: Long, family: Int, linkClass: Int, more: Boolean): ByteArray {
        val info = IntArray(3)
        val out = InformationEngineNative.nativePracticalEncode(handle, payload, type, family, linkClass, more, info)
        check(info[0])
        lastPractical = InfoEnginePracticalChoice(info[1], info[2])
        return out ?: throw InfoEngineException(14, "INVALID_ARGUMENT")
    }

    /** The selection of the last [PacketBuilder.dataSelected] frame that was encoded through this session. */
    var lastSelection: InfoEngineSelection? = null
        private set

    internal fun encodeDataSelectedFrame(payload: ByteArray, type: Long, link: InfoEngineLink, device: InfoEngineDevice?, more: Boolean): ByteArray {
        val info = IntArray(3)
        val out = InformationEngineNative.nativeEncodeDataSelected(handle, payload, type, link.toArray(), device?.toArray(), more, info)
        check(info[0])
        lastSelection = InfoEngineSelection(info[1], info[2])
        return out ?: throw InfoEngineException(14, "INVALID_ARGUMENT")
    }

    /**
     * Adds a context only when this side's copy of [content] gives the offered [token] (status 18, AUTH_FAILED,
     * otherwise). [key] comes from the session's key schedule.
     */
    fun addOfferedContext(slot: Long, flags: Int, token: ByteArray, key: ByteArray, content: ByteArray) =
        check(InformationEngineNative.nativeSessionAddOfferedContext(handle, slot, flags, token, key, content))

    internal fun encodeAckFrame(ranges: List<LongRange>, more: Boolean): ByteArray {
        val flat = LongArray(ranges.size * 2)
        ranges.forEachIndexed { i, r -> flat[2 * i] = r.first; flat[2 * i + 1] = r.last }
        val info = IntArray(2)
        val frame = InformationEngineNative.nativeEncodeAck(handle, flat, more, info)
        check(info[0])
        return frame ?: throw InfoEngineException(9, "LIMIT_EXCEEDED")
    }

    internal fun encodeControlFrame(what: Int, value: Long, more: Boolean): ByteArray {
        val info = IntArray(2)
        val frame = InformationEngineNative.nativeEncodeControl(handle, what, value, more, info)
        check(info[0])
        return frame ?: throw InfoEngineException(9, "LIMIT_EXCEEDED")
    }

    /** Starts a packet. Frames are added in order; the packet becomes wire bytes only through seal(). */
    fun newPacket(): PacketBuilder = PacketBuilder(this)

    /** Opens a sealed packet with the application's transport and decodes its frames. All or nothing. */
    fun openAndDecode(transport: InfoEngineSecureTransport, sessionId: ByteArray, direction: Int, sequence: Long, wire: ByteArray): List<InfoEngineFrame> {
        val ad = InformationEngineNative.nativeAssociatedData(sessionId, direction, sequence)
            ?: throw InfoEngineException(14, "INVALID_ARGUMENT")
        val plaintext = transport.open(ad, sequence, wire) ?: throw InfoEngineException(18, "AUTH_FAILED")
        return decodeFrames(plaintext)
    }

    /** Decodes authenticated plaintext. Call it only with bytes that came out of the transport's open(). */
    fun decodeFrames(plaintext: ByteArray): List<InfoEngineFrame> {
        val info = IntArray(2)
        val decoded = InformationEngineNative.nativeDecodePacket(handle, plaintext, info)
        check(info[0])
        try {
            val frames = ArrayList<InfoEngineFrame>(info[1])
            for (i in 0 until info[1]) {
                val meta = InformationEngineNative.nativeDecodedInfo(decoded, i) ?: throw InfoEngineException(14, "INVALID_ARGUMENT")
                frames.add(
                    when (meta[0].toInt()) {
                        0 -> InfoEngineFrame.Data(meta[1], meta[2].toInt(), InformationEngineNative.nativeDecodedPayload(decoded, i) ?: ByteArray(0), meta[3] != 0L)
                        1 -> {
                            val flat = InformationEngineNative.nativeDecodedAckRanges(decoded, i) ?: LongArray(0)
                            InfoEngineFrame.Ack(List(flat.size / 2) { k -> flat[2 * k]..flat[2 * k + 1] })
                        }
                        else -> when (meta[4].toInt()) {
                            0 -> InfoEngineFrame.Padding()
                            1 -> InfoEngineFrame.Ping(meta[5], false)
                            2 -> InfoEngineFrame.Ping(meta[5], true)
                            3 -> {
                                val c = InformationEngineNative.nativeDecodedCaps(decoded, i) ?: throw InfoEngineException(14, "INVALID_ARGUMENT")
                                InfoEngineFrame.Capabilities(PeerCapabilities(c[0], c[1], c[2], c[3]))
                            }
                            else -> InfoEngineFrame.OtherControl(meta[4].toInt())
                        }
                    }
                )
            }
            return frames
        } finally {
            InformationEngineNative.nativeDecodedFree(decoded)
        }
    }

    override fun close() {
        if (handle != 0L) {
            InformationEngineNative.nativeSessionDestroy(handle)
            handle = 0L
        }
    }
}

/** Collects the frames of one packet. The last frame is written without a length field. */
class PacketBuilder internal constructor(private val session: InformationEngineSession) {
    private val pending = ArrayList<(Boolean) -> ByteArray>()

    fun text(payload: ByteArray): PacketBuilder = data(payload, InfoEngineType.TEXT)

    fun data(payload: ByteArray, type: Long, codec: Int = InfoEngineCodec.AUTO, ctx: Long = -1, checkBytes: Int = 0): PacketBuilder {
        pending.add { more -> session.encodeDataFrame(payload, type, codec, ctx, checkBytes, more) }
        return this
    }

    /** The engine chooses the representation with the smallest predicted verified delivery time for this link. */
    fun dataSelected(payload: ByteArray, type: Long, link: InfoEngineLink, device: InfoEngineDevice? = null): PacketBuilder {
        pending.add { more -> session.encodeDataSelectedFrame(payload, type, link, device, more) }
        return this
    }

    /**
     * The practical configuration: a fixed table from [family] ([InfoEngineFamily]) and [linkClass]
     * ([InfoEngineLinkClass]) to a conventional codec and level; one encode, RAW when the result is not smaller.
     * No selection from the data, no model.
     */
    fun dataPractical(payload: ByteArray, type: Long, family: Int, linkClass: Int): PacketBuilder {
        pending.add { more -> session.encodePracticalFrame(payload, type, family, linkClass, more) }
        return this
    }

    fun ack(ranges: List<LongRange>): PacketBuilder {
        pending.add { more -> session.encodeAckFrame(ranges, more) }
        return this
    }

    fun ping(token: Long): PacketBuilder {
        pending.add { more -> session.encodeControlFrame(1, token, more) }
        return this
    }

    fun localCapabilities(): PacketBuilder {
        pending.add { more -> session.encodeControlFrame(3, 0, more) }
        return this
    }

    /** Unsealed frame bytes: for tests and for size accounting only. Never hand these to a radio or a socket. */
    fun framesForInspection(padToPadme: Boolean = false): ByteArray {
        require(pending.isNotEmpty()) { "a packet needs at least one frame" }
        val out = java.io.ByteArrayOutputStream()
        for (i in pending.indices) out.write(pending[i](padToPadme || i + 1 < pending.size))
        if (padToPadme) {
            val target = InformationEngineNative.nativePadmeLength(out.size() + 1)
            out.write(session.encodeControlFrame(0, (target - out.size()).toLong(), false))
        }
        return out.toByteArray()
    }

    /** The only way to obtain bytes for a transport. */
    fun seal(transport: InfoEngineSecureTransport, sessionId: ByteArray, direction: Int, sequence: Long, padToPadme: Boolean = false): ByteArray {
        val ad = InformationEngineNative.nativeAssociatedData(sessionId, direction, sequence)
            ?: throw InfoEngineException(14, "INVALID_ARGUMENT")
        return transport.seal(ad, sequence, framesForInspection(padToPadme))
    }
}
