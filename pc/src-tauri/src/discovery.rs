use crate::protocol::{DiscoveryPacket, APP_VERSION, PROTOCOL_ID, UDP_DISCOVERY_PORT};
use crate::state::{AppState, PeerDevice};
use socket2::{Domain, Protocol, Socket, Type};
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4};
use std::time::{Duration, Instant};
use tauri::Emitter;
use tokio::net::UdpSocket;

pub fn start_discovery(state: AppState) {
    let listener_state = state.clone();
    tokio::spawn(async move {
        if let Err(e) = run_discovery(listener_state).await {
            eprintln!("Discovery error: {e}");
        }
    });
}

fn create_reusable_udp_socket(port: u16) -> std::io::Result<std::net::UdpSocket> {
    let socket = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP))?;
    socket.set_reuse_address(true)?;
    socket.set_broadcast(true)?;
    socket.set_nonblocking(true)?;
    let addr = SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, port);
    socket.bind(&addr.into())?;
    Ok(socket.into())
}

async fn run_discovery(state: AppState) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let std_sock = create_reusable_udp_socket(UDP_DISCOVERY_PORT)
        .or_else(|_| create_reusable_udp_socket(0))?;
    let socket = UdpSocket::from_std(std_sock)?;
    socket.set_broadcast(true)?;
    let socket = std::sync::Arc::new(socket);

    // Broadcaster loop
    let bcast_sock = socket.clone();
    let bcast_state = state.clone();
    tokio::spawn(async move {
        let target: SocketAddr = SocketAddr::V4(SocketAddrV4::new(
            Ipv4Addr::BROADCAST,
            UDP_DISCOVERY_PORT,
        ));
        let mut interval = tokio::time::interval(Duration::from_secs(2));
        loop {
            interval.tick().await;
            let fresh_ip = crate::state::detect_best_local_ip();
            let packet = {
                let mut s = bcast_state.inner.write().await;
                s.ip = fresh_ip;
                DiscoveryPacket {
                    protocol: PROTOCOL_ID.to_string(),
                    kind: "announce".to_string(),
                    device_id: s.device_id.clone(),
                    name: s.name.clone(),
                    os: "windows".to_string(),
                    ip: s.ip.clone(),
                    port: s.port,
                    pin_required: true,
                    webdrop: true,
                    version: APP_VERSION.to_string(),
                }
            };
            if let Ok(bytes) = serde_json::to_vec(&packet) {
                let _ = bcast_sock.send_to(&bytes, target).await;
                for lan_ip in crate::state::list_lan_ipv4s() {
                    let oct = lan_ip.octets();
                    let subnet_bcast = SocketAddr::V4(SocketAddrV4::new(
                        Ipv4Addr::new(oct[0], oct[1], oct[2], 255),
                        UDP_DISCOVERY_PORT,
                    ));
                    let _ = bcast_sock.send_to(&bytes, subnet_bcast).await;
                }
            }
        }
    });

    // Reaper loop (removes stale peers after 8 seconds)
    let reaper_state = state.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(3));
        loop {
            interval.tick().await;
            let changed = {
                let mut s = reaper_state.inner.write().await;
                let before = s.peers.len();
                s.peers.retain(|_, p| {
                    p.manual
                        || p.last_seen
                            .map(|t| t.elapsed() < Duration::from_secs(8))
                            .unwrap_or(false)
                });
                before != s.peers.len()
            };
            if changed {
                emit_peers(&reaper_state).await;
            }
        }
    });

    // Receiver loop
    let mut buf = vec![0u8; 4096];
    loop {
        match socket.recv_from(&mut buf).await {
            Ok((len, src)) => {
                if let Ok(pkt) = serde_json::from_slice::<DiscoveryPacket>(&buf[..len]) {
                    if pkt.protocol != PROTOCOL_ID {
                        continue;
                    }
                    let changed = {
                        let mut s = state.inner.write().await;
                        if pkt.device_id == s.device_id {
                            continue;
                        }
                        if pkt.kind == "goodbye" {
                            s.peers.remove(&pkt.device_id).is_some()
                        } else {
                            let peer_ip = if pkt.ip.is_empty() || pkt.ip == "0.0.0.0" {
                                src.ip().to_string()
                            } else {
                                pkt.ip
                            };
                            let trusted = s.trusted_devices.contains(&pkt.device_id);
                            let existing = s.peers.get(&pkt.device_id).cloned();
                            s.peers.insert(
                                pkt.device_id.clone(),
                                PeerDevice {
                                    device_id: pkt.device_id,
                                    name: pkt.name,
                                    os: pkt.os,
                                    ip: peer_ip,
                                    port: pkt.port,
                                    pin_required: pkt.pin_required,
                                    webdrop: pkt.webdrop,
                                    version: pkt.version,
                                    trusted,
                                    manual: existing.as_ref().map(|e| e.manual).unwrap_or(false),
                                    pin: existing.as_ref().and_then(|e| e.pin.clone()),
                                    session_token: existing
                                        .as_ref()
                                        .and_then(|e| e.session_token.clone()),
                                    last_seen: Some(Instant::now()),
                                },
                            );
                            true
                        }
                    };
                    if changed {
                        emit_peers(&state).await;
                    }
                }
            }
            Err(_) => {
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        }
    }
}

pub async fn emit_peers(state: &AppState) {
    let peers: Vec<PeerDevice> = {
        let s = state.inner.read().await;
        s.peers.values().cloned().collect()
    };
    let _ = state.app_handle.emit("peers-updated", peers);
}
