package com.smartpath.astrashare

import java.io.BufferedOutputStream
import java.io.EOFException
import java.io.InputStream
import java.io.OutputStream
import java.io.RandomAccessFile
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketException
import java.net.SocketTimeoutException
import java.nio.charset.StandardCharsets
import java.util.Locale
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.Semaphore
import java.util.concurrent.ThreadFactory
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong
import java.io.File

/** Java/Kotlin-only HTTP/1.1 server: zero external dependencies and no open filesystem API. */
class ShareHttpServer(
    private val address: InetAddress,
    private val record: ReleaseRecord,
    private val sealedApk: File,
    private val lifetimeMillis: Long = 10 * 60 * 1000L,
    private val clock: () -> Long = { System.nanoTime() / 1_000_000L }
) : AutoCloseable {
    init {
        require(lifetimeMillis in 500L..(20 * 60 * 1000L))
        require(address is java.net.Inet4Address && !address.isAnyLocalAddress && !address.isLoopbackAddress && !address.isLinkLocalAddress && address.isSiteLocalAddress && !address.isMulticastAddress) { "Bind one verified IPv4 interface" }
        require(sealedApk.isFile && sealedApk.length() == record.sizeBytes) { "Staged artifact missing or changed" }
    }

    private val token = ReleaseTrust.secureToken()
    private val started = clock()
    private val running = AtomicBoolean(false)
    private val activeStreams = Semaphore(2, true)
    private val clients = ConcurrentHashMap.newKeySet<Socket>()
    private val transferBudget = AtomicLong(record.sizeBytes * 6L)
    val isRunning: Boolean get() = running.get()
    private val bytesTransferred = AtomicLong(0)
    private val completedTransfers = AtomicInteger(0)
    private val workerIds = AtomicInteger(0)
    private val workers = ThreadPoolExecutor(
        4, 4, 0, TimeUnit.MILLISECONDS, ArrayBlockingQueue(8),
        ThreadFactory { job -> Thread(job, "astra-share-worker-${workerIds.incrementAndGet()}").apply { isDaemon = true } },
        ThreadPoolExecutor.AbortPolicy()
    )
    private var listener: ServerSocket? = null
    private var acceptThread: Thread? = null

    val port: Int get() = listener?.localPort ?: error("Server not started")
    val downloadUrl: String get() = "http://${address.hostAddress}:$port/s/$token/"
    val transferredBytes: Long get() = bytesTransferred.get()
    // Counts fully written HTTP responses, not verified recipient downloads or installations.
    val finishedTransfers: Int get() = completedTransfers.get()
    val isExpired: Boolean get() = clock() - started >= lifetimeMillis

    @Synchronized fun start(): ShareHttpServer {
        check(!running.get()) { "Already started" }
        check(!isExpired) { "Sharing session expired" }
        val socket = ServerSocket()
        socket.reuseAddress = false
        socket.soTimeout = 1000
        try { socket.bind(InetSocketAddress(address, 0), 12) }
        catch (failure: Exception) { socket.close(); throw failure }
        listener = socket
        running.set(true)
        acceptThread = Thread({ acceptLoop(socket) }, "astra-share-accept").apply { isDaemon = true; start() }
        return this
    }

    private fun acceptLoop(server: ServerSocket) {
        try {
            while (running.get() && !isExpired) {
                try {
                    val client = server.accept()
                    client.soTimeout = 4500
                    clients.add(client)
                    if (!running.get()) {
                        clients.remove(client)
                        client.close()
                        break
                    }
                    try {
                        workers.execute {
                            try { client.use { handle(it) } }
                            finally { clients.remove(client) }
                        }
                    } catch (_: RejectedExecutionException) {
                        clients.remove(client)
                        client.close()
                    }
                } catch (_: SocketTimeoutException) {
                    // Poll expiry without a timer or background Android service.
                } catch (_: SocketException) {
                    if (running.get()) break
                }
            }
        } finally { close() }
    }

    data class Request(val verb: String, val path: String, val headers: Map<String, String>)

    /** Strict bounded parser rejects bodies, malformed lines, duplicate headers and HTTP pipelining. */
    private fun parse(input: InputStream, deadline: Long): Request {
        val requestLine = asciiLine(input, 2048, deadline)
        val parts = requestLine.split(' ')
        require(parts.size == 3 && parts[2] == "HTTP/1.1") { "Bad HTTP request line" }
        require(parts[0] in listOf("GET", "HEAD")) { "Method not allowed" }
        require(parts[1].startsWith('/') && !parts[1].contains('?') && !parts[1].contains('#'))
        val headers = linkedMapOf<String, String>()
        var budget = 0
        while (true) {
            val l = asciiLine(input, 2048, deadline)
            budget += l.length + 2
            require(budget <= 8192) { "Headers too large" }
            if (l.isEmpty()) break
            require(!l.startsWith(' ') && !l.startsWith('\t'))
            val sep = l.indexOf(':')
            require(sep > 0 && sep < 100)
            val name = l.substring(0, sep).lowercase(Locale.ROOT)
            require(name.matches(Regex("[a-z0-9-]+")) && name !in headers) { "Duplicate/invalid header" }
            headers[name] = l.substring(sep + 1).trim()
        }
        require("transfer-encoding" !in headers && headers["content-length"] in listOf(null, "0"))
        require("origin" !in headers) { "Browser cross-origin requests not accepted" }
        require("host" in headers && headers.getValue("host") == "${address.hostAddress}:$port")
        // Never trust forwarded host/proxy request rewriting on a local install portal.
        require("x-forwarded-host" !in headers && "forwarded" !in headers)
        return Request(parts[0], parts[1], headers)
    }

    private fun asciiLine(input: InputStream, max: Int, deadline: Long): String {
        val out = StringBuilder()
        while (true) {
            require(running.get() && !isExpired && clock() < deadline)
            val b = input.read()
            if (b < 0) throw EOFException("Unexpected end of request")
            if (b == 10) {
                require(out.isNotEmpty() && out.last() == '\r') { "CRLF required" }
                out.setLength(out.length - 1)
                return out.toString()
            }
            require(b in 32..126 || b == 13) { "Non-ASCII/control input" }
            require(out.length < max) { "Request line too long" }
            out.append(b.toChar())
        }
    }

    private fun handle(socket: Socket) {
        try {
            if (!running.get() || isExpired) { errorResponse(socket, 410, "Expired"); return }
            val r = try { parse(socket.getInputStream().buffered(4096), clock() + 5000L) }
                    catch (_: Exception) { errorResponse(socket, 400, "Bad request"); return }
            // Exact token-matched endpoints; do not decode, normalize, or map paths to files.
            val base = "/s/$token/"
            if (!r.path.startsWith(base)) { errorResponse(socket, 404, "Not found", r.verb == "HEAD"); return }
            when (r.path.removePrefix(base)) {
                "" -> page(socket, r.verb == "HEAD")
                "info.json" -> info(socket, r.verb == "HEAD")
                "app.apk" -> file(socket, r)
                else -> errorResponse(socket, 404, "Not found", r.verb == "HEAD")
            }
        } catch (_: Exception) { /* client disconnected; no sensitive log data */ }
    }

    private fun sendHeaders(out: OutputStream, code: Int, reason: String, mime: String,
                            len: Long, extra: Map<String, String> = emptyMap()) {
        val head = buildString {
            append("HTTP/1.1 $code $reason\r\n")
            append("Content-Type: $mime\r\n")
            append("Content-Length: $len\r\n")
            append("Connection: close\r\n")
            append("Cache-Control: private, no-store\r\n")
            append("X-Content-Type-Options: nosniff\r\n")
            append("Referrer-Policy: no-referrer\r\n")
            append("X-Frame-Options: DENY\r\n")
            append("Cross-Origin-Resource-Policy: same-origin\r\n")
            append("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\r\n")
            for ((k,v) in extra) append("$k: $v\r\n")
            append("\r\n")
        }
        out.write(head.toByteArray(StandardCharsets.US_ASCII))
    }

    private fun response(socket: Socket, code: Int, reason: String, mime: String, data: ByteArray, head: Boolean) {
        val o = socket.getOutputStream().buffered(8192)
        sendHeaders(o, code, reason, mime, data.size.toLong())
        if (!head) o.write(data)
        o.flush()
    }
    private fun errorResponse(socket: Socket, code: Int, reason: String, head: Boolean = false) =
        response(socket, code, reason, "text/plain; charset=utf-8", reason.toByteArray(), head)

    private fun page(socket: Socket, head: Boolean) {
        val appName = if (record.packageId in setOf("com.smartpathapps.mesh", "com.smartpathapps.mesh.qa")) "RoamMesh" else "Hajj &amp; Umrah Offline Chat"
        val html = """<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>$appName Offline Install</title><style>body{font:1rem/1.6 system-ui;max-width:42rem;margin:3rem auto;padding:1rem;color:#152a3b;background:#fafcff}a{display:inline-block;padding:1rem 1.4rem;background:#174ea6;color:white;border-radius:12px;font-weight:650;text-decoration:none}code{word-break:break-all}aside{background:#fff1e6;border-radius:12px;padding:1rem}</style></head><body><h1>Download $appName without internet</h1><p>You reached this page over the sender's local Wi-Fi network. No mobile-data connection is needed for this transfer.</p><p><strong>${record.packageId}</strong><br>Version ${record.versionCode} · ${record.sizeBytes} bytes</p><p><a href="app.apk" download="${record.fileName}">Download Android APK</a></p><p>After downloading, open the file and review the Android install prompt. Installation is never automatic.</p><aside><strong>Security:</strong> Install only when you recognize and trust the sender. This Friends QA page shows the APK hash and signing certificate. Verify them against information you received directly from SmartPath. A local HTTP page cannot prove the sender's identity. Do not bypass unexpected Android warnings. If already installed from Google Play, prefer Play updates.</aside><p>File SHA-256: <code>${record.sha256}</code></p><p>APK signer certificate SHA-256: <code>${record.signingCertSha256}</code></p><p>If your browser reports this Wi-Fi has no internet, stay connected to it to finish the local transfer.</p></body></html>"""
        response(socket, 200, "OK", "text/html; charset=utf-8", html.toByteArray(StandardCharsets.UTF_8), head)
    }
    private fun info(socket: Socket, head: Boolean) {
        val json = """{"schema":2,"packageId":"${record.packageId}","versionCode":${record.versionCode},"sizeBytes":${record.sizeBytes},"sha256":"${record.sha256}","signingCertSha256":"${record.signingCertSha256}"}"""
        response(socket, 200, "OK", "application/json; charset=utf-8", json.toByteArray(), head)
    }

    /** Single-range RFC 7233. No multipart ranges: short, robust, browser-compatible resume. */
    internal fun parseRange(header: String?, length: Long): LongRange? {
        if (header == null) return null
        require(length > 0 && header.startsWith("bytes=") && !header.contains(','))
        val value = header.removePrefix("bytes=")
        val match = Regex("(\\d*)-(\\d*)").matchEntire(value) ?: error("Malformed range")
        val a = match.groupValues[1]
        val b = match.groupValues[2]
        require(a.isNotEmpty() || b.isNotEmpty())
        if (a.isEmpty()) {
            val suffix = b.toLong()
            require(suffix > 0)
            return (length - suffix).coerceAtLeast(0L)..(length - 1L)
        }
        val start = a.toLong()
        require(start < length)
        val end = if (b.isEmpty()) length - 1 else minOf(b.toLong(), length - 1)
        require(end >= start)
        return start..end
    }

    private fun file(socket: Socket, request: Request) {
        val etag = "\"${record.sha256}\""
        val rangeHeader = if (request.headers["if-range"] != null && request.headers["if-range"] != etag)
            null else request.headers["range"]
        val range = try { parseRange(rangeHeader, record.sizeBytes) }
        catch (_: Exception) {
            val out = socket.getOutputStream()
            sendHeaders(out, 416, "Range Not Satisfiable", "text/plain", 0L,
                mapOf("Content-Range" to "bytes */${record.sizeBytes}"))
            out.flush()
            return
        }
        val start = range?.first ?: 0L
        val end = range?.last ?: record.sizeBytes - 1L
        val bytes = end - start + 1L
        if (request.verb == "GET" && !activeStreams.tryAcquire()) {
            errorResponse(socket, 503, "Busy"); return
        }
        try {
            val out = BufferedOutputStream(socket.getOutputStream(), 128 * 1024)
            val extras = linkedMapOf("Accept-Ranges" to "bytes", "ETag" to etag,
                "Content-Disposition" to "attachment; filename=\"${record.fileName}\"")
            if (range != null) extras["Content-Range"] = "bytes $start-$end/${record.sizeBytes}"
            sendHeaders(out, if (range != null) 206 else 200, if (range != null) "Partial Content" else "OK",
                "application/vnd.android.package-archive", bytes, extras)
            if (request.verb == "GET") {
                RandomAccessFile(sealedApk, "r").use { input ->
                    input.seek(start)
                    var remaining = bytes
                    val buffer = ByteArray(128 * 1024)
                    while (remaining > 0 && running.get() && !isExpired) {
                        val read = input.read(buffer, 0, minOf(remaining, buffer.size.toLong()).toInt())
                        if (read < 0) throw EOFException("Staged artifact was truncated")
                        val available = transferBudget.getAndUpdate { budget ->
                            if (budget >= read) budget - read else budget
                        }
                        require(available >= read) { "Session transfer limit reached" }
                        out.write(buffer, 0, read)
                        bytesTransferred.addAndGet(read.toLong())
                        remaining -= read
                    }
                    require(remaining == 0L) { "Interrupted transfer" }
                    out.flush()
                    if (start == 0L && bytes == record.sizeBytes) completedTransfers.incrementAndGet()
                }
            } else out.flush()
        } finally { if (request.verb == "GET") activeStreams.release() }
    }

    @Synchronized override fun close() {
        if (running.getAndSet(false)) {
            runCatching { listener?.close() }
            clients.forEach { runCatching { it.close() } }
            clients.clear()
            workers.shutdownNow()
        }
    }
}
