package com.streamshare.app.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.streamshare.app.protocol.PeerDevice
import com.streamshare.app.protocol.TransferProgress
import com.streamshare.app.ui.theme.*
import kotlin.math.ln
import kotlin.math.pow

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun StreamShareScreen(viewModel: StreamShareViewModel) {
    val state by viewModel.uiState.collectAsState()
    val s = stringsFor(state.lang)

    var manualAddr by remember { mutableStateOf("") }
    var manualPin by remember { mutableStateOf("") }
    var peerPinInput by remember { mutableStateOf("") }
    var clipInput by remember { mutableStateOf("") }
    var showQrDialog by remember { mutableStateOf(false) }
    var showSettingsDialog by remember { mutableStateOf(false) }
    var trustChecked by remember { mutableStateOf(false) }

    // Automatic PIN dialog when user hits Send without a saved PIN/token
    var pendingPinAction by remember { mutableStateOf<((String) -> Unit)?>(null) }
    var pinDialogInput by remember { mutableStateOf("") }

    fun runWithPin(action: (String) -> Unit) {
        val peer = state.selectedPeer ?: return
        val existingPin = peerPinInput.ifBlank { peer.pin.orEmpty() }
        if (peer.sessionToken != null || existingPin.length == 4) {
            action(existingPin)
        } else {
            pinDialogInput = existingPin
            pendingPinAction = action
        }
    }

    val filePicker = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenMultipleDocuments()
    ) { uris ->
        if (uris.isNotEmpty()) {
            runWithPin { pin -> viewModel.sendFiles(uris, pin) }
        }
    }

    val webDropPicker = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenMultipleDocuments()
    ) { uris ->
        if (uris.isNotEmpty()) {
            viewModel.addWebDropFiles(uris)
        }
    }

    val snackbarHostState = remember { SnackbarHostState() }
    LaunchedEffect(state.statusMessage) {
        state.statusMessage?.let { msg ->
            snackbarHostState.showSnackbar(msg)
            viewModel.clearStatus()
        }
    }

    Scaffold(
        containerColor = StreamBg,
        snackbarHost = { SnackbarHost(snackbarHostState) },
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = StreamSurface,
                    titleContentColor = StreamText
                ),
                title = {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Box(
                            modifier = Modifier
                                .size(34.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(Brush.linearGradient(listOf(StreamCyan, StreamViolet))),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(Icons.Default.Bolt, contentDescription = null, tint = StreamBg, modifier = Modifier.size(20.dp))
                        }
                        Column {
                            Text("StreamShare", fontWeight = FontWeight.Bold, fontSize = 17.sp)
                            Text(s.offlineBadge, fontSize = 11.sp, color = StreamEmerald)
                        }
                    }
                },
                actions = {
                    IconButton(onClick = { showQrDialog = true }) {
                        Icon(Icons.Default.QrCode2, contentDescription = "QR", tint = StreamCyan)
                    }
                    TextButton(onClick = { viewModel.toggleLang() }) {
                        Text(state.lang.name, color = StreamText, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold)
                    }
                    IconButton(onClick = { showSettingsDialog = true }) {
                        Icon(Icons.Default.Settings, contentDescription = s.settings, tint = StreamMuted)
                    }
                }
            )
        }
    ) { padding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
            contentPadding = PaddingValues(vertical = 14.dp)
        ) {
            // Device Status & PIN Card
            item {
                Surface(
                    color = StreamSurface,
                    shape = RoundedCornerShape(16.dp),
                    border = BorderStroke(1.dp, StreamBorder)
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(14.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(state.deviceName, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                            Text(
                                "${state.localIp}:${state.httpPort}",
                                color = StreamCyan,
                                fontFamily = FontFamily.Monospace,
                                fontSize = 12.sp
                            )
                        }
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Surface(
                                color = StreamCard,
                                shape = RoundedCornerShape(10.dp),
                                border = BorderStroke(1.dp, StreamCyan.copy(alpha = 0.4f))
                            ) {
                                Text(
                                    "PIN ${state.pin}",
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                    color = StreamCyan,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 13.sp
                                )
                            }
                            IconButton(onClick = { viewModel.rotatePin() }) {
                                Icon(Icons.Default.Refresh, contentDescription = "Rotate PIN", tint = StreamMuted)
                            }
                        }
                    }
                }
            }

            // Share Sheet Queue Banner (if opened via Android Share Menu)
            if (state.queuedShareUris.isNotEmpty() || state.queuedShareText != null) {
                item {
                    Surface(
                        color = StreamCyan.copy(alpha = 0.12f),
                        shape = RoundedCornerShape(16.dp),
                        border = BorderStroke(1.dp, StreamCyan.copy(alpha = 0.45f))
                    ) {
                        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(
                                "${s.sharedQueueBanner} ${if (state.queuedShareUris.isNotEmpty()) "${state.queuedShareUris.size} file(s)" else "Text"}",
                                color = StreamCyan,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 13.sp
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(
                                    enabled = state.selectedPeer != null,
                                    onClick = {
                                        val urisToSend = state.queuedShareUris
                                        val textToSend = state.queuedShareText
                                        runWithPin { pin ->
                                            if (urisToSend.isNotEmpty()) {
                                                viewModel.sendFiles(urisToSend, pin)
                                            }
                                            textToSend?.let { viewModel.sendClipboard(it, pin) }
                                            viewModel.clearQueuedShare()
                                        }
                                    },
                                    colors = ButtonDefaults.buttonColors(containerColor = StreamCyan, contentColor = StreamBg)
                                ) {
                                    Text(s.sendQueuedNow, fontWeight = FontWeight.SemiBold)
                                }
                                OutlinedButton(onClick = { viewModel.clearQueuedShare() }) {
                                    Text(s.close)
                                }
                            }
                        }
                    }
                }
            }

            // Nearby Devices Section
            item {
                Surface(
                    color = StreamSurface,
                    shape = RoundedCornerShape(16.dp),
                    border = BorderStroke(1.dp, StreamBorder)
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Box(modifier = Modifier.size(8.dp).clip(CircleShape).background(StreamCyan))
                            Text(s.nearbyDevices, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                            Spacer(Modifier.weight(1f))
                            Text("${state.peers.size}", color = StreamMuted, fontSize = 12.sp)
                        }
                        Text(s.scanningHint, color = StreamMuted, fontSize = 11.sp)

                        if (state.peers.isEmpty()) {
                            Text(s.noPeers, color = StreamMuted, fontSize = 12.sp, modifier = Modifier.padding(vertical = 8.dp))
                        } else {
                            state.peers.forEach { peer ->
                                PeerRow(
                                    peer = peer,
                                    selected = peer.deviceId == state.selectedPeerId,
                                    trustedLabel = s.trusted,
                                    onClick = { viewModel.selectPeer(peer.deviceId) }
                                )
                            }
                        }

                        HorizontalDivider(color = StreamBorder)

                        // Manual IP:Port + PIN
                        Text(s.manualConnect, fontSize = 12.sp, fontWeight = FontWeight.Medium, color = StreamMuted)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = manualAddr,
                                onValueChange = { manualAddr = it },
                                placeholder = { Text(s.ipPortHint, fontSize = 12.sp) },
                                singleLine = true,
                                modifier = Modifier.weight(1f)
                            )
                            OutlinedTextField(
                                value = manualPin,
                                onValueChange = { if (it.length <= 4) manualPin = it },
                                placeholder = { Text(s.pinHint, fontSize = 12.sp) },
                                singleLine = true,
                                modifier = Modifier.width(86.dp)
                            )
                        }
                        Button(
                            onClick = {
                                if (manualAddr.isNotBlank() && manualPin.isNotBlank()) {
                                    viewModel.pairManual(manualAddr, manualPin)
                                    manualAddr = ""
                                    manualPin = ""
                                }
                            },
                            modifier = Modifier.fillMaxWidth(),
                            colors = ButtonDefaults.buttonColors(containerColor = StreamViolet)
                        ) {
                            Text(s.connect, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }

            // Send Actions (when peer selected)
            state.selectedPeer?.let { peer ->
                item {
                    Surface(
                        color = StreamSurface,
                        shape = RoundedCornerShape(16.dp),
                        border = BorderStroke(1.dp, StreamCyan.copy(alpha = 0.45f))
                    ) {
                        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column {
                                    Text(peer.name, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                                    Text("${peer.ip}:${peer.port}", fontSize = 11.sp, color = StreamMuted, fontFamily = FontFamily.Monospace)
                                }
                                if (peer.sessionToken == null) {
                                    OutlinedTextField(
                                        value = peerPinInput,
                                        onValueChange = { if (it.length <= 4) peerPinInput = it },
                                        placeholder = { Text("PIN", fontSize = 12.sp) },
                                        singleLine = true,
                                        modifier = Modifier.width(92.dp)
                                    )
                                }
                            }

                            Button(
                                onClick = { filePicker.launch(arrayOf("*/*")) },
                                modifier = Modifier.fillMaxWidth(),
                                colors = ButtonDefaults.buttonColors(containerColor = StreamCyan, contentColor = StreamBg)
                            ) {
                                Icon(Icons.Default.UploadFile, contentDescription = null)
                                Spacer(Modifier.width(8.dp))
                                Text(s.selectFiles, fontWeight = FontWeight.Bold)
                            }

                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                OutlinedTextField(
                                    value = clipInput,
                                    onValueChange = { clipInput = it },
                                    placeholder = { Text(s.clipboardHint, fontSize = 12.sp) },
                                    singleLine = true,
                                    modifier = Modifier.weight(1f)
                                )
                                Button(
                                    onClick = {
                                        val text = clipInput.trim()
                                        if (text.isNotBlank()) {
                                            runWithPin { pin ->
                                                viewModel.sendClipboard(text, pin)
                                                clipInput = ""
                                            }
                                        }
                                    },
                                    colors = ButtonDefaults.buttonColors(containerColor = StreamCard)
                                ) {
                                    Text(s.send, color = StreamCyan)
                                }
                            }
                        }
                    }
                }
            }

            // Live Transfers Section
            item {
                Text(s.transfers, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, modifier = Modifier.padding(top = 4.dp))
            }
            val transferList = state.transfers.values.toList().reversed()
            if (transferList.isEmpty()) {
                item {
                    Text(s.noTransfers, color = StreamMuted, fontSize = 12.sp)
                }
            } else {
                items(transferList, key = { "${it.transferId}:${it.fileId}" }) { tr ->
                    TransferCard(tr, s)
                }
            }

            // WebDrop Manager
            item {
                Surface(
                    color = StreamSurface,
                    shape = RoundedCornerShape(16.dp),
                    border = BorderStroke(1.dp, StreamBorder)
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                            Text(s.webdrop, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                            TextButton(onClick = { webDropPicker.launch(arrayOf("*/*")) }) {
                                Text("+ ${s.addWebdrop}", color = StreamCyan, fontSize = 12.sp)
                            }
                        }
                        Text(s.webdropDesc, color = StreamMuted, fontSize = 11.sp)
                        state.webDropFiles.forEach { wf ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(StreamCard)
                                    .padding(horizontal = 10.dp, vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(wf.name, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis, fontSize = 12.sp)
                                Text(formatBytes(wf.size), color = StreamMuted, fontSize = 11.sp, fontFamily = FontFamily.Monospace)
                                IconButton(onClick = { viewModel.removeWebDropFile(wf.id) }, modifier = Modifier.size(28.dp)) {
                                    Icon(Icons.Default.Delete, contentDescription = null, tint = StreamRose, modifier = Modifier.size(16.dp))
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // PIN Prompt Dialog (auto-opens on Send if peer has no PIN yet)
    if (pendingPinAction != null) {
        val peerName = state.selectedPeer?.name ?: ""
        AlertDialog(
            onDismissRequest = { pendingPinAction = null },
            containerColor = StreamSurface,
            title = {
                Text(
                    if (state.lang == AppLang.TR) "4 Haneli PIN Girin" else "Enter 4-Digit PIN",
                    color = StreamCyan,
                    fontWeight = FontWeight.Bold
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        if (state.lang == AppLang.TR)
                            "$peerName cihazının ekranında yazan 4 haneli PIN kodunu girin:"
                        else
                            "Enter the 4-digit PIN shown on $peerName:",
                        color = StreamMuted,
                        fontSize = 13.sp
                    )
                    OutlinedTextField(
                        value = pinDialogInput,
                        onValueChange = { if (it.length <= 4 && it.all { c -> c.isDigit() }) pinDialogInput = it },
                        placeholder = { Text("0000") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    enabled = pinDialogInput.length == 4,
                    onClick = {
                        val pin = pinDialogInput
                        peerPinInput = pin
                        val act = pendingPinAction
                        pendingPinAction = null
                        act?.invoke(pin)
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = StreamCyan, contentColor = StreamBg)
                ) { Text(s.send, fontWeight = FontWeight.Bold) }
            },
            dismissButton = {
                TextButton(onClick = { pendingPinAction = null }) { Text(s.close) }
            }
        )
    }

    // QR Code / WebDrop Dialog
    if (showQrDialog) {
        AlertDialog(
            onDismissRequest = { showQrDialog = false },
            containerColor = StreamSurface,
            title = { Text(s.qrTitle, fontWeight = FontWeight.Bold) },
            text = {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
                    Text(s.qrDesc, color = StreamMuted, fontSize = 12.sp)
                    QrCodeView(content = state.qrUrl, size = 200.dp)
                    Text(state.qrUrl, color = StreamCyan, fontFamily = FontFamily.Monospace, fontSize = 12.sp)
                }
            },
            confirmButton = {
                TextButton(onClick = { showQrDialog = false }) { Text(s.close, color = StreamCyan) }
            }
        )
    }

    // Incoming Transfer Accept / Reject Dialog
    state.pendingRequest?.let { req ->
        AlertDialog(
            onDismissRequest = { viewModel.respondIncoming(false, false) },
            containerColor = StreamSurface,
            title = { Text(s.incomingTitle, color = StreamCyan, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("${req.senderName} ${s.incomingDesc} (${req.files.size}, ${formatBytes(req.totalSize)})", fontSize = 13.sp)
                    req.files.take(6).forEach { f ->
                        Text("• ${f.relativePath ?: f.name} (${formatBytes(f.size)})", fontSize = 12.sp, color = StreamMuted)
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = trustChecked, onCheckedChange = { trustChecked = it })
                        Text(s.trustDevice, fontSize = 12.sp)
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.respondIncoming(true, trustChecked)
                        trustChecked = false
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = StreamEmerald, contentColor = StreamBg)
                ) { Text(s.accept, fontWeight = FontWeight.Bold) }
            },
            dismissButton = {
                OutlinedButton(
                    onClick = {
                        viewModel.respondIncoming(false, false)
                        trustChecked = false
                    }
                ) { Text(s.reject, color = StreamRose) }
            }
        )
    }

    // Settings Dialog
    if (showSettingsDialog) {
        var nameDraft by remember(state.deviceName) { mutableStateOf(state.deviceName) }
        var autoAcceptDraft by remember(state.autoAcceptTrusted) { mutableStateOf(state.autoAcceptTrusted) }
        AlertDialog(
            onDismissRequest = { showSettingsDialog = false },
            containerColor = StreamSurface,
            title = { Text(s.settings, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = nameDraft,
                        onValueChange = { nameDraft = it },
                        label = { Text(s.deviceName) },
                        singleLine = true
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = autoAcceptDraft, onCheckedChange = { autoAcceptDraft = it })
                        Text(s.autoAccept, fontSize = 12.sp)
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.updateSettings(nameDraft, autoAcceptDraft)
                        showSettingsDialog = false
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = StreamCyan, contentColor = StreamBg)
                ) { Text(s.save, fontWeight = FontWeight.Bold) }
            },
            dismissButton = {
                TextButton(onClick = { showSettingsDialog = false }) { Text(s.close) }
            }
        )
    }
}

@Composable
private fun PeerRow(peer: PeerDevice, selected: Boolean, trustedLabel: String, onClick: () -> Unit) {
    Surface(
        color = if (selected) StreamCyan.copy(alpha = 0.12f) else StreamCard,
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(1.dp, if (selected) StreamCyan else StreamBorder),
        modifier = Modifier.fillMaxWidth().clickable { onClick() }
    ) {
        Row(
            modifier = Modifier.padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Icon(
                imageVector = if (peer.os == "android") Icons.Default.Smartphone else Icons.Default.Computer,
                contentDescription = null,
                tint = if (peer.os == "android") StreamEmerald else StreamViolet
            )
            Column(modifier = Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(peer.name, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (peer.trusted) {
                        Text(trustedLabel, color = StreamEmerald, fontSize = 10.sp)
                    }
                }
                Text("${peer.ip}:${peer.port} • ${peer.os}", color = StreamMuted, fontSize = 11.sp, fontFamily = FontFamily.Monospace)
            }
        }
    }
}

@Composable
private fun TransferCard(tr: TransferProgress, s: UiStrings) {
    Surface(
        color = StreamCard,
        shape = RoundedCornerShape(14.dp),
        border = BorderStroke(1.dp, StreamBorder)
    ) {
        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.weight(1f)) {
                    Icon(
                        imageVector = if (tr.direction == "send") Icons.Default.NorthEast else Icons.Default.SouthWest,
                        contentDescription = null,
                        tint = if (tr.direction == "send") StreamCyan else StreamEmerald,
                        modifier = Modifier.size(16.dp)
                    )
                    Text(tr.fileName, fontWeight = FontWeight.Medium, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                val statusColor = when (tr.status) {
                    "completed" -> StreamEmerald
                    "failed", "rejected" -> StreamRose
                    else -> StreamCyan
                }
                Text(
                    text = if (tr.status == "transferring") "${"%.1f".format(tr.percent)}%" else tr.status,
                    color = statusColor,
                    fontSize = 12.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold
                )
            }

            LinearProgressIndicator(
                progress = { (tr.percent / 100f).coerceIn(0f, 1f) },
                modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(99.dp)),
                color = if (tr.status == "completed") StreamEmerald else StreamCyan,
                trackColor = StreamBg
            )

            Row(horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                Text(
                    "${formatBytes(tr.bytesTransferred)} / ${formatBytes(tr.totalBytes)}",
                    color = StreamMuted,
                    fontSize = 11.sp,
                    fontFamily = FontFamily.Monospace
                )
                Text(
                    "${"%.1f".format(tr.speedMbps)} MB/s" +
                        if (tr.status == "transferring") " • ${s.eta}: ${tr.etaSeconds.toInt()}s" else "",
                    color = StreamMuted,
                    fontSize = 11.sp,
                    fontFamily = FontFamily.Monospace
                )
            }

            if (tr.verified == true) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Icon(Icons.Default.VerifiedUser, contentDescription = null, tint = StreamEmerald, modifier = Modifier.size(14.dp))
                    Text(s.shaVerified, color = StreamEmerald, fontSize = 11.sp)
                }
            }
            tr.error?.let { err ->
                Text(err, color = StreamRose, fontSize = 11.sp)
            }
        }
    }
}

private fun formatBytes(bytes: Long): String {
    if (bytes <= 0) return "0 B"
    val units = arrayOf("B", "KB", "MB", "GB", "TB")
    val idx = (ln(bytes.toDouble()) / ln(1024.0)).toInt().coerceIn(0, units.lastIndex)
    val value = bytes / 1024.0.pow(idx.toDouble())
    return if (idx == 0) "$bytes B" else "${"%.1f".format(value)} ${units[idx]}"
}
