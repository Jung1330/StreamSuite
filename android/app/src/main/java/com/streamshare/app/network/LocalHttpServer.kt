package com.streamshare.app.network

import android.content.Context
import android.os.Environment
import com.streamshare.app.protocol.PendingTransferRequest
import com.streamshare.app.protocol.ProtocolConstants
import com.streamshare.app.protocol.TransferFileMeta
import com.streamshare.app.protocol.TransferProgress
import com.streamshare.app.protocol.WebDropSharedFile
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

class LocalHttpServer(
    private val context: Context,
    private val deviceId: String,
    private val getDeviceName: () -> String,
    private val getPin: () -> String,
    private val isAutoAcceptTrusted: () -> Boolean,
    private val isTrustedDevice: (String) -> Boolean,
    private val getWebDropFiles: () -> List<WebDropSharedFile>,
    private val onIncomingTransferRequest: (PendingTransferRequest, CompletableDeferred<Boolean>) -> Unit,
    private val onTransferProgress: (TransferProgress) -> Unit,
    private val onClipboardReceived: (senderName: String, text: String) -> Unit
) {
    private var serverSocket: ServerSocket? = null
    private var serverJob: Job? = null
    private val sessionTokens = ConcurrentHashMap<String, String>()
    private val approvedTransfers = ConcurrentHashMap<String, String>() // transferId -> senderName

    var boundPort: Int = ProtocolConstants.DEFAULT_HTTP_PORT
        private set

    fun start(scope: CoroutineScope): Int {
        stop()
        val ss = bindPort(ProtocolConstants.DEFAULT_HTTP_PORT)
        serverSocket = ss
        boundPort = ss.localPort

        serverJob = scope.launch(Dispatchers.IO) {
            while (isActive && !ss.isClosed) {
                try {
                    val client = ss.accept()
                    launch(Dispatchers.IO) {
                        handleClient(client)
                    }
                } catch (_: Exception) {
                }
            }
        }
        return boundPort
    }

    fun stop() {
        serverJob?.cancel()
        serverJob = null
        try {
            serverSocket?.close()
        } catch (_: Exception) {
        }
        serverSocket = null
    }

    private fun bindPort(preferred: Int): ServerSocket {
        for (p in preferred until preferred + 30) {
            try {
                return ServerSocket(p)
            } catch (_: Exception) {
            }
        }
        return ServerSocket(0)
    }

    private suspend fun handleClient(socket: Socket) {
        socket.use { s ->
            s.soTimeout = 65_000
            val input = BufferedInputStream(s.getInputStream(), ProtocolConstants.STREAM_CHUNK_SIZE)
            val output = BufferedOutputStream(s.getOutputStream(), ProtocolConstants.STREAM_CHUNK_SIZE)

            val requestLine = readLine(input) ?: return
            val parts = requestLine.split(" ")
            if (parts.size < 2) return
            val method = parts[0].uppercase()
            val rawTarget = parts[1]
            val qIdx = rawTarget.indexOf('?')
            val path = if (qIdx >= 0) rawTarget.substring(0, qIdx) else rawTarget
            val query = parseQuery(if (qIdx >= 0) rawTarget.substring(qIdx + 1) else "")

            val headers = mutableMapOf<String, String>()
            while (true) {
                val line = readLine(input) ?: break
                if (line.isEmpty()) break
                val colon = line.indexOf(':')
                if (colon > 0) {
                    headers[line.substring(0, colon).trim().lowercase()] =
                        line.substring(colon + 1).trim()
                }
            }

            when {
                method == "GET" && (path == "/" || path == "/webdrop") -> {
                    val html = WebDropHtml.render(getDeviceName()).toByteArray(Charsets.UTF_8)
                    writeResponse(output, 200, "OK", "text/html; charset=utf-8", html)
                }

                method == "GET" && path == "/info" -> {
                    val body = JSONObject().apply {
                        put("protocol", ProtocolConstants.PROTOCOL_ID)
                        put("device_id", deviceId)
                        put("name", getDeviceName())
                        put("os", "android")
                        put("port", boundPort)
                        put("pin_required", true)
                        put("webdrop", true)
                        put("version", ProtocolConstants.APP_VERSION)
                    }.toString().toByteArray(Charsets.UTF_8)
                    writeResponse(output, 200, "OK", "application/json", body)
                }

                method == "POST" && path == "/pair" -> {
                    val bodyBytes = readSmallBody(input, headers)
                    val req = JSONObject(String(bodyBytes, Charsets.UTF_8))
                    val pin = req.optString("pin")
                    val peerId = req.optString("device_id")
                    if (pin != getPin()) {
                        val err = JSONObject().put("ok", false).put("error", "invalid_pin")
                            .toString().toByteArray(Charsets.UTF_8)
                        writeResponse(output, 401, "Unauthorized", "application/json", err)
                    } else {
                        val token = UUID.randomUUID().toString().replace("-", "")
                        sessionTokens[token] = peerId
                        val ok = JSONObject().apply {
                            put("ok", true)
                            put("session_token", token)
                            put("device_id", deviceId)
                            put("name", getDeviceName())
                            put("os", "android")
                            put("trusted", isTrustedDevice(peerId))
                        }.toString().toByteArray(Charsets.UTF_8)
                        writeResponse(output, 200, "OK", "application/json", ok)
                    }
                }

                method == "POST" && path == "/send/request" -> {
                    if (!verifyAuth(headers, query)) {
                        writeResponse(output, 401, "Unauthorized", "application/json",
                            """{"accepted":false,"reason":"unauthorized"}""".toByteArray())
                        return
                    }
                    val bodyBytes = readSmallBody(input, headers)
                    val req = JSONObject(String(bodyBytes, Charsets.UTF_8))
                    val transferId = req.optString("transfer_id", UUID.randomUUID().toString())
                    val senderId = req.optString("sender_id")
                    val senderName = req.optString("sender_name", "Unknown")
                    val senderOs = req.optString("sender_os", "unknown")
                    val filesJson = req.optJSONArray("files") ?: JSONArray()
                    val files = (0 until filesJson.length()).map { i ->
                        val f = filesJson.getJSONObject(i)
                        TransferFileMeta(
                            id = f.optString("id"),
                            name = f.optString("name"),
                            relativePath = f.optString("relative_path").ifBlank { null },
                            size = f.optLong("size"),
                            mime = f.optString("mime").ifBlank { null },
                            sha256 = f.optString("sha256").ifBlank { null },
                            isArchive = f.optBoolean("is_archive", false)
                        )
                    }
                    val totalSize = req.optLong("total_size", files.sumOf { it.size })

                    val accepted = if (isAutoAcceptTrusted() && isTrustedDevice(senderId)) {
                        true
                    } else {
                        val deferred = CompletableDeferred<Boolean>()
                        onIncomingTransferRequest(
                            PendingTransferRequest(transferId, senderId, senderName, senderOs, files, totalSize),
                            deferred
                        )
                        withTimeoutOrNull(60_000L) { deferred.await() }
                    }

                    when (accepted) {
                        true -> {
                            approvedTransfers[transferId] = senderName
                            val resp = JSONObject().put("accepted", true).put("transfer_id", transferId)
                                .toString().toByteArray(Charsets.UTF_8)
                            writeResponse(output, 200, "OK", "application/json", resp)
                        }
                        false -> {
                            val resp = JSONObject().put("accepted", false).put("reason", "rejected")
                                .toString().toByteArray(Charsets.UTF_8)
                            writeResponse(output, 403, "Forbidden", "application/json", resp)
                        }
                        null -> {
                            val resp = JSONObject().put("accepted", false).put("reason", "timeout")
                                .toString().toByteArray(Charsets.UTF_8)
                            writeResponse(output, 408, "Request Timeout", "application/json", resp)
                        }
                    }
                }

                method == "POST" && (path == "/send" || path == "/webdrop/upload") -> {
                    if (!verifyAuth(headers, query)) {
                        writeResponse(output, 401, "Unauthorized", "text/plain", "unauthorized".toByteArray())
                        return
                    }
                    val isWebDrop = path == "/webdrop/upload"
                    val transferId = headers["x-streamshare-transfer-id"] ?: UUID.randomUUID().toString()
                    val peerName = if (isWebDrop) {
                        "WebDrop Browser"
                    } else {
                        approvedTransfers[transferId] ?: run {
                            writeResponse(output, 403, "Forbidden", "text/plain", "transfer_not_approved".toByteArray())
                            return
                        }
                    }
                    val fileId = headers["x-streamshare-file-id"] ?: UUID.randomUUID().toString()
                    val fileName = headers["x-streamshare-file-name"]?.let { decodeUrl(it) }
                        ?: query["name"] ?: "file.bin"
                    val relPath = headers["x-streamshare-relative-path"]?.let { decodeUrl(it) }
                    val expectedSize = headers["x-streamshare-file-size"]?.toLongOrNull()
                        ?: headers["content-length"]?.toLongOrNull() ?: 0L
                    val expectedSha = headers["x-streamshare-sha256"]?.takeIf { it.isNotBlank() }

                    handleStreamingUpload(
                        input, output, headers, transferId, fileId, peerName,
                        fileName, relPath, expectedSize, expectedSha
                    )
                }

                method == "POST" && path == "/clipboard" -> {
                    if (!verifyAuth(headers, query)) {
                        writeResponse(output, 401, "Unauthorized", "text/plain", "unauthorized".toByteArray())
                        return
                    }
                    val bodyBytes = readSmallBody(input, headers)
                    val payload = JSONObject(String(bodyBytes, Charsets.UTF_8))
                    val senderName = payload.optString("sender_name", "Peer")
                    val text = payload.optString("text", "")
                    if (text.isNotEmpty()) {
                        onClipboardReceived(senderName, text)
                    }
                    writeResponse(output, 200, "OK", "application/json", """{"ok":true}""".toByteArray())
                }

                method == "GET" && path == "/webdrop/files" -> {
                    if (!verifyAuth(headers, query)) {
                        writeResponse(output, 401, "Unauthorized", "text/plain", "unauthorized".toByteArray())
                        return
                    }
                    val arr = JSONArray()
                    getWebDropFiles().forEach { f ->
                        arr.put(JSONObject().apply {
                            put("id", f.id)
                            put("name", f.name)
                            put("size", f.size)
                        })
                    }
                    writeResponse(output, 200, "OK", "application/json", arr.toString().toByteArray(Charsets.UTF_8))
                }

                method == "GET" && path.startsWith("/webdrop/download/") -> {
                    if (!verifyAuth(headers, query)) {
                        writeResponse(output, 401, "Unauthorized", "text/plain", "unauthorized".toByteArray())
                        return
                    }
                    val id = decodeUrl(path.removePrefix("/webdrop/download/"))
                    val file = getWebDropFiles().find { it.id == id }
                    if (file == null) {
                        writeResponse(output, 404, "Not Found", "text/plain", "not_found".toByteArray())
                        return
                    }
                    val stream = context.contentResolver.openInputStream(file.uri)
                    if (stream == null) {
                        writeResponse(output, 404, "Not Found", "text/plain", "unreadable".toByteArray())
                        return
                    }
                    stream.use { ins ->
                        val headerText = buildString {
                            append("HTTP/1.1 200 OK\r\n")
                            append("Content-Type: application/octet-stream\r\n")
                            append("Content-Disposition: attachment; filename=\"${file.name.replace("\"", "_")}\"\r\n")
                            if (file.size > 0) append("Content-Length: ${file.size}\r\n")
                            append("Connection: close\r\n\r\n")
                        }
                        output.write(headerText.toByteArray(Charsets.UTF_8))
                        val buf = ByteArray(ProtocolConstants.STREAM_CHUNK_SIZE)
                        while (true) {
                            val n = ins.read(buf)
                            if (n <= 0) break
                            output.write(buf, 0, n)
                        }
                        output.flush()
                    }
                }

                else -> {
                    writeResponse(output, 404, "Not Found", "text/plain", "Not Found".toByteArray())
                }
            }
        }
    }

    private fun handleStreamingUpload(
        input: BufferedInputStream,
        output: BufferedOutputStream,
        headers: Map<String, String>,
        transferId: String,
        fileId: String,
        peerName: String,
        fileName: String,
        relPath: String?,
        expectedSize: Long,
        expectedSha: String?
    ) {
        val baseDir = File(
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
            "StreamShare"
        ).apply { mkdirs() }

        val targetFile = uniqueDestFile(baseDir, sanitizeRelativePath(relPath ?: fileName))
        targetFile.parentFile?.mkdirs()
        val tempFile = File(targetFile.parentFile, "${targetFile.name}.streamshare.part")

        val digest = MessageDigest.getInstance("SHA-256")
        val startedMs = System.currentTimeMillis()
        var lastEmitMs = startedMs
        var written = 0L

        val isChunked = headers["transfer-encoding"]?.contains("chunked", ignoreCase = true) == true
        val contentLength = headers["content-length"]?.toLongOrNull() ?: -1L

        try {
            FileOutputStream(tempFile).use { fos ->
                val buf = ByteArray(ProtocolConstants.STREAM_CHUNK_SIZE)
                if (isChunked) {
                    while (true) {
                        val sizeLine = readLine(input) ?: break
                        val chunkSize = sizeLine.substringBefore(';').trim().toIntOrNull(16) ?: break
                        if (chunkSize == 0) {
                            readLine(input) // trailing CRLF
                            break
                        }
                        var remaining = chunkSize
                        while (remaining > 0) {
                            val n = input.read(buf, 0, minOf(buf.size, remaining))
                            if (n <= 0) break
                            fos.write(buf, 0, n)
                            digest.update(buf, 0, n)
                            written += n
                            remaining -= n
                            val now = System.currentTimeMillis()
                            if (now - lastEmitMs >= 120L) {
                                lastEmitMs = now
                                emitProgress(transferId, fileId, fileName, peerName, written, maxOf(expectedSize, written), startedMs, "transferring")
                            }
                        }
                        readLine(input) // chunk trailing CRLF
                    }
                } else {
                    var remaining = if (contentLength >= 0) contentLength else Long.MAX_VALUE
                    while (remaining > 0) {
                        val toRead = minOf(buf.size.toLong(), remaining).toInt()
                        val n = input.read(buf, 0, toRead)
                        if (n <= 0) break
                        fos.write(buf, 0, n)
                        digest.update(buf, 0, n)
                        written += n
                        if (contentLength >= 0) remaining -= n
                        val now = System.currentTimeMillis()
                        if (now - lastEmitMs >= 120L) {
                            lastEmitMs = now
                            emitProgress(transferId, fileId, fileName, peerName, written, maxOf(expectedSize, written), startedMs, "transferring")
                        }
                    }
                }
                fos.flush()
            }

            val shaHex = digest.digest().joinToString("") { "%02x".format(it) }
            val verified = expectedSha == null || expectedSha.equals(shaHex, ignoreCase = true)
            if (!verified) {
                tempFile.delete()
                emitProgress(transferId, fileId, fileName, peerName, written, maxOf(expectedSize, written), startedMs, "failed", shaHex, false, "SHA-256 mismatch")
                writeResponse(output, 422, "Unprocessable Entity", "text/plain", "SHA-256 mismatch".toByteArray())
                return
            }

            tempFile.renameTo(targetFile)
            emitProgress(transferId, fileId, fileName, peerName, written, maxOf(expectedSize, written), startedMs, "completed", shaHex, true)

            val resp = JSONObject().apply {
                put("ok", true)
                put("file_id", fileId)
                put("bytes_written", written)
                put("sha256", shaHex)
                put("verified", true)
                put("saved_path", targetFile.name)
            }.toString().toByteArray(Charsets.UTF_8)
            writeResponse(output, 200, "OK", "application/json", resp)
        } catch (e: Exception) {
            tempFile.delete()
            emitProgress(transferId, fileId, fileName, peerName, written, maxOf(expectedSize, written), startedMs, "failed", error = e.message)
            writeResponse(output, 500, "Internal Server Error", "text/plain", (e.message ?: "error").toByteArray())
        }
    }

    private fun emitProgress(
        transferId: String,
        fileId: String,
        fileName: String,
        peerName: String,
        bytes: Long,
        total: Long,
        startedMs: Long,
        status: String,
        sha256: String? = null,
        verified: Boolean? = null,
        error: String? = null
    ) {
        val elapsedSec = maxOf((System.currentTimeMillis() - startedMs) / 1000.0, 0.001)
        val bps = bytes / elapsedSec
        val speedMbps = bps / (1024.0 * 1024.0)
        val pct = if (total > 0) ((bytes.toDouble() / total.toDouble()) * 100.0).toFloat() else 100f
        val eta = if (bps > 1.0) maxOf(0L, total - bytes) / bps else 0.0
        onTransferProgress(
            TransferProgress(
                transferId = transferId,
                fileId = fileId,
                fileName = fileName,
                direction = "receive",
                peerName = peerName,
                bytesTransferred = bytes,
                totalBytes = total,
                speedMbps = speedMbps,
                percent = pct.coerceIn(0f, 100f),
                etaSeconds = eta,
                status = status,
                sha256 = sha256,
                verified = verified,
                error = error
            )
        )
    }

    private fun verifyAuth(headers: Map<String, String>, query: Map<String, String>): Boolean {
        val pin = headers["x-streamshare-pin"] ?: query["pin"]
        if (pin != null && pin == getPin()) return true
        val token = headers["x-streamshare-token"]
        if (token != null && sessionTokens.containsKey(token)) return true
        return false
    }

    private fun readSmallBody(input: BufferedInputStream, headers: Map<String, String>): ByteArray {
        val len = headers["content-length"]?.toIntOrNull() ?: return ByteArray(0)
        val out = ByteArray(len.coerceAtMost(2 * 1024 * 1024))
        var offset = 0
        while (offset < out.size) {
            val n = input.read(out, offset, out.size - offset)
            if (n <= 0) break
            offset += n
        }
        return out
    }

    private fun readLine(input: InputStream): String? {
        val baos = ByteArrayOutputStream()
        var b = input.read()
        if (b == -1) return null
        while (b != -1) {
            if (b == '\n'.code) break
            if (b != '\r'.code) baos.write(b)
            b = input.read()
        }
        return baos.toString("UTF-8")
    }

    private fun writeResponse(
        output: OutputStream,
        code: Int,
        reason: String,
        contentType: String,
        body: ByteArray
    ) {
        val headers = buildString {
            append("HTTP/1.1 $code $reason\r\n")
            append("Content-Type: $contentType\r\n")
            append("Content-Length: ${body.size}\r\n")
            append("Access-Control-Allow-Origin: *\r\n")
            append("Connection: close\r\n\r\n")
        }
        output.write(headers.toByteArray(Charsets.UTF_8))
        output.write(body)
        output.flush()
    }

    private fun parseQuery(qs: String): Map<String, String> {
        if (qs.isBlank()) return emptyMap()
        return qs.split("&").mapNotNull { part ->
            val idx = part.indexOf('=')
            if (idx > 0) decodeUrl(part.substring(0, idx)) to decodeUrl(part.substring(idx + 1))
            else null
        }.toMap()
    }

    private fun decodeUrl(s: String): String =
        try { URLDecoder.decode(s, "UTF-8") } catch (_: Exception) { s }

    private fun sanitizeRelativePath(raw: String): String {
        val cleaned = raw.replace('\\', '/')
            .split('/')
            .filter { it.isNotBlank() && it != "." && it != ".." }
            .joinToString("/")
        return cleaned.ifBlank { "file.bin" }
    }

    private fun uniqueDestFile(baseDir: File, rel: String): File {
        val candidate = File(baseDir, rel)
        if (!candidate.exists()) return candidate
        val parent = candidate.parentFile ?: baseDir
        val name = candidate.name
        val dot = name.lastIndexOf('.')
        val stem = if (dot > 0) name.substring(0, dot) else name
        val ext = if (dot > 0) name.substring(dot) else ""
        for (i in 1..9999) {
            val next = File(parent, "$stem ($i)$ext")
            if (!next.exists()) return next
        }
        return File(parent, "$stem-${UUID.randomUUID()}$ext")
    }
}
