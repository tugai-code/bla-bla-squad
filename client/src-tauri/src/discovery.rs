use std::{
    collections::HashMap,
    net::Ipv4Addr,
    sync::Arc,
    time::Duration,
};

use if_addrs::IfAddr;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use tokio::{
    net::UdpSocket,
    sync::oneshot,
    time::{Instant, sleep, timeout},
};

const DISCOVERY_PORT: u16 = 45821;
const PROTOCOL: &str = "bla-bla-squad-discovery-v1";
const PROBE: &[u8] = b"BLA_BLA_SQUAD_DISCOVER_V1";

pub struct DiscoveryService {
    shutdown: Option<oneshot::Sender<()>>,
    host_name: Arc<Mutex<String>>,
}

impl DiscoveryService {
    pub fn stop(mut self) {
        if let Some(shutdown) = self.shutdown.take() {
            let _ = shutdown.send(());
        }
    }

    pub fn set_host_name(&self, host_name: String) {
        *self.host_name.lock() = host_name;
    }
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DiscoveryResponse {
    protocol: String,
    host_name: String,
    port: u16,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredRoom {
    pub host_name: String,
    pub address: String,
    pub port: u16,
}

pub async fn advertise(host_name: String, signaling_port: u16) -> Result<DiscoveryService, String> {
    let socket = UdpSocket::bind(("0.0.0.0", DISCOVERY_PORT))
        .await
        .map_err(|error| format!("Не удалось запустить поиск по LAN: {error}"))?;
    let host_name = Arc::new(Mutex::new(host_name));
    let advertised_name = host_name.clone();
    let (shutdown, mut shutdown_receiver) = oneshot::channel();
    tokio::spawn(async move {
        let mut buffer = [0_u8; 256];
        loop {
            tokio::select! {
                _ = &mut shutdown_receiver => break,
                received = socket.recv_from(&mut buffer) => {
                    let Ok((length, sender)) = received else { continue };
                    if &buffer[..length] != PROBE { continue; }
                    let response = DiscoveryResponse {
                        protocol: PROTOCOL.into(),
                        host_name: advertised_name.lock().clone(),
                        port: signaling_port,
                    };
                    if let Ok(response) = serde_json::to_vec(&response) {
                        let _ = socket.send_to(&response, sender).await;
                    }
                }
            }
        }
    });
    Ok(DiscoveryService {
        shutdown: Some(shutdown),
        host_name,
    })
}

pub async fn scan() -> Result<Vec<DiscoveredRoom>, String> {
    let socket = Arc::new(
        UdpSocket::bind(("0.0.0.0", 0))
            .await
            .map_err(|error| format!("Не удалось начать поиск: {error}"))?,
    );
    socket
        .set_broadcast(true)
        .map_err(|error| error.to_string())?;

    let probe_socket = socket.clone();
    let probe_task = tokio::spawn(async move {
        for round in 0..3 {
            for address in discovery_targets() {
                let _ = probe_socket
                    .send_to(PROBE, (address, DISCOVERY_PORT))
                    .await;
            }
            if round < 2 {
                sleep(Duration::from_millis(400)).await;
            }
        }
    });

    let mut rooms = HashMap::new();
    let deadline = Instant::now() + Duration::from_millis(1600);
    let mut buffer = [0_u8; 1024];
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            break;
        }
        let Ok(received) = timeout(remaining, socket.recv_from(&mut buffer)).await else {
            break;
        };
        let Ok((length, sender)) = received else {
            continue;
        };
        let Ok(response) = serde_json::from_slice::<DiscoveryResponse>(&buffer[..length]) else {
            continue;
        };
        if response.protocol != PROTOCOL {
            continue;
        }
        let address = sender.ip().to_string();
        rooms
            .entry(format!("{address}:{}", response.port))
            .or_insert(DiscoveredRoom {
                host_name: response.host_name,
                address,
                port: response.port,
            });
    }
    probe_task.abort();
    let mut rooms = rooms.into_values().collect::<Vec<_>>();
    rooms.sort_by(|left, right| {
        (&left.address, left.port, &left.host_name).cmp(&(
            &right.address,
            right.port,
            &right.host_name,
        ))
    });
    Ok(rooms)
}

fn discovery_targets() -> Vec<Ipv4Addr> {
    let mut targets = vec![Ipv4Addr::BROADCAST, Ipv4Addr::LOCALHOST];
    if let Ok(interfaces) = if_addrs::get_if_addrs() {
        for interface in interfaces {
            let IfAddr::V4(address) = interface.addr else {
                continue;
            };
            if address.ip.is_loopback() || address.ip.is_unspecified() {
                continue;
            }
            if let Some(broadcast) = address.broadcast {
                targets.push(broadcast);
            } else if let Some(broadcast) = directed_broadcast(address.ip, address.netmask) {
                targets.push(broadcast);
            }
        }
    }
    targets.sort();
    targets.dedup();
    targets
}

fn directed_broadcast(ip: Ipv4Addr, netmask: Ipv4Addr) -> Option<Ipv4Addr> {
    if netmask.is_unspecified() || netmask == Ipv4Addr::BROADCAST {
        return None;
    }
    Some(Ipv4Addr::from(u32::from(ip) | !u32::from(netmask)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn discovery_response_does_not_contain_room_code() {
        let response = serde_json::to_string(&DiscoveryResponse {
            protocol: PROTOCOL.into(),
            host_name: "Player".into(),
            port: 45820,
        })
        .unwrap();
        assert!(!response.contains("code"));
        assert!(response.contains("Player"));
    }

    #[test]
    fn computes_directed_broadcast_from_interface_netmask() {
        assert_eq!(
            directed_broadcast(Ipv4Addr::new(192, 168, 1, 20), Ipv4Addr::new(255, 255, 255, 0)),
            Some(Ipv4Addr::new(192, 168, 1, 255))
        );
        assert_eq!(
            directed_broadcast(Ipv4Addr::new(172, 16, 4, 8), Ipv4Addr::new(255, 255, 0, 0)),
            Some(Ipv4Addr::new(172, 16, 255, 255))
        );
        assert_eq!(
            directed_broadcast(Ipv4Addr::new(192, 168, 1, 20), Ipv4Addr::UNSPECIFIED),
            None
        );
    }

    #[test]
    fn discovery_targets_include_compatible_fallbacks() {
        let targets = discovery_targets();
        assert!(targets.contains(&Ipv4Addr::BROADCAST));
        assert!(targets.contains(&Ipv4Addr::LOCALHOST));
    }
}
