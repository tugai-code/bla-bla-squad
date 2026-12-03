use std::{collections::HashMap, net::SocketAddr, sync::Arc};

use axum::{Router, routing::get};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use socketioxide::{
    SocketIo,
    extract::{Data, SocketRef},
};
use tokio::{net::TcpListener, sync::oneshot};
use tower_http::cors::{AllowOrigin, CorsLayer};

#[derive(Clone)]
struct Room {
    code: String,
    inner: Arc<Mutex<RoomState>>,
}

struct RoomState {
    host_id: Option<String>,
    participants: HashMap<String, Participant>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Participant {
    id: String,
    name: String,
    color: String,
    role: ParticipantRole,
    muted: bool,
    deafened: bool,
    speaking: bool,
}

#[derive(Clone, Copy, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
enum ParticipantRole {
    Host,
    Guest,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct JoinRequest {
    code: String,
    name: String,
    color: String,
    role: ParticipantRole,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RoomSnapshot {
    host_id: Option<String>,
    participants: Vec<Participant>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct JoinedRoom {
    self_id: String,
    room: RoomSnapshot,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProfileUpdate {
    name: String,
    color: String,
}

#[derive(Deserialize)]
struct DescriptionPayload {
    #[serde(rename = "type")]
    kind: String,
    sdp: String,
}

#[derive(Serialize)]
struct RelayedDescription {
    from: String,
    #[serde(rename = "type")]
    kind: String,
    sdp: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct IcePayload {
    candidate: String,
    sdp_mid: Option<String>,
    sdp_m_line_index: Option<u16>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RelayedIce {
    from: String,
    candidate: String,
    sdp_mid: Option<String>,
    sdp_m_line_index: Option<u16>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct VoiceState {
    muted: bool,
    deafened: bool,
    speaking: bool,
}

pub struct RunningServer {
    shutdown: Option<oneshot::Sender<()>>,
}

impl RunningServer {
    pub fn stop(mut self) {
        if let Some(shutdown) = self.shutdown.take() {
            let _ = shutdown.send(());
        }
    }
}

impl Room {
    fn snapshot(&self) -> RoomSnapshot {
        let state = self.inner.lock();
        RoomSnapshot {
            host_id: state.host_id.clone(),
            participants: state.participants.values().cloned().collect(),
        }
    }

    async fn broadcast(&self, io: &SocketIo) {
        if let Some(namespace) = io.of("/") {
            let _ = namespace.emit("room:state", &self.snapshot()).await;
        }
    }
}

pub async fn start(port: u16, code: String) -> Result<RunningServer, String> {
    let room = Room {
        code,
        inner: Arc::new(Mutex::new(RoomState {
            host_id: None,
            participants: HashMap::new(),
        })),
    };
    let (layer, io) = SocketIo::new_layer();
    register_events(&io, room);

    let allowed_origins = [
        "http://tauri.localhost".parse().unwrap(),
        "tauri://localhost".parse().unwrap(),
        "http://127.0.0.1:1420".parse().unwrap(),
        "http://localhost:1420".parse().unwrap(),
    ];
    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::list(allowed_origins))
        .allow_headers(tower_http::cors::Any)
        .allow_methods(tower_http::cors::Any);
    let app = Router::new()
        .route(
            "/health",
            get(|| async { axum::Json(serde_json::json!({ "ok": true })) }),
        )
        .layer(layer)
        .layer(cors);
    let address = SocketAddr::from(([0, 0, 0, 0], port));
    let listener = TcpListener::bind(address)
        .await
        .map_err(|error| format!("Не удалось открыть порт {port}: {error}"))?;
    let (shutdown, shutdown_receiver) = oneshot::channel();

    tokio::spawn(async move {
        let server = axum::serve(listener, app).with_graceful_shutdown(async {
            let _ = shutdown_receiver.await;
        });
        if let Err(error) = server.await {
            tracing::error!(%error, "Signaling server stopped with an error");
        }
    });

    Ok(RunningServer {
        shutdown: Some(shutdown),
    })
}

fn register_events(io: &SocketIo, room: Room) {
    let namespace_io = io.clone();
    io.ns("/", move |socket: SocketRef| async move {
        let join_room = room.clone();
        let join_io = namespace_io.clone();
        socket.on(
            "room:join",
            move |socket: SocketRef, Data::<JoinRequest>(request)| {
                let room = join_room.clone();
                let io = join_io.clone();
                async move {
                    let name = request.name.trim().chars().take(32).collect::<String>();
                    if name.is_empty() || request.code != room.code {
                        let _ = socket.emit("room:error", &"Неверное имя или код комнаты");
                        return;
                    }

                    {
                        let mut state = room.inner.lock();
                        let replacing = state.participants.contains_key(socket.id.as_str());
                        if !replacing && state.participants.len() >= 2 {
                            let _ = socket.emit("room:error", &"В комнате уже два участника");
                            return;
                        }
                        if request.role == ParticipantRole::Guest && state.host_id.is_none() {
                            let _ = socket.emit("room:error", &"Хост ещё не подключился");
                            return;
                        }
                        if request.role == ParticipantRole::Host
                            && state
                                .host_id
                                .as_deref()
                                .is_some_and(|id| id != socket.id.as_str())
                        {
                            let _ = socket.emit("room:error", &"Хост уже подключён");
                            return;
                        }
                        if request.role == ParticipantRole::Host {
                            state.host_id = Some(socket.id.to_string());
                        }
                        state.participants.insert(
                            socket.id.to_string(),
                            Participant {
                                id: socket.id.to_string(),
                                name,
                                color: request.color,
                                role: request.role,
                                muted: false,
                                deafened: false,
                                speaking: false,
                            },
                        );
                    }

                    let _ = socket.emit(
                        "room:joined",
                        &JoinedRoom {
                            self_id: socket.id.to_string(),
                            room: room.snapshot(),
                        },
                    );
                    room.broadcast(&io).await;
                    let snapshot = room.snapshot();
                    if snapshot.participants.len() == 2 {
                        if let Some(namespace) = io.of("/") {
                            let _ = namespace
                                .emit(
                                    "call:start",
                                    &serde_json::json!({
                                        "initiatorId": snapshot.host_id,
                                    }),
                                )
                                .await;
                        }
                    }
                }
            },
        );

        let leave_room = room.clone();
        let leave_io = namespace_io.clone();
        socket.on("room:leave", move |socket: SocketRef| {
            let room = leave_room.clone();
            let io = leave_io.clone();
            async move {
                remove_participant(&room, &io, socket.id.as_str()).await;
            }
        });

        let ready_room = room.clone();
        let ready_io = namespace_io.clone();
        socket.on("call:ready", move || {
            let room = ready_room.clone();
            let io = ready_io.clone();
            async move {
                let snapshot = room.snapshot();
                if snapshot.participants.len() == 2 {
                    if let Some(namespace) = io.of("/") {
                        let _ = namespace
                            .emit(
                                "call:start",
                                &serde_json::json!({
                                    "initiatorId": snapshot.host_id,
                                }),
                            )
                            .await;
                    }
                }
            }
        });

        let offer_room = room.clone();
        socket.on(
            "webrtc:offer",
            move |socket: SocketRef, Data::<DescriptionPayload>(data)| {
                let room = offer_room.clone();
                async move {
                    if !room
                        .inner
                        .lock()
                        .participants
                        .contains_key(socket.id.as_str())
                    {
                        return;
                    }
                    let _ = socket
                        .broadcast()
                        .emit(
                            "webrtc:offer",
                            &RelayedDescription {
                                from: socket.id.to_string(),
                                kind: data.kind,
                                sdp: data.sdp,
                            },
                        )
                        .await;
                }
            },
        );

        let answer_room = room.clone();
        socket.on(
            "webrtc:answer",
            move |socket: SocketRef, Data::<DescriptionPayload>(data)| {
                let room = answer_room.clone();
                async move {
                    if !room
                        .inner
                        .lock()
                        .participants
                        .contains_key(socket.id.as_str())
                    {
                        return;
                    }
                    let _ = socket
                        .broadcast()
                        .emit(
                            "webrtc:answer",
                            &RelayedDescription {
                                from: socket.id.to_string(),
                                kind: data.kind,
                                sdp: data.sdp,
                            },
                        )
                        .await;
                }
            },
        );

        let ice_room = room.clone();
        socket.on(
            "webrtc:ice",
            move |socket: SocketRef, Data::<IcePayload>(data)| {
                let room = ice_room.clone();
                async move {
                    if !room
                        .inner
                        .lock()
                        .participants
                        .contains_key(socket.id.as_str())
                    {
                        return;
                    }
                    let _ = socket
                        .broadcast()
                        .emit(
                            "webrtc:ice",
                            &RelayedIce {
                                from: socket.id.to_string(),
                                candidate: data.candidate,
                                sdp_mid: data.sdp_mid,
                                sdp_m_line_index: data.sdp_m_line_index,
                            },
                        )
                        .await;
                }
            },
        );

        let voice_room = room.clone();
        let voice_io = namespace_io.clone();
        socket.on(
            "voice:state",
            move |socket: SocketRef, Data::<VoiceState>(update)| {
                let room = voice_room.clone();
                let io = voice_io.clone();
                async move {
                    {
                        let mut state = room.inner.lock();
                        let Some(participant) = state.participants.get_mut(socket.id.as_str())
                        else {
                            return;
                        };
                        participant.muted = update.muted;
                        participant.deafened = update.deafened;
                        participant.speaking = update.speaking && !update.muted && !update.deafened;
                    }
                    room.broadcast(&io).await;
                }
            },
        );

        let profile_room = room.clone();
        let profile_io = namespace_io.clone();
        socket.on(
            "profile:update",
            move |socket: SocketRef, Data::<ProfileUpdate>(update)| {
                let room = profile_room.clone();
                let io = profile_io.clone();
                async move {
                    let name = update.name.trim().chars().take(32).collect::<String>();
                    if name.is_empty() {
                        let _ = socket.emit("room:error", &"Имя не может быть пустым");
                        return;
                    }
                    {
                        let mut state = room.inner.lock();
                        let Some(participant) = state.participants.get_mut(socket.id.as_str())
                        else {
                            return;
                        };
                        participant.name = name;
                        participant.color = update.color;
                    }
                    room.broadcast(&io).await;
                }
            },
        );

        let disconnect_room = room.clone();
        let disconnect_io = namespace_io.clone();
        socket.on_disconnect(move |socket: SocketRef| {
            let room = disconnect_room.clone();
            let io = disconnect_io.clone();
            async move {
                remove_participant(&room, &io, socket.id.as_str()).await;
            }
        });
    });
}

async fn remove_participant(room: &Room, io: &SocketIo, socket_id: &str) {
    {
        let mut state = room.inner.lock();
        if let Some(participant) = state.participants.remove(socket_id) {
            if participant.role == ParticipantRole::Host {
                state.host_id = None;
            }
        }
    }
    room.broadcast(io).await;
}
