use serde::Serialize;

#[cfg(desktop)]
use std::net::{SocketAddr, TcpStream};
#[cfg(desktop)]
use std::path::{Path, PathBuf};
#[cfg(desktop)]
use std::process::{Child, Command, Stdio};
#[cfg(desktop)]
use std::sync::Mutex;
#[cfg(desktop)]
use std::time::Duration;
#[cfg(desktop)]
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
#[cfg(desktop)]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
#[cfg(desktop)]
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WindowEvent};
#[cfg(desktop)]
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

#[cfg(all(desktop, target_os = "windows"))]
use std::os::windows::process::CommandExt;

#[cfg(all(desktop, target_os = "windows"))]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const T3_PORT: u16 = 3773;
const HIVE_PORT: u16 = 3774;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopBackendStatus {
    pub is_desktop: bool,
    pub t3_running: bool,
    pub t3_source: String,
    pub t3_port: u16,
    pub hive_running: bool,
    pub hive_source: String,
    pub hive_port: u16,
}

#[cfg(desktop)]
#[derive(Default)]
pub struct BackendState {
    t3_child: Option<Child>,
    hive_child: Option<Child>,
    t3_source: String,
    hive_source: String,
}

#[cfg(desktop)]
pub struct ManagedBackends(pub Mutex<BackendState>);

#[cfg(desktop)]
fn is_port_open(port: u16) -> bool {
    let addr: SocketAddr = ([127, 0, 0, 1], port).into();
    TcpStream::connect_timeout(&addr, Duration::from_millis(220)).is_ok()
}

#[cfg(desktop)]
fn find_installed_t3_headless() -> Option<(PathBuf, PathBuf)> {
    let mut roots: Vec<PathBuf> = Vec::new();
    if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
        roots.push(PathBuf::from(local_app).join("Programs").join("t3code"));
    }
    if let Ok(custom) = std::env::var("T3CODE_INSTALL_DIR") {
        roots.insert(0, PathBuf::from(custom));
    }

    for root in roots {
        let bin_mjs = root
            .join("resources")
            .join("server.asar")
            .join("apps")
            .join("server")
            .join("dist")
            .join("bin.mjs");
        if !bin_mjs.exists() {
            continue;
        }
        for exe_name in ["T3 Code (Nightly).exe", "T3 Code.exe"] {
            let exe = root.join(exe_name);
            if exe.exists() {
                return Some((exe, bin_mjs));
            }
        }
    }
    None
}

#[cfg(desktop)]
fn find_hive_entry(app: &AppHandle) -> Option<PathBuf> {
    if let Ok(env_path) = std::env::var("STAGEFLOOR_HIVE_ENTRY") {
        let p = PathBuf::from(env_path);
        if p.exists() {
            return Some(p);
        }
    }
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("server").join("hive-mcp").join("index.mjs"));
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("server").join("hive-mcp").join("index.mjs"));
        if let Some(parent) = cwd.parent() {
            candidates.push(parent.join("server").join("hive-mcp").join("index.mjs"));
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("server").join("hive-mcp").join("index.mjs"));
        }
    }
    candidates.into_iter().find(|p| p.exists())
}

#[cfg(desktop)]
fn configure_hidden(cmd: &mut Command) {
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
}

#[cfg(desktop)]
fn spawn_headless_t3(exe: &Path, bin_mjs: &Path, lan_mode: bool) -> Result<Child, String> {
    let mut cmd = Command::new(exe);
    cmd.env("ELECTRON_RUN_AS_NODE", "1")
        .arg(bin_mjs)
        .arg("--port")
        .arg(T3_PORT.to_string())
        .arg("--no-browser");
    if lan_mode {
        cmd.arg("--lan");
    } else {
        cmd.arg("--host").arg("127.0.0.1");
    }
    configure_hidden(&mut cmd);
    cmd.spawn()
        .map_err(|e| format!("failed to spawn headless t3code: {e}"))
}

#[cfg(desktop)]
fn spawn_hive_http(entry: &Path) -> Result<Child, String> {
    let mut cmd = Command::new("node");
    cmd.arg(entry)
        .arg("--http")
        .env("STAGEFLOOR_HIVE_PORT", HIVE_PORT.to_string())
        .env("STAGEFLOOR_HIVE_HOST", "127.0.0.1");
    configure_hidden(&mut cmd);
    cmd.spawn()
        .map_err(|e| format!("failed to spawn stagefloor-hive: {e}"))
}

#[cfg(desktop)]
fn reap_exited(slot: &mut Option<Child>) {
    if let Some(child) = slot.as_mut() {
        if let Ok(Some(_)) = child.try_wait() {
            *slot = None;
        }
    }
}

#[cfg(desktop)]
fn ensure_backends_inner(app: &AppHandle, state: &Mutex<BackendState>, lan_mode: bool) -> DesktopBackendStatus {
    let mut guard = state.lock().unwrap_or_else(|e| e.into_inner());
    reap_exited(&mut guard.t3_child);
    reap_exited(&mut guard.hive_child);

    if is_port_open(T3_PORT) {
        if guard.t3_child.is_none() {
            guard.t3_source = "external".to_string();
        }
    } else if guard.t3_child.is_none() {
        if let Some((exe, bin_mjs)) = find_installed_t3_headless() {
            match spawn_headless_t3(&exe, &bin_mjs, lan_mode) {
                Ok(child) => {
                    guard.t3_child = Some(child);
                    guard.t3_source = "managed-headless".to_string();
                }
                Err(_) => {
                    guard.t3_source = "spawn-failed".to_string();
                }
            }
        } else {
            guard.t3_source = "not-found".to_string();
        }
    }

    if is_port_open(HIVE_PORT) {
        if guard.hive_child.is_none() {
            guard.hive_source = "external".to_string();
        }
    } else if guard.hive_child.is_none() {
        if let Some(entry) = find_hive_entry(app) {
            match spawn_hive_http(&entry) {
                Ok(child) => {
                    guard.hive_child = Some(child);
                    guard.hive_source = "managed".to_string();
                }
                Err(_) => {
                    guard.hive_source = "spawn-failed".to_string();
                }
            }
        } else {
            guard.hive_source = "not-found".to_string();
        }
    }

    DesktopBackendStatus {
        is_desktop: true,
        t3_running: is_port_open(T3_PORT) || guard.t3_child.is_some(),
        t3_source: guard.t3_source.clone(),
        t3_port: T3_PORT,
        hive_running: is_port_open(HIVE_PORT) || guard.hive_child.is_some(),
        hive_source: guard.hive_source.clone(),
        hive_port: HIVE_PORT,
    }
}

#[cfg(desktop)]
fn shutdown_managed_inner(state: &Mutex<BackendState>) {
    let mut guard = state.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(mut child) = guard.t3_child.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    if let Some(mut child) = guard.hive_child.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

#[cfg(desktop)]
fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[cfg(desktop)]
#[tauri::command]
fn get_desktop_backend_status(backends: State<'_, ManagedBackends>) -> DesktopBackendStatus {
    let mut guard = backends.0.lock().unwrap_or_else(|e| e.into_inner());
    reap_exited(&mut guard.t3_child);
    reap_exited(&mut guard.hive_child);
    DesktopBackendStatus {
        is_desktop: true,
        t3_running: is_port_open(T3_PORT) || guard.t3_child.is_some(),
        t3_source: if guard.t3_source.is_empty() {
            if is_port_open(T3_PORT) { "external".into() } else { "stopped".into() }
        } else {
            guard.t3_source.clone()
        },
        t3_port: T3_PORT,
        hive_running: is_port_open(HIVE_PORT) || guard.hive_child.is_some(),
        hive_source: if guard.hive_source.is_empty() {
            if is_port_open(HIVE_PORT) { "external".into() } else { "stopped".into() }
        } else {
            guard.hive_source.clone()
        },
        hive_port: HIVE_PORT,
    }
}

#[cfg(desktop)]
#[tauri::command]
fn ensure_headless_backends(
    app: AppHandle,
    backends: State<'_, ManagedBackends>,
    lan_mode: Option<bool>,
) -> DesktopBackendStatus {
    ensure_backends_inner(&app, &backends.0, lan_mode.unwrap_or(false))
}

#[cfg(desktop)]
#[tauri::command]
fn stop_managed_backends(backends: State<'_, ManagedBackends>) -> DesktopBackendStatus {
    shutdown_managed_inner(&backends.0);
    get_desktop_backend_status(backends)
}

#[cfg(mobile)]
#[tauri::command]
fn get_desktop_backend_status() -> DesktopBackendStatus {
    DesktopBackendStatus {
        is_desktop: false,
        t3_running: false,
        t3_source: "mobile-remote".into(),
        t3_port: T3_PORT,
        hive_running: false,
        hive_source: "mobile-remote".into(),
        hive_port: HIVE_PORT,
    }
}

#[cfg(mobile)]
#[tauri::command]
fn ensure_headless_backends(_lan_mode: Option<bool>) -> DesktopBackendStatus {
    get_desktop_backend_status()
}

#[cfg(mobile)]
#[tauri::command]
fn stop_managed_backends() -> DesktopBackendStatus {
    get_desktop_backend_status()
}

#[cfg(desktop)]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(ManagedBackends(Mutex::new(BackendState::default())))
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state == ShortcutState::Pressed
                        && shortcut.matches(Modifiers::CONTROL | Modifiers::SHIFT, Code::Space)
                    {
                        show_main_window(app);
                        let _ = app.emit("stagefloor://open-capture", ());
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            get_desktop_backend_status,
            ensure_headless_backends,
            stop_managed_backends
        ])
        .setup(|app| {
            let handle = app.handle().clone();

            let capture_hotkey = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::Space);
            let _ = app.global_shortcut().register(capture_hotkey);

            let item_show = MenuItem::with_id(app, "show", "Show Stage-Floor", true, None::<&str>)?;
            let item_capture = MenuItem::with_id(app, "capture", "Quick Capture (Ctrl+Shift+Space)", true, None::<&str>)?;
            let item_backends = MenuItem::with_id(app, "backends", "Ensure Headless Backends", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let item_quit = MenuItem::with_id(app, "quit", "Quit Stage-Floor", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&item_show, &item_capture, &item_backends, &sep, &item_quit])?;

            let mut tray_builder = TrayIconBuilder::with_id("stagefloor-tray")
                .menu(&tray_menu)
                .tooltip("Stage-Floor — Real-Fruit-Snacks")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main_window(app),
                    "capture" => {
                        show_main_window(app);
                        let _ = app.emit("stagefloor://open-capture", ());
                    }
                    "backends" => {
                        let managed = app.state::<ManagedBackends>();
                        let status = ensure_backends_inner(app, &managed.0, false);
                        let _ = app.emit("stagefloor://backends-updated", status);
                    }
                    "quit" => {
                        let managed = app.state::<ManagedBackends>();
                        shutdown_managed_inner(&managed.0);
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            tray_builder.build(app)?;

            let bg_handle = handle.clone();
            std::thread::spawn(move || {
                let managed = bg_handle.state::<ManagedBackends>();
                let status = ensure_backends_inner(&bg_handle, &managed.0, false);
                let _ = bg_handle.emit("stagefloor://backends-updated", status);
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Stage-Floor desktop application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            let managed = app_handle.state::<ManagedBackends>();
            shutdown_managed_inner(&managed.0);
        }
    });
}

#[cfg(mobile)]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            get_desktop_backend_status,
            ensure_headless_backends,
            stop_managed_backends
        ])
        .run(tauri::generate_context!())
        .expect("error while running Stage-Floor mobile application");
}
