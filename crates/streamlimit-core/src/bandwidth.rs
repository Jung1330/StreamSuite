use crate::protocol::BandwidthSnapshot;
use std::time::Instant;
use windows::Win32::NetworkManagement::IpHelper::{
    FreeMibTable, GetIfTable2, IF_TYPE_SOFTWARE_LOOPBACK, MIB_IF_ROW2, MIB_IF_TABLE2,
};
use windows::Win32::NetworkManagement::Ndis::IfOperStatusUp;

pub struct BandwidthMonitor {
    last_rx: u64,
    last_tx: u64,
    last_sample: Option<Instant>,
}

impl Default for BandwidthMonitor {
    fn default() -> Self {
        Self::new()
    }
}

impl BandwidthMonitor {
    pub fn new() -> Self {
        let mut m = Self {
            last_rx: 0,
            last_tx: 0,
            last_sample: None,
        };
        let _ = m.sample();
        m
    }

    pub fn sample(&mut self) -> BandwidthSnapshot {
        let (rx, tx, primary_iface) = read_interface_totals();
        let now = Instant::now();

        let (download_bps, upload_bps) = if let Some(prev) = self.last_sample {
            let dt = now.duration_since(prev).as_secs_f64();
            if dt > 0.05 {
                let drx = rx.saturating_sub(self.last_rx) as f64;
                let dtx = tx.saturating_sub(self.last_tx) as f64;
                ((drx / dt) as u64, (dtx / dt) as u64)
            } else {
                (0, 0)
            }
        } else {
            (0, 0)
        };

        self.last_rx = rx;
        self.last_tx = tx;
        self.last_sample = Some(now);

        BandwidthSnapshot {
            download_bps,
            upload_bps,
            total_rx_bytes: rx,
            total_tx_bytes: tx,
            active_interface: primary_iface,
        }
    }
}

fn read_interface_totals() -> (u64, u64, String) {
    unsafe {
        let mut table_ptr: *mut MIB_IF_TABLE2 = std::ptr::null_mut();
        if GetIfTable2(&mut table_ptr).is_err() || table_ptr.is_null() {
            return (0, 0, "Bilinmiyor".to_string());
        }

        let num = (*table_ptr).NumEntries as usize;
        let rows = std::slice::from_raw_parts((*table_ptr).Table.as_ptr(), num);

        let mut hw_rx = 0u64;
        let mut hw_tx = 0u64;
        let mut best_name = String::new();
        let mut best_bytes = 0u64;
        let mut found_hw = false;

        // First pass: hardware interfaces (avoids double counting filter/WFP/bridge pseudo-NICs)
        for row in rows {
            if is_active_hardware_nic(row) {
                found_hw = true;
                hw_rx = hw_rx.saturating_add(row.InOctets);
                hw_tx = hw_tx.saturating_add(row.OutOctets);
                let total = row.InOctets.saturating_add(row.OutOctets);
                if total >= best_bytes {
                    best_bytes = total;
                    best_name = wide_array_to_string(&row.Alias);
                }
            }
        }

        // Fallback if VM / tunnel only
        if !found_hw {
            for row in rows {
                if row.OperStatus == IfOperStatusUp
                    && row.Type != IF_TYPE_SOFTWARE_LOOPBACK
                    && (row.InterfaceAndOperStatusFlags._bitfield & 0x02) == 0
                {
                    hw_rx = hw_rx.saturating_add(row.InOctets);
                    hw_tx = hw_tx.saturating_add(row.OutOctets);
                    let total = row.InOctets.saturating_add(row.OutOctets);
                    if total >= best_bytes {
                        best_bytes = total;
                        best_name = wide_array_to_string(&row.Alias);
                    }
                }
            }
        }

        FreeMibTable(table_ptr as *const _);

        if best_name.is_empty() {
            best_name = "Ağ Bağdaştırıcısı".to_string();
        }
        (hw_rx, hw_tx, best_name)
    }
}

fn is_active_hardware_nic(row: &MIB_IF_ROW2) -> bool {
    if row.OperStatus != IfOperStatusUp {
        return false;
    }
    if row.Type == IF_TYPE_SOFTWARE_LOOPBACK {
        return false;
    }
    // MIB_IF_ROW2.InterfaceAndOperStatusFlags bit layout:
    // Bit 0 (0x01): HardwareInterface
    // Bit 1 (0x02): FilterInterface
    // Bit 2 (0x04): ConnectorPresent
    let flags = row.InterfaceAndOperStatusFlags._bitfield;
    let is_hw = (flags & 0x01) != 0;
    let is_filter = (flags & 0x02) != 0;
    is_hw && !is_filter
}

fn wide_array_to_string(buf: &[u16]) -> String {
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..len]).trim().to_string()
}
