// SmartPath Apps — confidential. React-free core of the React Native binding of the Information Delivery Engine.
//
// One entry point, invoke(method, argsJson) -> resultJson, so that the React glue (InfoEngineModule) is a single
// synchronous method and everything else can be exercised without a React runtime (the SDK test APK runs it on
// Android). Bytes cross as base64, 64-bit values as decimal strings. Results are {"ok":true,"v":...} or
// {"ok":false,"status":n,"name":"..."}; nothing is returned partially.
//
// Sealing is not done here: "buildPacket" returns unsealed frames to the JavaScript wrapper, whose PacketBuilder.seal
// passes them straight to the application's SecureTransport. The wrapper does not expose them.
package com.smartpathapps.sdk.infoengine.rn

import com.smartpathapps.sdk.infoengine.InfoEngineCodec
import com.smartpathapps.sdk.infoengine.InfoEngineException
import com.smartpathapps.sdk.infoengine.InfoEngineFrame
import com.smartpathapps.sdk.infoengine.InfoEngineRecordField
import com.smartpathapps.sdk.infoengine.InformationEngine
import com.smartpathapps.sdk.infoengine.InformationEngineNative
import com.smartpathapps.sdk.infoengine.InformationEngineSession
import com.smartpathapps.sdk.infoengine.PeerCapabilities
import java.util.Base64
import org.json.JSONArray
import org.json.JSONObject

class InfoEngineBridgeCore {
    private val sessions = HashMap<Int, InformationEngineSession>()
    private var nextHandle = 1

    @Synchronized
    fun invoke(method: String, argsJson: String): String = try {
        val a = if (argsJson.isEmpty()) JSONObject() else JSONObject(argsJson)
        JSONObject().put("ok", true).put("v", dispatch(method, a) ?: JSONObject.NULL).toString()
    } catch (e: InfoEngineException) {
        error(e.status, e.statusName)
    } catch (e: Exception) {
        // malformed arguments from JavaScript; never a crash of the host app
        error(14, "INVALID_ARGUMENT")
    }

    /** Closes every session; the module calls it when the React instance goes away. */
    @Synchronized
    fun closeAll() {
        sessions.values.forEach { it.close() }
        sessions.clear()
    }

    private fun error(status: Int, name: String) =
        JSONObject().put("ok", false).put("status", status).put("name", name).toString()

    private fun dispatch(m: String, a: JSONObject): Any? {
        if (m == "isAvailable") return InformationEngineNative.ensureLoaded()
        if (!InformationEngineNative.ensureLoaded()) throw InfoEngineException(6, "native library not available")
        return when (m) {
            "libraryInfo" -> JSONObject()
                .put("abiVersion", InformationEngineNative.nativeAbiVersion())
                .put("compiledCodecMask", InformationEngineNative.nativeCompiledCodecMask())
                .put("practicalCodecMask", InformationEngine.practicalCodecMask)
                .put("practicalConfigVersion", InformationEngine.practicalConfigVersion)
                .put("codecLibraryVersions", InformationEngineNative.nativeCodecLibraryVersions())
                .put("digestProviderName", InformationEngine.digestProviderName)
            "padmeLength" -> InformationEngineNative.nativePadmeLength(a.getInt("length")).also { if (it < 0) invalid() }
            "contextToken" -> b64(InformationEngine.contextToken(bytes(a, "key"), a.getString("slot").toLong(), a.getInt("flags"), bytes(a, "content")))
            "associatedData" -> b64(InformationEngineNative.nativeAssociatedData(bytes(a, "sessionId"), a.getInt("direction"), a.getString("sequence").toLong()) ?: invalid())
            "encodeRecord" -> InformationEngine.encodeRecord(a.getInt("kind"), recordFields(a.getJSONArray("fields")))?.let(::b64)
            "decodeRecord" -> InformationEngine.decodeRecord(bytes(a, "record")).let { r ->
                JSONObject().put("kind", r.kind).put("fields", JSONArray().apply { r.fields.forEach { put(recordFieldJson(it)) } })
            }
            "sessionCreate" -> {
                val s = InformationEngineSession()
                val h = nextHandle++
                sessions[h] = s
                h
            }
            "sessionClose" -> { sessions.remove(a.getInt("session"))?.close(); null }
            // C ABI 4 addendum: null when the loaded library predates the whole-engine memory accounting
            "engineMemory" -> InformationEngine.memoryStats()?.let { m ->
                JSONObject().put("totalBytes", m.totalBytes.toString()).put("codecWorkspaceBytes", m.codecWorkspaceBytes.toString())
                    .put("contextBytes", m.contextBytes.toString()).put("sessionBytes", m.sessionBytes.toString())
                    .put("decodedBytes", m.decodedBytes.toString()).put("reassemblyBytes", m.reassemblyBytes.toString())
                    .put("syncBytes", m.syncBytes.toString()).put("queueBytes", m.queueBytes.toString())
                    .put("callBufferBytes", m.callBufferBytes.toString()).put("peakTotalBytes", m.peakTotalBytes.toString())
            }
            "resetMemoryPeak" -> InformationEngine.resetMemoryPeak()
            else -> sessionCall(m, session(a), a)
        }
    }

    private fun sessionCall(m: String, s: InformationEngineSession, a: JSONObject): Any? = when (m) {
        "setLocalCodecs" -> { s.setLocalCodecs(a.getInt("mask")); null }
        "configurePractical" -> {
            if (a.isNull("memoryBudgetBytes")) s.configurePractical() else s.configurePractical(a.getString("memoryBudgetBytes").toLong())
            null
        }
        "codecMemoryBytes" -> s.codecMemoryBytes.toString()
        "releaseCodecMemory" -> { s.releaseCodecMemory(); null }
        "memoryBytes" -> s.memoryBytes?.toString()
        "setLimits" -> {
            s.setLimits(a.getInt("maxMessageBytes"), a.getInt("maxPacketDecodedBytes"), a.getInt("maxFramesPerPacket"), a.getInt("maxAckRanges"))
            null
        }
        "applyPeerCapabilities" -> {
            s.applyPeerCapabilities(PeerCapabilities(a.getString("versions").toLong(), a.getString("codecs").toLong(),
                a.getString("maxMessageBytes").toLong(), a.getString("flags").toLong()))
            null
        }
        "peerCodecs" -> s.peerCodecs
        "addContext" -> {
            s.addContext(a.getString("slot").toLong(), bytes(a, "content"), if (a.isNull("zstdDictionary")) null else bytes(a, "zstdDictionary"),
                a.optBoolean("dynamic", false))
            null
        }
        "addOfferedContext" -> {
            s.addOfferedContext(a.getString("slot").toLong(), a.getInt("flags"), bytes(a, "token16"), bytes(a, "key"), bytes(a, "content"))
            null
        }
        "removeContext" -> { s.removeContext(a.getString("slot").toLong()); null }
        "setDefaults" -> {
            s.setDefaults(a.optString("defaultContext", "0").toLong(), a.optString("defaultContextUtext", "0").toLong(),
                a.optInt("utextPageKind", 0), a.optInt("utextPageParam", 0))
            null
        }
        "buildPacket" -> b64(buildPacket(s, a.getJSONArray("ops"), a.optBoolean("padToPadme", false)))
        "decodeFrames" -> JSONArray().apply { s.decodeFrames(bytes(a, "plaintext")).forEach { put(frameJson(it)) } }
        else -> invalid()
    }

    private fun buildPacket(s: InformationEngineSession, ops: JSONArray, pad: Boolean): ByteArray {
        if (ops.length() == 0) invalid()
        val p = s.newPacket()
        for (i in 0 until ops.length()) {
            val o = ops.getJSONObject(i)
            when (o.getString("op")) {
                "data" -> p.data(bytes(o, "payload"), o.getString("type").toLong(), o.optInt("codec", InfoEngineCodec.AUTO),
                    o.optString("context", "-1").toLong(), o.optInt("checkBytes", 0))
                "practical" -> p.dataPractical(bytes(o, "payload"), o.getString("type").toLong(), o.getInt("family"), o.getInt("linkClass"))
                "ack" -> {
                    val r = o.getJSONArray("ranges")
                    p.ack(List(r.length()) { k -> r.getJSONArray(k).let { it.getString(0).toLong()..it.getString(1).toLong() } })
                }
                "ping" -> p.ping(o.getString("token").toLong())
                "caps" -> p.localCapabilities()
                else -> invalid()
            }
        }
        return p.framesForInspection(pad)
    }

    private fun frameJson(f: InfoEngineFrame): JSONObject = when (f) {
        is InfoEngineFrame.Data -> JSONObject().put("kind", "data").put("type", f.type.toString()).put("codec", f.codec)
            .put("payload", b64(f.payload)).put("fromBatch", f.fromBatch)
        is InfoEngineFrame.Ack -> JSONObject().put("kind", "ack")
            .put("ranges", JSONArray().apply { f.ranges.forEach { put(JSONArray().put(it.first.toString()).put(it.last.toString())) } })
        is InfoEngineFrame.Ping -> JSONObject().put("kind", "control").put("control", if (f.isPong) "pong" else "ping").put("token", f.token.toString())
        is InfoEngineFrame.Capabilities -> JSONObject().put("kind", "control").put("control", "caps").put("caps", JSONObject()
            .put("versions", f.caps.versions.toString()).put("codecs", f.caps.codecs.toString())
            .put("maxMessageBytes", f.caps.maxMessageBytes.toString()).put("flags", f.caps.flags.toString()))
        is InfoEngineFrame.Padding -> JSONObject().put("kind", "control").put("control", "pad")
        is InfoEngineFrame.OtherControl -> JSONObject().put("kind", "control")
            .put("control", when (f.subtype) { 4 -> "contextOffer"; 5 -> "contextState"; else -> "other" }).put("subtype", f.subtype)
    }

    private fun recordFields(arr: JSONArray): List<InfoEngineRecordField> = List(arr.length()) { i ->
        val f = arr.getJSONObject(i)
        val id = f.getInt("id")
        when (f.getString("type")) {
            "uint" -> InfoEngineRecordField.UInt(id, java.lang.Long.parseUnsignedLong(f.getString("value")))
            "sint" -> InfoEngineRecordField.SInt(id, f.getString("value").toLong())
            "time" -> InfoEngineRecordField.Time(id, f.getString("value").toLong())
            "decimal" -> InfoEngineRecordField.Decimal(id, f.getString("mantissa").toLong(), f.getInt("scale"))
            "bytes" -> InfoEngineRecordField.Bytes(id, bytes(f, "value"))
            "string" -> InfoEngineRecordField.Text(id, f.getString("value"))
            "bool" -> InfoEngineRecordField.Bool(id, f.getBoolean("value"))
            else -> invalid()
        }
    }

    private fun recordFieldJson(f: InfoEngineRecordField): JSONObject {
        val o = JSONObject().put("id", f.id)
        return when (f) {
            is InfoEngineRecordField.UInt -> o.put("type", "uint").put("value", java.lang.Long.toUnsignedString(f.value))
            is InfoEngineRecordField.SInt -> o.put("type", "sint").put("value", f.value.toString())
            is InfoEngineRecordField.Time -> o.put("type", "time").put("value", f.unixSeconds.toString())
            is InfoEngineRecordField.Decimal -> o.put("type", "decimal").put("mantissa", f.mantissa.toString()).put("scale", f.scale)
            is InfoEngineRecordField.Bytes -> o.put("type", "bytes").put("value", b64(f.value))
            is InfoEngineRecordField.Text -> o.put("type", "string").put("value", f.value)
            is InfoEngineRecordField.Bool -> o.put("type", "bool").put("value", f.value)
        }
    }

    private fun session(a: JSONObject) = sessions[a.getInt("session")] ?: invalid()
    private fun bytes(o: JSONObject, key: String): ByteArray = Base64.getDecoder().decode(o.getString(key))
    private fun b64(b: ByteArray): String = Base64.getEncoder().encodeToString(b)
    private fun invalid(): Nothing = throw InfoEngineException(14, "INVALID_ARGUMENT")
}
