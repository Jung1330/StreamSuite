use crate::protocol::{exe_name_from_path, BlockedEvent, SystemProtectionConfig};
use chrono::Utc;
use std::collections::{HashMap, HashSet};
use std::ffi::{c_void, OsStr};
use std::net::{Ipv4Addr, Ipv6Addr};
use std::os::windows::ffi::OsStrExt;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, RwLock};
use windows::core::{GUID, PCWSTR, PWSTR};
use windows::Win32::Foundation::{HANDLE, INVALID_HANDLE_VALUE};
use windows::Win32::NetworkManagement::WindowsFilteringPlatform::{
    FwpmEngineClose0, FwpmEngineGetOption0, FwpmEngineOpen0, FwpmEngineSetOption0,
    FwpmFilterAdd0, FwpmFilterDeleteById0, FwpmFreeMemory0, FwpmGetAppIdFromFileName0,
    FwpmNetEventSubscribe0, FwpmNetEventUnsubscribe0, FwpmProviderAdd0, FwpmSubLayerAdd0,
    FwpmTransactionAbort0, FwpmTransactionBegin0, FwpmTransactionCommit0, FWPM_ACTION0,
    FWPM_CONDITION_ALE_APP_ID, FWPM_CONDITION_FLAGS,
    FWPM_CONDITION_IP_LOCAL_PORT, FWPM_CONDITION_IP_PROTOCOL, FWPM_CONDITION_IP_REMOTE_ADDRESS,
    FWPM_CONDITION_IP_REMOTE_PORT, FWPM_DISPLAY_DATA0, FWPM_ENGINE_COLLECT_NET_EVENTS,
    FWPM_FILTER0, FWPM_FILTER_CONDITION0, FWPM_LAYER_ALE_AUTH_CONNECT_V4,
    FWPM_LAYER_ALE_AUTH_CONNECT_V6, FWPM_LAYER_ALE_AUTH_RECV_ACCEPT_V4,
    FWPM_LAYER_ALE_AUTH_RECV_ACCEPT_V6, FWPM_NET_EVENT1, FWPM_NET_EVENT_FLAG_APP_ID_SET,
    FWPM_NET_EVENT_FLAG_IP_PROTOCOL_SET, FWPM_NET_EVENT_FLAG_REMOTE_ADDR_SET,
    FWPM_NET_EVENT_FLAG_REMOTE_PORT_SET, FWPM_NET_EVENT_SUBSCRIPTION0,
    FWPM_NET_EVENT_TYPE_CLASSIFY_DROP, FWPM_PROVIDER0, FWPM_SESSION0, FWPM_SESSION_FLAG_DYNAMIC,
    FWPM_SUBLAYER0, FWP_ACTION_BLOCK, FWP_ACTION_PERMIT, FWP_BYTE_BLOB,
    FWP_CONDITION_FLAG_IS_LOOPBACK, FWP_CONDITION_VALUE0,
    FWP_CONDITION_VALUE0_0, FWP_IP_VERSION_V4, FWP_IP_VERSION_V6, FWP_MATCH_EQUAL,
    FWP_MATCH_FLAGS_ALL_SET, FWP_UINT16, FWP_UINT32, FWP_UINT8, FWP_V4_ADDR_AND_MASK,
    FWP_V4_ADDR_MASK, FWP_V6_ADDR_AND_MASK, FWP_V6_ADDR_MASK, FWP_VALUE0, FWP_VALUE0_0,
};
use windows::Win32::Storage::FileSystem::QueryDosDeviceW;
use windows::Win32::System::Rpc::RPC_C_AUTHN_WINNT;

const STREAMLIMIT_PROVIDER_GUID: GUID = GUID::from_u128(0x5A8E91C4_7B3D_4F2A_9E61_8C4B2A1F0D73);
const STREAMLIMIT_SUBLAYER_GUID: GUID = GUID::from_u128(0x8D3F4A21_C91E_4B67_A452_1F9E8D7C6B5A);

const WEIGHT_ALLOW_LOOPBACK: u8 = 15;
const WEIGHT_ALLOW_SYSTEM: u8 = 12;
const WEIGHT_ALLOW_APP: u8 = 10;
const WEIGHT_BLOCK_ALL: u8 = 1;

const IPPROTO_ICMP: u8 = 1;
const IPPROTO_TCP: u8 = 6;
const IPPROTO_UDP: u8 = 17;
const IPPROTO_ICMPV6: u8 = 58;

pub type BlockedEventCallback = Arc<dyn Fn(BlockedEvent) + Send + Sync>;

struct NetEventContext {
    block_filter_ids: Arc<RwLock<HashSet<u64>>>,
    callback: BlockedEventCallback,
    device_map: HashMap<String, String>,
    next_event_id: AtomicU64,
}

pub struct WfpEngine {
    engine: HANDLE,
    filter_ids: Vec<u64>,
    block_filter_ids: Arc<RwLock<HashSet<u64>>>,
    net_event_handle: HANDLE,
    net_event_ctx: Option<*mut NetEventContext>,
    prev_collect_net_events: Option<u32>,
}

// WFP engine handles are RPC handles safe to move between threads when guarded by a Mutex.
unsafe impl Send for WfpEngine {}

impl WfpEngine {
    /// Open a dynamic WFP engine session (`FWPM_SESSION_FLAG_DYNAMIC`).
    /// All filters are automatically removed by the Windows kernel if this process exits or crashes.
    pub fn open() -> Result<Self, String> {
        unsafe {
            let mut name_w = to_wide("StreamLimitPC Dynamic Session");
            let mut desc_w = to_wide("Seçili uygulamalar dışında ağ erişimini güvenli biçimde kısıtlar");

            let session = FWPM_SESSION0 {
                displayData: FWPM_DISPLAY_DATA0 {
                    name: PWSTR(name_w.as_mut_ptr()),
                    description: PWSTR(desc_w.as_mut_ptr()),
                },
                flags: FWPM_SESSION_FLAG_DYNAMIC,
                ..Default::default()
            };

            let mut engine = HANDLE::default();
            let status = FwpmEngineOpen0(
                PCWSTR::null(),
                RPC_C_AUTHN_WINNT,
                None,
                Some(&session),
                &mut engine,
            );
            if status != 0 {
                return Err(format!(
                    "WFP oturumu açılamadı (hata kodu: 0x{status:08X}). Yönetici yetkisi gerekiyor."
                ));
            }

            let mut wfp = Self {
                engine,
                filter_ids: Vec::new(),
                block_filter_ids: Arc::new(RwLock::new(HashSet::new())),
                net_event_handle: HANDLE::default(),
                net_event_ctx: None,
                prev_collect_net_events: None,
            };

            if let Err(err) = wfp.register_provider_and_sublayer() {
                drop(wfp);
                return Err(err);
            }

            Ok(wfp)
        }
    }

    fn register_provider_and_sublayer(&mut self) -> Result<(), String> {
        unsafe {
            let begin = FwpmTransactionBegin0(self.engine, 0);
            if begin != 0 {
                return Err(format!("WFP transaction başlatılamadı (0x{begin:08X})"));
            }

            let mut prov_name = to_wide("StreamLimitPC Provider");
            let mut prov_desc = to_wide("StreamLimitPC Whitelist Engine");
            let provider = FWPM_PROVIDER0 {
                providerKey: STREAMLIMIT_PROVIDER_GUID,
                displayData: FWPM_DISPLAY_DATA0 {
                    name: PWSTR(prov_name.as_mut_ptr()),
                    description: PWSTR(prov_desc.as_mut_ptr()),
                },
                ..Default::default()
            };

            let r1 = FwpmProviderAdd0(self.engine, &provider, None);
            if r1 != 0 {
                let _ = FwpmTransactionAbort0(self.engine);
                return Err(format!("WFP Provider eklenemedi (0x{r1:08X})"));
            }

            let mut sub_name = to_wide("StreamLimitPC Isolation Sublayer");
            let mut sub_desc = to_wide("Whitelist izin ve engelleme kuralları");
            let sublayer = FWPM_SUBLAYER0 {
                subLayerKey: STREAMLIMIT_SUBLAYER_GUID,
                displayData: FWPM_DISPLAY_DATA0 {
                    name: PWSTR(sub_name.as_mut_ptr()),
                    description: PWSTR(sub_desc.as_mut_ptr()),
                },
                providerKey: &STREAMLIMIT_PROVIDER_GUID as *const GUID as *mut GUID,
                weight: 0xFF00,
                ..Default::default()
            };

            let r2 = FwpmSubLayerAdd0(self.engine, &sublayer, None);
            if r2 != 0 {
                let _ = FwpmTransactionAbort0(self.engine);
                return Err(format!("WFP Sublayer eklenemedi (0x{r2:08X})"));
            }

            let commit = FwpmTransactionCommit0(self.engine);
            if commit != 0 {
                let _ = FwpmTransactionAbort0(self.engine);
                return Err(format!("WFP Provider/Sublayer commit edilemedi (0x{commit:08X})"));
            }
            Ok(())
        }
    }

    pub fn subscribe_blocked_events(&mut self, callback: BlockedEventCallback) -> Result<(), String> {
        self.unsubscribe_blocked_events();
        unsafe {
            // Save previous NetEvents option and enable collection
            let mut prev_val_ptr: *mut FWP_VALUE0 = std::ptr::null_mut();
            if FwpmEngineGetOption0(
                self.engine,
                FWPM_ENGINE_COLLECT_NET_EVENTS,
                &mut prev_val_ptr,
            ) == 0
                && !prev_val_ptr.is_null()
            {
                let prev = (*prev_val_ptr).Anonymous.uint32;
                self.prev_collect_net_events = Some(prev);
                FwpmFreeMemory0(&mut (prev_val_ptr as *mut c_void));
            }

            let enable_val = FWP_VALUE0 {
                r#type: FWP_UINT32,
                Anonymous: FWP_VALUE0_0 { uint32: 1 },
            };
            let opt_status = FwpmEngineSetOption0(
                self.engine,
                FWPM_ENGINE_COLLECT_NET_EVENTS,
                &enable_val,
            );
            if opt_status != 0 {
                tracing::warn!(
                    "FWPM_ENGINE_COLLECT_NET_EVENTS açılamadı (0x{:08X})",
                    opt_status
                );
            }

            let ctx = Box::new(NetEventContext {
                block_filter_ids: Arc::clone(&self.block_filter_ids),
                callback,
                device_map: build_device_drive_map(),
                next_event_id: AtomicU64::new(1),
            });
            let ctx_ptr = Box::into_raw(ctx);

            let subscription = FWPM_NET_EVENT_SUBSCRIPTION0::default();
            let mut events_handle = HANDLE::default();

            let status = FwpmNetEventSubscribe0(
                self.engine,
                &subscription,
                Some(net_event_callback),
                Some(ctx_ptr as *const c_void),
                &mut events_handle,
            );

            if status != 0 {
                let _ = Box::from_raw(ctx_ptr);
                return Err(format!(
                    "WFP NetEvent aboneliği başlatılamadı (0x{status:08X})"
                ));
            }

            self.net_event_handle = events_handle;
            self.net_event_ctx = Some(ctx_ptr);
            Ok(())
        }
    }

    pub fn unsubscribe_blocked_events(&mut self) {
        unsafe {
            if !self.net_event_handle.is_invalid() && !self.net_event_handle.0.is_null() {
                let _ = FwpmNetEventUnsubscribe0(self.engine, self.net_event_handle);
                self.net_event_handle = HANDLE::default();
            }
            if let Some(ctx_ptr) = self.net_event_ctx.take() {
                let _ = Box::from_raw(ctx_ptr);
            }
            if let Some(prev) = self.prev_collect_net_events.take() {
                let restore_val = FWP_VALUE0 {
                    r#type: FWP_UINT32,
                    Anonymous: FWP_VALUE0_0 { uint32: prev },
                };
                let _ = FwpmEngineSetOption0(
                    self.engine,
                    FWPM_ENGINE_COLLECT_NET_EVENTS,
                    &restore_val,
                );
            }
        }
    }

    /// Atomically replace all active WFP filters for lockdown mode.
    /// Returns the total number of active filters installed.
    pub fn apply_lockdown_policy(
        &mut self,
        allowed_paths: &[String],
        system_cfg: &SystemProtectionConfig,
    ) -> Result<usize, String> {
        unsafe {
            let begin = FwpmTransactionBegin0(self.engine, 0);
            if begin != 0 {
                return Err(format!("WFP transaction başlatılamadı (0x{begin:08X})"));
            }

            // 1. Delete previously installed filters in this sublayer
            for id in self.filter_ids.drain(..) {
                let _ = FwpmFilterDeleteById0(self.engine, id);
            }

            let mut new_filter_ids: Vec<u64> = Vec::new();
            let mut new_block_ids: HashSet<u64> = HashSet::new();

            let result: Result<(), String> = (|| {
                let all_layers = [
                    FWPM_LAYER_ALE_AUTH_CONNECT_V4,
                    FWPM_LAYER_ALE_AUTH_CONNECT_V6,
                    FWPM_LAYER_ALE_AUTH_RECV_ACCEPT_V4,
                    FWPM_LAYER_ALE_AUTH_RECV_ACCEPT_V6,
                ];

                // 2. Always permit loopback (127.0.0.1 / ::1) so OS IPC & local services never break
                for layer in all_layers {
                    let cond = FWPM_FILTER_CONDITION0 {
                        fieldKey: FWPM_CONDITION_FLAGS,
                        matchType: FWP_MATCH_FLAGS_ALL_SET,
                        conditionValue: FWP_CONDITION_VALUE0 {
                            r#type: FWP_UINT32,
                            Anonymous: FWP_CONDITION_VALUE0_0 {
                                uint32: FWP_CONDITION_FLAG_IS_LOOPBACK,
                            },
                        },
                    };
                    let id = self.add_filter(
                        "StreamLimitPC Allow Loopback",
                        layer,
                        FWP_ACTION_PERMIT,
                        WEIGHT_ALLOW_LOOPBACK,
                        &[cond],
                    )?;
                    new_filter_ids.push(id);
                }

                // 3. System Critical Protection rules (DNS, DHCP, ICMP)
                if system_cfg.protect_system_critical {
                    let svchost_path = format!(
                        "{}\\System32\\svchost.exe",
                        std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".to_string())
                    );

                    // 3a. DNS Client (svchost.exe -> port 53 UDP & TCP, V4 & V6)
                    if system_cfg.allow_dns {
                        if let Some(svchost_blob) = get_app_id_blob(&svchost_path) {
                            for layer in [
                                FWPM_LAYER_ALE_AUTH_CONNECT_V4,
                                FWPM_LAYER_ALE_AUTH_CONNECT_V6,
                            ] {
                                for proto in [IPPROTO_UDP, IPPROTO_TCP] {
                                    let conds = [
                                        FWPM_FILTER_CONDITION0 {
                                            fieldKey: FWPM_CONDITION_ALE_APP_ID,
                                            matchType: FWP_MATCH_EQUAL,
                                            conditionValue: FWP_CONDITION_VALUE0 {
                                                r#type: windows::Win32::NetworkManagement::WindowsFilteringPlatform::FWP_BYTE_BLOB_TYPE,
                                                Anonymous: FWP_CONDITION_VALUE0_0 {
                                                    byteBlob: svchost_blob.as_ptr(),
                                                },
                                            },
                                        },
                                        FWPM_FILTER_CONDITION0 {
                                            fieldKey: FWPM_CONDITION_IP_PROTOCOL,
                                            matchType: FWP_MATCH_EQUAL,
                                            conditionValue: FWP_CONDITION_VALUE0 {
                                                r#type: FWP_UINT8,
                                                Anonymous: FWP_CONDITION_VALUE0_0 { uint8: proto },
                                            },
                                        },
                                        FWPM_FILTER_CONDITION0 {
                                            fieldKey: FWPM_CONDITION_IP_REMOTE_PORT,
                                            matchType: FWP_MATCH_EQUAL,
                                            conditionValue: FWP_CONDITION_VALUE0 {
                                                r#type: FWP_UINT16,
                                                Anonymous: FWP_CONDITION_VALUE0_0 { uint16: 53 },
                                            },
                                        },
                                    ];
                                    let id = self.add_filter(
                                        "StreamLimitPC Allow System DNS",
                                        layer,
                                        FWP_ACTION_PERMIT,
                                        WEIGHT_ALLOW_SYSTEM,
                                        &conds,
                                    )?;
                                    new_filter_ids.push(id);
                                }
                            }
                        }
                    }

                    // 3b. DHCP lease renewal (UDP 67/68 IPv4, UDP 546/547 IPv6)
                    if system_cfg.allow_dhcp {
                        // IPv4 outbound to port 67
                        let c_dhcp4_out = [
                            proto_cond(IPPROTO_UDP),
                            remote_port_cond(67),
                        ];
                        new_filter_ids.push(self.add_filter(
                            "StreamLimitPC Allow DHCPv4 Out",
                            FWPM_LAYER_ALE_AUTH_CONNECT_V4,
                            FWP_ACTION_PERMIT,
                            WEIGHT_ALLOW_SYSTEM,
                            &c_dhcp4_out,
                        )?);
                        // IPv4 inbound to local port 68
                        let c_dhcp4_in = [
                            proto_cond(IPPROTO_UDP),
                            local_port_cond(68),
                        ];
                        new_filter_ids.push(self.add_filter(
                            "StreamLimitPC Allow DHCPv4 In",
                            FWPM_LAYER_ALE_AUTH_RECV_ACCEPT_V4,
                            FWP_ACTION_PERMIT,
                            WEIGHT_ALLOW_SYSTEM,
                            &c_dhcp4_in,
                        )?);
                        // IPv6 outbound to port 547
                        let c_dhcp6_out = [
                            proto_cond(IPPROTO_UDP),
                            remote_port_cond(547),
                        ];
                        new_filter_ids.push(self.add_filter(
                            "StreamLimitPC Allow DHCPv6 Out",
                            FWPM_LAYER_ALE_AUTH_CONNECT_V6,
                            FWP_ACTION_PERMIT,
                            WEIGHT_ALLOW_SYSTEM,
                            &c_dhcp6_out,
                        )?);
                        // IPv6 inbound to local port 546
                        let c_dhcp6_in = [
                            proto_cond(IPPROTO_UDP),
                            local_port_cond(546),
                        ];
                        new_filter_ids.push(self.add_filter(
                            "StreamLimitPC Allow DHCPv6 In",
                            FWPM_LAYER_ALE_AUTH_RECV_ACCEPT_V6,
                            FWP_ACTION_PERMIT,
                            WEIGHT_ALLOW_SYSTEM,
                            &c_dhcp6_in,
                        )?);
                    }

                    // 3c. ICMP / IPv6 NDP (tiny control packets for MTU discovery & IPv6 neighbors)
                    if system_cfg.allow_icmp {
                        for layer in [
                            FWPM_LAYER_ALE_AUTH_CONNECT_V4,
                            FWPM_LAYER_ALE_AUTH_RECV_ACCEPT_V4,
                        ] {
                            let cond = [proto_cond(IPPROTO_ICMP)];
                            new_filter_ids.push(self.add_filter(
                                "StreamLimitPC Allow ICMPv4",
                                layer,
                                FWP_ACTION_PERMIT,
                                WEIGHT_ALLOW_SYSTEM,
                                &cond,
                            )?);
                        }
                        for layer in [
                            FWPM_LAYER_ALE_AUTH_CONNECT_V6,
                            FWPM_LAYER_ALE_AUTH_RECV_ACCEPT_V6,
                        ] {
                            let cond = [proto_cond(IPPROTO_ICMPV6)];
                            new_filter_ids.push(self.add_filter(
                                "StreamLimitPC Allow ICMPv6",
                                layer,
                                FWP_ACTION_PERMIT,
                                WEIGHT_ALLOW_SYSTEM,
                                &cond,
                            )?);
                        }
                    }
                }

                // 4. Optional Private LAN Subnets (RFC1918 + Link-Local)
                if system_cfg.allow_lan {
                    let v4_subnets: &[(u32, u32)] = &[
                        (0x0A00_0000, 0xFF00_0000), // 10.0.0.0/8
                        (0xAC10_0000, 0xFFF0_0000), // 172.16.0.0/12
                        (0xC0A8_0000, 0xFFFF_0000), // 192.168.0.0/16
                        (0xA9FE_0000, 0xFFFF_0000), // 169.254.0.0/16
                    ];
                    for &(addr, mask) in v4_subnets {
                        let mut v4_mask = FWP_V4_ADDR_AND_MASK { addr, mask };
                        let cond = [FWPM_FILTER_CONDITION0 {
                            fieldKey: FWPM_CONDITION_IP_REMOTE_ADDRESS,
                            matchType: FWP_MATCH_EQUAL,
                            conditionValue: FWP_CONDITION_VALUE0 {
                                r#type: FWP_V4_ADDR_MASK,
                                Anonymous: FWP_CONDITION_VALUE0_0 {
                                    v4AddrMask: &mut v4_mask,
                                },
                            },
                        }];
                        for layer in [
                            FWPM_LAYER_ALE_AUTH_CONNECT_V4,
                            FWPM_LAYER_ALE_AUTH_RECV_ACCEPT_V4,
                        ] {
                            new_filter_ids.push(self.add_filter(
                                "StreamLimitPC Allow LAN IPv4",
                                layer,
                                FWP_ACTION_PERMIT,
                                WEIGHT_ALLOW_SYSTEM,
                                &cond,
                            )?);
                        }
                    }

                    let v6_subnets: &[([u8; 16], u8)] = &[
                        (
                            [0xfe, 0x80, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
                            10,
                        ), // fe80::/10
                        (
                            [0xfc, 0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
                            7,
                        ), // fc00::/7
                    ];
                    for &(addr, prefix_len) in v6_subnets {
                        let mut v6_mask = FWP_V6_ADDR_AND_MASK {
                            addr,
                            prefixLength: prefix_len,
                        };
                        let cond = [FWPM_FILTER_CONDITION0 {
                            fieldKey: FWPM_CONDITION_IP_REMOTE_ADDRESS,
                            matchType: FWP_MATCH_EQUAL,
                            conditionValue: FWP_CONDITION_VALUE0 {
                                r#type: FWP_V6_ADDR_MASK,
                                Anonymous: FWP_CONDITION_VALUE0_0 {
                                    v6AddrMask: &mut v6_mask,
                                },
                            },
                        }];
                        for layer in [
                            FWPM_LAYER_ALE_AUTH_CONNECT_V6,
                            FWPM_LAYER_ALE_AUTH_RECV_ACCEPT_V6,
                        ] {
                            new_filter_ids.push(self.add_filter(
                                "StreamLimitPC Allow LAN IPv6",
                                layer,
                                FWP_ACTION_PERMIT,
                                WEIGHT_ALLOW_SYSTEM,
                                &cond,
                            )?);
                        }
                    }
                }

                // 5. Whitelisted User Applications (PERMIT on all 4 ALE layers)
                for app_path in allowed_paths {
                    let Some(blob) = get_app_id_blob(app_path) else {
                        tracing::warn!("AppId alınamadı (dosya mevcut olmayabilir): {}", app_path);
                        continue;
                    };
                    let filter_name =
                        format!("StreamLimitPC Allow {}", exe_name_from_path(app_path));
                    let cond = [FWPM_FILTER_CONDITION0 {
                        fieldKey: FWPM_CONDITION_ALE_APP_ID,
                        matchType: FWP_MATCH_EQUAL,
                        conditionValue: FWP_CONDITION_VALUE0 {
                            r#type: windows::Win32::NetworkManagement::WindowsFilteringPlatform::FWP_BYTE_BLOB_TYPE,
                            Anonymous: FWP_CONDITION_VALUE0_0 {
                                byteBlob: blob.as_ptr(),
                            },
                        },
                    }];
                    for layer in all_layers {
                        let id = self.add_filter(
                            &filter_name,
                            layer,
                            FWP_ACTION_PERMIT,
                            WEIGHT_ALLOW_APP,
                            &cond,
                        )?;
                        new_filter_ids.push(id);
                    }
                }

                // 6. Catch-all Default Deny on all 4 ALE layers (lowest weight in sublayer)
                for layer in all_layers {
                    let id = self.add_filter(
                        "StreamLimitPC Default Block All Other Apps",
                        layer,
                        FWP_ACTION_BLOCK,
                        WEIGHT_BLOCK_ALL,
                        &[],
                    )?;
                    new_filter_ids.push(id);
                    new_block_ids.insert(id);
                }

                Ok(())
            })();

            if let Err(err) = result {
                let _ = FwpmTransactionAbort0(self.engine);
                return Err(err);
            }

            let commit = FwpmTransactionCommit0(self.engine);
            if commit != 0 {
                let _ = FwpmTransactionAbort0(self.engine);
                return Err(format!("WFP filtreleri uygulanamadı (0x{commit:08X})"));
            }

            if let Ok(mut guard) = self.block_filter_ids.write() {
                *guard = new_block_ids;
            }
            self.filter_ids = new_filter_ids;
            Ok(self.filter_ids.len())
        }
    }

    pub fn clear_all_filters(&mut self) -> Result<(), String> {
        if self.filter_ids.is_empty() {
            return Ok(());
        }
        unsafe {
            let begin = FwpmTransactionBegin0(self.engine, 0);
            if begin != 0 {
                return Err(format!("WFP temizleme transaction hatası (0x{begin:08X})"));
            }
            for id in self.filter_ids.drain(..) {
                let _ = FwpmFilterDeleteById0(self.engine, id);
            }
            let commit = FwpmTransactionCommit0(self.engine);
            if commit != 0 {
                let _ = FwpmTransactionAbort0(self.engine);
                return Err(format!("WFP filtre temizleme hatası (0x{commit:08X})"));
            }
            if let Ok(mut guard) = self.block_filter_ids.write() {
                guard.clear();
            }
            Ok(())
        }
    }

    pub fn active_filter_count(&self) -> usize {
        self.filter_ids.len()
    }

    unsafe fn add_filter(
        &self,
        name: &str,
        layer_key: GUID,
        action_type: windows::Win32::NetworkManagement::WindowsFilteringPlatform::FWP_ACTION_TYPE,
        weight: u8,
        conditions: &[FWPM_FILTER_CONDITION0],
    ) -> Result<u64, String> {
        let mut name_w = to_wide(name);
        let mut filter = FWPM_FILTER0 {
            displayData: FWPM_DISPLAY_DATA0 {
                name: PWSTR(name_w.as_mut_ptr()),
                description: PWSTR::null(),
            },
            providerKey: &STREAMLIMIT_PROVIDER_GUID as *const GUID as *mut GUID,
            layerKey: layer_key,
            subLayerKey: STREAMLIMIT_SUBLAYER_GUID,
            weight: FWP_VALUE0 {
                r#type: FWP_UINT8,
                Anonymous: FWP_VALUE0_0 { uint8: weight },
            },
            numFilterConditions: conditions.len() as u32,
            filterCondition: if conditions.is_empty() {
                std::ptr::null_mut()
            } else {
                conditions.as_ptr() as *mut FWPM_FILTER_CONDITION0
            },
            action: FWPM_ACTION0 {
                r#type: action_type,
                ..Default::default()
            },
            ..Default::default()
        };

        let mut filter_id = 0u64;
        let status = FwpmFilterAdd0(self.engine, &mut filter, None, Some(&mut filter_id));
        if status != 0 {
            return Err(format!(
                "WFP filtresi eklenemedi '{name}' (0x{status:08X})"
            ));
        }
        Ok(filter_id)
    }
}

impl Drop for WfpEngine {
    fn drop(&mut self) {
        self.unsubscribe_blocked_events();
        let _ = self.clear_all_filters();
        unsafe {
            if !self.engine.is_invalid()
                && self.engine != INVALID_HANDLE_VALUE
                && !self.engine.0.is_null()
            {
                let _ = FwpmEngineClose0(self.engine);
                self.engine = HANDLE::default();
            }
        }
    }
}

struct OwnedAppIdBlob {
    ptr: *mut FWP_BYTE_BLOB,
}

impl OwnedAppIdBlob {
    fn as_ptr(&self) -> *mut FWP_BYTE_BLOB {
        self.ptr
    }
}

impl Drop for OwnedAppIdBlob {
    fn drop(&mut self) {
        unsafe {
            if !self.ptr.is_null() {
                let mut raw = self.ptr as *mut c_void;
                FwpmFreeMemory0(&mut raw);
                self.ptr = std::ptr::null_mut();
            }
        }
    }
}

fn get_app_id_blob(win32_path: &str) -> Option<OwnedAppIdBlob> {
    let wide = to_wide(win32_path);
    unsafe {
        let mut blob_ptr: *mut FWP_BYTE_BLOB = std::ptr::null_mut();
        let status = FwpmGetAppIdFromFileName0(PCWSTR(wide.as_ptr()), &mut blob_ptr);
        if status == 0 && !blob_ptr.is_null() {
            Some(OwnedAppIdBlob { ptr: blob_ptr })
        } else {
            None
        }
    }
}

fn proto_cond(proto: u8) -> FWPM_FILTER_CONDITION0 {
    FWPM_FILTER_CONDITION0 {
        fieldKey: FWPM_CONDITION_IP_PROTOCOL,
        matchType: FWP_MATCH_EQUAL,
        conditionValue: FWP_CONDITION_VALUE0 {
            r#type: FWP_UINT8,
            Anonymous: FWP_CONDITION_VALUE0_0 { uint8: proto },
        },
    }
}

fn remote_port_cond(port: u16) -> FWPM_FILTER_CONDITION0 {
    FWPM_FILTER_CONDITION0 {
        fieldKey: FWPM_CONDITION_IP_REMOTE_PORT,
        matchType: FWP_MATCH_EQUAL,
        conditionValue: FWP_CONDITION_VALUE0 {
            r#type: FWP_UINT16,
            Anonymous: FWP_CONDITION_VALUE0_0 { uint16: port },
        },
    }
}

fn local_port_cond(port: u16) -> FWPM_FILTER_CONDITION0 {
    FWPM_FILTER_CONDITION0 {
        fieldKey: FWPM_CONDITION_IP_LOCAL_PORT,
        matchType: FWP_MATCH_EQUAL,
        conditionValue: FWP_CONDITION_VALUE0 {
            r#type: FWP_UINT16,
            Anonymous: FWP_CONDITION_VALUE0_0 { uint16: port },
        },
    }
}

fn to_wide(s: &str) -> Vec<u16> {
    OsStr::new(s)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}

fn build_device_drive_map() -> HashMap<String, String> {
    let mut map = HashMap::new();
    for letter in b'A'..=b'Z' {
        let drive = format!("{}:", letter as char);
        let wide_drive = to_wide(&drive);
        let mut buf = vec![0u16; 512];
        unsafe {
            let len = QueryDosDeviceW(PCWSTR(wide_drive.as_ptr()), Some(&mut buf));
            if len > 0 {
                let end = buf.iter().position(|&c| c == 0).unwrap_or(len as usize);
                let device = String::from_utf16_lossy(&buf[..end]).to_ascii_lowercase();
                if !device.is_empty() {
                    map.insert(device, drive);
                }
            }
        }
    }
    map
}

fn device_path_to_win32(nt_path: &str, device_map: &HashMap<String, String>) -> String {
    let lower = nt_path.to_ascii_lowercase();
    for (dev_prefix, drive) in device_map {
        if lower.starts_with(dev_prefix) {
            let rest = &nt_path[dev_prefix.len()..];
            if rest.is_empty() || rest.starts_with('\\') {
                return format!("{drive}{rest}");
            }
        }
    }
    nt_path.to_string()
}

unsafe extern "system" fn net_event_callback(context: *mut c_void, event: *const FWPM_NET_EVENT1) {
    if context.is_null() || event.is_null() {
        return;
    }
    let ctx = &*(context as *const NetEventContext);
    let ev = &*event;

    if ev.r#type != FWPM_NET_EVENT_TYPE_CLASSIFY_DROP {
        return;
    }

    let drop_info = ev.Anonymous.classifyDrop;
    if drop_info.is_null() {
        return;
    }
    let filter_id = (*drop_info).filterId;

    // Only record drops triggered by StreamLimitPC's own block filters!
    let is_ours = ctx
        .block_filter_ids
        .read()
        .map(|s| s.contains(&filter_id))
        .unwrap_or(false);
    if !is_ours {
        return;
    }

    let hdr = &ev.header;
    let flags = hdr.flags;

    // Decode UTF-16LE NT device app path
    let app_path = if (flags & FWPM_NET_EVENT_FLAG_APP_ID_SET) != 0
        && !hdr.appId.data.is_null()
        && hdr.appId.size >= 2
    {
        let byte_slice = std::slice::from_raw_parts(hdr.appId.data, hdr.appId.size as usize);
        let u16_vec: Vec<u16> = byte_slice
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .take_while(|&c| c != 0)
            .collect();
        let nt_str = String::from_utf16_lossy(&u16_vec);
        device_path_to_win32(&nt_str, &ctx.device_map)
    } else {
        "System".to_string()
    };

    let remote_ip = if (flags & FWPM_NET_EVENT_FLAG_REMOTE_ADDR_SET) != 0 {
        if hdr.ipVersion == FWP_IP_VERSION_V4 {
            Ipv4Addr::from(hdr.Anonymous2.remoteAddrV4).to_string()
        } else if hdr.ipVersion == FWP_IP_VERSION_V6 {
            Ipv6Addr::from(hdr.Anonymous2.remoteAddrV6.byteArray16).to_string()
        } else {
            "-".to_string()
        }
    } else {
        "-".to_string()
    };

    let remote_port = if (flags & FWPM_NET_EVENT_FLAG_REMOTE_PORT_SET) != 0 {
        hdr.remotePort
    } else {
        0
    };

    let protocol = if (flags & FWPM_NET_EVENT_FLAG_IP_PROTOCOL_SET) != 0 {
        match hdr.ipProtocol {
            6 => "TCP".to_string(),
            17 => "UDP".to_string(),
            1 => "ICMP".to_string(),
            58 => "ICMPv6".to_string(),
            other => format!("PROTO({other})"),
        }
    } else {
        "IP".to_string()
    };

    // Direction: 0 = Outbound (connect), 1 = Inbound (recv_accept) in classifyDrop.msFwpDirection
    let direction = if (*drop_info).msFwpDirection == 1 {
        "Gelen".to_string()
    } else {
        "Giden".to_string()
    };

    let exe_name = exe_name_from_path(&app_path);
    let blocked = BlockedEvent {
        id: ctx.next_event_id.fetch_add(1, Ordering::Relaxed),
        timestamp: Utc::now().to_rfc3339(),
        app_path,
        exe_name,
        remote_ip,
        remote_port,
        protocol,
        direction,
    };

    (ctx.callback)(blocked);
}
