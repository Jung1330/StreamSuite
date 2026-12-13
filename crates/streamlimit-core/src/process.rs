use crate::icon::get_exe_icon_data_url;
use crate::protocol::{exe_name_from_path, normalize_exe_path, RunningAppInfo};
use std::collections::HashMap;
use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use std::sync::{Mutex, OnceLock};
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, ERROR_INSUFFICIENT_BUFFER, NO_ERROR};
use windows::Win32::NetworkManagement::IpHelper::{
    GetExtendedTcpTable, GetExtendedUdpTable, MIB_TCP6ROW_OWNER_PID, MIB_TCP6TABLE_OWNER_PID,
    MIB_TCPROW_OWNER_PID, MIB_TCPTABLE_OWNER_PID, MIB_UDP6ROW_OWNER_PID, MIB_UDP6TABLE_OWNER_PID,
    MIB_UDPROW_OWNER_PID, MIB_UDPTABLE_OWNER_PID, TCP_TABLE_OWNER_PID_ALL, UDP_TABLE_OWNER_PID,
};
use windows::Win32::Networking::WinSock::{AF_INET, AF_INET6};
use windows::Win32::Storage::FileSystem::{
    GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW,
};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};

static DISPLAY_NAME_CACHE: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();

fn name_cache() -> &'static Mutex<HashMap<String, String>> {
    DISPLAY_NAME_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

const KNOWN_VPN_EXES: &[&str] = &[
    "warp-svc.exe",
    "cloudflare warp.exe",
    "wireguard.exe",
    "openvpn.exe",
    "openvpnserv.exe",
    "tailscaled.exe",
    "nordvpn-service.exe",
    "protonvpnservice.exe",
    "mullvad-daemon.exe",
    "surfshark.service.exe",
    "expressvpnd.exe",
    "zerotier-one_x64.exe",
    "clash-verge.exe",
    "sing-box.exe",
    "v2ray.exe",
    "xray.exe",
];

pub fn get_process_image_path(pid: u32) -> Option<String> {
    if pid == 0 || pid == 4 {
        return None;
    }
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = vec![0u16; 1024];
        let mut size = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            PWSTR(buf.as_mut_ptr()),
            &mut size,
        )
        .is_ok();
        let _ = CloseHandle(handle);
        if ok && size > 0 {
            let s = String::from_utf16_lossy(&buf[..size as usize]);
            Some(normalize_exe_path(&s))
        } else {
            None
        }
    }
}

pub fn get_exe_display_name(exe_path: &str) -> String {
    let key = exe_path.to_ascii_lowercase();
    if let Ok(guard) = name_cache().lock() {
        if let Some(cached) = guard.get(&key) {
            return cached.clone();
        }
    }

    let resolved = query_pe_display_name(exe_path).unwrap_or_else(|| {
        let fname = exe_name_from_path(exe_path);
        fname
            .strip_suffix(".exe")
            .or_else(|| fname.strip_suffix(".EXE"))
            .unwrap_or(&fname)
            .to_string()
    });

    if let Ok(mut guard) = name_cache().lock() {
        if guard.len() > 1024 {
            guard.clear();
        }
        guard.insert(key, resolved.clone());
    }
    resolved
}

fn query_pe_display_name(exe_path: &str) -> Option<String> {
    let wide: Vec<u16> = OsStr::new(exe_path)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    unsafe {
        let mut handle = 0u32;
        let size = GetFileVersionInfoSizeW(PCWSTR(wide.as_ptr()), Some(&mut handle));
        if size == 0 {
            return None;
        }
        let mut data = vec![0u8; size as usize];
        if GetFileVersionInfoW(
            PCWSTR(wide.as_ptr()),
            0,
            size,
            data.as_mut_ptr() as *mut _,
        )
        .is_err()
        {
            return None;
        }

        // First query translation table to find language/codepage
        let mut trans_ptr: *mut std::ffi::c_void = std::ptr::null_mut();
        let mut trans_len = 0u32;
        let trans_query: Vec<u16> = OsStr::new(r"\VarFileInfo\Translation")
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();

        let mut lang_pairs: Vec<(u16, u16)> = Vec::new();
        if VerQueryValueW(
            data.as_ptr() as *const _,
            PCWSTR(trans_query.as_ptr()),
            &mut trans_ptr,
            &mut trans_len,
        )
        .as_bool()
            && !trans_ptr.is_null()
            && trans_len >= 4
        {
            let count = (trans_len as usize) / 4;
            let pairs = std::slice::from_raw_parts(trans_ptr as *const u16, count * 2);
            for i in 0..count {
                lang_pairs.push((pairs[i * 2], pairs[i * 2 + 1]));
            }
        }
        // Standard fallbacks
        lang_pairs.push((0x0409, 0x04B0));
        lang_pairs.push((0x0409, 0x04E4));
        lang_pairs.push((0x041F, 0x04B0));

        for (lang, cp) in lang_pairs {
            for field in ["FileDescription", "ProductName"] {
                let sub = format!(r"\StringFileInfo\{:04x}{:04x}\{}", lang, cp, field);
                let sub_w: Vec<u16> = OsStr::new(&sub)
                    .encode_wide()
                    .chain(std::iter::once(0))
                    .collect();
                let mut val_ptr: *mut std::ffi::c_void = std::ptr::null_mut();
                let mut val_len = 0u32;
                if VerQueryValueW(
                    data.as_ptr() as *const _,
                    PCWSTR(sub_w.as_ptr()),
                    &mut val_ptr,
                    &mut val_len,
                )
                .as_bool()
                    && !val_ptr.is_null()
                    && val_len > 1
                {
                    let slice =
                        std::slice::from_raw_parts(val_ptr as *const u16, val_len as usize);
                    let nul = slice.iter().position(|&c| c == 0).unwrap_or(slice.len());
                    let text = String::from_utf16_lossy(&slice[..nul]).trim().to_string();
                    if !text.is_empty() && !text.eq_ignore_ascii_case("TODO") {
                        return Some(text);
                    }
                }
            }
        }
    }
    None
}

fn collect_socket_counts_by_pid() -> (HashMap<u32, u32>, HashMap<u32, u32>) {
    let mut tcp_counts: HashMap<u32, u32> = HashMap::new();
    let mut udp_counts: HashMap<u32, u32> = HashMap::new();

    unsafe {
        // TCP IPv4
        let mut size = 0u32;
        let _ = GetExtendedTcpTable(
            None,
            &mut size,
            false,
            AF_INET.0 as u32,
            TCP_TABLE_OWNER_PID_ALL,
            0,
        );
        if size > 0 {
            let mut buf = vec![0u8; size as usize + 1024];
            let mut sz = buf.len() as u32;
            let ret = GetExtendedTcpTable(
                Some(buf.as_mut_ptr() as *mut _),
                &mut sz,
                false,
                AF_INET.0 as u32,
                TCP_TABLE_OWNER_PID_ALL,
                0,
            );
            if ret == NO_ERROR.0 {
                let table = &*(buf.as_ptr() as *const MIB_TCPTABLE_OWNER_PID);
                let count = table.dwNumEntries as usize;
                let rows =
                    std::slice::from_raw_parts(table.table.as_ptr() as *const MIB_TCPROW_OWNER_PID, count);
                for row in rows {
                    *tcp_counts.entry(row.dwOwningPid).or_insert(0) += 1;
                }
            }
        }

        // TCP IPv6
        let mut size6 = 0u32;
        let _ = GetExtendedTcpTable(
            None,
            &mut size6,
            false,
            AF_INET6.0 as u32,
            TCP_TABLE_OWNER_PID_ALL,
            0,
        );
        if size6 > 0 {
            let mut buf = vec![0u8; size6 as usize + 1024];
            let mut sz = buf.len() as u32;
            let ret = GetExtendedTcpTable(
                Some(buf.as_mut_ptr() as *mut _),
                &mut sz,
                false,
                AF_INET6.0 as u32,
                TCP_TABLE_OWNER_PID_ALL,
                0,
            );
            if ret == NO_ERROR.0 {
                let table = &*(buf.as_ptr() as *const MIB_TCP6TABLE_OWNER_PID);
                let count = table.dwNumEntries as usize;
                let rows = std::slice::from_raw_parts(
                    table.table.as_ptr() as *const MIB_TCP6ROW_OWNER_PID,
                    count,
                );
                for row in rows {
                    *tcp_counts.entry(row.dwOwningPid).or_insert(0) += 1;
                }
            }
        }

        // UDP IPv4
        let mut usize4 = 0u32;
        let ret4 = GetExtendedUdpTable(
            None,
            &mut usize4,
            false,
            AF_INET.0 as u32,
            UDP_TABLE_OWNER_PID,
            0,
        );
        if (ret4 == ERROR_INSUFFICIENT_BUFFER.0 || ret4 == NO_ERROR.0) && usize4 > 0 {
            let mut buf = vec![0u8; usize4 as usize + 1024];
            let mut sz = buf.len() as u32;
            let ret = GetExtendedUdpTable(
                Some(buf.as_mut_ptr() as *mut _),
                &mut sz,
                false,
                AF_INET.0 as u32,
                UDP_TABLE_OWNER_PID,
                0,
            );
            if ret == NO_ERROR.0 {
                let table = &*(buf.as_ptr() as *const MIB_UDPTABLE_OWNER_PID);
                let count = table.dwNumEntries as usize;
                let rows = std::slice::from_raw_parts(
                    table.table.as_ptr() as *const MIB_UDPROW_OWNER_PID,
                    count,
                );
                for row in rows {
                    *udp_counts.entry(row.dwOwningPid).or_insert(0) += 1;
                }
            }
        }

        // UDP IPv6
        let mut usize6 = 0u32;
        let ret6 = GetExtendedUdpTable(
            None,
            &mut usize6,
            false,
            AF_INET6.0 as u32,
            UDP_TABLE_OWNER_PID,
            0,
        );
        if (ret6 == ERROR_INSUFFICIENT_BUFFER.0 || ret6 == NO_ERROR.0) && usize6 > 0 {
            let mut buf = vec![0u8; usize6 as usize + 1024];
            let mut sz = buf.len() as u32;
            let ret = GetExtendedUdpTable(
                Some(buf.as_mut_ptr() as *mut _),
                &mut sz,
                false,
                AF_INET6.0 as u32,
                UDP_TABLE_OWNER_PID,
                0,
            );
            if ret == NO_ERROR.0 {
                let table = &*(buf.as_ptr() as *const MIB_UDP6TABLE_OWNER_PID);
                let count = table.dwNumEntries as usize;
                let rows = std::slice::from_raw_parts(
                    table.table.as_ptr() as *const MIB_UDP6ROW_OWNER_PID,
                    count,
                );
                for row in rows {
                    *udp_counts.entry(row.dwOwningPid).or_insert(0) += 1;
                }
            }
        }
    }

    (tcp_counts, udp_counts)
}

pub fn list_running_apps(include_icons: bool) -> Vec<RunningAppInfo> {
    let (tcp_counts, udp_counts) = collect_socket_counts_by_pid();
    let win_dir = std::env::var("SystemRoot")
        .unwrap_or_else(|_| r"C:\Windows".to_string())
        .to_ascii_lowercase();

    let mut grouped: HashMap<String, RunningAppInfo> = HashMap::new();

    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return Vec::new();
        };

        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };

        if Process32FirstW(snapshot, &mut entry).is_ok() {
            loop {
                let pid = entry.th32ProcessID;
                if let Some(path) = get_process_image_path(pid) {
                    let key = path.to_ascii_lowercase();
                    let tcp = *tcp_counts.get(&pid).unwrap_or(&0);
                    let udp = *udp_counts.get(&pid).unwrap_or(&0);

                    grouped
                        .entry(key.clone())
                        .and_modify(|info| {
                            info.pids.push(pid);
                            info.tcp_connections = info.tcp_connections.saturating_add(tcp);
                            info.udp_endpoints = info.udp_endpoints.saturating_add(udp);
                        })
                        .or_insert_with(|| {
                            let exe_name = exe_name_from_path(&path);
                            let exe_lower = exe_name.to_ascii_lowercase();
                            let is_system = key.starts_with(&win_dir);
                            let is_vpn_helper = KNOWN_VPN_EXES.contains(&exe_lower.as_str());
                            let display_name = get_exe_display_name(&path);
                            let icon_data_url = if include_icons {
                                get_exe_icon_data_url(&path)
                            } else {
                                None
                            };
                            RunningAppInfo {
                                path,
                                exe_name,
                                display_name,
                                pids: vec![pid],
                                tcp_connections: tcp,
                                udp_endpoints: udp,
                                is_system,
                                is_vpn_helper,
                                icon_data_url,
                            }
                        });
                }

                if Process32NextW(snapshot, &mut entry).is_err() {
                    break;
                }
            }
        }

        let _ = CloseHandle(snapshot);
    }

    let mut apps: Vec<RunningAppInfo> = grouped.into_values().collect();
    // Sort: active network apps first (highest connections), then non-system apps, then alphabetically
    apps.sort_by(|a, b| {
        let a_net = a.tcp_connections + a.udp_endpoints;
        let b_net = b.tcp_connections + b.udp_endpoints;
        b_net
            .cmp(&a_net)
            .then_with(|| a.is_system.cmp(&b.is_system))
            .then_with(|| {
                a.display_name
                    .to_ascii_lowercase()
                    .cmp(&b.display_name.to_ascii_lowercase())
            })
    });
    apps
}
