export interface LocalDeviceInfo {
  device_id: string;
  name: string;
  os: string;
  ip: string;
  port: number;
  pin: string;
  qr_url: string;
  save_dir: string;
  auto_accept_trusted: boolean;
  trusted_device_ids: string[];
}

export interface PeerDevice {
  device_id: string;
  name: string;
  os: string;
  ip: string;
  port: number;
  pin_required: boolean;
  webdrop: boolean;
  version: string;
  trusted: boolean;
  manual: boolean;
  pin?: string;
  session_token?: string;
}

export interface TransferFileMeta {
  id: string;
  name: string;
  relative_path?: string;
  size: number;
  mime?: string;
  sha256?: string;
  is_archive: boolean;
}

export interface PendingTransferRequest {
  transfer_id: string;
  sender_id: string;
  sender_name: string;
  sender_os: string;
  files: TransferFileMeta[];
  total_size: number;
}

export interface TransferProgressEvent {
  transfer_id: string;
  file_id: string;
  file_name: string;
  direction: "send" | "receive";
  peer_name: string;
  bytes_transferred: number;
  total_bytes: number;
  speed_mbps: number;
  percent: number;
  eta_seconds: number;
  status: "transferring" | "completed" | "failed" | "rejected";
  sha256?: string;
  verified?: boolean;
  error?: string;
}

export interface ClipboardItem {
  id: string;
  sender_name: string;
  text: string;
  timestamp: string;
  direction: "in" | "out";
}

export interface WebDropFile {
  id: string;
  name: string;
  path: string;
  size: number;
}
