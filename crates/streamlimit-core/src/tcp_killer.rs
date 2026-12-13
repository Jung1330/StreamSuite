use crate::process::get_process_image_path;
use crate::protocol::{normalize_exe_path, SystemProtectionConfig};
use std::collections::{HashMap, HashSet};
use std::net::Ipv4Addr;
use windows::Win32::Foundation::NO_ERROR;
use windows::Win32::NetworkManagement::IpHelper::{
    GetExtendedTcpTable, SetTcpEntry, MIB_TCPROW_LH, MIB_TCPROW_LH_0, MIB_TCPROW_OWNER_PID,
    MIB_TCPTABLE_OWNER_PID, MIB_TCP_STATE_DELETE_TCB, MIB_TCP_STATE_ESTAB,
    MIB_TCP_STATE_SYN_RCVD, MIB_TCP_STATE_SYN_SENT, TCP_TABLE_OWNER_PID_ALL,
};
use windows::Win32::Networking::WinSock::AF_INET;

/// Immediately terminate existing IPv4 TCP connections belonging to non-whitelisted processes.
/// Returns the number of TCP connections terminated.
pub fn terminate_non_whitelisted_tcp(
    allowed_paths: &[String],
    system_cfg: &SystemProtectionConfig,
) -> usize {
    let allowed_set: HashSet<String> = allowed_paths
        .iter()
        .map(|p| normalize_exe_path(p).to_ascii_lowercase())
        .collect();

    let self_pid = std::process::id();
    let mut pid_path_cache: HashMap<u32, Option<String>> = HashMap::new();
    let mut killed = 0usize;

    unsafe {
        let mut size = 0u32;
        let _ = GetExtendedTcpTable(
            None,
            &mut size,
            false,
            AF_INET.0 as u32,
            TCP_TABLE_OWNER_PID_ALL,
            0,
        );
        if size == 0 {
            return 0;
        }

        let mut buf = vec![0u8; size as usize + 2048];
        let mut sz = buf.len() as u32;
        let ret = GetExtendedTcpTable(
            Some(buf.as_mut_ptr() as *mut _),
            &mut sz,
            false,
            AF_INET.0 as u32,
            TCP_TABLE_OWNER_PID_ALL,
            0,
        );
        if ret != NO_ERROR.0 {
            return 0;
        }

        let table = &*(buf.as_ptr() as *const MIB_TCPTABLE_OWNER_PID);
        let count = table.dwNumEntries as usize;
        let rows = std::slice::from_raw_parts(
            table.table.as_ptr() as *const MIB_TCPROW_OWNER_PID,
            count,
        );

        for row in rows {
            // Only kill active/connecting sockets, never LISTEN sockets
            let state = row.dwState as i32;
            if state != MIB_TCP_STATE_ESTAB.0
                && state != MIB_TCP_STATE_SYN_SENT.0
                && state != MIB_TCP_STATE_SYN_RCVD.0
            {
                continue;
            }

            let pid = row.dwOwningPid;
            if pid == 0 || pid == 4 || pid == self_pid {
                continue;
            }

            let local_ip = Ipv4Addr::from(u32::from_be(row.dwLocalAddr));
            let remote_ip = Ipv4Addr::from(u32::from_be(row.dwRemoteAddr));
            let remote_port = u16::from_be((row.dwRemotePort & 0xFFFF) as u16);

            // Never touch loopback
            if local_ip.is_loopback() || remote_ip.is_loopback() || remote_ip.is_unspecified() {
                continue;
            }

            // Respect LAN toggle
            if system_cfg.allow_lan && is_private_ipv4(remote_ip) {
                continue;
            }

            // Respect DNS TCP port 53
            if system_cfg.protect_system_critical && system_cfg.allow_dns && remote_port == 53 {
                continue;
            }

            let proc_path = pid_path_cache
                .entry(pid)
                .or_insert_with(|| get_process_image_path(pid).map(|s| s.to_ascii_lowercase()));

            if let Some(ref p) = proc_path {
                if allowed_set.contains(p) {
                    continue;
                }
            }

            let delete_row = MIB_TCPROW_LH {
                Anonymous: MIB_TCPROW_LH_0 {
                    dwState: MIB_TCP_STATE_DELETE_TCB.0 as u32,
                },
                dwLocalAddr: row.dwLocalAddr,
                dwLocalPort: row.dwLocalPort,
                dwRemoteAddr: row.dwRemoteAddr,
                dwRemotePort: row.dwRemotePort,
            };

            if SetTcpEntry(&delete_row) == NO_ERROR.0 {
                killed += 1;
            }
        }
    }

    killed
}

fn is_private_ipv4(ip: Ipv4Addr) -> bool {
    ip.is_private() || ip.is_link_local()
}
