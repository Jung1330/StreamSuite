package com.streamshare.app.ui

import android.app.Application
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.net.Uri
import android.os.Build
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.streamshare.app.network.LocalHttpServer
import com.streamshare.app.network.TransferClient
import com.streamshare.app.network.UdpDiscoveryManager
import com.streamshare.app.protocol.ClipboardEntry
import com.streamshare.app.protocol.NetworkUtils
import com.streamshare.app.protocol.PeerDevice
import com.streamshare.app.protocol.PendingTransferRequest
import com.streamshare.app.protocol.ProtocolConstants
import com.streamshare.app.protocol.TransferProgress
import com.streamshare.app.protocol.WebDropSharedFile
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID

data class StreamShareUiState(
    val lang: AppLang = AppLang.TR,
    val deviceId: String = UUID.randomUUID().toString(),
    val deviceName: String = Build.MODEL ?: "Android",
    val localIp: String = NetworkUtils.getLocalIpv4Address(),
    val httpPort: Int = ProtocolConstants.DEFAULT_HTTP_PORT,
    val pin: String = NetworkUtils.generatePin(),
    val autoAcceptTrusted: Boolean = true,
    val trustedDeviceIds: Set<String> = emptySet(),
    val peers: List<PeerDevice> = emptyList(),
    val selectedPeerId: String? = null,
    val transfers: Map<String, TransferProgress> = emptyMap(),
    val clipboardHistory: List<ClipboardEntry> = emptyList(),
    val webDropFiles: List<WebDropSharedFile> = emptyList(),
    val pendingRequest: PendingTransferRequest? = null,
    val queuedShareUris: List<Uri> = emptyList(),
    val queuedShareText: String? = null,
    val statusMessage: String? = null
) {
    val qrUrl: String get() = "http://$localIp:$httpPort/?pin=$pin"
    val selectedPeer: PeerDevice? get() = peers.find { it.deviceId == selectedPeerId }
}

class StreamShareViewModel(app: Application) : AndroidViewModel(app) {

    private val _uiState = MutableStateFlow(StreamShareUiState())
    val uiState: StateFlow<StreamShareUiState> = _uiState.asStateFlow()

    private val client = TransferClient(app.applicationContext)
    private var pendingDeferred: CompletableDeferred<Boolean>? = null

    private val httpServer = LocalHttpServer(
        context = app.applicationContext,
        deviceId = _uiState.value.deviceId,
        getDeviceName = { _uiState.value.deviceName },
        getPin = { _uiState.value.pin },
        isAutoAcceptTrusted = { _uiState.value.autoAcceptTrusted },
        isTrustedDevice = { id -> _uiState.value.trustedDeviceIds.contains(id) },
        getWebDropFiles = { _uiState.value.webDropFiles },
        onIncomingTransferRequest = { req, deferred ->
            pendingDeferred = deferred
            _uiState.update { it.copy(pendingRequest = req) }
        },
        onTransferProgress = { prog ->
            val key = "${prog.transferId}:${prog.fileId}"
            _uiState.update { it.copy(transfers = it.transfers + (key to prog)) }
        },
        onClipboardReceived = { senderName, text ->
            val cm = app.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            cm?.setPrimaryClip(ClipData.newPlainText("StreamShare", text))
            val ts = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date())
            val entry = ClipboardEntry(UUID.randomUUID().toString(), senderName, text, ts, "in")
            _uiState.update {
                it.copy(clipboardHistory = (listOf(entry) + it.clipboardHistory).take(25))
            }
        }
    )

    private val discovery = UdpDiscoveryManager(
        context = app.applicationContext,
        deviceId = _uiState.value.deviceId,
        getDeviceName = { _uiState.value.deviceName },
        getHttpPort = { _uiState.value.httpPort },
        onPeerDiscovered = { peer ->
            _uiState.update { state ->
                val existing = state.peers.find { it.deviceId == peer.deviceId }
                val merged = peer.copy(
                    trusted = state.trustedDeviceIds.contains(peer.deviceId),
                    manual = existing?.manual ?: false,
                    pin = existing?.pin,
                    sessionToken = existing?.sessionToken
                )
                val next = state.peers.filterNot { it.deviceId == peer.deviceId } + merged
                state.copy(
                    localIp = NetworkUtils.getLocalIpv4Address(),
                    peers = next
                )
            }
        },
        onPeerGoodbye = { peerId ->
            _uiState.update { it.copy(peers = it.peers.filterNot { p -> p.deviceId == peerId && !p.manual }) }
        },
        onReapStalePeers = {
            val now = System.currentTimeMillis()
            _uiState.update { state ->
                state.copy(
                    localIp = NetworkUtils.getLocalIpv4Address(),
                    peers = state.peers.filter { it.manual || (now - it.lastSeenMs) < 8_000L }
                )
            }
        }
    )

    init {
        val port = httpServer.start(viewModelScope)
        _uiState.update { it.copy(httpPort = port, localIp = NetworkUtils.getLocalIpv4Address()) }
        discovery.start(viewModelScope)
    }

    override fun onCleared() {
        discovery.stop()
        httpServer.stop()
        super.onCleared()
    }

    fun toggleLang() {
        _uiState.update { it.copy(lang = if (it.lang == AppLang.TR) AppLang.EN else AppLang.TR) }
    }

    fun rotatePin() {
        _uiState.update { it.copy(pin = NetworkUtils.generatePin(), localIp = NetworkUtils.getLocalIpv4Address()) }
    }

    fun selectPeer(peerId: String) {
        _uiState.update { it.copy(selectedPeerId = peerId) }
    }

    fun enqueueSharedIntent(uris: List<Uri>, text: String?) {
        _uiState.update {
            it.copy(
                queuedShareUris = if (uris.isNotEmpty()) uris else it.queuedShareUris,
                queuedShareText = text ?: it.queuedShareText
            )
        }
    }

    fun clearQueuedShare() {
        _uiState.update { it.copy(queuedShareUris = emptyList(), queuedShareText = null) }
    }

    fun pairManual(address: String, pin: String) {
        viewModelScope.launch {
            val state = _uiState.value
            val res = client.pairManualPeer(address, pin, state.deviceId, state.deviceName)
            res.onSuccess { peer ->
                _uiState.update { s ->
                    val list = s.peers.filterNot { it.deviceId == peer.deviceId } + peer
                    s.copy(peers = list, selectedPeerId = peer.deviceId, statusMessage = "${peer.name} ✓")
                }
            }.onFailure { err ->
                _uiState.update { it.copy(statusMessage = err.message ?: "Pair error") }
            }
        }
    }

    fun savePeerPin(peerId: String, pin: String) {
        _uiState.update { s ->
            s.copy(peers = s.peers.map { if (it.deviceId == peerId) it.copy(pin = pin) else it })
        }
    }

    fun sendFiles(uris: List<Uri>, pin: String) {
        val peer = _uiState.value.selectedPeer ?: return
        if (pin.isNotBlank()) savePeerPin(peer.deviceId, pin)
        val state = _uiState.value
        val effectivePeer = state.peers.find { it.deviceId == peer.deviceId } ?: peer
        viewModelScope.launch {
            val res = client.sendUris(effectivePeer, uris, pin, state.deviceId, state.deviceName) { prog ->
                val key = "${prog.transferId}:${prog.fileId}"
                _uiState.update { it.copy(transfers = it.transfers + (key to prog)) }
            }
            res.onFailure { err ->
                if (err.message?.contains("401") == true) {
                    _uiState.update { s ->
                        s.copy(
                            peers = s.peers.map { if (it.deviceId == peer.deviceId) it.copy(pin = null, sessionToken = null) else it },
                            statusMessage = "Hatalı PIN (401)"
                        )
                    }
                } else {
                    _uiState.update { it.copy(statusMessage = err.message ?: "Send failed") }
                }
            }
        }
    }

    fun sendClipboard(text: String, pin: String) {
        val peer = _uiState.value.selectedPeer ?: return
        if (pin.isNotBlank()) savePeerPin(peer.deviceId, pin)
        val state = _uiState.value
        val effectivePeer = state.peers.find { it.deviceId == peer.deviceId } ?: peer
        viewModelScope.launch {
            val res = client.sendClipboard(effectivePeer, text, pin, state.deviceId, state.deviceName)
            res.onSuccess {
                val ts = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date())
                val entry = ClipboardEntry(UUID.randomUUID().toString(), peer.name, text, ts, "out")
                _uiState.update {
                    it.copy(
                        clipboardHistory = (listOf(entry) + it.clipboardHistory).take(25),
                        statusMessage = "✓"
                    )
                }
            }.onFailure { err ->
                if (err.message?.contains("401") == true) {
                    _uiState.update { s ->
                        s.copy(
                            peers = s.peers.map { if (it.deviceId == peer.deviceId) it.copy(pin = null, sessionToken = null) else it },
                            statusMessage = "Hatalı PIN (401)"
                        )
                    }
                } else {
                    _uiState.update { it.copy(statusMessage = err.message ?: "Clipboard failed") }
                }
            }
        }
    }

    fun respondIncoming(accepted: Boolean, trustSender: Boolean) {
        val req = _uiState.value.pendingRequest
        if (accepted && trustSender && req != null) {
            _uiState.update { s ->
                val nextTrusted = s.trustedDeviceIds + req.senderId
                s.copy(
                    trustedDeviceIds = nextTrusted,
                    peers = s.peers.map { if (it.deviceId == req.senderId) it.copy(trusted = true) else it }
                )
            }
        }
        pendingDeferred?.complete(accepted)
        pendingDeferred = null
        _uiState.update { it.copy(pendingRequest = null) }
    }

    fun addWebDropFiles(uris: List<Uri>) {
        val added = uris.map { uri ->
            val (name, size) = client.queryUriMeta(uri)
            WebDropSharedFile(UUID.randomUUID().toString(), name, uri, size)
        }
        _uiState.update { it.copy(webDropFiles = it.webDropFiles + added) }
    }

    fun removeWebDropFile(id: String) {
        _uiState.update { it.copy(webDropFiles = it.webDropFiles.filterNot { f -> f.id == id }) }
    }

    fun updateSettings(name: String, autoAccept: Boolean) {
        _uiState.update {
            it.copy(
                deviceName = name.ifBlank { it.deviceName },
                autoAcceptTrusted = autoAccept
            )
        }
    }

    fun clearStatus() {
        _uiState.update { it.copy(statusMessage = null) }
    }
}
