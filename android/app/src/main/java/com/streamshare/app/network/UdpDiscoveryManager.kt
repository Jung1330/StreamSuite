package com.streamshare.app.network

import android.content.Context
import android.net.wifi.WifiManager
import com.streamshare.app.protocol.NetworkUtils
import com.streamshare.app.protocol.PeerDevice
import com.streamshare.app.protocol.ProtocolConstants
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress

class UdpDiscoveryManager(
    private val context: Context,
    private val deviceId: String,
    private val getDeviceName: () -> String,
    private val getHttpPort: () -> Int,
    private val onPeerDiscovered: (PeerDevice) -> Unit,
    private val onPeerGoodbye: (String) -> Unit,
    private val onReapStalePeers: () -> Unit
) {
    private var multicastLock: WifiManager.MulticastLock? = null
    private var socket: DatagramSocket? = null
    private var jobs = mutableListOf<Job>()

    fun start(scope: CoroutineScope) {
        stop()
        try {
            val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            multicastLock = wifi?.createMulticastLock("StreamShareDiscovery")?.apply {
                setReferenceCounted(true)
                acquire()
            }
        } catch (_: Exception) {
        }

        val sock = try {
            DatagramSocket(null).apply {
                reuseAddress = true
                broadcast = true
                bind(InetSocketAddress(ProtocolConstants.UDP_DISCOVERY_PORT))
            }
        } catch (_: Exception) {
            DatagramSocket().apply { broadcast = true }
        }
        socket = sock

        // Broadcast loop
        jobs += scope.launch(Dispatchers.IO) {
            while (isActive) {
                try {
                    val ip = NetworkUtils.getLocalIpv4Address()
                    val json = JSONObject().apply {
                        put("protocol", ProtocolConstants.PROTOCOL_ID)
                        put("type", "announce")
                        put("device_id", deviceId)
                        put("name", getDeviceName())
                        put("os", "android")
                        put("ip", ip)
                        put("port", getHttpPort())
                        put("pin_required", true)
                        put("webdrop", true)
                        put("version", ProtocolConstants.APP_VERSION)
                    }
                    val data = json.toString().toByteArray(Charsets.UTF_8)
                    for (bcastAddr in NetworkUtils.getBroadcastAddresses()) {
                        try {
                            sock.send(DatagramPacket(data, data.size, bcastAddr, ProtocolConstants.UDP_DISCOVERY_PORT))
                        } catch (_: Exception) {
                        }
                    }
                } catch (_: Exception) {
                }
                delay(2000L)
            }
        }

        // Listener loop
        jobs += scope.launch(Dispatchers.IO) {
            val buf = ByteArray(4096)
            while (isActive) {
                try {
                    val packet = DatagramPacket(buf, buf.size)
                    sock.receive(packet)
                    val raw = String(packet.data, 0, packet.length, Charsets.UTF_8)
                    val obj = JSONObject(raw)
                    if (obj.optString("protocol") != ProtocolConstants.PROTOCOL_ID) continue
                    val peerId = obj.optString("device_id")
                    if (peerId.isBlank() || peerId == deviceId) continue

                    if (obj.optString("type") == "goodbye") {
                        onPeerGoodbye(peerId)
                    } else {
                        val announcedIp = obj.optString("ip")
                        val ip = if (announcedIp.isBlank() || announcedIp == "0.0.0.0") {
                            packet.address.hostAddress ?: continue
                        } else announcedIp

                        onPeerDiscovered(
                            PeerDevice(
                                deviceId = peerId,
                                name = obj.optString("name", "StreamShare Device"),
                                os = obj.optString("os", "unknown"),
                                ip = ip,
                                port = obj.optInt("port", ProtocolConstants.DEFAULT_HTTP_PORT),
                                pinRequired = obj.optBoolean("pin_required", true),
                                webdrop = obj.optBoolean("webdrop", true),
                                version = obj.optString("version", ProtocolConstants.APP_VERSION),
                                lastSeenMs = System.currentTimeMillis()
                            )
                        )
                    }
                } catch (_: Exception) {
                    delay(200L)
                }
            }
        }

        // Reaper loop
        jobs += scope.launch(Dispatchers.IO) {
            while (isActive) {
                delay(3000L)
                onReapStalePeers()
            }
        }
    }

    fun stop() {
        jobs.forEach { it.cancel() }
        jobs.clear()
        try {
            socket?.close()
        } catch (_: Exception) {
        }
        socket = null
        try {
            if (multicastLock?.isHeld == true) multicastLock?.release()
        } catch (_: Exception) {
        }
        multicastLock = null
    }
}
