mod diagnostics;
mod discovery;
mod settings;
pub mod signaling;

use std::{
    net::IpAddr,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};

use parking_lot::Mutex;
use rand::Rng;
use serde::Serialize;
use tauri::{
    AppHandle, Emitter, Manager, State,
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
};

use discovery::DiscoveryService;
use signaling::RunningServer;

#[derive(Default)]
struct RuntimeState {
    server: Mutex<Option<RunningServer>>,
    discovery: Mutex<Option<DiscoveryService>>,
    room_active: AtomicBool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HostInfo {
    code: String,
    port: u16,
    addresses: Vec<String>,
}

#[tauri::command]
async fn start_host(
    state: State<'_, Arc<RuntimeState>>,
    port: u16,
    host_name: String,
) -> Result<HostInfo, String> {
    if state.server.lock().is_some() {
        return Err("Комната уже создана".into());
    }
    let code = format!("{:06}", rand::rng().random_range(0..1_000_000));
    let server = signaling::start(port, code.clone()).await?;
    *state.server.lock() = Some(server);
    match discovery::advertise(host_name, port).await {
        Ok(service) => *state.discovery.lock() = Some(service),
        Err(error) => tracing::warn!(%error, "LAN discovery is unavailable"),
    }
    Ok(HostInfo {
        code,
        port,
        addresses: local_addresses(),
    })
}

#[tauri::command]
fn set_host_name(state: State<'_, Arc<RuntimeState>>, host_name: String) {
    if let Some(service) = state.discovery.lock().as_ref() {
        service.set_host_name(host_name);
    }
}

#[tauri::command]
fn stop_host(state: State<'_, Arc<RuntimeState>>) {
    if let Some(server) = state.server.lock().take() {
        server.stop();
    }
    if let Some(service) = state.discovery.lock().take() {
        service.stop();
    }
}

#[tauri::command]
async fn scan_rooms() -> Result<Vec<discovery::DiscoveredRoom>, String> {
    discovery::scan().await
}

#[tauri::command]
fn set_room_active(state: State<'_, Arc<RuntimeState>>, active: bool) {
    state.room_active.store(active, Ordering::Relaxed);
}

#[tauri::command]
fn show_main(app: AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or("Главное окно не найдено")?;
    window.show().map_err(|error| error.to_string())?;
    window.unminimize().map_err(|error| error.to_string())?;
    window.set_focus().map_err(|error| error.to_string())
}

#[tauri::command]
fn set_overlay_visible(app: AppHandle, visible: bool) -> Result<(), String> {
    let window = app
        .get_webview_window("overlay")
        .ok_or("Оверлей не найден")?;
    if visible {
        window
            .set_ignore_cursor_events(true)
            .map_err(|error| error.to_string())?;
        window.show().map_err(|error| error.to_string())
    } else {
        window.hide().map_err(|error| error.to_string())
    }
}

#[tauri::command]
fn set_overlay_interactive(app: AppHandle, interactive: bool) -> Result<(), String> {
    let window = app
        .get_webview_window("overlay")
        .ok_or("Оверлей не найден")?;
    window
        .set_ignore_cursor_events(!interactive)
        .map_err(|error| error.to_string())?;
    window
        .set_focusable(interactive)
        .map_err(|error| error.to_string())?;
    if interactive {
        window.set_focus().map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn set_overlay_bounds(
    app: AppHandle,
    x: Option<f64>,
    y: Option<f64>,
    scale: f64,
) -> Result<(), String> {
    let window = app
        .get_webview_window("overlay")
        .ok_or("Оверлей не найден")?;
    let scale = scale.clamp(0.75, 1.5);
    window
        .set_size(tauri::Size::Logical(tauri::LogicalSize {
            width: 460.0 * scale,
            height: 116.0 * scale,
        }))
        .map_err(|error| error.to_string())?;
    if let (Some(x), Some(y)) = (x, y) {
        window
            .set_position(tauri::Position::Logical(tauri::LogicalPosition { x, y }))
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

fn local_addresses() -> Vec<String> {
    let mut addresses = local_ip_address::list_afinet_netifas()
        .map(|interfaces| {
            interfaces
                .into_iter()
                .filter_map(|(_, address)| match address {
                    IpAddr::V4(address) if !address.is_loopback() => Some(address.to_string()),
                    _ => None,
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    addresses.sort();
    addresses.dedup();
    addresses
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()),
        )
        .try_init();
    let runtime = Arc::new(RuntimeState::default());
    let close_state = runtime.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(
            |app, _arguments, _working_directory| {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
            },
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(runtime)
        .invoke_handler(tauri::generate_handler![
            diagnostics::export_diagnostics,
            settings::load_settings,
            settings::save_settings,
            start_host,
            set_host_name,
            stop_host,
            scan_rooms,
            set_room_active,
            show_main,
            set_overlay_visible,
            set_overlay_interactive,
            set_overlay_bounds,
            quit_app,
        ])
        .setup(|app| {
            let show = MenuItem::with_id(app, "show", "Открыть Bla-Bla Squad", true, None::<&str>)?;
            let mute = MenuItem::with_id(
                app,
                "mute",
                "Включить/выключить микрофон",
                true,
                None::<&str>,
            )?;
            let quit = MenuItem::with_id(app, "quit", "Выйти", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &mute, &quit])?;
            let mut tray = TrayIconBuilder::with_id("main-tray")
                .menu(&menu)
                .tooltip("Bla-Bla Squad")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "mute" => {
                        let _ = app.emit_to("main", "tray:mute", ());
                    }
                    "quit" => app.exit(0),
                    _ => {}
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;
            Ok(())
        })
        .on_window_event(move |window, event| {
            if window.label() != "main" {
                return;
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                if close_state.room_active.load(Ordering::Relaxed) {
                    let _ = window.hide();
                } else {
                    window.app_handle().exit(0);
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("Не удалось запустить Bla-Bla Squad");
}
