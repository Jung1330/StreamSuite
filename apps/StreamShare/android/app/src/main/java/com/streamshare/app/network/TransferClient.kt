package com.streamshare.app.network

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import com.streamshare.app.protocol.PeerDevice
import com.streamshare.app.protocol.ProtocolConstants
import com.streamshare.app.protocol.TransferFileMeta
import com.streamshare.app.protocol.TransferProgress
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okio.BufferedSink
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.TimeUnit

class TransferClient(private val context: Context) {

    private val client = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .writeTimeout(0, TimeUnit.SECONDS)
        .readTimeout(65, TimeUnit.SECONDS)
        .build()

    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val octetMedia = "application/octet-stream".toMediaType()

    suspend fun pairManualPeer(
        address: String,
        pin: String,
        myDeviceId: String,
        myDeviceName: String
    ): Result<PeerDevice> = withContext(Dispatchers.IO) {
        try {
            val clean = address.trim()
                .removePrefix("http://")
                .removePrefix("https://")
                .substringBefore("/")
            val colonIdx = clean.lastIndexOf(':')
            val host = if (colonIdx > 0) clean.substring(0, colonIdx) else clean
            val port = if (colonIdx > 0) {
                clean.substring(colonIdx + 1).toIntOrNull() ?: ProtocolConstants.DEFAULT_HTTP_PORT
            } else {
                ProtocolConstants.DEFAULT_HTTP_PORT
            }
            val baseUrl = "http://$host:$port"

            val infoResp = client.newCall(Request.Builder().url("$baseUrl/info").get().build()).execute()
            if (!infoResp.isSuccessful) return@withContext Result.failure(Exception("HTTP ${infoResp.code}"))
            val info = JSONObject(infoResp.body?.string() ?: "{}")

            val pairBody = JSONObject().apply {
                put("device_id", myDeviceId)
                put("name", myDeviceName)
                put("os", "android")
                put("pin", pin)
            }.toString().toRequestBody(jsonMedia)

            val pairResp = client.newCall(
                Request.Builder().url("$baseUrl/pair").post(pairBody).build()
            ).execute()
            val pairJson = JSONObject(pairResp.body?.string() ?: "{}")
            if (!pairResp.isSuccessful || !pairJson.optBoolean("ok", false)) {
                return@withContext Result.failure(Exception(pairJson.optString("error", "Invalid PIN")))
            }

            Result.success(
                PeerDevice(
                    deviceId = info.optString("device_id", UUID.randomUUID().toString()),
                    name = info.optString("name", host),
                    os = info.optString("os", "unknown"),
                    ip = host,
                    port = port,
                    pinRequired = info.optBoolean("pin_required", true),
                    webdrop = info.optBoolean("webdrop", true),
                    version = info.optString("version", ProtocolConstants.APP_VERSION),
                    trusted = pairJson.optBoolean("trusted", false),
                    manual = true,
                    pin = pin,
                    sessionToken = pairJson.optString("session_token").ifBlank { null },
                    lastSeenMs = System.currentTimeMillis()
                )
            )
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun sendClipboard(
        peer: PeerDevice,
        text: String,
        pin: String,
        myDeviceId: String,
        myDeviceName: String
    ): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val payload = JSONObject().apply {
                put("sender_id", myDeviceId)
                put("sender_name", myDeviceName)
                put("text", text)
            }.toString().toRequestBody(jsonMedia)

            val req = Request.Builder()
                .url("http://${peer.ip}:${peer.port}/clipboard")
                .applyAuth(peer, pin)
                .post(payload)
                .build()

            client.newCall(req).execute().use { resp ->
                if (resp.isSuccessful) Result.success(Unit)
                else Result.failure(Exception("HTTP ${resp.code}"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun sendUris(
        peer: PeerDevice,
        uris: List<Uri>,
        pin: String,
        myDeviceId: String,
        myDeviceName: String,
        onProgress: (TransferProgress) -> Unit
    ): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            if (uris.isEmpty()) return@withContext Result.failure(Exception("No files"))

            val prepared = uris.map { uri ->
                val (name, size) = queryUriMeta(uri)
                val sha = computeUriSha256(uri)
                val mime = context.contentResolver.getType(uri) ?: "application/octet-stream"
                uri to TransferFileMeta(
                    id = UUID.randomUUID().toString(),
                    name = name,
                    size = size,
                    mime = mime,
                    sha256 = sha
                )
            }

            val transferId = UUID.randomUUID().toString()
            val totalSize = prepared.sumOf { it.second.size }
            val filesJson = JSONArray().apply {
                prepared.forEach { (_, meta) ->
                    put(JSONObject().apply {
                        put("id", meta.id)
                        put("name", meta.name)
                        put("size", meta.size)
                        put("mime", meta.mime)
                        put("sha256", meta.sha256)
                        put("is_archive", false)
                    })
                }
            }

            val offerBody = JSONObject().apply {
                put("transfer_id", transferId)
                put("sender_id", myDeviceId)
                put("sender_name", myDeviceName)
                put("sender_os", "android")
                put("files", filesJson)
                put("total_size", totalSize)
            }.toString().toRequestBody(jsonMedia)

            val baseUrl = "http://${peer.ip}:${peer.port}"
            val offerReq = Request.Builder()
                .url("$baseUrl/send/request")
                .header("X-StreamShare-Device-Id", myDeviceId)
                .applyAuth(peer, pin)
                .post(offerBody)
                .build()

            client.newCall(offerReq).execute().use { resp ->
                if (!resp.isSuccessful) {
                    return@withContext Result.failure(Exception("Rejected / HTTP ${resp.code}"))
                }
                val json = JSONObject(resp.body?.string() ?: "{}")
                if (!json.optBoolean("accepted", false)) {
                    return@withContext Result.failure(Exception(json.optString("reason", "Rejected")))
                }
            }

            // Stream each file directly from ContentResolver (zero full-file RAM buffering)
            for ((uri, meta) in prepared) {
                val startedMs = System.currentTimeMillis()
                var lastEmitMs = startedMs

                val streamingBody = object : RequestBody() {
                    override fun contentType(): MediaType = octetMedia
                    override fun contentLength(): Long = if (meta.size > 0) meta.size else -1L
                    override fun writeTo(sink: BufferedSink) {
                        val ins = context.contentResolver.openInputStream(uri)
                            ?: throw IllegalStateException("Cannot open file")
                        ins.use { stream ->
                            val buf = ByteArray(ProtocolConstants.STREAM_CHUNK_SIZE)
                            var sent = 0L
                            while (true) {
                                val n = stream.read(buf)
                                if (n <= 0) break
                                sink.write(buf, 0, n)
                                sent += n
                                val now = System.currentTimeMillis()
                                if (now - lastEmitMs >= 120L) {
                                    lastEmitMs = now
                                    emitSendProgress(onProgress, transferId, meta, peer.name, sent, startedMs, "transferring")
                                }
                            }
                            sink.flush()
                        }
                    }
                }

                val uploadReq = Request.Builder()
                    .url("$baseUrl/send")
                    .applyAuth(peer, pin)
                    .header("X-StreamShare-Transfer-Id", transferId)
                    .header("X-StreamShare-File-Id", meta.id)
                    .header("X-StreamShare-File-Name", URLEncoder.encode(meta.name, "UTF-8").replace("+", "%20"))
                    .header("X-StreamShare-File-Size", meta.size.toString())
                    .apply { meta.sha256?.let { header("X-StreamShare-Sha256", it) } }
                    .post(streamingBody)
                    .build()

                client.newCall(uploadReq).execute().use { resp ->
                    if (resp.isSuccessful) {
                        val r = JSONObject(resp.body?.string() ?: "{}")
                        emitSendProgress(
                            onProgress, transferId, meta, peer.name, meta.size, startedMs,
                            "completed", r.optString("sha256").ifBlank { meta.sha256 },
                            r.optBoolean("verified", true)
                        )
                    } else {
                        emitSendProgress(
                            onProgress, transferId, meta, peer.name, 0L, startedMs,
                            "failed", verified = false, error = "HTTP ${resp.code}"
                        )
                    }
                }
            }
            Result.success(Unit)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    fun queryUriMeta(uri: Uri): Pair<String, Long> {
        var name = "file.bin"
        var size = 0L
        context.contentResolver.query(uri, null, null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
                if (nameIdx >= 0) name = cursor.getString(nameIdx) ?: name
                if (sizeIdx >= 0) size = cursor.getLong(sizeIdx)
            }
        }
        return name to size
    }

    private fun computeUriSha256(uri: Uri): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val buf = ByteArray(ProtocolConstants.STREAM_CHUNK_SIZE)
        context.contentResolver.openInputStream(uri)?.use { ins ->
            while (true) {
                val n = ins.read(buf)
                if (n <= 0) break
                digest.update(buf, 0, n)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    private fun emitSendProgress(
        onProgress: (TransferProgress) -> Unit,
        transferId: String,
        meta: TransferFileMeta,
        peerName: String,
        sent: Long,
        startedMs: Long,
        status: String,
        sha256: String? = null,
        verified: Boolean? = null,
        error: String? = null
    ) {
        val elapsedSec = maxOf((System.currentTimeMillis() - startedMs) / 1000.0, 0.001)
        val bps = sent / elapsedSec
        val speedMbps = bps / (1024.0 * 1024.0)
        val total = maxOf(meta.size, sent)
        val pct = if (total > 0) ((sent.toDouble() / total.toDouble()) * 100.0).toFloat() else 100f
        val eta = if (bps > 1.0) maxOf(0L, total - sent) / bps else 0.0
        onProgress(
            TransferProgress(
                transferId = transferId,
                fileId = meta.id,
                fileName = meta.name,
                direction = "send",
                peerName = peerName,
                bytesTransferred = sent,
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

    private fun Request.Builder.applyAuth(peer: PeerDevice, pin: String): Request.Builder {
        peer.sessionToken?.let { header("X-StreamShare-Token", it) }
        val effectivePin = pin.ifBlank { peer.pin.orEmpty() }
        if (effectivePin.isNotBlank()) header("X-StreamShare-Pin", effectivePin)
        return this
    }
}
