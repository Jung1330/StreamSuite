package com.streamshare.app.protocol

import android.net.Uri
import java.net.Inet4Address
import java.net.NetworkInterface

object ProtocolConstants {
    const val PROTOCOL_ID = "streamshare/1"
    const val APP_VERSION = "1.0.0"
    const val UDP_DISCOVERY_PORT = 45890
    const val DEFAULT_HTTP_PORT = 45891
    const val STREAM_CHUNK_SIZE = 128 * 1024
}

data class PeerDevice(
    val deviceId: String,
    val name: String,
    val os: String,
    val ip: String,
    val port: Int,
    val pinRequired: Boolean = true,
    val webdrop: Boolean = true,
    val version: String = ProtocolConstants.APP_VERSION,
    val trusted: Boolean = false,
    val manual: Boolean = false,
    val pin: String? = null,
    val sessionToken: String? = null,
    val lastSeenMs: Long = System.currentTimeMillis()
)

data class TransferFileMeta(
    val id: String,
    val name: String,
    val relativePath: String? = null,
    val size: Long,
    val mime: String? = null,
    val sha256: String? = null,
    val isArchive: Boolean = false
)

data class PendingTransferRequest(
    val transferId: String,
    val senderId: String,
    val senderName: String,
    val senderOs: String,
    val files: List<TransferFileMeta>,
    val totalSize: Long
)

data class TransferProgress(
    val transferId: String,
    val fileId: String,
    val fileName: String,
    val direction: String, // "send" | "receive"
    val peerName: String,
    val bytesTransferred: Long,
    val totalBytes: Long,
    val speedMbps: Double,
    val percent: Float,
    val etaSeconds: Double,
    val status: String, // "transferring" | "completed" | "failed" | "rejected"
    val sha256: String? = null,
    val verified: Boolean? = null,
    val error: String? = null
)

data class ClipboardEntry(
    val id: String,
    val senderName: String,
    val text: String,
    val timestamp: String,
    val direction: String // "in" | "out"
)

data class WebDropSharedFile(
    val id: String,
    val name: String,
    val uri: Uri,
    val size: Long
)

object NetworkUtils {
    private fun isIgnoredIface(name: String): Boolean {
        val n = name.lowercase()
        return n.startsWith("rmnet") || n.startsWith("ccmni") || n.startsWith("tun") ||
            n.startsWith("ppp") || n.startsWith("dummy") || n.startsWith("lo")
    }

    fun getLocalIpv4Address(): String {
        return try {
            val interfaces = NetworkInterface.getNetworkInterfaces() ?: return "127.0.0.1"
            val scored = mutableListOf<Pair<Int, String>>()
            while (interfaces.hasMoreElements()) {
                val iface = interfaces.nextElement()
                if (!iface.isUp || iface.isLoopback || isIgnoredIface(iface.name)) continue
                val addrs = iface.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (addr is Inet4Address && !addr.isLoopbackAddress && !addr.isLinkLocalAddress) {
                        val ip = addr.hostAddress ?: continue
                        val n = iface.name.lowercase()
                        var score = 0
                        if (n.startsWith("ap") || n.startsWith("swlan") || n.startsWith("softap")) score += 80
                        else if (n.startsWith("wlan")) score += 60
                        if (ip.startsWith("192.168.")) score += 40
                        else if (ip.startsWith("10.")) score += 15
                        else if (ip.startsWith("172.")) score += 10
                        scored.add(score to ip)
                    }
                }
            }
            scored.maxByOrNull { it.first }?.second ?: "127.0.0.1"
        } catch (_: Exception) {
            "127.0.0.1"
        }
    }

    fun getBroadcastAddresses(): List<java.net.InetAddress> {
        val result = linkedSetOf<java.net.InetAddress>()
        try {
            result.add(java.net.InetAddress.getByName("255.255.255.255"))
            val interfaces = NetworkInterface.getNetworkInterfaces()
            while (interfaces != null && interfaces.hasMoreElements()) {
                val iface = interfaces.nextElement()
                if (!iface.isUp || iface.isLoopback || isIgnoredIface(iface.name)) continue
                for (ia in iface.interfaceAddresses) {
                    val bcast = ia.broadcast
                    if (bcast is Inet4Address) {
                        result.add(bcast)
                    }
                    val addr = ia.address
                    if (addr is Inet4Address && !addr.isLoopbackAddress && !addr.isLinkLocalAddress) {
                        val oct = addr.address
                        result.add(
                            java.net.InetAddress.getByAddress(
                                byteArrayOf(oct[0], oct[1], oct[2], 255.toByte())
                            )
                        )
                    }
                }
            }
        } catch (_: Exception) {
        }
        return result.toList()
    }

    fun generatePin(): String = String.format("%04d", (0..9999).random())
}
