# StreamShare Local Discovery & Transfer Protocol (`streamshare/1`)

StreamShare is a **100% offline** local-network data transfer protocol designed for Wi-Fi LANs and internet-free mobile hotspots. Both the Windows desktop client (`pc/`) and the Android client (`android/`) implement this specification identically.

---

## 1. Network Ports & Constants

| Constant | Default Value | Description |
|---|---|---|
| Protocol ID | `streamshare/1` | Versioned protocol identifier |
| UDP Discovery Port | `45890` | Broadcast beacon port |
| HTTP Transfer Port | `45891` | Local HTTP/1.1 streaming server (auto-increments if busy) |
| Beacon Interval | `2000 ms` | UDP announce interval |
| Peer Expiry Timeout | `8000 ms` | Remove peer if no beacon received within timeout |
| Transfer Approval Timeout | `60000 ms` | Receiver Accept/Reject decision timeout |
| Stream Chunk Size | `131072` (128 KiB) | Streaming I/O buffer size (zero full-file RAM buffering) |

---

## 2. Automatic Device Discovery (UDP Broadcast)

Each active StreamShare instance binds a UDP socket on `0.0.0.0:45890` with `SO_REUSEADDR` and `SO_BROADCAST` enabled, and periodically broadcasts a UTF-8 JSON packet to `255.255.255.255:45890`.

### Announce Packet
```json
{
  "protocol": "streamshare/1",
  "type": "announce",
  "device_id": "550e8400-e29b-41d4-a716-446655440000",
  "name": "Emre-PC",
  "os": "windows",
  "ip": "192.168.1.42",
  "port": 45891,
  "pin_required": true,
  "webdrop": true,
  "version": "1.0.0"
}
```

### Goodbye Packet (Graceful Shutdown)
```json
{
  "protocol": "streamshare/1",
  "type": "goodbye",
  "device_id": "550e8400-e29b-41d4-a716-446655440000"
}
```

### Field Rules
- `os`: `"windows"` | `"android"` | `"linux"` | `"macos"` | `"web"`
- Receivers ignore packets whose `device_id` matches their own.
- If `ip` is empty or `0.0.0.0`, the receiver falls back to the UDP packet's source IP address.

---

## 3. QR Code & 4-Digit PIN Pairing

When UDP broadcast is blocked (e.g., isolated AP or some mobile hotspots), users connect via QR code or manual `IP:Port` + 4-digit PIN entry.

### QR Payload Format
```text
http://<local-ip>:<http-port>/?pin=<4-digit-pin>
```
Example: `http://192.168.43.1:45891/?pin=4829`

- **Native StreamShare app**: parses host, port, and `pin` query parameter to add the peer and authenticate immediately.
- **Standard phone camera / browser**: opens **WebDrop** directly in the browser with the 4-digit PIN pre-filled.

### Authentication Headers
All protected endpoints accept either:
- `X-StreamShare-Pin: <4-digit-pin>` (one-time/rotatable 4-digit PIN), **or**
- `X-StreamShare-Token: <session-token>` (returned by `POST /pair`), **or**
- Query parameter `?pin=<4-digit-pin>` (used by WebDrop browser links).

Optionally, the sender also includes `X-StreamShare-Device-Id: <uuid>` so the receiver can recognize trusted devices.

---

## 4. HTTP Endpoints

### 4.1 `GET /info`
Public endpoint (no PIN required) used to probe a manually entered `IP:Port`.

**Response (`200 OK`)**
```json
{
  "protocol": "streamshare/1",
  "device_id": "550e8400-e29b-41d4-a716-446655440000",
  "name": "Emre-PC",
  "os": "windows",
  "port": 45891,
  "pin_required": true,
  "webdrop": true,
  "version": "1.0.0"
}
```

---

### 4.2 `POST /pair`
Validates the 4-digit PIN and establishes a session token.

**Request**
```json
{
  "device_id": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "name": "Pixel 8",
  "os": "android",
  "pin": "4829"
}
```

**Response (`200 OK`)**
```json
{
  "ok": true,
  "session_token": "a8f5f167f44f4964e6c998dee827110c",
  "device_id": "550e8400-e29b-41d4-a716-446655440000",
  "name": "Emre-PC",
  "os": "windows",
  "trusted": false
}
```

**Error (`401 Unauthorized`)**
```json
{
  "ok": false,
  "error": "invalid_pin"
}
```

---

### 4.3 `POST /send/request`
Requests permission from the receiver before streaming file payloads.

**Headers**: `X-StreamShare-Pin` or `X-StreamShare-Token`

**Request**
```json
{
  "transfer_id": "11111111-2222-3333-4444-555555555555",
  "sender_id": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "sender_name": "Pixel 8",
  "sender_os": "android",
  "files": [
    {
      "id": "f1",
      "name": "video.mp4",
      "relative_path": "Camera/video.mp4",
      "size": 524288000,
      "mime": "video/mp4",
      "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      "is_archive": false
    }
  ],
  "total_size": 524288000
}
```

**Behavior**
- If `sender_id` is in the receiver's trusted devices list **and** `auto_accept_trusted` is enabled, the server approves immediately.
- Otherwise, the receiver displays an **Accept / Reject** dialog (with an optional "Always trust this device" checkbox) and holds the HTTP request open up to 60 seconds.

**Responses**
- `200 OK`: `{ "accepted": true, "transfer_id": "..." }`
- `403 Forbidden`: `{ "accepted": false, "reason": "rejected" }`
- `408 Request Timeout`: `{ "accepted": false, "reason": "timeout" }`

---

### 4.4 `POST /send`
Streams a single file's raw binary body directly to disk without buffering the whole file in memory.

**Headers**
- `X-StreamShare-Pin` or `X-StreamShare-Token`
- `X-StreamShare-Transfer-Id`: transfer UUID from `/send/request`
- `X-StreamShare-File-Id`: file ID from `/send/request`
- `X-StreamShare-File-Name`: percent-encoded filename (e.g., `video.mp4` or `Photos.zip`)
- `X-StreamShare-Relative-Path`: optional percent-encoded relative path (path traversal `..` is rejected)
- `X-StreamShare-File-Size`: expected byte length
- `X-StreamShare-Sha256`: optional lowercase hex SHA-256 digest computed by sender

**Body**: `application/octet-stream` (chunked or fixed-length stream)

**Streaming & Integrity Flow**
1. Receiver verifies transfer approval and PIN/token.
2. Receiver writes incoming chunks (`<= 128 KiB`) sequentially to a temporary file while updating a running SHA-256 hasher and reporting progress (bytes, MB/s, %, ETA) to the UI.
3. On EOF, receiver flushes to disk and compares computed SHA-256 with `X-StreamShare-Sha256` (if provided).
4. If valid, temp file is atomically renamed to the final destination (auto-deduplicating colliding filenames like `file (1).ext`).
5. If SHA-256 mismatches, temp file is deleted and `422 Unprocessable Entity` is returned.

**Response (`200 OK`)**
```json
{
  "ok": true,
  "file_id": "f1",
  "bytes_written": 524288000,
  "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "verified": true,
  "saved_path": "video.mp4"
}
```

---

### 4.5 `POST /clipboard`
Sends instant text or a URL to the peer's clipboard/inbox.

**Headers**: `X-StreamShare-Pin` or `X-StreamShare-Token`

**Request**
```json
{
  "sender_id": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "sender_name": "Pixel 8",
  "text": "https://github.com/streamshare"
}
```

**Response (`200 OK`)**
```json
{
  "ok": true
}
```

---

### 4.6 WebDrop Endpoints (`/` and `/webdrop`)
Allows any device with a web browser (no StreamShare app installed) to send and receive files over local Wi-Fi.

| Method & Path | Auth | Description |
|---|---|---|
| `GET /` or `GET /webdrop` | None | Serves self-contained offline dark-mode HTML5 WebDrop UI (auto-reads `?pin=...`) |
| `GET /webdrop/files` | PIN / Token | Returns JSON list of files shared by the host for browser download |
| `GET /webdrop/download/{id}` | PIN / Token | Streams the requested shared file with `Content-Disposition: attachment` |
| `POST /webdrop/upload` | PIN / Token | Streams a file uploaded from the browser directly to the receiver's download folder |

---

## 5. Folder Transfer Convention

Folders can be transferred in two compatible ways:
1. **Relative-path batch**: Sender enumerates files inside the folder and sends each file with `relative_path` (e.g., `Project/src/main.rs`). Receiver recreates subdirectories safely inside the target folder.
2. **ZIP Archive stream**: Sender compresses a folder into `<FolderName>.zip` with `is_archive: true` and streams it as a single file to `/send`.

Both PC and Android receivers accept both modes seamlessly.
